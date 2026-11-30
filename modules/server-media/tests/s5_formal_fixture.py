import json,sys,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3];sys.path.insert(0,str(ROOT/"modules/server-media/src"))
from s5_runtime import UsageLedger,MemorySample,MiB
from s5_scheduler import Scheduler
from s5_controller import authority_request
class Apps:
    def __init__(self):
        self.apps={f"app-{i:02d}":{"app_id":f"app-{i:02d}","room_id":f"room-{i:02d}","publisher_uid":f"pub-{i:02d}","subscriber_uid":"","token_ref":f"secret://publisher/{i:02d}","status":"provisioned","capacity":8,"budget_minutes":300} for i in range(1,16)}
class Control:
    def request(self,op,wid,gen,cfg,lease,delay):return {"ok":True,"status":"READY","pid":1,"exit":0}
class Resolver:
    def resolve(self,app):return "/tmp/synthetic-cred"
class Config:
    def __init__(self):self.apps=Apps().apps;self.memory={}
    def eligible(self):return [a for a in self.apps.values() if a["status"]=="provisioned"]
ledger=UsageLedger(sys.argv[1]);clock=[0]
scope={"classroom":"class","broadcast":"broadcast","broadcastGeneration":1}
deferred="--deferred" in sys.argv
def sched_event(e):
    e=dict(e);e.update(scope)
    print(json.dumps(dict(event="schedulerEvent",data=e)),flush=True)
scheduler=Scheduler(Config(),ledger,Control(),sched_event,lease_seconds=300,clock=lambda:clock[0],wall=lambda:time.time(),live=True,formal=True,resolver=Resolver(),scope=scope)
if deferred:
    print(json.dumps(dict(event="fixtureReady",fixtureOnly=True,deferred=True,now=int(time.time()*1000))),flush=True)
else:
    assert scheduler.request(dict(op="demand",viewer="v",classroom="class",session="session",generation=1))
    for _ in range(16):
        scheduler.tick(MemorySample(1000*MiB,900*MiB,clock[0]));clock[0]+=1;time.sleep(.002)
    v=scheduler.viewers["v"];w=scheduler.workers[v["worker"]]
    binding=dict(classroomId="class",broadcastId="broadcast",broadcastGeneration=1,sessionId="session",participantId="v",subscriptionGeneration=v["generation"],workerGeneration=w["generation"])
    print(json.dumps(dict(event="fixtureReady",fixtureOnly=True,now=int(time.time()*1000),binding=binding,worker=w["id"],appId=v["app"],workers=len(scheduler.workers),reservation=v["reservation"])),flush=True)
receipts={}
for line in sys.stdin:
    q=json.loads(line)
    if q.get("op")=="inspect":
        result=dict(charges=ledger.db.execute("SELECT COUNT(*) FROM s5_ops").fetchone()[0],grants=[list(x) for x in ledger.db.execute("SELECT id,state,charge FROM s5_grants")],workers=len(scheduler.workers),viewers=len(scheduler.viewers))
    elif q.get("op")=="advance":
        clock[0]+=max(0,int(q.get("ms",1000)))/1000.0;scheduler.tick(MemorySample(1000*MiB,900*MiB,clock[0]));result=dict(now=int(time.time()*1000))
    elif q.get("op")=="start":
        scheduler.scope={"classroom":q.get("classroom"),"broadcast":q.get("broadcast"),"broadcastGeneration":q.get("generation")};scope.update(scheduler.scope);result={"ok":True}
    elif q.get("op")=="demand":
        result={"ok":bool(scheduler.request(q))}
        if result["ok"]:
            for _ in range(16):
                scheduler.tick(MemorySample(1000*MiB,900*MiB,clock[0]));clock[0]+=1;time.sleep(.002)
    elif q.get("op")=="stop":
        scheduler.stop_all("host-stop")
        # Shutdown is asynchronous: _rpc('DRAIN') schedules a ThreadPoolExecutor
        # future and Scheduler._finish() reaps it on a later tick. A fixed tight
        # loop can finish before the future is done and falsely report success.
        # Wait on a bounded wall-clock budget (2.5s, inside the caller's 5s
        # command deadline), calling the real tick each iteration.
        stop_deadline=time.monotonic()+2.5
        while True:
            scheduler.tick(MemorySample(1000*MiB,900*MiB,clock[0]));clock[0]+=1
            if not scheduler.workers and scheduler.pending is None:break
            if time.monotonic()>=stop_deadline:break
            time.sleep(.01)
        if scheduler.workers or scheduler.pending is not None:
            result=dict(ok=False,stopped=False,workers=len(scheduler.workers),pending=scheduler.pending is not None)
            print(json.dumps(dict(event="stopIncomplete",workers=result["workers"],pending=result["pending"],clock=clock[0],stopping=scheduler.stopping)),flush=True)
        else:
            result=dict(ok=True,stopped=True,workers=0)
    else:
        result=authority_request(scheduler,q,receipts)
        if not result and q.get("op")=="grantReserve":
            vv=scheduler.viewers.get(q.get("binding",{}).get("participantId"));ww=scheduler.workers.get(q.get("workerId"))
            print(json.dumps(dict(event="grantRefused",q=q,worker=bool(ww),viewer=bool(vv),reservation=vv.get("reservation") if vv else None,charge=ledger.db.execute("SELECT amount,state,start,deadline FROM s5_ops WHERE op=?",(vv.get("reservation"),)).fetchone() if vv else None,scope=scheduler.scope,clock=clock[0],deadline=scheduler.deadline,stopping=scheduler.stopping,workerState=ww["state"] if ww else None,viewerState=vv["state"] if vv else None,lastRefusal=getattr(scheduler,"last_grant_refusal",""),grants=list(ledger.db.execute("SELECT id,state,charge FROM s5_grants WHERE charge=?",(vv.get("reservation"),))) if vv else None,newCharge=ledger.db.execute("SELECT amount,state FROM s5_ops WHERE op=?",(q.get("operationId"),)).fetchone())),flush=True)
    print(json.dumps(dict(event="authorityReceipt",request=q["request"],ok=bool(result),result=result if isinstance(result,dict) else None)),flush=True)
