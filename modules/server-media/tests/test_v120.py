import unittest,math,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
from test_s5_runtime import SchedulerTests
class V120(SchedulerTests):
 def test_deferred_presence_uses_actual_classroom_deadline(self):
  self.demand('v');self.advance(15);v=self.s.viewers['v'];cid=self.s._prompt(v,self.now,'admission-recovery')
  c=self.s.presence.items[cid];self.s.presence.tick(self.now+50);self.assertEqual(c.response,'pending')
  q={k:v[k] for k in ('viewer','worker','classroom','session','generation')}|{'challenge':cid}
  self.assertTrue(self.s.request(q|{'op':'promptStarted','until':int((1000+self.now+25)*1000)}))
  self.assertTrue(self.s.request(q|{'op':'promptDelivered'}));self.assertTrue(self.s.request(q|{'op':'promptResponse','answer':'yes'}))
  self.assertTrue(v['protected']);self.assertFalse(any(e['event']=='mediaStopRequired' for e in self.events))
 def test_access_revoked_frees_only_matching_occupancy_and_keeps_charge(self):
  self.demand('v');self.advance(15);v=self.s.viewers['v'];w=self.s.workers[v['worker']]
  self.s.scope={'classroom':'c','broadcast':'b','broadcastGeneration':1}
  b={'classroomId':'c','broadcastId':'b','broadcastGeneration':1,'sessionId':'session','participantId':'v','subscriptionGeneration':1,'workerGeneration':w['generation']}
  start=math.floor(self.s.wall()-1)*1000;end=math.ceil(self.s.wall()+80)*1000
  q={'op':'grantReserve','operationId':'grant-v','binding':b,'workerId':w['id'],'role':'viewer','fromMs':start,'coverageUntilMs':end,'participantSeconds':(end-start+999)//1000}
  receipt=self.s.request(q);self.assertTrue(receipt,self.s.last_grant_refusal)
  remaining=self.ledger.remaining(v['app'],w['app']['budget_minutes'])
  self.assertTrue(self.s.request(dict(v,op='cancelSession')));self.assertIn('v',self.s.viewers)
  self.assertTrue(self.s.request({'op':'grantAccessRevoked','id':'grant-v','operationId':'grant-v','accessRevoked':True}))
  self.assertNotIn('v',self.s.viewers);self.assertEqual(self.ledger.remaining(v['app'],w['app']['budget_minutes']),remaining)
  self.assertEqual(self.ledger.grant_state(v['reservation']),'uncertain')
  self.assertTrue(self.s.request(dict(op='demand',viewer='v',classroom='c',session='new',generation=2)))
 def test_admission_waits_and_prompts_before_revocation(self):
  self.demand('v');self.advance(15);v=self.s.viewers['v'];self.s._recover_admission({'viewer':'waiting','requested_at':self.now},self.now)
  self.assertEqual(v['state'],'assigned');p=[e for e in self.events if e['event']=='viewerPrompt'][-1]
  q={k:p[k] for k in ('viewer','worker','classroom','session','generation','challenge')}
  self.assertTrue(self.s.request(q|{'op':'promptStarted','until':int((1000+self.now+2)*1000)}))
  self.assertTrue(self.s.request(q|{'op':'promptDelivered'}));self.advance(3)
  self.assertEqual(v['state'],'releasing');self.assertTrue(any(e['event']=='mediaReleaseRequested' for e in self.events))
if __name__=='__main__':unittest.main()
