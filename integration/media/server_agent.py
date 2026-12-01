#!/usr/bin/env python3
"""Linux-only S6 host shim. Private stdio -> inherited S5 authority capability.
No provider credentials, new socket listener, scheduler or classroom database.
"""
import argparse,json,os,select,socket,subprocess,sys,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'modules/server-media/src'))
from s5_runtime import protected

def env_value(path,key):
    try:
        for line in Path(path).read_text().splitlines():
            if line.startswith(key+'='):return line.split('=',1)[1].strip()
    except OSError:pass
    return ''

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--config',required=True)
    for field in ('classroom','broadcast','broadcast-generation'):ap.add_argument('--'+field,required=True)
    a=ap.parse_args()
    cfg=json.loads(protected(a.config).read_text())
    mode=cfg.get('mode')
    if mode not in ('no-room','formal'):raise ValueError('Unsupported media mode')
    formal=mode=='formal'
    os.umask(0o077)
    parent,child=socket.socketpair(socket.AF_UNIX,socket.SOCK_SEQPACKET)
    command=[sys.executable,str(ROOT/'modules/server-media/src/s5_controller.py'),'--authority-fd',str(child.fileno()),'--s6-break-before-make','--period',time.strftime('%Y-%m',time.gmtime(time.time()+8*3600))]
    if formal:
        if cfg.get('allowLive') is not True:raise ValueError('Formal live gate not authorized')
        if not cfg.get('credentialMap'):raise ValueError('Formal credential map required')
        # The native supervisor refuses a live worker unless the exact provisioned
        # AppIds are listed in its environment. Derive them from the freshly written
        # protected credential map instead of trusting a stale launch-script export.
        try:credentials=json.loads(protected(str(cfg['credentialMap'])).read_text())
        except (OSError,ValueError):raise ValueError('Formal credential map unreadable')
        allowed=sorted({env_value(path,'APP_ID') for path in credentials.values() if env_value(path,'APP_ID')})
        if not allowed:raise ValueError('Provisioned AppIds unavailable')
        os.environ['UUUCLASS_S4_ALLOWED_APP_IDS']=','.join(allowed)
        command+=['--allow-live','--formal','--credential-map',str(cfg['credentialMap'])]
        if cfg.get('seconds') is not None:command+=['--seconds',str(cfg['seconds'])]
    ingress_port=cfg.get('ingressPort',0)
    if ingress_port:
        if type(ingress_port) is not int or not 1024<=ingress_port<=65535:raise ValueError('Ingress port out of range')
        command+=['--ingress-port',str(ingress_port)]
    command+=['--classroom',a.classroom,'--broadcast',a.broadcast,'--broadcast-generation',a.broadcast_generation]
    for key in ('config','ledger','supervisor','worker-binary','cert','key','ca','trace','seconds'):
        command+=['--'+key,str(cfg[key])]
    p=subprocess.Popen(command,pass_fds=(child.fileno(),),stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=sys.stderr)
    child.close();buffer=b'';output=b''
    try:
        while p.poll() is None:
            for stream in select.select([sys.stdin.buffer,p.stdout],[],[],.2)[0]:
                data=os.read(stream.fileno(),4096)
                if not data:
                    if stream is sys.stdin.buffer:
                        parent.send(json.dumps({'request':'host-eof','op':'stop'}).encode());return 10
                    continue
                if stream is p.stdout:
                    output+=data
                    if len(output)>65536:raise ValueError('controller output bound')
                    while b'\n' in output:
                        line,output=output.split(b'\n',1);os.write(sys.stdout.fileno(),line+b'\n')
                else:
                    buffer+=data
                    if len(buffer)>16384:raise ValueError('host frame bound')
                    while b'\n' in buffer:
                        line,buffer=buffer.split(b'\n',1)
                        if len(line)>4096:raise ValueError('authority frame bound')
                        q=json.loads(line)
                        if type(q) is not dict:raise ValueError('authority object required')
                        parent.send(line)
        tail=p.stdout.read(65536)
        if tail:os.write(sys.stdout.fileno(),tail)
        return p.returncode
    finally:
        parent.close()
        if p.poll() is None:
            p.terminate()
            try:p.wait(timeout=5)
            except subprocess.TimeoutExpired:p.kill();p.wait(timeout=5)

if __name__=='__main__':raise SystemExit(main())
