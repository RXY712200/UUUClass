import json,sys,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3];sys.path.insert(0,str(ROOT/"modules/server-media/src"))
from s5_runtime import UsageLedger,MemorySample,MiB
from s5_scheduler import Scheduler
from s5_controller import authority_request
class Apps:
    def __init__(self):
        self.apps={f"app-{i:02d}":{"app_id":f"app-{i:02d}","room_id":f"room-{i:02d}","publisher_uid":f"pub-{i:02d}","subscriber_uid":"","token_ref":f"secret://publisher/{i:02d}","status":"provisioned","capacity":8,"budget_minutes":20} for i in range(1,16)}
class Control:
    def request(self,op,wid,gen,cfg,lease,delay):return {"ok":True,"status":"READY","pid":1,"exit":0}
class Config:
    def __init__(self):self.apps=Apps().apps;self.memory={}
    def eligible(self):return [a for a in self.apps.values() if a["status"]=="provisioned"]
ledger=UsageLedger(sys.argv[1]);clock=[0];scope={"classroom":"class","broadcast":"broadcast","broadcastGeneration":1}
scheduler=Scheduler(Config(),ledger,Control(),lambda e:None,lease_seconds=2700,clock=lambda:clock[0],wall=lambda:1700000000+clock[0],live=True,formal=True,scope=scope)
app=scheduler.config.apps["app-01"];wall=1700000000.0
ledger.reserve("app-01","seed-charge",120,20,"viewer","owner-allocation",wall)
scheduler.workers["worker-1"]={"id":"worker-1","generation":1,"app":app,"state":"ready","draining":False,"reservation":None}
scheduler.viewers["v"]={"viewer":"v","state":"assigned","worker":"worker-1","classroom":"class","session":"session","generation":1,"reservation":"seed-charge","app":"app-01"}
recv={"worker-1":{"id":"worker-1","generation":1,"app":app,"state":"ready","draining":False,"reservation":None}}
binding=dict(classroomId="class",broadcastId="broadcast",broadcastGeneration=1,sessionId="session",participantId="v",subscriptionGeneration=1,workerGeneration=1)
print(json.dumps(dict(event="fixtureReady",fixtureOnly=True,now=int((wall+clock[0])*1000),binding=binding,worker="worker-1",appId="app-01",workers=1)),flush=True)
receipts={}
for line in sys.stdin:
    q=json.loads(line)
    if q.get("op")=="inspect":
        result=dict(charges=ledger.db.execute("SELECT COUNT(*) FROM s5_ops").fetchone()[0],grants=[list(x) for x in ledger.db.execute("SELECT id,state,charge FROM s5_grants")],remaining=ledger.remaining("app-01",20))
    elif q.get("op")=="advance":
        clock[0]+=max(0,int(q.get("ms",1000)))/1000.0;scheduler.tick(MemorySample(1000*MiB,900*MiB,clock[0]));result=dict(now=int((wall+clock[0])*1000),assignment=scheduler.viewers["v"]["reservation"])
    else:
        result=authority_request(scheduler,q,receipts)
        if not result and q.get("op")=="grantReserve":
            w=scheduler.workers.get(q.get("workerId"));v=scheduler.viewers.get(q.get("binding",{}).get("participantId"))
            row=ledger.db.execute("SELECT amount,state,start,deadline FROM s5_ops WHERE op=?",(v["reservation"],)).fetchone() if v else None
            print(json.dumps(dict(event="grantRefused",q=q,worker=bool(w),workerState=w["state"] if w else None,viewer=bool(v),viewerState=v["state"] if v else None,charge=row,now=int((wall+clock[0])*1000))),flush=True)
    print(json.dumps(dict(event="authorityReceipt",request=q["request"],ok=bool(result),result=result if isinstance(result,dict) else None)),flush=True)
