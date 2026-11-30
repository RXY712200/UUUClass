import sys,time,tempfile,os,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"src"))
from s5_runtime import UsageLedger,MemorySample,MiB
from s5_scheduler import Scheduler
class Apps:
    def __init__(self,count=15,budget=1000,capacity=8):
        self.apps={f"app-{i:02d}":{"app_id":f"app-{i:02d}","room_id":f"room-{i:02d}","publisher_uid":f"pub-{i:02d}","subscriber_uid":"","token_ref":f"secret://publisher/{i:02d}","status":"provisioned","capacity":capacity,"budget_minutes":budget} for i in range(1,count+1)}
    def eligible(self):return list(self.apps.values())
class Control:
    def request(self,op,wid,gen,cfg,lease,delay):return {"ok":True,"status":{"ADD":"READY","DRAIN":"STOPPED","STATUS":"OK"}.get(op,"FAILED"),"pid":1,"exit":0}
class Resolver:
    def resolve(self,app):return "/tmp/synthetic-cred"
class C6Capacity(unittest.TestCase):
    def scheduler(self,count=15,budget=1000,lease=300):
        fd,path=tempfile.mkstemp();os.close(fd);self.paths=getattr(self,"paths",[])+[path]
        ledger=UsageLedger(path);clock=[0];events=[]
        s=Scheduler(Apps(15,budget),ledger,Control(),events.append,lease_seconds=lease,clock=lambda:clock[0],wall=lambda:1700000000+clock[0],live=True,formal=True,resolver=Resolver(),scope={"classroom":"class","broadcast":"broadcast","broadcastGeneration":1})
        return s,ledger,clock,events,path
    def tick(self,s,clock,times=400):
        for n in range(times):
            s.tick(MemorySample(1000*MiB,900*MiB,clock[0]));clock[0]+=1;time.sleep(.002)
            if len(s.viewers)>=120:break
    def test_15_slots_120_viewers_121_refused_and_cleanup(self):
        s,l,clock,events,path=self.scheduler()
        try:
            for i in range(120):
                self.assertTrue(s.request(dict(op="demand",viewer=f"v{i:03d}",classroom="class",session=f"s{i}",generation=1)),f"demand {i}")
            self.tick(s,clock,900)
            self.assertEqual(len(s.viewers),120)
            self.assertEqual(len(s.workers),15)
            apps={v["app"] for v in s.viewers.values()};self.assertEqual(len(apps),15)
            self.assertFalse(s.request(dict(op="demand",viewer="v121",classroom="class",session="s121",generation=1)))
            peak_workers=len(s.workers)
            s.stop_all("c6-stop")
            for _ in range(600):
                s.tick(MemorySample(1000*MiB,900*MiB,clock[0]));clock[0]+=1
                if not s.workers:break
            self.assertEqual(len(s.workers),0)
            self.assertTrue(any(e.get("event")=="workerRetired" for e in events))
            self.assertGreaterEqual(l.db.execute("SELECT COUNT(*) FROM s5_ops").fetchone()[0],120)
            print("C6_CAPACITY",{"viewers":120,"workers":peak_workers,"apps":len(apps),"refused121":True,"cleanupWorkers":0,"ledgerOps":l.db.execute("SELECT COUNT(*) FROM s5_ops").fetchone()[0]})
        finally:
            s.close();l.db.close()
            for p in self.paths:
                try:os.unlink(p)
                except OSError:pass
    def test_allowance_refusal_keeps_demand_unassigned(self):
        s,l,clock,events,path=self.scheduler(count=15,budget=1,lease=120)
        try:
            self.assertTrue(s.request(dict(op="demand",viewer="v",classroom="class",session="s",generation=1)))
            self.tick(s,clock,30)
            self.assertEqual(len(s.viewers),0)
            s.stop_all("c6-quota-stop")
        finally:
            s.close();l.db.close();os.unlink(path)
if __name__=="__main__":unittest.main()






