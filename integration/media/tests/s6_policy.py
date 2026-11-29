import sys,time,tempfile,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT/'modules/server-media/src'))
from s5_runtime import UsageLedger,MemorySample,MiB
from s5_scheduler import Scheduler
class Control:
    def request(self,op,w,g,*args):return dict(ok=True,status={'ADD':'READY','DRAIN':'STOPPED','STATUS':'OK'}[op],pid=123,frames=3,exit=0)
class Policy(unittest.TestCase):
    def setUp(self):
        self.dir=tempfile.TemporaryDirectory();self.ledger=UsageLedger(str(Path(self.dir.name)/'db'));self.now=0;self.events=[]
        class Config:pass
        c=Config();c.apps={'a':dict(app_id='a',capacity=2,budget_minutes=20,status='provisioned')};c.eligible=lambda:list(c.apps.values())
        self.s=Scheduler(c,self.ledger,Control(),self.events.append,lease_seconds=120,clock=lambda:self.now,wall=lambda:1000+self.now,break_before_make=True)
    def tearDown(self):self.s.close();self.ledger.db.close();self.dir.cleanup()
    def advance(self,n,avail=900):
        for _ in range(n):self.s.tick(MemorySample(1000*MiB,avail*MiB,self.now),self.now);self.now+=1;time.sleep(.003)
    def demand(self):self.s.request(dict(op='demand',viewer='v',classroom='c',session='s',generation=1));self.advance(15)
    def test_break_then_prompt_yes_is_fresh_after_confirmed_stop_and_recovery(self):
        self.demand();self.advance(13,210)
        events=[e['event'] for e in self.events];self.assertLess(events.index('mediaStopRequired'),events.index('viewerPrompt'))
        self.assertNotIn('v',self.s.viewers);v=self.s.migrations['v'];self.assertTrue(v['old_stopped'])
        p=next(e for e in self.events if e['event']=='viewerPrompt');q={k:p[k] for k in ('challenge','viewer','worker','classroom','session','generation')}
        self.assertTrue(self.s.request(dict(q,op='promptDelivered')));self.assertTrue(self.s.request(dict(q,op='promptResponse',answer='yes')))
        self.advance(1,210);self.assertNotIn('v',self.s.viewers)
        self.advance(45);self.assertEqual(self.s.viewers['v']['generation'],2)
    def test_unknown_stays_stopped_quota_never_waits_for_prompt(self):
        self.demand();self.advance(23,210);self.assertNotIn('v',self.s.viewers);self.assertFalse(self.s.demands)
        self.s.request({'op':'quotaStop'});self.advance(2)
        self.assertTrue(self.s.stopping);self.assertTrue(any(e['event']=='broadcastAllowanceStopped' for e in self.events))
    def test_provider_unknown_or_hard_exhaustion_fences_without_prompt(self):
        self.demand()
        self.assertTrue(self.s.request({'op':'usageObservation','app_id':'a','status':'unknown'}))
        self.assertIn('a',self.s.provider_blocked)
        self.assertTrue(self.s.stopping)
        self.advance(2)
        self.assertFalse(self.s.workers)
        self.assertFalse(any(e['event']=='viewerPrompt' for e in self.events))
    def test_no_safe_app_hard_stops_broadcast_without_new_worker(self):
        self.s.config.apps['a']['budget_minutes']=.1;self.demand()
        self.assertTrue(self.s.stopping);self.assertFalse(self.s.workers)
        self.assertTrue(any(e['event']=='broadcastAllowanceStopped' for e in self.events))
if __name__=='__main__':unittest.main(verbosity=2)
