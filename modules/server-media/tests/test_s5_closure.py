import json,sys,tempfile,time,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'src'))
from s5_runtime import UsageLedger,MemorySample,MiB
from s5_scheduler import Scheduler
from s5_controller import authority_request

class Control:
    def __init__(self):self.calls=[];self.fail_status=False;self.fail_drain=False
    def request(self,op,w,g,*args):
        self.calls.append((op,w,g))
        ok=not (op=='STATUS' and self.fail_status or op=='DRAIN' and self.fail_drain)
        return dict(ok=ok,status={'ADD':'READY','DRAIN':'STOPPED','STATUS':'OK'}[op] if ok else 'FAILED',pid=123,exit=0)
class Config:
    def __init__(self):self.apps={k:dict(app_id=k,status='provisioned',budget_minutes=20,capacity=2) for k in ('a','b')}
    def eligible(self):return list(self.apps.values())
class Closure(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.path=str(Path(self.tmp.name)/'ledger');self.l=UsageLedger(self.path)
        self.now=0;self.events=[];self.control=Control();self.config=Config()
        self.scope=dict(classroom='class',broadcast='broadcast',broadcastGeneration=1)
        self.s=Scheduler(self.config,self.l,self.control,self.events.append,lease_seconds=120,clock=lambda:self.now,wall=lambda:1000+self.now,scope=self.scope)
    def tearDown(self):self.s.close();self.l.db.close();self.tmp.cleanup()
    def advance(self,n=1,available=900):
        for _ in range(n):self.s.tick(MemorySample(1000*MiB,available*MiB,self.now));self.now+=1;time.sleep(.002)
    def demand(self,v='v',generation=1):return self.s.request(dict(op='demand',viewer=v,classroom='class',session='session',generation=generation))
    def ready(self):self.assertTrue(self.demand());self.advance(16);self.assertIn('v',self.s.viewers)
    def grant(self,gid='grant',role='viewer'):
        v=self.s.viewers['v'];w=self.s.workers[v['worker']];now=int((1000+self.now)*1000)
        binding=dict(classroomId='class',broadcastId='broadcast',broadcastGeneration=1,sessionId='session',participantId='v',subscriptionGeneration=v['generation'],workerGeneration=w['generation'])
        return dict(op='grantReserve',operationId=gid,role=role,workerId=w['id'],binding=binding,fromMs=now,coverageUntilMs=now+100000,participantSeconds=100)
    def test_same_charge_grant_no_double_reserve_and_no_refund(self):
        self.ready();q=self.grant();before=self.l.remaining('a',20);r=self.s.request(q)
        self.assertTrue(r);self.assertEqual(before,self.l.remaining('a',20));self.assertEqual(r,self.s.request(q))
        self.assertFalse(self.s.request(dict(q,operationId='second')))
        self.assertTrue(self.s.request(dict(op='grantUncertain',id='grant',operationId='grant')))
        self.assertEqual(self.l.grant_state(self.s.viewers['v']['reservation']),'uncertain')
        self.assertTrue(self.s.request(dict(op='grantSettle',id='grant',operationId='grant',confirmedRetirement=True)))
        self.assertEqual(before,self.l.remaining('a',20))
    def test_publisher_and_viewer_use_distinct_existing_charges(self):
        self.ready();self.assertTrue(self.s.request(self.grant()))
        self.assertTrue(self.s.request(self.grant('publisher','publisher')))
        self.assertEqual(self.l.db.execute('SELECT COUNT(*) FROM s5_ops').fetchone()[0],2)
    def test_grant_scope_and_interval_refusal(self):
        self.ready();q=self.grant()
        for field,value in [('broadcastId','old'),('sessionId','old'),('participantId','other'),('subscriptionGeneration',9),('workerGeneration',9)]:
            self.assertFalse(self.s.request(dict(q,binding=dict(q['binding'],**{field:value}))))
        for field,value in [('fromMs',float('nan')),('coverageUntilMs',None),('participantSeconds',True),('participantSeconds',99),('coverageUntilMs',q['fromMs']+100001)]:self.assertFalse(self.s.request(dict(q,**{field:value})))
    def test_restart_preserves_grant_uncertainty_charge_and_scope_fence(self):
        self.ready();self.s.request(self.grant());before=self.l.remaining('a',20)
        other=UsageLedger(self.path);other.recover()
        self.assertEqual(other.remaining('a',20),before)
        self.assertEqual(other.grant_state(self.s.viewers['v']['reservation']),'uncertain')
        self.assertIn('a',other.blocked());self.assertFalse(other.unblock_verified('a'))
        with self.assertRaises(Exception):other.open_scope(self.scope)
        other.db.close()
    def test_quota_block_durable_and_no_prompt_delays_cutoff(self):
        self.ready();self.s.request(dict(op='quotaStop'))
        self.assertFalse(self.demand('new'));self.assertFalse(self.s.request(self.grant()))
        self.advance(4);self.assertFalse(self.s.workers)
        self.assertTrue(any(e['event']=='mediaStopRequired' for e in self.events));self.assertFalse(any(e['event']=='viewerPrompt' for e in self.events))
        other=UsageLedger(self.path);self.assertEqual(other.blocked(),{'a','b'});other.db.close()
    def test_invalid_initial_memory_cannot_defer_authority_deadline(self):
        self.now=121;self.s.tick(MemorySample(1,0,0));self.assertTrue(self.s.stopping);self.assertFalse(self.demand())
    def test_worker_failure_blocks_new_assignment_before_drain(self):
        self.ready();w=self.s.workers['a'];self.control.fail_status=True
        self.s._rpc('STATUS',w);time.sleep(.01);self.s._finish()
        self.assertFalse(self.s._assign(dict(viewer='late',classroom='class',session='session',generation=1),w))
        self.assertTrue(any(e['event']=='mediaStopRequired' for e in self.events));self.advance(4);self.assertNotIn('a',self.s.workers)
    def test_active_grant_blocks_unconfirmed_release_and_worker_reuse(self):
        self.ready();self.s.request(self.grant());v=self.s.viewers['v']
        self.assertFalse(self.s.request(dict(v,op='release')))
        self.s._rpc('DRAIN',self.s.workers['a'],'test');time.sleep(.01);self.s._finish()
        self.assertIn('a',self.l.blocked());self.assertEqual(self.l.grant_state(v['reservation']),'uncertain')
        state=self.l.db.execute('SELECT state FROM s5_ops WHERE op=?',(v['reservation'],)).fetchone()[0];self.assertEqual(state,'uncertain')
    def test_confirmed_retirement_allows_fresh_generation_without_freeing_charge(self):
        self.ready();self.s.request(self.grant());v=dict(self.s.viewers['v']);before=self.l.remaining('a',20)
        self.s.request(dict(op='grantSettle',id='grant',operationId='grant',confirmedRetirement=True))
        self.assertTrue(self.s.request(dict(v,op='release')));self.assertEqual(before,self.l.remaining('a',20))
        self.assertFalse(self.demand());self.assertTrue(self.demand(generation=2));self.advance(2);self.assertEqual(self.s.viewers['v']['generation'],2)
    def test_unaffected_worker_survives_targeted_quota_stop(self):
        self.config.apps['a']['capacity']=1;self.ready();self.demand('other');self.advance(12);self.assertIn('b',self.s.workers)
        self.s.request(dict(op='quotaStop',app_id='a'));self.advance(4)
        self.assertNotIn('a',self.s.workers);self.assertEqual(self.s.viewers['other']['worker'],'b');self.assertFalse(self.s.stopping)
    def test_authority_dispatch_idempotence_and_conflict(self):
        receipts={};q=dict(request='x',op='demand',viewer='v',classroom='class',session='session',generation=1)
        self.assertTrue(authority_request(self.s,q,receipts));self.assertTrue(authority_request(self.s,q,receipts));self.assertFalse(authority_request(self.s,dict(q,session='other'),receipts))
    def test_uncertainty_escalates_and_observation_cannot_silently_expand_same_watermark(self):
        self.l.reserve('a','operation',60,20,now=1000);self.l.commit('a','operation');self.l.commit('a','operation',uncertain=True)
        self.assertEqual(self.l.db.execute("SELECT state FROM s5_ops WHERE op='operation'").fetchone()[0],'uncertain')
        self.assertTrue(self.l.reconcile('a',1060,60,observed=1061));self.assertFalse(self.l.reconcile('a',1060,60,observed=1061,covered=['operation']))
    def test_live_caps_cannot_be_extended_by_host_or_config(self):
        for seconds,budget in [(61,8),(60,9)]:
            c=Config();c.apps['a']['budget_minutes']=budget;c.apps['b']['status']='disabled'
            with self.assertRaises(ValueError):Scheduler(c,self.l,self.control,self.events.append,lease_seconds=seconds,live=True)
    def test_verified_reconciliation_can_clear_block_but_never_auto_resume(self):
        self.l.reserve('a','past',60,20,now=1000);self.l.recover();self.assertIn('a',self.l.blocked())
        self.assertFalse(self.l.unblock_verified('a'))
        self.s.request(dict(op='quotaStop'));self.assertTrue(self.s.stopping)
        self.assertFalse(self.l.unblock_resource('a')) # resource proof alone must leave financial cutoff
        self.assertTrue(self.s.request(dict(op='usageObservation',app_id='a',status='verified',hardExhausted=False,watermark=1060,seconds=60,observed=1061,covered=['past'])))
        self.assertNotIn('a',self.l.blocked());self.assertTrue(self.s.stopping);self.assertFalse(self.demand())
    def test_invalid_observation_hard_stops_and_reload_cap_is_enforced(self):
        self.ready();self.assertTrue(self.s.request(dict(op='usageObservation',app_id='a',status='verified',watermark=float('nan'),seconds=0)))
        self.assertIn('a',self.s.provider_blocked);self.assertEqual(self.s.viewers['v']['state'],'stopping')
        self.s.live=True;self.config.apps['b']['budget_minutes']=9;self.assertFalse(self.s._eligible(self.config.apps['b']))
    def test_late_confirmed_grant_retirement_completes_pending_migration_to_other_app(self):
        self.ready();self.assertTrue(self.s.request(self.grant()));self.advance(13,210)
        migration=self.s.migrations['v'];self.assertTrue(migration['local_stopped']);self.assertFalse(migration['old_stopped'])
        prompt=next(e for e in self.events if e['event']=='viewerPrompt');q={k:prompt[k] for k in ('challenge','viewer','worker','classroom','session','generation')}
        self.assertTrue(self.s.request(dict(q,op='promptDelivered')));self.assertTrue(self.s.request(dict(q,op='promptResponse',answer='yes')))
        self.assertTrue(self.s.request(dict(op='grantSettle',id='grant',operationId='grant',confirmedRetirement=True)));self.assertTrue(migration['old_stopped'])
        self.advance(48);self.assertEqual(self.s.viewers['v']['generation'],2);self.assertEqual(self.s.viewers['v']['worker'],'b')

    def test_graceful_worker_stop_retires_publisher_and_keeps_slot_schedulable(self):
        self.ready();before=self.l.remaining('a',20);self.assertTrue(self.s.request(self.grant(role='publisher')))
        w=self.s.workers['a'];self.s._rpc('DRAIN',w,'test');time.sleep(.01);self.s._finish()
        self.assertNotIn('a',self.s.workers);self.assertNotIn('a',self.l.blocked())
        self.assertEqual(self.l.grant_state(w['reservation']),'retired')
        self.assertEqual(before,self.l.remaining('a',20))

    def prior_scope_request(self):
        previous=self.scope
        self.l.stop_scope(previous)
        self.s.close()
        self.scope=dict(previous,broadcast='replacement',broadcastGeneration=2)
        self.s=Scheduler(self.config,self.l,self.control,self.events.append,lease_seconds=120,
                         clock=lambda:self.now,wall=lambda:1000+self.now,scope=self.scope)
        return dict(op='resourceVerified',app_id='a',workerProcessGone=True,
                    previousControllerExited=True,previousScope=previous)

    def test_resource_verification_clears_stale_retirement_block_without_freeing_charge(self):
        self.ready()
        self.l.block('a','retirement-unconfirmed')
        before=self.l.remaining('a',20)
        request=self.prior_scope_request()
        self.assertFalse(self.s.request(dict(request,previousScope=self.scope)))
        self.assertFalse(self.s.request(dict(request,workerProcessGone=False)))
        self.assertTrue(self.s.request(request))
        self.assertNotIn('a',self.l.blocked())
        self.assertEqual(before,self.l.remaining('a',20))

    def test_resource_verification_keeps_a_live_remote_viewer_grant(self):
        self.ready()
        self.assertTrue(self.s.request(self.grant()))
        reservation=self.s.viewers['v']['reservation']
        self.l.block('a','retirement-unconfirmed')
        request=self.prior_scope_request()
        self.assertTrue(self.s.request(request))
        self.assertIn('a',self.l.blocked())
        self.assertEqual(self.l.grant_state(reservation),'uncertain')

    def test_combined_financial_and_resource_blocks_remain_distinct(self):
        self.l.block('a','allowance-cutoff');self.l.block('a','retirement-unconfirmed')
        self.assertFalse(self.l.unblock_resource('a'));self.assertIn('a',self.l.blocked())
        self.assertEqual(self.l.db.execute('SELECT reason FROM s5_blocks WHERE app=?',('a',)).fetchall(),[('allowance-cutoff',)])
        self.assertTrue(self.l.unblock_verified('a'));self.assertNotIn('a',self.l.blocked())
    def test_actual_usage_below_reservation_is_valid_but_does_not_cover_unknown_charge(self):
        self.assertTrue(self.l.reserve('a','conservative',100,20,now=1));self.l.commit('a','conservative',uncertain=True)
        self.assertTrue(self.l.reconcile('a',200,10,observed=201,covered=['conservative']))
        self.assertEqual(self.l.db.execute('SELECT COUNT(*) FROM s5_covered').fetchone()[0],0)
        self.assertAlmostEqual(self.l.remaining('a',20),20-110/60)
        self.assertFalse(self.l.reconcile('a',199,9,observed=201))
        self.assertFalse(self.l.reconcile('a',300,float('nan'),observed=301))
    def test_reacquire_after_confirmed_retirement_requires_fresh_charge(self):
        self.ready();first=self.s.request(self.grant());old=self.s.viewers['v']['reservation']
        self.assertTrue(first);self.assertTrue(self.s.request(dict(op='grantSettle',id='grant',operationId='grant',confirmedRetirement=True)))
        second=self.s.request(self.grant('reacquired'));self.assertTrue(second)
        self.assertNotEqual(old,self.s.viewers['v']['reservation'])
        self.assertFalse(self.s.request(self.grant('overlap')))
    def test_removed_waiting_session_cannot_later_get_worker(self):
        self.assertTrue(self.demand())
        self.assertTrue(self.s.request(dict(op='cancelSession',viewer='v',classroom='class',session='session',generation=1)))
        self.advance(16);self.assertNotIn('v',self.s.viewers);self.assertNotIn('v',self.s.demands)
        self.assertFalse(self.demand());self.assertTrue(self.demand(generation=2))
    def test_controller_expiry_fences_replay_and_preserves_stop_capacity(self):
        receipts={};now=int(time.time()*1000)
        for i in range(3968):authority_request(self.s,dict(request=str(i),op='unknown',expiresAt=now+10000),receipts)
        self.assertFalse(authority_request(self.s,dict(request='overflow',op='unknown',expiresAt=now+10000),receipts))
        self.assertTrue(authority_request(self.s,dict(request='stop',op='stop',expiresAt=now+10000),receipts))
        self.assertFalse(authority_request(self.s,dict(request='expired',op='stop',expiresAt=now-1),receipts))
        for i in range(len(receipts),4096):receipts['fill-'+str(i)]=('existing',False,None)
        self.assertTrue(authority_request(self.s,dict(request='terminal-stop',op='stop',expiresAt=now+10000),receipts))
        self.assertEqual(len(receipts),4096)

    def test_legacy_block_migration_never_assumes_overwritten_financial_cause_cleared(self):
        import sqlite3
        old=str(Path(self.tmp.name)/'old-ledger');db=sqlite3.connect(old)
        db.execute('CREATE TABLE s5_blocks(app TEXT PRIMARY KEY,reason TEXT)')
        db.execute("INSERT INTO s5_blocks VALUES('a','retirement-unconfirmed')");db.commit();db.close()
        migrated=UsageLedger(old)
        try:
            self.assertFalse(migrated.unblock_resource('a'));self.assertIn('a',migrated.blocked())
            self.assertIn(('legacy-causes-unverified',),migrated.db.execute("SELECT reason FROM s5_blocks WHERE app='a'").fetchall())
        finally:migrated.db.close()

    def test_removed_assigned_but_not_yet_delivered_viewer_releases_without_worker_hint(self):
        self.ready();before=self.l.remaining('a',20)
        self.assertTrue(self.s.request(dict(op='cancelSession',viewer='v',classroom='class',session='session',generation=1)))
        self.assertNotIn('v',self.s.viewers);self.assertEqual(before,self.l.remaining('a',20))
        self.assertTrue(self.demand(generation=2))

if __name__=='__main__':unittest.main(verbosity=2)
