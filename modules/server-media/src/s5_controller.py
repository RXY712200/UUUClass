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

def main():
    ap=argparse.ArgumentParser()
    for name in ('config','ledger','supervisor','worker-binary','cert','key','ca','trace'):
        ap.add_argument('--'+name,required=True)
    ap.add_argument('--authority-fd',type=int,required=True)
    ap.add_argument('--seconds',type=int,default=60)
    ap.add_argument('--period',default='owner-allocation')
    ap.add_argument('--allow-live',action='store_true')
    ap.add_argument('--credential-map')
    ap.add_argument('--s6-break-before-make',action='store_true')
    args=ap.parse_args()
    cfg=ConfigStore(args.config).load()
    if platform.system()!='Linux' or not Path('/proc/meminfo').exists():
        print('BLOCKED: native S5 needs Linux /proc, SO_PEERCRED, posix_spawn and OpenSSL',file=sys.stderr);return 3
    authority=socket.socket(fileno=args.authority_fd)
    import struct
    _,uid,_=struct.unpack('3i',authority.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))
    if uid!=os.getuid() or authority.type!=socket.SOCK_SEQPACKET: raise ValueError('private host capability required')
    resolver=None
    if args.allow_live:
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
             '--cert',args.cert,'--key',args.key,'--ca',args.ca,'--seconds',str(args.seconds),'--port','0']
    if args.allow_live: command+=['--allow-live']
    native=subprocess.Popen(command,pass_fds=(child.fileno(),),stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    child.close()
    control=WorkerControl(parent,run)
    scheduler=Scheduler(cfg,ledger,control,emit,args.seconds,args.period,live=args.allow_live,resolver=resolver,break_before_make=args.s6_break_before_make)
    output=queue.Queue(maxsize=512)
    def reader():
        for line in native.stdout:
            try: output.put(line.rstrip(),timeout=2)
            except queue.Full: native.terminate();return
    reader_thread=threading.Thread(target=reader,daemon=True);reader_thread.start()
    next_sample=time.monotonic();limit=time.monotonic()+args.seconds+45
    request_ids={} # Bounded immutable host intent receipts for this run only.
    try:
        while time.monotonic()<limit:
            while not output.empty(): emit(dict(event='native',line=output.get_nowait(),at=time.monotonic()))
            if native.poll() is not None: break
            if select.select([authority],[],[],.05)[0]:
                raw=authority.recv(4097,socket.MSG_TRUNC)
                if not raw: scheduler.stopping=True
                else:
                    try:
                        if len(raw)>4096: raise ValueError('oversize authority request')
                        q=json.loads(raw)
                        if type(q) is not dict: raise ValueError('object request required')
                        rid=q.get('request')
                        if type(rid) is not str or not 1<=len(rid)<=128: raise ValueError('request ID required')
                        canonical=json.dumps(q,sort_keys=True)
                        old=request_ids.get(rid)
                        if old: ok=old[1] if old[0]==canonical else False
                        elif len(request_ids)>=4096: ok=False
                        else:
                            ok=scheduler.request(q);request_ids[rid]=(canonical,ok)
                        emit(dict(event='authorityReceipt',request=rid,ok=ok,at=time.monotonic()))
                    except (ValueError,TypeError,KeyError): emit(dict(event='authorityRefused',at=time.monotonic()))
            now=time.monotonic()
            if now>=next_sample:
                try: sample=read_proc_memory()
                except (ValueError,OSError,KeyError):
                    sample=MemorySample(scheduler.policy.total_bytes if scheduler.policy else 1,0,now-100)
                scheduler.tick(sample,now=time.monotonic());next_sample=now+1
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
