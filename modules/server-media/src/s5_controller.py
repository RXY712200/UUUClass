#!/usr/bin/env python3
"""S5 operational host entrypoint. Inherited local authority; no scripted demand."""
import argparse, json, os, platform, queue, select, socket, subprocess, sys, threading, time, uuid
from pathlib import Path
from s5_runtime import ConfigStore, UsageLedger, WorkerControl, MemorySample, CredentialResolver, protected
from s5_scheduler import Scheduler

def read_proc_memory():
    values={}
    for line in Path('/proc/meminfo').read_text().splitlines():
        parts=line.split()
        if parts and parts[0] in ('MemTotal:','MemAvailable:'):
            if len(parts)!=3 or parts[2]!='kB': raise ValueError('invalid proc sample')
            values[parts[0]]=int(parts[1])*1024
    return MemorySample(values['MemTotal:'],values['MemAvailable:'],time.monotonic())

def authority_request(scheduler,q,request_ids):
    """Same private capability dispatch in production and offline seam fixtures."""
    if type(q) is not dict:raise ValueError('object request required')
    rid=q.get('request')
    if type(rid) is not str or not 1<=len(rid)<=128:raise ValueError('request ID required')
    now=int(time.time()*1000);expiry=q.get('expiresAt')
    if expiry is not None and (type(expiry) is not int or not now<expiry<=now+60000):return False
    for key,value in list(request_ids.items()):
        if len(value)>2 and value[2] is not None and value[2]<=now:del request_ids[key]
    canonical=json.dumps(q,sort_keys=True,allow_nan=False)
    old=request_ids.get(rid)
    if old:return old[1] if old[0]==canonical else False
    critical=q.get('op') in ('stop','release','grantSettle','grantUncertain','grantAccessRevoked','resourceVerified','occupancyUnknown','quotaStop','cancelSession')
    # These operations have durable/exact-scope idempotency of their own and
    # cannot issue authorization or reserve money. Receipt fullness must not
    # block safety cleanup, and no active receipt is evicted to make room.
    if critical and len(request_ids)>=4096:return scheduler.request(q)
    if not critical and len(request_ids)>=3968:return False
    result=scheduler.request(q);request_ids[rid]=(canonical,result,expiry);return result

def main():
    ap=argparse.ArgumentParser()
    for name in ('config','ledger','supervisor','worker-binary','cert','key','ca','trace'):
        ap.add_argument('--'+name,required=True)
    ap.add_argument('--authority-fd',type=int,required=True)
    ap.add_argument('--seconds',type=int,default=60)
    ap.add_argument('--period',default='owner-allocation')
    ap.add_argument('--allow-live',action='store_true')
    ap.add_argument('--formal',action='store_true')
    ap.add_argument('--formal-max-seconds',type=int,default=int(os.environ.get('UUUCLASS_FORMAL_MAX_SECONDS','3600')))
    ap.add_argument('--formal-total-budget',type=int,default=int(os.environ.get('UUUCLASS_FORMAL_TOTAL_BUDGET','100000')))
    ap.add_argument('--credential-map')
    ap.add_argument('--s6-break-before-make',action='store_true')
    ap.add_argument('--ingress-port',type=int,default=0)
    ap.add_argument('--classroom');ap.add_argument('--broadcast');ap.add_argument('--broadcast-generation',type=int)
    args=ap.parse_args()
    cfg=ConfigStore(args.config).load()
    scope=None
    if any(x is not None for x in (args.classroom,args.broadcast,args.broadcast_generation)):
        if not all(type(x) is str and 0<len(x)<=128 for x in (args.classroom,args.broadcast)) or type(args.broadcast_generation) is not int or args.broadcast_generation<1:raise ValueError('explicit broadcast scope required')
        scope=dict(classroom=args.classroom,broadcast=args.broadcast,broadcastGeneration=args.broadcast_generation)
    if args.formal:
        provisioned=[a for a in cfg.apps.values() if a['status']=='provisioned']
        if len(provisioned)!=15:raise ValueError('formal pool requires 15 provisioned slots')
        if not args.allow_live:raise ValueError('formal mode requires explicit live gate')
        if not 10<=args.seconds<=args.formal_max_seconds:raise ValueError('formal session duration out of policy')
        if sum(a['budget_minutes'] for a in provisioned)>args.formal_total_budget:raise ValueError('formal total allowance above policy')
    elif not 10<=args.seconds<=3600 or args.allow_live and (args.seconds>60 or any(a['status']=='provisioned' and a['budget_minutes']>8 for a in cfg.apps.values())):raise ValueError('experiment lifecycle cap')
    if args.ingress_port and not 1024<=args.ingress_port<=65535:raise ValueError('ingress port out of range')
    if args.formal:
        os.environ['UUUCLASS_FORMAL']='1'
        os.environ['UUUCLASS_FORMAL_MAX_SECONDS']=str(args.formal_max_seconds)
        os.environ['UUUCLASS_FORMAL_TOTAL_BUDGET']=str(args.formal_total_budget)
    if platform.system()!='Linux' or not Path('/proc/meminfo').exists():
        print('BLOCKED: native S5 needs Linux /proc, SO_PEERCRED, posix_spawn and OpenSSL',file=sys.stderr);return 3
    authority=socket.socket(fileno=args.authority_fd)
    import struct
    _,uid,_=struct.unpack('3i',authority.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))
    if uid!=os.getuid() or authority.type!=socket.SOCK_SEQPACKET: raise ValueError('private host capability required')
    resolver=None
    if args.allow_live:
        if not scope:raise ValueError('current broadcast scope required for live')
        if os.environ.get('UUUCLASS_S4_LIVE')!='1' or not args.credential_map: raise ValueError('live gate refused')
        resolver=CredentialResolver(json.loads(protected(args.credential_map).read_text()))
    elif args.credential_map: raise ValueError('credential map only accepted with explicit live gate')
    os.umask(0o077)
    import fcntl
    owner_lock=open(args.ledger+'.controller.lock','a')
    try: fcntl.flock(owner_lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    except BlockingIOError: raise ValueError('one scheduler already owns this ledger')
    ledger=UsageLedger(args.ledger)
    trace=open(args.trace,'a',encoding='utf8')
    def emit(event):
        line=json.dumps(event,ensure_ascii=False,allow_nan=False)
        trace.write(line+'\n');trace.flush()
        print(line,flush=True)
    parent,child=socket.socketpair(socket.AF_UNIX,socket.SOCK_SEQPACKET)
    run=uuid.uuid4().hex
    command=[args.supervisor,'--s5-control-fd',str(child.fileno()),'--run',run,'--worker-binary',args.worker_binary,
             '--cert',args.cert,'--key',args.key,'--ca',args.ca,'--seconds',str(args.seconds),'--port',str(args.ingress_port)]
    if args.allow_live: command+=['--allow-live']
    if args.formal: command+=['--formal']
    control=WorkerControl(parent,run)
    scheduler=Scheduler(cfg,ledger,control,emit,args.seconds,args.period,live=args.allow_live,resolver=resolver,break_before_make=True,scope=scope,formal=args.formal,formal_max_budget=args.formal_total_budget)
    native=subprocess.Popen(command,pass_fds=(child.fileno(),),stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    child.close()
    output=queue.Queue(maxsize=512)
    def reader():
        for line in native.stdout:
            try: output.put(line.rstrip(),timeout=2)
            except queue.Full: native.terminate();return
    reader_thread=threading.Thread(target=reader,daemon=True);reader_thread.start()
    next_sample=time.monotonic();limit=time.monotonic()+args.seconds+45
    request_ids={} # Bounded immutable host intent receipts for this run only.
    stop_started=None
    try:
        while time.monotonic()<limit:
            while not output.empty(): emit(dict(event='native',line=output.get_nowait(),at=time.monotonic()))
            if native.poll() is not None: break
            if select.select([authority],[],[],.05)[0]:
                raw=authority.recv(4097,socket.MSG_TRUNC)
                if not raw: scheduler.stop_all('host-eof')
                else:
                    try:
                        if len(raw)>4096: raise ValueError('oversize authority request')
                        q=json.loads(raw)
                        ok=authority_request(scheduler,q,request_ids);rid=q['request']
                        emit(dict(event='authorityReceipt',request=rid,ok=bool(ok),result=ok if isinstance(ok,dict) else None,definitiveRefusal=q.get('op')=='grantReserve' and ok is False and getattr(scheduler,'last_grant_refusal','')!='new_bind',at=time.monotonic()))
                    except (ValueError,TypeError,KeyError): emit(dict(event='authorityRefused',at=time.monotonic()))
            now=time.monotonic()
            if now>=next_sample:
                try: sample=read_proc_memory()
                except (ValueError,OSError,KeyError):
                    sample=MemorySample(scheduler.policy.total_bytes if scheduler.policy else 1,0,now-100)
                scheduler.tick(sample,now=time.monotonic());next_sample=now+1
            if scheduler.stopping:
                if stop_started is None:stop_started=now
                # Serial stuck drains must not consume 15 cleanup windows. Native
                # and worker parent-death guards are inherited, not new ownership.
                if now-stop_started>=10 and scheduler.workers:
                    scheduler.failed=True
                    emit(dict(event='cleanupUnconfirmed',reason='global-stop-deadline',at=now))
                    raise TimeoutError('bounded global worker teardown')
        # Native ingress ends only on authenticated wire STOP; no competing control STOP.
        if native.poll() is None: raise TimeoutError('native lifecycle deadline')
        reader_thread.join(timeout=2)
        while not output.empty(): emit(dict(event='native',line=output.get_nowait(),at=time.monotonic()))
        scheduler._finish()
        ok=native.returncode==0 and not scheduler.failed and not scheduler.workers and scheduler.stopping
        emit(dict(event='controllerFinal',ok=ok,nativeExit=native.returncode,workers=len(scheduler.workers),at=time.monotonic()))
        return 0 if ok else 8
    finally:
        if native.poll() is None:
            native.terminate()
            try: native.wait(timeout=5)
            except subprocess.TimeoutExpired: native.kill();native.wait(timeout=5)
        parent.close();authority.close()
        scheduler.close()
        ledger.recover();ledger.db.close();trace.close()
        reader_thread.join(timeout=2)

if __name__=='__main__': raise SystemExit(main())
