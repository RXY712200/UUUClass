import {EventEmitter} from 'node:events';
import {randomUUID} from 'node:crypto';
import {sameBinding} from './live-grants.mjs';

// Teacher authority owns classroom identity. This object owns ephemeral media only.
export class ClassroomMedia extends EventEmitter {
  constructor({classroom,server,source,now=()=>performance.now(),idleSeconds=()=>0,endClassroom=()=>classroom.act('end'),leaseMs=6000,mode='no-room',grantMs=2700000,appIdPool=[],log=()=>{}}){
    super();Object.assign(this,{classroom,server,source,now,idleSeconds,endClassroom,leaseMs,mode,grantMs,appIdPool:Array.isArray(appIdPool)?appIdPool:[],log});
    this.generation=0;this.viewers=new Map();this.ownedGrants=new Map();this.hostReadiness=null;this.broadcastDeadlineMs=null;this.snapshot={state:'stopped',mode,reason:'尚未开始广播'};
    this.renewing=false;this.lastRenewLog=0;
    source?.on?.('fault',error=>void this.fail(error));
    server?.on('event',e=>void this.serverEvent(e).catch(err=>this.fail(err)));
    server?.on('lost',()=>{clearTimeout(this.lossTimer);this.lossTimer=null;if(this.broadcast)void this.stop('media-host-lost');});
  }
  current(){const c=this.classroom.s.classes.at(-1);if(!c||c.ended)throw Error('No active classroom');return c;}
  authorizeOpen(){clearTimeout(this.lossTimer);this.ending=null;this.openClass=this.current().id;this.teacherBeat=this.now();}
  heartbeat(){this.teacherBeat=this.now();}
  publish(state,extra={}){this.snapshot={...this.snapshot,state,...extra};this.emit('state',this.snapshot);return this.snapshot;}
  scope(){return {classroom:this.classId,broadcast:this.broadcast,broadcastGeneration:this.generation};}
  async start(sourceToken){
    if(this.startTask||this.stopTask||this.broadcast)throw Error('Broadcast already active');
    const c=this.current();if(this.openClass!==c.id)throw Error('Explicit teacher classroom open required');
    if(!this.server||!this.source)throw Error('Server media is not provisioned; RTC remains disabled');
    this.classId=c.id;this.broadcast=randomUUID();++this.generation;this.teacherBeat=this.now();this.idleReset=this.now();this.idleBase=this.idleSeconds();
    // A new broadcast starts a fresh idle epoch: an earlier warning deadline must
    // never stop the next broadcast immediately.
    this.idleDeadline=null;this.warningAt=null;this.previousIdle=this.idleBase;this.lastRenewOkAt=Date.now();
    const generation=this.generation;
    this.publish('starting',{...this.scope(),mode:this.mode,reason:this.mode==='formal'?'正在连接正式媒体服务器':'无RTC组合验证：等待服务器',firstFrame:false});
    const startupEnd=this.now()+8000;
    let startingHost=false,startRenewing=false;
    const startupGuard=setInterval(()=>{
      if(generation!==this.generation)return;
      if(this.now()>startupEnd||this.now()-this.teacherBeat>this.leaseMs){void this.stop('startup-deadline');return;}
      if(startingHost&&!startRenewing){startRenewing=true;void this.server.renew?.({...this.scope(),leaseMs:this.leaseMs,mode:this.mode}).catch(()=>{}).finally(()=>{startRenewing=false;});}
    },1000);startupGuard.unref?.();
    this.startTask=(async()=>{
      try{
        if(this.mode==='formal'&&typeof this.server.status==='function'){
          const pre=await this.server.status({});
          if(!pre?.readiness?.ready)throw Error('Formal media host readiness not confirmed: '+(pre?.readiness?.missing||[]).join('、'));
          this.hostReadiness=pre.readiness;
        }
        const ready=await this.server.start({...this.scope(),leaseMs:this.leaseMs,broadcastDurationMs:this.grantMs,mode:this.mode});
        if(generation!==this.generation)throw Error('Broadcast start retired');
        if(this.mode==='formal'&&typeof this.server.status==='function'){
          const status=await this.server.status({});
          if(!status?.active||status.active.broadcast!==this.broadcast||status.active.generation!==this.generation)
            throw Error('Formal media host scope was not confirmed');
          this.hostVerified=true;
        }
        startingHost=true;
        this.broadcastDeadlineMs=Number.isSafeInteger(ready.broadcastDeadlineMs)?ready.broadcastDeadlineMs:Date.now()+this.grantMs;
        await this.source.start(sourceToken,ready.ingress);
        if(generation!==this.generation){await this.source.stop();throw Error('Broadcast start retired');}
        this.publish('ingress-ready',{mode:this.mode,reason:this.mode==='formal'?'正式媒体入口已就绪':'无RTC：编码入口就绪，尚非学生播放',firstFrame:false});
        return this.snapshot;
      }catch(e){if(generation===this.generation)await this.stop('start-failed');throw e;}
      finally{clearInterval(startupGuard);this.startTask=null;}
    })();return this.startTask;
  }
  async stop(reason='teacher-stop'){
    if(this.stopTask)return this.stopTask;
    if(!this.broadcast&&!this.startTask)return this.snapshot;
    clearTimeout(this.lossTimer);this.lossTimer=null;clearTimeout(this.promptTimer);this.promptTimer=null;this.promptQueue?.clear();
    const scope=this.scope();++this.generation;this.broadcast=null;this.warningAt=null;this.idleDeadline=null;
    for(const v of this.viewers.values()){v.stopped=true;v.assignment=null;}
    this.publish('stopping',{reason,firstFrame:false});
    this.stopTask=(async()=>{
      let failed=false;
      // Receivers observe stopping and retire their grants while the controller
      // is still alive to record the confirmed settlement. Keep its lease alive
      // through this short drain; no new grant can be issued after broadcast=null.
      const canDrain=reason!=='server-media-ended'&&reason!=='media-host-lost'&&reason!=='media-host-lease-expired';
      let renewing=false;
      const drainLease=canDrain?setInterval(()=>{if(!renewing){renewing=true;Promise.resolve(this.server?.renew?.(scope)).catch(()=>{}).finally(()=>{renewing=false;});}},1000):null;
      try{await this.source?.stopCapture?.();}catch{failed=true;}
      if(canDrain){const until=Date.now()+4000;while([...this.ownedGrants.values()].some(g=>g.binding.broadcastId===scope.broadcast)&&Date.now()<until)await new Promise(r=>setTimeout(r,50));}
      clearInterval(drainLease);
      try{await this.server?.stop({...scope,reason});}catch{failed=true;}
      try{await this.source?.stop();}catch{failed=true;}
      try{await this.server?.finishStop?.({...scope,reason});}catch{failed=true;}
      this.publish(failed?'cleanup-uncertain':'stopped',{reason,firstFrame:false,cleanupConfirmed:!failed});
      this.stopTask=null;return this.snapshot;
    })();return this.stopTask;
  }
  fail(error){this.emit('diagnostic',{event:'media-fault',error:error.message});return this.stop('media-failure');}
  async teacherLost(reason='teacher-lease-expired'){
    if(this.ending)return this.ending;
    this.openClass=null;
    this.ending=(async()=>{try{this.endClassroom(reason);}finally{await this.stop(reason);}this.publish(this.snapshot.state,{classroomEnded:true});})();
    return this.ending;
  }
  async tick(){
    if(this.openClass && this.now()-this.teacherBeat>this.leaseMs)return this.teacherLost();
    if(this.startTask)return;
    if(!this.broadcast)return;
    // The 10 s idle countdown is enforced by the authority clock, so a stalled UI
    // telemetry report (for example a modal warning) can never postpone the stop.
    if(this.idleDeadline&&this.now()>=this.idleDeadline)return this.stop('teacher-system-idle');
    const idle=this.idleSeconds();
    if(!Number.isFinite(idle)||idle<0)return this.stop('idle-telemetry-unavailable');
    const elapsed=this.now()-this.idleReset;
    // A decrease is actual system input. Explicit continue resets the same idle epoch.
    if(idle<this.previousIdle){this.idleReset=this.now();this.idleBase=idle;this.warningAt=null;this.idleDeadline=null;this.publish('ingress-ready',{idleWarning:false});}
    this.previousIdle=idle;
    const effective=Math.min(idle*1000,elapsed);
    if(effective>=40000)return this.stop('teacher-system-idle');
    if(effective>=30000&&!this.warningAt){this.warningAt=this.now();this.idleDeadline=this.now()+10000;this.publish('idle-warning',{idleWarning:true,seconds:10});}
    void this.flushPrompts().catch(error=>this.emit('diagnostic',{event:'presence-failed',error:error.message}));
    if(this.renewing)return;
    const generation=this.generation,started=Date.now();
    this.renewing=true;
    try{
      await this.server.renew?.({...this.scope(),leaseMs:this.leaseMs,mode:this.mode});
      this.lastRenewOkAt=Date.now();
      // Bounded private evidence: only slow or failing renewals are recorded, so
      // the record stays small and never contains tokens.
      if(Date.now()-started>1000||started-this.lastRenewLog>10000)this.log({event:'renew',ok:true,ms:Date.now()-started,generation});
      this.lastRenewLog=started;
    }
    catch(error){
      const message=String(error?.message||error).slice(0,160);
      this.log({event:'renew',ok:false,ms:Date.now()-started,generation,error:message});
      // A transient ACK deadline is retried on the next tick while the independently
      // enforced host lease still holds; an authoritative refusal, or a lease that is
      // genuinely stale, fails the broadcast closed.
      const transient=/deadline|timeout/i.test(message);
      const leaseExpired=Date.now()-(this.lastRenewOkAt||started)>this.leaseMs;
      if(generation===this.generation&&(!transient||leaseExpired))await this.stop('media-host-renew-failed');
    }
    finally{this.renewing=false;}
  }
  continueBroadcast(){if(!this.broadcast)throw Error('Explicit broadcast start required');this.idleReset=this.now();this.warningAt=null;this.idleDeadline=null;return this.publish('ingress-ready',{idleWarning:false});}
  bound(record){return {viewer:record.participantId,classroom:record.classroomId,session:record.sessionId,generation:record.generation};}
  async command(record,op,args={}){
    this.current();if(record.classroomId!==this.classId)throw Error('Media classroom mismatch');
    if(op==='mediaStatus')return this.view(record);
    if(args.broadcast!==this.broadcast||args.broadcastGeneration!==this.generation)throw Error('Retired broadcast intent');
    if(op==='mediaRelease'){
      const v=this.viewers.get(record.participantId);if(!v||v.session!==record.sessionId)return {ok:true};
      // This acknowledgment is sent by student main only after owned receiver stop.
      const result=await this.server.request({...this.scope(),op:'release',...v.binding,worker:v.worker});
      v.stopped=true;v.assignment=null;return result;
    }
    if(!this.broadcast||this.openClass!==record.classroomId)throw Error('Teacher broadcast authorization required');
    if(op!=='mediaDemand')throw Error('Unknown media command');
    let v=this.viewers.get(record.participantId);
    if(v?.removing)await v.removing;
    if(v?.session===record.sessionId&&!v.stopped&&(v.assignment||v.pending))return this.view(record);
    const c=this.current();
    if(this.joinOrderClass!==c.id){this.joinOrderClass=c.id;this.joinOrders=new Map(Object.entries(c.firstJoinOrder||{}));}
    for(const [id] of Object.entries(c.presence||{}).sort((a,b)=>a[1].joined-b[1].joined))if(!this.joinOrders.has(id))this.joinOrders.set(id,this.joinOrders.size+1);
    const joinOrder=this.joinOrders.get(record.identityId)||this.joinOrders.size+1;
    const generation=Math.max(record.generation,(v?.mediaGeneration||0)+1);
    const binding={...this.bound(record),generation};
    v={session:record.sessionId,identity:record.identityId,mediaGeneration:generation,binding,stopped:false,assignment:null,pending:true,joinOrder};
    this.viewers.set(record.participantId,v);
    try {
      const demand=this.server.request({...this.scope(),op:'demand',...binding,joinOrder});
      // Admission does not wait for other receivers' provider/controller cleanup.
      for(const [participant,viewer] of this.viewers)if((!viewer.stopped||viewer.cleanupPending)&&this.connectionState?.(participant,viewer.session)?.offline)
        void this.removeSession({participantId:participant,sessionId:viewer.session,identityId:viewer.identity,classroomId:this.classId}).catch(error=>this.emit('diagnostic',{event:'viewer-cleanup-pending',error:error.message}));
      const response=await demand;
      if(response?.ok===false)throw Error(response.error?.message||'Media demand refused');
    } catch(error) {
      if(this.viewers.get(record.participantId)===v)v.stopped=true;
      throw error;
    }
    return this.view(record);
  }
  async removeSession(record){
    const v=this.viewers.get(record.participantId);
    if(!v||v.session!==record.sessionId||!this.broadcast)return;
    const scope=this.scope(),binding={...v.binding};
    v.stopped=true;v.assignment=null;v.delivery=null;v.cleanupPending=true;
    v.removing??=(async()=>{
      await this.server.request({...scope,...binding,worker:v.worker,op:'cancelSession'});
      if(v.grantId){
        const result=await this.grantRetire({...record,identityId:v.identity,classroomId:binding.classroom},{id:v.grantId,binding:v.grantBinding,proof:{localStopped:false}});
        if(result?.confirmed!==true&&result?.accessRevoked!==true)throw Error('Viewer retirement remains unconfirmed');
        await this.server.request({...scope,...binding,worker:v.worker,op:'release'});
      }else if(v.worker)await this.server.request({...scope,...binding,worker:v.worker,op:'release'});
      v.cleanupPending=false;
    })().catch(error=>{v.removing=null;throw error;});
    return v.removing;
  }
  formalBinding(record,v){
    // The binding is the authoritative assignment of this viewer. It stays stable
    // for repeated views of the same assignment and changes exactly when the server
    // assigns a new worker/subscription generation; the receiver then retires the
    // old grant and acquires the new scoped one.
    const computed={classroomId:record.classroomId,sessionId:record.sessionId,participantId:record.participantId,broadcastId:this.broadcast,
      broadcastGeneration:this.generation,subscriptionGeneration:v?.mediaGeneration||1,workerGeneration:v?.workerGeneration||1};
    const g=v?.grantBinding;
    const same=g&&["classroomId","sessionId","participantId","broadcastId","broadcastGeneration","subscriptionGeneration","workerGeneration"].every(k=>g[k]===computed[k]);
    return same?{...g}:computed;
  }
  view(record){
    const v=this.viewers.get(record.participantId);
    const assigned=v?.session===record.sessionId&&!v.stopped?v.assignment:null;
    return {...this.snapshot,assignment:assigned,mustStop:!this.broadcast||!v||v.stopped,mode:this.mode,reason:v?.reason||this.snapshot.reason,
      privateBinding:assigned&&this.mode==='formal'?this.formalBinding(record,v):null};
  }
  async serverEvent(e){
    if(!this.broadcast||e.broadcast!==this.broadcast||e.classroom!==this.classId||e.broadcastGeneration!==this.generation)return false;
    const data=e.data||e;const v=this.viewers.get(data.viewer);
    if(data.event==='mediaAssignment'&&v&&data.generation>=v.binding.generation&&(!v.stopped||(v.confirmed&&data.generation>v.binding.generation))){v.stopped=false;v.pending=false;v.confirmed=false;v.worker=data.worker;v.binding={...v.binding,generation:data.generation};v.mediaGeneration=data.generation;v.workerGeneration=data.workerGeneration||1;v.appId=data.appId||(this.appIdPool.includes(data.worker)?data.worker:v.appId||'');v.assignment={worker:data.worker,generation:data.generation,workerGeneration:data.workerGeneration||1,appId:v.appId,noRoom:this.mode==='no-room'};}
    if(data.event==='mediaStopRequired'&&v&&data.generation===v.binding.generation){v.stopped=true;v.assignment=null;v.worker=data.worker;this.emit('changed');}
    if(data.event==='viewerPrompt'&&v&&data.generation===v.binding.generation){
      // Existing classroom check owns actual delivery, countdown and history.
      v.challenge=data;this.promptQueue??=new Map();this.promptQueue.set(v.identity,v);
      if(!this.promptTimer)this.promptTimer=setTimeout(()=>{this.promptTimer=null;void this.flushPrompts().catch(error=>this.emit('diagnostic',{event:'presence-failed',error:error.message}));},50);
    }
    if(data.event==='mediaReleaseRequested'&&v&&data.generation===v.binding.generation){
      try{await this.removeSession({participantId:data.viewer,sessionId:v.session});}
      catch(error){this.emit('diagnostic',{event:'viewer-cleanup-pending',error:error.message});}
    }
    if(data.event==='teacherLeaseExpired')await this.stop('media-host-lease-expired');
    if(data.event==='serverEnded')await this.stop('server-media-ended');
    if(data.event==='broadcastAllowanceStopped')await this.stop('insufficient-allowance');
    if(data.event==='mediaDemandRefused'&&v){v.stopped=true;v.pending=false;v.reason=data.reason||'capacity-or-allowance-unavailable';}
    this.emit('changed');return true;
  }
  async flushPrompts(){
    if(this.promptFlushing||!this.broadcast||!this.promptQueue?.size)return;
    const c=this.current();if(c.checks?.some(x=>!x.finalized&&x.until>Date.now()))return;
    this.promptFlushing=true;
    try{
      const queued=[...this.promptQueue.entries()].sort((a,b)=>(a[1].challenge?.reason==='admission-recovery'?-1:0)-(b[1].challenge?.reason==='admission-recovery'?-1:0));
      const reason=queued[0][1].challenge?.reason||'resource-pressure',viewers=[];
      for(const [id,v] of queued){
        if(v.challenge?.reason&&v.challenge.reason!==reason)continue;
        const state=this.connectionState?.(v.binding.viewer,v.session);
        if(state?.offline){this.promptQueue.delete(id);await this.removeSession({participantId:v.binding.viewer,sessionId:v.session});continue;}
        if(v.stopped){this.promptQueue.delete(id);continue;}
        this.promptQueue.delete(id);viewers.push(v);
      }
      if(!viewers.length)return;
      this.classroom.act('check',{trigger:'automatic',reason,participants:viewers.map(v=>v.identity),mediaBindings:Object.fromEntries(viewers.map(v=>[v.identity,{...v.binding,grantId:v.grantId||''}]))});
      const check=this.current().checks.at(-1);
      for(const v of viewers){v.checkId=check.id;await this.server.request({...this.scope(),...v.challenge,op:'promptStarted',until:check.until});}
    }finally{this.promptFlushing=false;}
  }
  rememberGrant(grant,record,binding){
    const now=Date.now();
    for(const [id,entry] of this.ownedGrants){
      if(entry.expiresAtMs+40000<=now)this.ownedGrants.delete(id);
    }
    this.ownedGrants.set(grant.id,{
      binding:{...binding}, identity:record.identityId, expiresAtMs:grant.expiresAtMs,
    });
  }
  grantForStudent(record){
    const v=this.viewers.get(record.participantId);
    if(!v||v.session!==record.sessionId)return Promise.reject(Error('Current student media assignment required'));
    const binding=this.formalBinding(record,v);
    if(v.delivery&&sameBinding(v.delivery.binding,binding)&&v.delivery.stopAtMs>Date.now()&&!v.stopped)return Promise.resolve(v.delivery);
    if(v.grantTask)return v.grantTask;
    v.grantTask=this.issueForStudent(record).finally(()=>{v.grantTask=null;});return v.grantTask;
  }
  async issueForStudent(record){
    this.current();
    if(!this.broadcast||this.openClass!==record.classroomId)throw Error('Teacher broadcast authorization required');
    if(this.mode!=='formal')throw Error('Formal media grant path is not enabled');
    const v=this.viewers.get(record.participantId);
    if(!v||v.session!==record.sessionId||v.stopped)throw Error('Current student media assignment required');
    if(!v.worker||!v.appId)throw Error('Media server has not assigned a worker and AppId');
    if(typeof this.server?.grantIssue!=='function')throw Error('Media grant issuer unavailable');
    const binding=this.formalBinding(record,v);
    const scope={broadcast:this.broadcast,generation:this.generation,session:v.session,worker:v.worker,appId:v.appId};
    const current=()=>{
      const live=this.viewers.get(record.participantId);
      if(live!==v)return false;
      if(this.broadcast!==scope.broadcast||this.generation!==scope.generation)return false;
      if(v.session!==record.sessionId||v.stopped||v.worker!==scope.worker||v.appId!==scope.appId)return false;
      const now=this.formalBinding(record,v);
      return ["classroomId","sessionId","participantId","broadcastId","broadcastGeneration","subscriptionGeneration","workerGeneration"].every(k=>now[k]===binding[k]);
    };
    const retireLate=async(id)=>{await this.grantRetire(record,{id,binding,proof:{localStopped:false}});};
    const authorityUntilMs=Math.min(Date.now()+this.grantMs,this.broadcastDeadlineMs||Date.now()+this.grantMs);
    const issued=await this.server.grantIssue({binding,workerId:v.worker,appId:v.appId,role:'viewer',authorityUntilMs});
    if(!issued)throw Error('Media grant issue refused');
    this.rememberGrant(issued,record,binding);v.grantId=issued.id;v.grantBinding=binding;
    if(!current()){await retireLate(issued.id);throw Error('Media scope changed during grant issuance');}
    let claimed;
    try{claimed=await this.server.grantClaim({delivery:issued,binding,role:'viewer'});}
    catch(error){await retireLate(issued.id);throw error;}
    if(!claimed)throw Error('Media grant claim refused');
    if(!current()){await retireLate(claimed.id);throw Error('Media scope changed during grant delivery');}
    this.rememberGrant(claimed,record,binding);
    v.grantId=claimed.id;v.grantBinding=binding;v.privateBinding=binding;v.delivery=claimed;return claimed;
  }
  grantRenew(record,args={}){
    this.renewReceipts??=new Map();
    const key=JSON.stringify([record.classroomId,record.sessionId,record.participantId,args.id,args.operationId]);
    if(this.renewReceipts.has(key))return this.renewReceipts.get(key);
    if(this.renewReceipts.size>=256)this.renewReceipts.delete(this.renewReceipts.keys().next().value);
    const task=this.renewForStudent(record,args).catch(error=>{this.renewReceipts.delete(key);throw error;});this.renewReceipts.set(key,task);return task;
  }
  async renewForStudent(record,args={}){
    const v=this.viewers.get(record.participantId);
    if(!v||v.session!==record.sessionId||!v.grantId)throw Error('Current student media grant required');
    if(typeof this.server?.grantRenew!=='function')throw Error('Media grant renewal unavailable');
    const binding=this.formalBinding(record,v);
    if(args.id!==v.grantId||!sameBinding(args.binding,binding))throw Error('Current student media grant required');
    if(args.localStopped!==true)throw Error('Local receiver stop proof required for renewal');
    const scope={broadcast:this.broadcast,generation:this.generation,session:v.session,worker:v.worker,appId:v.appId};
    const current=()=>{
      const live=this.viewers.get(record.participantId);
      if(live!==v)return false;
      if(this.broadcast!==scope.broadcast||this.generation!==scope.generation)return false;
      if(v.session!==record.sessionId||v.stopped||v.worker!==scope.worker||v.appId!==scope.appId)return false;
      const now=this.formalBinding(record,v);
      return ["classroomId","sessionId","participantId","broadcastId","broadcastGeneration","subscriptionGeneration","workerGeneration"].every(k=>now[k]===binding[k]);
    };
    const retireLate=async(id)=>{await this.grantRetire(record,{id,binding,proof:{localStopped:false}});};
    const issued=await this.server.grantRenew({id:v.grantId,binding,workerId:v.worker,appId:v.appId,localStopped:true,authorityUntilMs:Math.min(Date.now()+this.grantMs,this.broadcastDeadlineMs||Date.now()+this.grantMs)});
    if(!issued)throw Error('Media grant renewal refused');
    this.rememberGrant(issued,record,binding);v.grantId=issued.id;v.grantBinding=binding;
    if(!current()){await retireLate(issued.id);throw Error('Media scope changed during grant renewal');}
    let claimed;try{claimed=await this.server.grantClaim({delivery:issued,binding,role:'viewer'});}catch(error){await retireLate(issued.id);throw error;}
    if(!claimed)throw Error('Renewed media grant claim refused');
    if(!current()){await retireLate(claimed.id);throw Error('Media scope changed during renewed grant delivery');}
    this.ownedGrants.delete(args.id);
    this.rememberGrant(claimed,record,binding);
    v.grantId=claimed.id;v.grantBinding=binding;v.delivery=claimed;return claimed;
  }
  async grantRetire(record,args={}){
    const v=this.viewers.get(record.participantId);
    const id=args.id;
    this.retiredGrants??=new Map();
    for(const [key,r] of this.retiredGrants)if(r.until<Date.now())this.retiredGrants.delete(key);
    const prior=this.retiredGrants.get(id);
    if(prior&&prior.identity===record.identityId&&sameBinding(prior.binding,args.binding)&&prior.binding.sessionId===record.sessionId)return prior.result;
    const owned=this.ownedGrants.get(id);
    const binding=owned?.binding;
    if(!owned||typeof this.server?.grantRetire!=='function'||!sameBinding(binding,args.binding)
      ||owned.identity!==record.identityId||binding.classroomId!==record.classroomId
      ||binding.participantId!==record.participantId||binding.sessionId!==record.sessionId)return {confirmed:false};
    try{
      const result=await this.server.grantRetire({id,binding,proof:{localStopped:args.proof?.localStopped===true}});
      if(result?.confirmed===true){
        if(this.retiredGrants.size>=1024)this.retiredGrants.delete(this.retiredGrants.keys().next().value);
        this.retiredGrants.set(id,{identity:owned.identity,binding,result,until:owned.expiresAtMs+40000});
        this.ownedGrants.delete(id);
        if(v?.grantId===id){v.grantId="";v.delivery=null;}
      }
      if(result?.accessRevoked===true&&v?.grantId===id){v.grantId="";v.delivery=null;}
      return result||{confirmed:false};
    }catch(error){return {confirmed:false,reason:String(error?.message||"Media retirement failed").replace(/(token|secret|password|authorization)[=: ]+[^ ,;]+/gi,"$1=[redacted]").slice(0,180)};}
  }
  async checkEvent(record,op,args){
    const v=this.viewers.get(record.participantId);
    if(!v?.challenge||v.checkId!==args.check||v.session!==record.sessionId)return;
    const b=v.challenge;
    const response=await this.server.request({...this.scope(),...b,op:op==='checkAck'?'promptDelivered':'promptResponse',answer:args.decision==='confirm'?'yes':'no'});
    if(op==='checkRespond'&&args.decision==='confirm'&&response?.ok!==false)v.confirmed=true;
  }
}
