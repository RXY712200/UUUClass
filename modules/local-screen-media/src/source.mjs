import {EventEmitter} from 'node:events';
import {fileURLToPath} from 'node:url';
import {config,encoderArgs,inputArgs,FILTER,BASE} from './settings.mjs';
import {AccessUnits} from './protocol.mjs';
import {child,stop,write,deadline,boundedRun,lines,cleanup,ffmpeg,surface} from './process.mjs';

export async function enumerate(kind) {
  const result=await boundedRun(fileURLToPath(surface),[kind==='window'?'--sources':'--displays'],2000);
  if(result.code || result.error) throw Error('Native source enumeration failed');
  return result.output.toString().trim().split('\n').filter(Boolean).map(l=>JSON.parse(l));
}
export async function inspectSelection(c) {
  if(c.source==='synthetic')return {source:'synthetic',identity:'synthetic'};
  if(c.source==='window') {
    const r=await boundedRun(fileURLToPath(surface),['--window-info',String(c.hwnd)],2000);
    if(r.code || !r.output.length)throw Error('Selected window disappeared, is minimized or cannot be identified');
    return {source:'window',...JSON.parse(r.output)};
  }
  const match=(await enumerate('display')).find(d=>d.adapter===c.adapter && d.output===c.display && d.attached);
  if(!match)throw Error('Selected DXGI adapter/output unavailable');
  return {source:'display',...match};
}

export class ScreenSource extends EventEmitter {
  constructor(c,backend) {
    super();this.c=config(c);this.backend=backend;this.sequence=0n;this.lastTimestamp=-1n;
    this.stats={frames:0,bytes:0,idrs:0,maxIDRBytes:0,restarts:0,flushedFinalAUs:0,discardedTailBytes:0,forcedStops:0};
    this.generation=0;this.planned=new Set();
  }
  fail(e) { if(this.failure)return;this.failure=e;this.emit('fault',e);if(!this.closing)void this.stop({abort:true}).catch(x=>this.emit('cleanupFault',x)); }
  requestKeyframe(){if(!this.closing)this.requested=true;}
  start(){
    if(this.hasStarted)return Promise.reject(Error('Source already used; create a new instance'));
    this.hasStarted=true;this.startedAt=process.hrtime.bigint();
    this.startTask=this.begin();return this.startTask;
  }
  async begin(){
    this.selection=await inspectSelection(this.c);
    if(this.c.identity && this.selection.identity!==this.c.identity)throw Error('Selected source identity changed before start');
    if(this.closing)return;
    if(this.c.source==='window')await this.watchWindow();
    if(this.closing)return;
    await this.launch();
    if(this.closing)return;
    this.control=setInterval(()=>{
      if(this.lastWatch && performance.now()-this.lastWatch>1200)this.fail(Error('Source watcher heartbeat expired'));
      if(this.requested && !this.restartTask && performance.now()-(this.lastRestart??-1000)>=1000){
        this.requested=false;this.lastRestart=performance.now();
        void this.restart().catch(e=>this.fail(e));
      }
    },100);
    if(this.c.source==='display') {
      this.displayWatch=setInterval(()=>{
        if(this.checking || this.closing)return;
        this.checking=this.validate().catch(e=>this.fail(e)).finally(()=>this.checking=undefined);
      },500);
    }
  }
  async watchWindow(){
    const p=this.watcher=child(fileURLToPath(surface),['--watch',String(this.c.hwnd),this.selection.identity]);
    this.emit('watcherStart',{pid:p.pid});
    let resolve,reject;const ready=new Promise((r,j)=>{resolve=r;reject=j;});let previous;
    lines(p.stdout,line=>{
      try {
        const s=JSON.parse(line);this.lastWatch=performance.now();
        if(!s.valid || s.minimized || s.identity!==this.selection.identity || s.width<2 || s.height<2)throw Error(s.minimized?'Selected window minimized':'Selected window disappeared or identity changed');
        if(previous && (s.width!==previous.width || s.height!==previous.height))this.requestKeyframe();
        if(!previous || s.width!==previous.width || s.height!==previous.height)this.emit('sourceState',s);
        previous=s;resolve(s);
      } catch(e){reject(e);this.fail(e);}
    });
    p.done.then(r=>{const e=Error(`Source watcher exited ${r.code}`);reject(e);if(!this.closing)this.fail(e);});
    const result=await deadline(ready,2500);
    if(!result)throw Error('Source watcher readiness deadline');
  }
  async validate(){
    const now=await inspectSelection(this.c);
    if(now.identity!==this.selection.identity)throw Error('Selected source identity changed');
    if(this.c.source==='display' && (now.device!==this.selection.device || now.width!==this.selection.width || now.height!==this.selection.height))throw Error('Selected DXGI output mapping or mode changed; reselect explicitly');
    return now;
  }
  async launch(){
    await this.validate();
    if(this.closing || this.failure)return;
    const generation=++this.generation;
    const args=[...BASE.filter(a=>a!=='-nostdin'),...inputArgs(this.c),'-vf',FILTER+(this.c.source==='synthetic'?',realtime':''),...encoderArgs(this.backend,this.c)];
    const p=this.process=child(ffmpeg,args);this.running=true;
    this.emit('encoderStart',{pid:p.pid,backend:this.backend,generation,selection:this.selection,args});
    let n=0,ending=false;
    const parser=p.parser=new AccessUnits((payload,flags)=>{
      if(this.process!==p || generation!==this.generation || this.failure)return;
      if(n++===0 && flags!==7)throw Error('Encoder did not start with SPS/PPS/IDR');
      const now=(process.hrtime.bigint()-this.startedAt)/1000n;
      const timestampUs=now>this.lastTimestamp?now:this.lastTimestamp+1n;this.lastTimestamp=timestampUs;
      this.stats.frames++;this.stats.bytes+=payload.length;
      if(ending)this.stats.flushedFinalAUs++;
      if(flags===7){this.stats.idrs++;this.stats.maxIDRBytes=Math.max(this.stats.maxIDRBytes,payload.length);}
      this.emit('accessUnit',{type:3,flags,sequence:++this.sequence,timestampUs,payload,generation});
    });
    p.stdout.on('data',b=>{try{parser.push(b);}catch(e){this.fail(e);}});
    p.parsed=p.done.then(({code})=>{
      if(code===0){try{ending=true;parser.end();}catch(e){this.failure??=e;this.emit('fault',e);}}
      else {this.stats.discardedTailBytes+=parser.pending.length;parser.pending=Buffer.alloc(0);}
      this.emit('encoderExit',{pid:p.pid,code,generation,stderr:p.stderrTail});
      if(!this.planned.has(p) && !this.closing)this.fail(Error(`Capture/encoder exited ${code}: ${p.stderrTail}`));
    });
  }
  async shutdown(p,abort=false){
    if(!p)return;this.planned.add(p);
    if(p.exitCodeObserved===undefined){
      if(!abort){
        try{await write(p.stdin,Buffer.from('q\n'),500);}catch(e){await stop(p);await p.parsed;throw e;}
        const exited=await deadline(p.done,2500);
        if(!exited){this.stats.forcedStops++;await stop(p);await p.parsed;throw Error('Encoder graceful stop deadline; tail discarded');}
        if(exited.code!==0)throw Error(`Encoder graceful exit ${exited.code}`);
      }else{this.stats.forcedStops++;await stop(p);}
    }
    await p.parsed;
  }
  restart(){
    if(this.closing || this.failure)return Promise.resolve();
    if(this.restartTask)return this.restartTask;
    this.restartTask=(async()=>{
      if(this.stats.restarts>=12)throw Error('Encoder restart budget exhausted');
      await this.shutdown(this.process);
      if(!this.closing){await this.launch();if(!this.closing)this.stats.restarts++;}
    })().finally(()=>this.restartTask=undefined);
    return this.restartTask;
  }
  stop({abort=false}={}){
    if(this.closeTask)return this.closeTask;
    this.closing=true;this.running=false;clearInterval(this.control);clearInterval(this.displayWatch);
    this.closeTask=(async()=>{
      await Promise.allSettled([this.startTask,this.restartTask,this.checking]);
      await cleanup([()=>this.shutdown(this.process,abort || !!this.failure),()=>stop(this.watcher)]);
    })();return this.closeTask;
  }
}
