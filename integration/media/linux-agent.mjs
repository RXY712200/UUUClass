import {EventEmitter} from 'node:events';
import {readFileSync,writeFileSync,renameSync,existsSync,appendFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {schedulerAllowance} from './s5-allowance.mjs';
const AGENT=fileURLToPath(new URL('./server_agent.py',import.meta.url));
// Existing trusted transport terminates here. Python alone creates the private fd.
export class LinuxMediaAgent extends EventEmitter {
  constructor(config,{spawnProcess=spawn,now=()=>performance.now()}={}){super();this.config=config;this.spawnProcess=spawnProcess;this.now=now;this.receipts=new Map();this.lastRenewAt=0;}
  // Bounded private lifecycle evidence; never tokens or credentials.
  logEvent(event,data={}){
    try{const file=this.config.agentLog||join(this.config.runtimeDir||"/tmp","media-agent.log");appendFileSync(file,JSON.stringify({t:Date.now(),event,...data})+"\n",{mode:0o600});}catch{}
  }
  validScope(body){return this.scope&&body.classroom===this.scope.classroom&&body.broadcast===this.scope.broadcast&&body.broadcastGeneration===this.scope.broadcastGeneration;}
  allowance(){return schedulerAllowance(q=>this.command(q));}
  async handle(q){
    if(q.expiresAt!==undefined&&(!Number.isSafeInteger(q.expiresAt)||q.expiresAt<=Date.now()||q.expiresAt>Date.now()+60000))throw Error('Host request expired');
    if(q.op==='renew'&&Number.isSafeInteger(q.body?.renewSequence)){
      if(!this.validScope(q.body)||this.stopped)throw Error('Retired broadcast');
      const sequence=q.body.renewSequence,previous=this.renewReceipt;
      const canonical=JSON.stringify(q);
      if(sequence<1||sequence<(previous?.sequence||0))throw Error('Stale host renewal');
      if (previous?.sequence===sequence) {
        if (previous.canonical!==canonical)throw Error('Host operation conflict');
        return previous.task;
      }
      const task=this.execute(q);
      this.renewReceipt={canonical,sequence,task};
      return task;
    }
    const now=Date.now();
    if(q.expiresAt!==undefined&&(!Number.isSafeInteger(q.expiresAt)||q.expiresAt<=now||q.expiresAt>now+60000))throw Error('Host request expired');
    for(const [id,receipt] of this.receipts)if(receipt.done&&receipt.expiresAt&&receipt.expiresAt<=now)this.receipts.delete(id);
    const key=q.request,canonical=JSON.stringify(q);const old=this.receipts.get(key);
    if(old){if(old.canonical!==canonical)throw Error('Host operation conflict');return old.task;}
    const critical=['stop','finishStop'].includes(q.op)||['release','grantSettle','grantUncertain','grantAccessRevoked','resourceVerified','occupancyUnknown','quotaStop','cancelSession'].includes(q.body?.op);
    // Teardown is idempotent under the existing exact scope/ledger fences and
    // cannot issue credentials or reserve money. Never let receipt saturation
    // prevent it; known request-ID conflicts above still fail closed.
    if(critical&&this.receipts.size>=4096)return this.execute(q);
    if(!critical&&this.receipts.size>=3968)throw Error('Host receipt bound');
    const receipt={canonical,expiresAt:q.expiresAt,done:false};
    const task=this.execute(q).finally(()=>{receipt.done=true;});receipt.task=task;this.receipts.set(key,receipt);return task;
  }
  async execute({op,body,expiresAt}){
    if(op==='start'){
      if(this.process||!['no-room','formal'].includes(body.mode)||[body.classroom,body.broadcast].some(id=>typeof id!=='string'||!id||Buffer.byteLength(id)>128||/[\x00-\x1f]/.test(id))||!Number.isSafeInteger(body.broadcastGeneration)||body.broadcastGeneration<1||!Number.isSafeInteger(body.leaseMs)||body.leaseMs<=0)throw Error('No-room explicit broadcast start required');
      if(!['no-room','formal'].includes(this.config.mode))throw Error('Media mode not provisioned');
      if(this.config.mode==='formal'&&body.mode!=='formal')throw Error('Formal host requires formal scope');
      if(this.config.fenceFile&&existsSync(this.config.fenceFile)){const old=JSON.parse(readFileSync(this.config.fenceFile,'utf8'));if((old.classroom===body.classroom&&old.endedClass)||old.broadcast===body.broadcast)throw Error('Persisted retired/uncertain broadcast');}
      // A completed scope cannot be replayed into a new start. Its persisted
      // broadcast fence remains authoritative after receipts are discarded.
      // Completed authenticated frames expire individually; active replay fences stay intact.
      this.retiredScopes??=new Map();
      for(const [id,until] of this.retiredScopes)if(until<Date.now())this.retiredScopes.delete(id);
      if(this.retiredScopes.has(body.broadcast))throw Error('Retired broadcast');
      if(this.retiredScopes.size>=4096)throw Error('Legacy scope retention bound');
      this.retiredScopes.set(body.broadcast,expiresAt||Infinity);
      this.renewReceipt=null;
      this.verifiedWorkers=new Map();
      this.gracefullyRetired=new Set();
      this.controllerFinal=false;
      this.workers=new Set();this.stopped=false;this.scope={classroom:body.classroom,broadcast:body.broadcast,broadcastGeneration:body.broadcastGeneration};
      this.persist(false,false);
      this.expires=this.now()+Math.min(6000,body.leaseMs||0);this.lastRenewAt=Date.now();this.pending=new Map();
      this.logEvent('start',{classroom:body.classroom,broadcast:body.broadcast,generation:body.broadcastGeneration,leaseMs:body.leaseMs});
      const controllerLog=this.config.controllerLog||join(this.config.runtimeDir||"/tmp","controller.stderr.log");
      let stderrTail="";
      try{appendFileSync(controllerLog,"spawn config="+String(this.config.controllerConfig)+" cwd="+process.cwd()+" keys="+Object.keys(this.config).join(",")+String.fromCharCode(10),{mode:0o600});}catch{}
      const p=this.process=this.spawnProcess(this.config.python||'python3',[AGENT,'--config',this.config.controllerConfig,'--classroom',body.classroom,'--broadcast',body.broadcast,'--broadcast-generation',String(body.broadcastGeneration)],{windowsHide:true,detached:process.platform!=="win32",stdio:['pipe','pipe','pipe']});
      this.exit=new Promise(resolve=>p.once('close',(code)=>{if(this.process===p)this.process=null;
        if(code===0&&this.controllerFinal&&this.gracefullyRetired.size){
          this.cleanupScopes??=new Map();
          this.cleanupScopes.set(this.scope.broadcast,{scope:{...this.scope},apps:[...this.gracefullyRetired]});
          this.previousCleanup={scope:{...this.scope},apps:[...this.gracefullyRetired]};
        }
        this.stopped=true;clearInterval(this.guard);clearTimeout(this.readyTimer);this.ready?.reject(Error('Controller ended before ingress readiness'));this.ready=null;for(const task of this.pending.values()){clearTimeout(task.timer);task.reject(Error('Controller ended'));}this.pending.clear();try{if(stderrTail)appendFileSync(controllerLog,'--- controller exit code='+code+' ---'+String.fromCharCode(10)+stderrTail,{mode:0o600});}catch{} this.emit('event',{...this.scope,data:{event:'serverEnded',code,stderrBytes:Buffer.byteLength(stderrTail)}});resolve(code);}));
      // Controller stderr stays private: bounded tail to an owner-only log.
      p.stderr.on('data',b=>{stderrTail=(stderrTail+b.toString()).slice(-16384);});
      p.on('error',()=>this.lost(false));
      let buffer='';
      p.stdout.on('data',b=>{buffer+=b.toString();if(buffer.length>65536){this.lost(false);return;}let n;while((n=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,n);buffer=buffer.slice(n+1);try{this.event(JSON.parse(line));}catch{this.lost(false);}}});
      this.guard=setInterval(()=>{if(this.now()>this.expires){this.logEvent('lease-expired',{expiresAt:Math.round(this.expires),now:Math.round(this.now()),sinceRenewMs:Date.now()-this.lastRenewAt});this.lost();}},250);this.guard.unref?.();
      return await new Promise((resolve,reject)=>{this.ready={resolve,reject};this.readyTimer=setTimeout(()=>{reject(Error('Native ingress startup deadline'));this.lost(false);},5000);});
    }
    if(!this.validScope(body))throw Error('Retired classroom/broadcast generation');
    if(op==='renew'){await this.reclaimResources(false);if(this.stopped)throw Error('Retired broadcast');const gap=Date.now()-this.lastRenewAt;this.lastRenewAt=Date.now();if(gap>2000)this.logEvent('renew-gap',{gapMs:gap});this.expires=this.now()+6000;return {ok:true,leaseExpiresAt:Date.now()+6000};}
    if(op==='stop'){
      this.stopped=true;this.persist(false,true);clearInterval(this.guard);
      try{
        const receipt=await this.command({op:'stop'});if(!receipt.ok)throw Error('Controller stop refused');
        const end=performance.now()+25000;while(this.workers.size&&this.process&&performance.now()<end)await new Promise(r=>setTimeout(r,25));
        if(this.workers.size)throw Error('Worker teardown unconfirmed');return {ok:true,workersStopped:true};
      }catch(error){this.process?.kill('SIGTERM');throw error;}
    }
    if(op==='finishStop'){let timer;try{const code=await Promise.race([this.exit,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Controller exit deadline')),5000);})]);if(code!==0)throw Error('Controller cleanup failed');return {ok:true,exit:code};}finally{clearTimeout(timer);}}
    if(op==='command'){
      if(this.stopped)throw Error('Retired broadcast');
      const {classroom,broadcast,broadcastGeneration,...command}=body;
      if(!['demand','release','cancelSession','promptStarted','occupancyUnknown','grantAccessRevoked','resourceVerified','promptDelivered','promptResponse','quotaStop','usageObservation','grantReserve','grantUncertain','grantSettle'].includes(command.op))throw Error('Unsupported media operation');
      return this.command({...command,classroom});
    }
    throw Error('Unknown host operation');
  }
  event(e){
    if(e.event==='workerReady'&&typeof e.worker==='string'){
      this.workers.add(e.worker);
      if(e.app===e.worker)this.verifiedWorkers.set(e.worker,e.app);
    }
    if(e.event==='controllerFinal')this.controllerFinal=e.ok===true&&e.nativeExit===0&&e.workers===0;
    if(e.event==='workerStartFailed')this.workers.delete(e.worker);
    if(e.event==='workerRetired'){
      this.workers.delete(e.worker);
      const app=this.verifiedWorkers.get(e.worker);
      this.verifiedWorkers.delete(e.worker);
      if(app&&e.graceful===true)this.gracefullyRetired.add(app);
    }
    if(e.event==='native'&&e.line?.startsWith('LISTENER_READY')&&this.ready&&!this.recovering){
      clearTimeout(this.readyTimer);
      const ready=this.ready;
      this.recovering=true;
      void this.reclaimResources().finally(()=>{
        this.recovering=false;
        if(this.ready!==ready)return;
        this.ready=null;
        ready.resolve({ok:true,noRoom:this.config.mode!=='formal',leaseExpiresAt:Date.now()+6000,
          broadcastDeadlineMs:Date.now()+Math.max(10,Number(this.config.seconds)||60)*1000,
          ingress:{host:'127.0.0.1',port:Number(e.line.split(' ')[1]),servername:'s5.test'}});
      });
    }
    if(e.event==='authorityReceipt'){
      const task=this.pending.get(e.request);if(task){this.pending.delete(e.request);clearTimeout(task.timer);task.resolve({ok:e.ok,result:e.result,definitiveRefusal:e.definitiveRefusal===true});}
    }
    this.emit('event',{...this.scope,data:e});
  }
  command(q){
    if(!this.process||this.pending.size>=128)return Promise.reject(Error('Controller unavailable/busy'));
    // Leave a clock-sampling margin below the controller's 60 s envelope.
    const request=randomUUID();q={...q,expiresAt:Date.now()+55000};return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.pending.delete(request);reject(Error('Controller ACK deadline'));},q.op?.startsWith('grant')?12000:4000);
      this.pending.set(request,{resolve,reject,timer});this.process.stdin.write(JSON.stringify({...q,request})+'\n',e=>{if(e){clearTimeout(timer);this.pending.delete(request);reject(e);}});
    });
  }
  async reclaimResources(force=true){
    if(!force&&Date.now()-(this.lastReclaim||0)<10000)return;
    this.lastReclaim=Date.now();
    // Evidence comes from this agent's previous owned controller, its exact
    // successful ADD/retirement acknowledgements and its clean process exit.
    // No process-name matching or assumption about an unknown restart.
    if(!this.process||this.reclaiming)return;
    this.cleanupScopes??=new Map();
    if(this.previousCleanup&&!this.cleanupScopes.has(this.previousCleanup.scope.broadcast))this.cleanupScopes.set(this.previousCleanup.scope.broadcast,this.previousCleanup);
    this.reclaiming=true;
    try { for(const previous of this.cleanupScopes.values()){
    const results=await Promise.allSettled(previous.apps.map(app_id=>this.command({
      op:'resourceVerified',app_id,previousScope:previous.scope,
      workerProcessGone:true,previousControllerExited:true,
    })));
    const remaining=previous.apps.filter((app,index)=>results[index].status!=='fulfilled'||results[index].value?.ok!==true||results[index].value?.result?.reusable!==true);
    if(remaining.length)this.cleanupScopes.set(previous.scope.broadcast,{...previous,apps:remaining});
    else this.cleanupScopes.delete(previous.scope.broadcast);
    }
    this.previousCleanup=this.cleanupScopes.values().next().value||null;
    }finally{this.reclaiming=false;}
  }
  persist(endedClass,stopped){if(!this.config.fenceFile)return;const path=this.config.fenceFile;writeFileSync(path+'.tmp',JSON.stringify({...this.scope,endedClass,stopped}),{mode:0o600});renameSync(path+'.tmp',path);}
  lost(teacherLost=true){
    if(this.stopped)return;
    this.logEvent('lost',{teacherLost:teacherLost===true,hadProcess:!!this.process,sinceRenewMs:this.lastRenewAt?Date.now()-this.lastRenewAt:null});
    // Losing the authenticated host never proves the classroom ended; the teacher
    // authority owns that lifecycle. The retired broadcast id itself stays fenced.
    this.persist(false,true);this.stopped=true;clearInterval(this.guard);clearTimeout(this.readyTimer);this.ready?.reject(Error('Media host retired'));this.ready=null;
    void this.command({op:'stop'}).catch(()=>{});
    // Local independent lease expiry fences server authority even if teacher is dead.
    this.emit('event',{...this.scope,data:{event:teacherLost?'teacherLeaseExpired':'mediaHostFailed'}});
    if(this.process){const p=this.process;const timer=setTimeout(()=>p.kill('SIGTERM'),5000);timer.unref?.();}
  }
}
