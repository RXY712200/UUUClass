"""Focused ordinary admission after historical accounting blocks."""
import tempfile, unittest
from pathlib import Path
import test_s5_closure as helpers
from s5_runtime import UsageLedger
from s5_scheduler import Scheduler

class Section360(unittest.TestCase):
 def test_historical_blocks_do_not_prevent_real_worker_assignment(self):
  with tempfile.TemporaryDirectory() as temp:
   ledger=UsageLedger(str(Path(temp)/'usage.sqlite'))
   for app in ('a','b'):ledger.block(app,'restart-unconfirmed')
   self.assertEqual(ledger.blocked(),{'a','b'})
   config=helpers.Config();control=helpers.Control();events=[];now=[0]
   scheduler=Scheduler(config,ledger,control,events.append,lease_seconds=120,clock=lambda:now[0],wall=lambda:1000+now[0],scope={'classroom':'class','broadcast':'fresh','broadcastGeneration':1})
   try:
    self.assertEqual(scheduler.provider_blocked,set())
    self.assertTrue(scheduler.request({'op':'demand','viewer':'first','classroom':'class','session':'new','generation':1}))
    from s5_runtime import MemorySample,MiB
    import time
    for _ in range(18):
     scheduler.tick(MemorySample(1000*MiB,900*MiB,now[0]));now[0]+=1;time.sleep(.002)
    self.assertIn('first',scheduler.viewers)
    self.assertTrue(any(e['event']=='mediaAssignment' for e in events))
    self.assertEqual(ledger.blocked(),{'a','b'})
   finally:scheduler.close();ledger.db.close()

if __name__=='__main__':unittest.main()
