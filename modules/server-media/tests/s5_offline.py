"""Real Linux controller/worker/US31 regression, explicitly no SDK and no room."""
import hashlib, json, os, queue, signal, socket, subprocess, sys, threading, time, uuid
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];os.chdir(ROOT)
sys.path.insert(0,str(ROOT/'src'))
from s5_runtime import ConfigStore, WorkerControl
from test_s5_runtime import app
OUT=ROOT/'evidence/s5-61';OUT.mkdir(exist_ok=True)
LOCAL=ROOT/'.local/s5';PKI=LOCAL/'pki'
SUP=str(LOCAL/'build/supervisor');WORKER=str(LOCAL/'build/worker')
seen_pids=set()

def sender(port,seconds,log):
    return subprocess.Popen(['node','src/s3_sender.mjs','--fixture',str(LOCAL/'fixture.h264'),'--host','127.0.0.1','--servername','s5.test','--port',str(port),'--cert',str(PKI/'client.pem'),'--key',str(PKI/'client.key'),'--ca',str(PKI/'ca.pem'),'--seconds','60','--media-seconds',str(seconds)],stdout=log,stderr=subprocess.STDOUT)

def stop(p):
    if p.poll() is None:
        p.terminate()
        try:p.wait(timeout=5)
        except subprocess.TimeoutExpired:p.kill();p.wait(timeout=5)

class Stream:
    def __init__(self,proc,path,encoded=False):
        self.lines=[];self.q=queue.Queue();self.encoded=encoded
        def read():
            with open(path,'w') as f:
                for line in proc.stdout:
                    f.write(line);f.flush()
                    print(line.rstrip(),flush=True)
                    try:x=json.loads(line) if encoded else line.strip()
                    except ValueError:continue
                    self.lines.append(x);self.q.put(x)
        self.t=threading.Thread(target=read,daemon=True);self.t.start()
    def wait(self,predicate,seconds=20):
        end=time.monotonic()+seconds
        while time.monotonic()<end:
            try:x=self.q.get(timeout=.2)
            except queue.Empty:continue
            if predicate(x):return x
        raise AssertionError('event deadline; tail='+str(self.lines[-8:]))

def normal():
    cfg=LOCAL/'apps.json';ConfigStore.install(cfg,{'apps':[app('a',1),app('b',1)]})
    host,child=socket.socketpair(socket.AF_UNIX,socket.SOCK_SEQPACKET)
    command=[sys.executable,'src/s5_controller.py','--config',str(cfg),'--ledger',str(LOCAL/'usage.sqlite'),'--supervisor',SUP,'--worker-binary',WORKER,'--authority-fd',str(child.fileno()),'--cert',str(PKI/'server.pem'),'--key',str(PKI/'server.key'),'--ca',str(PKI/'ca.pem'),'--trace',str(OUT/'memory-events.jsonl'),'--seconds','48']
    proc=subprocess.Popen(command,pass_fds=(child.fileno(),),stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True);child.close()
    stream=Stream(proc,OUT/'controller.log',True);send=None
    def request(op,**kw):host.send(json.dumps(dict(request=uuid.uuid4().hex,op=op,**kw)).encode())
    def demand(v):request('demand',viewer=v,classroom='synthetic-class',session='synthetic-session',generation=1)
    def release(a):request('release',viewer=a['viewer'],worker=a['worker'],classroom='synthetic-class',session='synthetic-session',generation=1)
    try:
        r=stream.wait(lambda e:e.get('event')=='native' and e.get('line','').startswith('LISTENER_READY'))
        assert not any(e.get('event')=='workerOperation' for e in stream.lines)
        log=open(OUT/'sender.log','w');send=sender(int(r['line'].split()[1]),42,log)
        demand('v1');a1=stream.wait(lambda e:e.get('event')=='mediaAssignment' and e['viewer']=='v1')
        demand('v2');a2=stream.wait(lambda e:e.get('event')=='mediaAssignment' and e['viewer']=='v2')
        assert a1['worker']!=a2['worker']
        release(a1);request('drain',worker=a1['worker'])
        r=stream.wait(lambda e:e.get('event')=='workerReceipt' and e.get('op')=='DRAIN' and e['worker']==a1['worker'])
        assert r['ok'] and r['status']=='STOPPED' and r['exit']==0 and r['frames']>0;seen_pids.add(r['pid'])
        demand('v3');a3=stream.wait(lambda e:e.get('event')=='mediaAssignment' and e['viewer']=='v3')
        assert a3['worker']==a1['worker'] and a3['workerGeneration']>a1['workerGeneration']
        release(a2);release(a3);request('stop')
        final=stream.wait(lambda e:e.get('event')=='controllerFinal',30)
        assert final['ok'];assert proc.wait(timeout=5)==0;assert send.wait(timeout=5)==0;log.close()
        for e in stream.lines:
            if e.get('event')=='workerReceipt' and e.get('pid',-1)>0:seen_pids.add(e['pid'])
        samples=[e for e in stream.lines if e.get('event')=='memory'];assert len(samples)>=30
        assert all(e['total']>0 and e['available']>0 for e in samples)
        assert any(e.get('event')=='native' and 'wire_stop=1 protocol_failed=0 control_failed=0' in e.get('line','') for e in stream.lines)
        return dict(ok=True,scenario='actual-controller-demand-multiple-retire-reuse',memorySamples=len(samples),assignments=3)
    finally:
        if send:stop(send)
        stop(proc);host.close();stream.t.join(timeout=2)

def native_fault(kind):
    a,b=socket.socketpair(socket.AF_UNIX,socket.SOCK_SEQPACKET);run=uuid.uuid4().hex
    proc=subprocess.Popen([SUP,'--s5-control-fd',str(b.fileno()),'--run',run,'--worker-binary',WORKER,'--cert',str(PKI/'server.pem'),'--key',str(PKI/'server.key'),'--ca',str(PKI/'ca.pem'),'--seconds','15','--port','0'],pass_fds=(b.fileno(),),stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True);b.close()
    stream=Stream(proc,OUT/(kind+'.log'));send=None
    try:
        ready=stream.wait(lambda x:x.startswith('LISTENER_READY'),10);log=open(OUT/(kind+'-sender.log'),'w');send=sender(int(ready.split()[1]),8,log)
        ctl=WorkerControl(a,run);r=ctl.request('ADD','slot',1,seconds=15);assert r['ok'];pid=r['pid'];seen_pids.add(pid)
        time.sleep(1);r=ctl.request('STATUS','slot',1);assert r['frames']>0
        if kind=='stall':os.kill(pid,signal.SIGSTOP)
        if kind=='crash':os.kill(pid,signal.SIGKILL)
        if kind in ('stall','crash'):
            start=time.monotonic();r=ctl.request('DRAIN','slot',1);assert not r['ok'] and r['status']=='FAILED' and r['exit']>0;assert time.monotonic()-start<15
        if kind=='replay':
            # Last exact request is replayable; changed intent with same sequence cannot mutate.
            payload=f'{run} {ctl.seq} STATUS slot 1 - 0 0'.encode();a.send(payload);ack=a.recv(4096).decode();assert ' OK ' in ack
            a.send(f'{run} {ctl.seq} DRAIN slot 1 - 0 0'.encode());assert ' REPLAY ' in a.recv(4096).decode()
            r=ctl.request('STATUS','slot',1);assert r['ok']
            r=ctl.request('DRAIN','slot',1);assert r['ok'] and r['exit']==0 and r['frames']>0
            # Reuse generation; stale DRAIN must not affect the new instance.
            r=ctl.request('ADD','slot',2,seconds=15);assert r['ok'];seen_pids.add(r['pid'])
            assert ctl.request('DRAIN','slot',1)['status']=='STALE'
            time.sleep(.5);assert ctl.request('DRAIN','slot',2)['ok']
        if kind=='malformed':a.send(b'x'*4097)
        assert send.wait(timeout=15)==0
        code=proc.wait(timeout=18);log.close();assert code==(0 if kind=='replay' else 16),(kind,code)
        return dict(ok=True,scenario=kind,supervisorExit=code)
    finally:
        if send:stop(send)
        stop(proc);a.close();stream.t.join(timeout=2)

def lease_partial_frame():
    import ssl,struct,re
    a,b=socket.socketpair(socket.AF_UNIX,socket.SOCK_SEQPACKET);run=uuid.uuid4().hex
    proc=subprocess.Popen([SUP,'--s5-control-fd',str(b.fileno()),'--run',run,'--worker-binary',WORKER,'--cert',str(PKI/'server.pem'),'--key',str(PKI/'server.key'),'--ca',str(PKI/'ca.pem'),'--seconds','10','--port','0'],pass_fds=(b.fileno(),),stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True);b.close()
    stream=Stream(proc,OUT/'lease-partial.log');tls=None;start=time.monotonic()
    def frame(kind,payload,seq=0,flags=0):
        h=bytearray(64);h[:4]=b'US31';h[4]=kind;h[5]=flags
        struct.pack_into('<QqI',h,8,seq,seq*66666,len(payload));h[28:60]=hashlib.sha256(payload).digest()
        return bytes(h)+payload
    try:
        ready=stream.wait(lambda x:x.startswith('LISTENER_READY'),10)
        ctx=ssl.create_default_context(cafile=str(PKI/'ca.pem'));ctx.minimum_version=ssl.TLSVersion.TLSv1_3
        ctx.load_cert_chain(str(PKI/'client.pem'),str(PKI/'client.key'))
        tls=ctx.wrap_socket(socket.create_connection(('127.0.0.1',int(ready.split()[1]))),server_hostname='s5.test')
        tls.sendall(frame(1,struct.pack('<IIII',1920,1080,15,1)))
        response=b''
        while len(response)<64:response+=tls.recv(64-len(response))
        assert response[4]==2
        ctl=WorkerControl(a,run)
        for wid in ('one','two'):
            r=ctl.request('ADD',wid,1,seconds=10);assert r['ok'];seen_pids.add(r['pid'])
        fixture=(LOCAL/'fixture.h264').read_bytes();starts=[]
        for m in re.finditer(b'\x00\x00(?:\x00)?\x01',fixture):
            if fixture[m.end()]&31==9:starts.append(m.start())
        au=fixture[starts[0]:starts[1]];tls.sendall(frame(3,au,1,7))
        time.sleep(.3)
        for wid in ('one','two'):
            r=ctl.request('STATUS',wid,1);assert r['frames']>=1;os.kill(r['pid'],signal.SIGSTOP)
        # Dribble a partial next frame frequently enough to defeat a per-read timeout.
        packet=frame(3,b'x'*512,2);tls.sendall(packet[:64])
        while time.monotonic()-start<19 and proc.poll() is None:
            try:tls.sendall(b'x');time.sleep(.2)
            except (OSError,ssl.SSLError):break
        assert proc.wait(timeout=12)==16
        elapsed=time.monotonic()-start;assert elapsed<22,elapsed
        return dict(ok=True,scenario='partial-frame-lease-and-concurrent-stalled-cleanup',elapsed=elapsed,supervisorExit=16)
    finally:
        if tls:tls.close()
        stop(proc);a.close();stream.t.join(timeout=2)

if __name__=='__main__':
    results=[normal()]+[native_fault(k) for k in ('replay','stall','crash','malformed')]+[lease_partial_frame()]
    for pid in seen_pids:
        assert not Path('/proc',str(pid)).exists(),f'owned child survives: {pid}'
    source={str(p.relative_to(ROOT)):hashlib.sha256(p.read_bytes()).hexdigest() for folder in ('src','tests','scripts') for p in (ROOT/folder).rglob('*') if p.is_file() and '__pycache__' not in str(p)}
    summary=dict(ok=True,head=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),results=results,ownedPidsGone=sorted(seen_pids),sdkLoaded=False,rtcJoined=False,sourceSha256=source)
    (OUT/'summary.json').write_text(json.dumps(summary,indent=2));print('S5_SUMMARY '+json.dumps(summary),flush=True)
