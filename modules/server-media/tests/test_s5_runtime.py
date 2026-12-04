import concurrent.futures, json, math, os, socket, sys, tempfile, threading, time, unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'src'))
from s5_runtime import *
from s5_scheduler import Scheduler

def app(name='a',capacity=2,budget=20):
    return dict(app_id=name,room_id='r',publisher_uid='p',subscriber_uid='s',token_ref='secret://synthetic/'+name,status='provisioned',capacity=capacity,budget_minutes=budget)

class MemoryTests(unittest.TestCase):
    def sample(self,t,avail=900): return MemorySample(1000*MiB,avail*MiB,t)
    def test_single_decision_admission_and_reserve_headroom(self):
        p=MemoryPolicy(1000*MiB)
        for t in range(6): s=self.sample(t);p.evaluate(s,t)
        self.assertTrue(p.can_start(s,40*MiB,5));self.assertTrue(p.can_start(s,40*MiB,5))
        self.assertFalse(p.can_start(s,39*MiB,5));self.assertFalse(p.can_start(s,800*MiB,5))
        p.ready_at=5;self.assertFalse(p.can_start(s,40*MiB,5))
    def test_gap_rebases_and_cooldown_from_clearance(self):
        p=MemoryPolicy(1000*MiB)
        for t in range(6):p.evaluate(self.sample(t),t)
        self.assertFalse(p.evaluate(self.sample(20),20).expand)
        for t in range(21,51):d=p.evaluate(self.sample(t),t)
        self.assertTrue(d.expand)
        p.evaluate(self.sample(51,210),51)
        p.evaluate(self.sample(52,900),52)
        for t in range(53,82):self.assertFalse(p.evaluate(self.sample(t),t).expand)
        self.assertTrue(p.evaluate(self.sample(82),82).expand)
    def test_stale_nonfinite_out_of_order(self):
        for ts,now in [(1,4),(float('inf'),4),(float('nan'),4),(5,4)]:
            p=MemoryPolicy(1000*MiB);self.assertEqual(p.evaluate(self.sample(ts),now).state,'unknown')
        p=MemoryPolicy(1000*MiB);p.evaluate(self.sample(3),3)
        self.assertEqual(p.evaluate(self.sample(2),3).state,'unknown')
    def test_sustained_pressure_reset_and_emergency(self):
        p=MemoryPolicy(1000*MiB)
        for t in range(10):self.assertFalse(p.evaluate(self.sample(t,210),t).reclaim)
        self.assertTrue(p.evaluate(self.sample(10,210),10).reclaim)
        self.assertTrue(p.evaluate(self.sample(11,100),11).emergency)
        self.assertFalse(p.evaluate(self.sample(12),12).expand)
        p.evaluate(self.sample(13,210),13)
        self.assertFalse(p.evaluate(self.sample(14,210),14).reclaim)

class ConfigTests(unittest.TestCase):
    def test_atomic_reload_strict_max_and_removed(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/'apps.json';ConfigStore.install(path,{'apps':[app()]});c=ConfigStore(path).load()
            for bad in ([app(str(n)) for n in range(16)],[dict(app(),capacity=True)],[dict(app(),budget_minutes=float('inf'))],[dict(app(),token_ref='raw-secret')]):
                path.write_text(json.dumps({'apps':bad}));
                with self.assertRaises(ValueError):c.load()
                self.assertEqual(list(c.apps),['a'])
            ConfigStore.install(path,{'apps':[dict(app('b'),status='disabled')]});c.load();self.assertEqual(c.eligible(),[])
    @unittest.skipUnless(os.name=='posix','POSIX permission contract')
    def test_permissions(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'c';p.write_text(json.dumps({'apps':[app()]}));p.chmod(0o644)
            with self.assertRaises(ValueError):ConfigStore(p).load()
    def test_configured_stricter_policy(self):
        p=MemoryPolicy(1000*MiB,start_ratio=.5,block_ratio=.3,emergency_ratio=.2)
        for t in range(6): d=p.evaluate(MemorySample(1000*MiB,450*MiB,t),t)
        self.assertFalse(d.expand)
        with self.assertRaises(ValueError):MemoryPolicy(1000*MiB,start_ratio=float('nan'))
    def test_reference_boundary(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'cred';p.write_text('APP_ID=a\nROOM_ID=r\nPUBLISHER_USER_ID=p\nPUBLISHER_TOKEN=SYNTHETIC');p.chmod(0o600)
            self.assertEqual(CredentialResolver({'secret://synthetic/a':str(p)}).resolve(app()),str(p.resolve()))
            with self.assertRaises(KeyError):CredentialResolver({}).resolve(app())
            with self.assertRaises(ValueError):CredentialResolver({'secret://synthetic/b':str(p)}).resolve(app('b'))

class LedgerTests(unittest.TestCase):
    def test_identity_finite_restart_and_wrong_app(self):
        with tempfile.TemporaryDirectory() as d:
            p=str(Path(d)/'db');l=UsageLedger(p)
            self.assertTrue(l.reserve('a','x',60,2))
            self.assertTrue(l.reserve('a','x',60,2))
            for args in [('b','x',60,2),('a','x',61,2),('a','x',60,3)]:self.assertFalse(l.reserve(*args))
            self.assertFalse(l.reserve('a','x',60,2,period='new'))
            self.assertFalse(l.commit('b','x'))
            for n in (-1,float('inf'),float('nan'),True):self.assertFalse(l.reserve('a',str(n),n,2))
            l.db.close();l=UsageLedger(p);l.recover();self.assertEqual(l.remaining('a',2),1)
            self.assertTrue(l.reserve('a','y',60,2,kind='overlap'))
            self.assertTrue(l.reserve('a','z',1,2)) # historical usage is informational
            self.assertEqual(l.remaining('a',2,period='new'),0)
            l.db.close()
    def test_concurrent_reservations_do_not_double_commit(self):
        with tempfile.TemporaryDirectory() as d:
            p=str(Path(d)/'db');seed=UsageLedger(p);seed.db.close()
            barrier=threading.Barrier(8)
            def worker(n):
                l=UsageLedger(p);barrier.wait();ok=l.reserve('a',str(n),30,1)
                if ok:l.commit('a',str(n));l.commit('a',str(n))
                l.db.close();return ok
            with concurrent.futures.ThreadPoolExecutor(8) as e: results=list(e.map(worker,range(8)))
            self.assertEqual(sum(results),8)
            l=UsageLedger(p);self.assertEqual(l.db.execute('SELECT COUNT(*) FROM s5_ops').fetchone()[0],8);l.db.close()
    def test_concurrent_same_operation_and_provider_observation(self):
        with tempfile.TemporaryDirectory() as d:
            p=str(Path(d)/'db');l=UsageLedger(p);self.assertTrue(l.reserve('a','x',60,3))
            def commit(_):
                x=UsageLedger(p);r=x.commit('a','x');x.db.close();return r
            with concurrent.futures.ThreadPoolExecutor(4) as e:self.assertTrue(all(e.map(commit,range(4))))
            self.assertEqual(l.remaining('a',3),2)
            self.assertFalse(l.reconcile('a',1))
            self.assertTrue(l.reconcile('a',1,30,observed=1))
            self.assertTrue(l.reconcile('a',1,30,observed=1))
            self.assertFalse(l.reconcile('a',1,40,observed=2))
            self.assertFalse(l.reconcile('a',0,30,observed=2))
            self.assertEqual(l.remaining('a',3),1.5);l.db.close()

    def test_provider_exact_coverage_no_double_count(self):
        with tempfile.TemporaryDirectory() as d:
            l=UsageLedger(str(Path(d)/'db'))
            self.assertTrue(l.reserve('a','x',60,4,now=100));l.commit('a','x')
            self.assertFalse(l.reconcile('a',159,80,observed=200,covered=['x']))
            self.assertTrue(l.reconcile('a',160,80,observed=200,covered=['x']))
            self.assertAlmostEqual(l.remaining('a',4),4-80/60)
            self.assertFalse(l.reconcile('a',170,90,observed=210,covered=['missing']))
            self.assertTrue(l.reserve('a','new-uncertain',60,4,now=201));l.recover()
            self.assertAlmostEqual(l.remaining('a',4),4-140/60)
            l.db.close()

class PresenceTests(unittest.TestCase):
    def test_authenticated_delivery_partial_timeout_and_expiry(self):
        p=Presence();binding=('c','w','v','s',1);cid=p.issue('c','w','v',1,0,'s')
        self.assertEqual(p.respond(cid,binding,'yes',1),'undelivered')
        self.assertFalse(p.delivered(cid,('c','w','v','s',2),1))
        self.assertTrue(p.delivered(cid,binding,1));self.assertEqual(p.respond(cid,binding,'yes',2),'yes')
        self.assertEqual(p.respond(cid,binding,'no',3),'yes')
        c2=p.issue('c','w','v2',1,0,'s');p.tick(11)
        self.assertEqual(p.items[c2].response,'unknown');self.assertFalse(p.delivered(c2,('c','w','v2','s',1),12))
        p.tick(71);self.assertEqual(len(p.items),0)

class FakeControl:
    """Policy test only; native process proof lives in s5_offline.py."""
    def __init__(self):self.calls=[]
    def request(self,op,w,g,*args):
        self.calls.append((op,w,g));return dict(ok=True,status={'ADD':'READY','DRAIN':'STOPPED','STATUS':'OK'}[op],pid=123,frames=3,exit=0)

class SchedulerTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.ledger=UsageLedger(str(Path(self.tmp.name)/'db'))
        class C:pass
        c=C();c.apps={a['app_id']:a for a in [app('a',1),app('b',1)]};c.eligible=lambda:list(c.apps.values())
        self.now=0.;self.events=[];self.ctl=FakeControl()
        self.s=Scheduler(c,self.ledger,self.ctl,self.events.append,lease_seconds=120,clock=lambda:self.now,wall=lambda:1000+self.now)
    def tearDown(self):self.s.close();self.ledger.db.close();self.tmp.cleanup()
    def tick(self,available=900):
        self.s.tick(MemorySample(1000*MiB,available*MiB,self.now),self.now);time.sleep(.003);self.now+=1
    def demand(self,v):return self.s.request(dict(op='demand',viewer=v,classroom='c',session='session',generation=1))
    def advance(self,n,available=900):
        for _ in range(n):self.tick(available)
    def release(self,v):
        a=self.s.viewers[v];return self.s.request(dict(op='release',**{k:a[k] for k in ('viewer','classroom','session','generation','worker')}))
    def test_demand_multiple_ready_observation_and_deadline(self):
        self.advance(6);self.assertEqual(self.ctl.calls,[])
        self.demand('v');self.demand('v2');self.advance(20)
        self.assertEqual(len(self.s.viewers),2);self.assertEqual(len(self.s.workers),2)
        self.assertTrue(all(w['state']=='ready' for w in self.s.workers.values()))
        self.now=120;self.advance(5);self.assertFalse(self.s.workers)
    def test_rollback_unknown_and_recovery(self):
        self.demand('v');self.advance(6);self.tick(100);self.advance(3,100)
        self.assertFalse(self.s.workers);self.assertFalse(self.s.viewers)
        self.advance(29);self.assertFalse(self.s.workers)
        self.advance(10);self.assertTrue(self.s.workers)
    def test_partial_yes_release_requires_confirmed_subscription_stop(self):
        # Historical non-product compatibility mode; controller always selects
        # break-before-make. Current policy is covered in s6_policy/closure tests.
        self.s.break_before_make=False
        # Capacity2 permits a partial response on the same worker.
        self.s.config.apps['a']['capacity']=2
        self.demand('v');self.demand('v2');self.advance(15)
        self.advance(12,210)
        prompts=[e for e in self.events if e['event']=='viewerPrompt'];self.assertEqual(len(prompts),2)
        for p in prompts:
            q={k:p[k] for k in ('viewer','worker','classroom','session','generation','challenge')}
            self.assertTrue(self.s.request(dict(q,op='promptDelivered')))
            self.assertTrue(self.s.request(dict(q,op='promptResponse',answer='yes' if p['viewer']=='v' else 'no')))
        self.tick(210);self.assertEqual(len(self.s.viewers),2)
        self.assertTrue(self.release('v2'));self.advance(2,210)
        self.assertIn('v',self.s.viewers);self.assertEqual(len(self.s.workers),1)
        self.tick(100);self.advance(2,100);self.assertFalse(self.s.workers)
        self.assertTrue(any(e['event']=='teacherMediaInterruption' for e in self.events))
    def test_stale_release_unknown_and_running_first(self):
        self.demand('v');self.advance(15);v=self.s.viewers['v']
        self.assertFalse(self.s.request(dict(v,op='release',generation=2)))
        self.assertTrue(self.s.request(dict(v,op='occupancyUnknown')))
        self.advance(35);self.assertIn('v',self.s.viewers)
        self.assertTrue(self.release('v'));self.advance(32);self.assertFalse(self.s.workers)
    def test_normalized_unused_and_running_first_and_rejoin_fence(self):
        self.s.config.apps['b']['capacity']=2
        self.ledger.reserve('a','old',600,20);self.ledger.commit('a','old')
        self.demand('v');self.advance(15)
        self.assertEqual(self.s.viewers['v']['worker'],'a') # old usage does not rank AppIds
        self.demand('v2');self.advance(15) # second worker must start; first has capacity one
        self.assertEqual(self.s.viewers['v2']['worker'],'b')
        self.assertTrue(self.release('v'));self.assertFalse(self.demand('v'))
        self.assertTrue(self.s.request(dict(op='demand',viewer='v',classroom='c',session='session',generation=2)))
    def test_three_ready_workers_health_poll_does_not_starve_demand(self):
        self.s.config.apps['c']=app('c',1)
        for v in ('v1','v2','v3'):self.demand(v)
        self.advance(55)
        self.assertEqual(len(self.s.viewers),3)
        self.assertEqual(len(self.s.workers),3)
    def test_observed_startup_peak_increases_next_reserve(self):
        self.demand('v');self.advance(7)
        self.tick(800)
        self.assertGreaterEqual(self.s.startup_peak,110*MiB)
    def test_low_historical_budget_does_not_block_worker_start(self):
        for a in self.s.config.apps.values():a['budget_minutes']=.1
        self.demand('v');self.advance(12);self.assertTrue(any(op=='ADD' for op,_,_ in self.ctl.calls))

class IPCTests(unittest.TestCase):
    @unittest.skipUnless(hasattr(socket,'SOCK_SEQPACKET') and os.name=='posix','Linux IPC fixture')
    def test_exact_binding_and_malformed_ack(self):
        a,b=socket.socketpair(socket.AF_UNIX,socket.SOCK_SEQPACKET)
        def peer():
            data=b.recv(4096).decode().split();b.send(('ACK wrong '+ ' '.join(data[1:5])+' READY 1 1 0').encode())
        t=threading.Thread(target=peer);t.start()
        self.assertEqual(WorkerControl(a,'r').request('ADD','w',1)['status'],'OUTCOME_UNKNOWN')
        t.join();a.close();b.close()

if __name__=='__main__':unittest.main(verbosity=2)
