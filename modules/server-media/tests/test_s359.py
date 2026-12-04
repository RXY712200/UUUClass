"""Focused Section 359 scheduling checks; no RTC, network or paid resources."""
import unittest
import test_s5_closure as helpers
from s5_runtime import MemorySample,MiB
class Section359(unittest.TestCase):
 def setUp(self):
  self.f=helpers.Closure('runTest');self.f.setUp();self.f.ready();self.s=self.f.s
 def tearDown(self):self.f.tearDown()
 def test_later_class_join_is_prompted_even_when_it_requested_media_earlier(self):
  original=self.s.viewers['v'];original['join_order']=1
  later=dict(original,viewer='late',join_order=3,requested_at=-999);self.s.viewers['late']=later
  middle=dict(original,viewer='middle',join_order=2,requested_at=999);self.s.viewers['middle']=middle
  demand=dict(viewer='waiting',join_order=1,requested_at=-500);self.s.demands['waiting']=demand
  self.s._recover_admission(demand,self.f.now)
  prompt=next(e for e in self.f.events if e['event']=='viewerPrompt');self.assertEqual(prompt['viewer'],'late');self.assertIn('waiting',self.s.demands)
  # An actually pending confirmation is not discarded by the old 180-second rule.
  self.s._recover_admission(demand,self.f.now+2);self.assertIn('waiting',self.s.demands)
  later['protected']=True;middle['protected']=True
  for c in self.s.presence.items.values():c.response='yes'
  self.s._recover_admission(demand,self.f.now+201)
  self.assertNotIn('waiting',self.s.demands);self.assertIn('v',self.s.viewers);self.assertTrue(later['protected'])
 def test_pending_admission_follows_first_class_join(self):
  self.s.demands={'late':dict(viewer='late',join_order=3,requested_at=1),'early':dict(viewer='early',join_order=2,requested_at=999)}
  assigned=[];self.s._assign=lambda v,w:assigned.append(v['viewer']) or True
  for w in self.s.workers.values():w['checked_at']=self.f.now
  self.s.tick(MemorySample(1000*MiB,900*MiB,self.f.now))
  self.assertEqual(assigned,['early','late'])
if __name__=='__main__':unittest.main()

