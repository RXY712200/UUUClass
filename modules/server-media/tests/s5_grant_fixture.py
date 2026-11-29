"""OFFLINE ONLY: real scheduler/SQLite/dispatch; synthetic native control, no sockets/RTC."""
import json,sys,time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from test_s5_closure import Config,Control
from s5_runtime import UsageLedger,MemorySample,MiB
from s5_scheduler import Scheduler
from s5_controller import authority_request

ledger=UsageLedger(sys.argv[1]);clock=[0]
scope=dict(classroom='class',broadcast='broadcast',broadcastGeneration=1)
scheduler=Scheduler(Config(),ledger,Control(),lambda e:None,lease_seconds=120,clock=lambda:clock[0],wall=lambda:1000+clock[0],scope=scope)
scheduler.request(dict(op='demand',viewer='v',classroom='class',session='session',generation=1))
for _ in range(16):scheduler.tick(MemorySample(1000*MiB,900*MiB,clock[0]));clock[0]+=1;time.sleep(.003)
v=scheduler.viewers['v'];w=scheduler.workers[v['worker']]
binding=dict(classroomId='class',broadcastId='broadcast',broadcastGeneration=1,sessionId='session',participantId='v',subscriptionGeneration=v['generation'],workerGeneration=w['generation'])
print(json.dumps(dict(event='fixtureReady',fixtureOnly=True,now=(1000+clock[0])*1000,binding=binding,worker=w['id'])),flush=True)
receipts={}
try:
    for line in sys.stdin:
        q=json.loads(line)
        if q.get('op')=='inspect':
            result=dict(charges=ledger.db.execute('SELECT COUNT(*) FROM s5_ops').fetchone()[0],remaining=ledger.remaining('a',20),grants=[list(x) for x in ledger.db.execute('SELECT id,state FROM s5_grants')])
        else:result=authority_request(scheduler,q,receipts)
        print(json.dumps(dict(event='authorityReceipt',request=q['request'],ok=bool(result),result=result if isinstance(result,dict) else None)),flush=True)
finally:
    scheduler.close();ledger.recover();ledger.db.close()
