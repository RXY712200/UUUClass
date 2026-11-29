import {randomUUID} from 'node:crypto';

// UUUCLASS main/server contract, NOT a Volcengine API or token implementation.
// No shipped provider adapter is registered. JSON configuration cannot supply one.
export const LIVE_CAP_MS=60000;
const ids=['classroomId','sessionId','participantId','broadcastId'];
const generations=['broadcastGeneration','subscriptionGeneration','workerGeneration'];
const bounded=(s,max=256)=>typeof s==='string'&&s.length>0&&Buffer.byteLength(s)<=max&&!/[\x00-\x1f]/.test(s);
export function checkedBinding(binding){
  if(!binding||ids.some(k=>!bounded(binding[k]))||generations.some(k=>!Number.isSafeInteger(binding[k])||binding[k]<1))throw Error('Invalid media grant binding');
  return Object.fromEntries([...ids,...generations].map(k=>[k,binding[k]]));
}
export const sameBinding=(a,b)=>[...ids,...generations].every(k=>a?.[k]===b?.[k]);

export class LiveGrantAuthority {
  #entries=new Map();#used=new Set();
  constructor({profile={},provider,allowance,now=Date.now}={}){this.profile=profile;this.provider=provider;this.allowance=allowance;this.now=now;}
  get fixture(){return this.profile.mode==='synthetic-fixture';}
  readiness(){
    const p=this.profile,fixture=this.fixture;
    if(!fixture&&p.mode!=='approved-live')return {ready:false,reason:'Live media disabled by default'};
    if(!p.ownerApproved||!p.providerContractApproved||!p.accountPolicyApproved||!p.assetRightsApproved||!bounded(p.approvalId))return {ready:false,reason:'Owner/provider/account/assets approval missing'};
    if(!this.provider||!['issue','retire'].every(k=>typeof this.provider[k]==='function')||!this.allowance||!['reserve','uncertain','settle'].every(k=>typeof this.allowance[k]==='function'))return {ready:false,reason:'Verified issuer, retirement and allowance adapters unavailable'};
    if(this.provider.kind!==(fixture?'synthetic-fixture':'verified-volcengine-server'))return {ready:false,reason:'Provider adapter profile mismatch'};
    return {ready:true,fixture};
  }
  assertReady(){const r=this.readiness();if(!r.ready)throw Error(r.reason);}
  async issue(context){
    this.assertReady();const binding=checkedBinding(context.binding),now=this.now();
    if(typeof context.isCurrent!=='function'||!context.isCurrent())throw Error('Current authenticated scope required');
    if(context.classroomActive!==true||context.broadcastActive!==true||context.teacherApproved!==true)throw Error('Active teacher classroom/broadcast required');
    if(!['viewer','publisher'].includes(context.role)||!bounded(context.workerId)||!Number.isSafeInteger(context.authorityUntilMs)||context.authorityUntilMs<=now+3000)throw Error('Role/worker/authority lease invalid');
    // One outstanding interval per participant/role; uncertainty is never a free slot.
    for(const e of this.#entries.values())if(e.binding.participantId===binding.participantId&&e.role===context.role&&e.state!=='retired')throw Error('Previous grant retirement unconfirmed');
    if(this.#entries.size>=1024)throw Error('Grant retention bound');
    const id=randomUUID(),expiresAtMs=Math.min(context.authorityUntilMs,now+LIVE_CAP_MS);
    const entry={id,binding,role:context.role,workerId:context.workerId,expiresAtMs,stopAtMs:expiresAtMs-2000,state:'reserving',fixture:this.fixture};
    this.#entries.set(id,entry);
    try{
      entry.reservation=await this.allowance.reserve({operationId:id,binding,role:entry.role,workerId:entry.workerId,fromMs:now,coverageUntilMs:expiresAtMs+40000,participantSeconds:Math.ceil((expiresAtMs-now)/1000)+40});
      const r=entry.reservation;
      if(r?.approved!==true||r.uncertain!==false||r.operationId!==id||r.role!==entry.role||!bounded(r.id)||!bounded(r.appId)||r.coverageUntilMs<expiresAtMs+40000)throw Error('Conservative allowance reservation unavailable');
      const token=await this.provider.issue({operationId:id,binding,role:entry.role,workerId:entry.workerId,appId:r.appId,expiresAtMs});
      // Internal assertions, not invented vendor privilege constants. Provider
      // subscription privileges are stream-level; video-only is receiver policy.
      const expected=entry.role==='viewer'?['subscribe']:['publish'];
      if(token?.appId!==r.appId||!bounded(token.roomId)||token.roomId==='*'||!bounded(token.userId)||!bounded(token.streamId)||!bounded(token.token,8192)||token.expiresAtMs!==expiresAtMs||JSON.stringify(token.privileges)!==JSON.stringify(expected))throw Error('Issuer returned mismatched role/room/expiry');
      entry.providerIdentity=Object.freeze({appId:token.appId,roomId:token.roomId,userId:token.userId});
      if(entry.state!=='reserving'||this.now()>=entry.stopAtMs||!context.isCurrent())throw Error('Grant scope retired while issuing');
      entry.rtc=Object.freeze({...entry.providerIdentity,streamId:token.streamId,token:token.token,maxSeconds:Math.min(60,Math.floor((expiresAtMs-this.now())/1000))});entry.state='issued';
      return this.delivery(id);
    }catch{
      entry.state='uncertain';if(entry.reservation?.id)await this.allowance.uncertain(entry.reservation.id).catch(()=>{});
      throw Error('Grant refused; any outstanding reservation remains charged');
    }
  }
  delivery(id){
    const e=this.#entries.get(id);if(!e||e.state!=='issued'||this.now()>=e.stopAtMs)throw Error('Grant is not deliverable');
    return {id:e.id,binding:{...e.binding},role:e.role,workerId:e.workerId,expiresAtMs:e.expiresAtMs,stopAtMs:e.stopAtMs,fixture:e.fixture,rtc:{...e.rtc}};
  }
  claim(delivery,binding,role){
    this.assertReady();const e=this.#entries.get(delivery?.id);
    if(!e||e.state!=='issued'||this.#used.has(e.id)||!sameBinding(e.binding,checkedBinding(binding))||role!==e.role||this.now()>=e.stopAtMs)throw Error('Stale/revoked/expired/replayed grant');
    const result=this.delivery(e.id);this.#used.add(e.id);e.state='claimed';return result;
  }
  async retire(id,binding,{localStopped=false}={}){
    const e=this.#entries.get(id);if(!e||!sameBinding(e.binding,binding))throw Error('Retirement binding mismatch');
    if(e.state==='retired')return {confirmed:true};
    if(e.retireTask)return e.retireTask;
    e.retireTask=this.finishRetirement(e,localStopped);
    try{return await e.retireTask;}finally{delete e.retireTask;}
  }
  async finishRetirement(e,localStopped){
    const id=e.id;
    e.state='retiring';delete e.rtc;
    let receipt;
    try{receipt=await this.provider.retire({operationId:id,binding:e.binding,providerIdentity:e.providerIdentity,role:e.role,workerId:e.workerId,tokenExpiresAtMs:e.expiresAtMs,banUntilMs:e.expiresAtMs+40000,localStopped});}catch{}
    if(localStopped&&receipt?.confirmed===true&&receipt.reentryBlockedUntilMs>=e.expiresAtMs+40000&&receipt.operationId===id){
      try{await this.allowance.settle(e.reservation.id,{operationId:id,confirmedRetirement:true});e.state='retired';return {confirmed:true};}catch{}
    }
    e.state='uncertain';if(e.reservation?.id)await this.allowance.uncertain(e.reservation.id).catch(()=>{});return {confirmed:false};
  }
  info(id){const e=this.#entries.get(id);if(!e)return null;return {id:e.id,binding:{...e.binding},role:e.role,state:e.state,expiresAtMs:e.expiresAtMs,fixture:e.fixture};}
}

// Main-only receiver validator. The token arrives via the private authenticated
// transport path, never through a classroom view/command/preload result.
export function receiverGrant(delivery,expected,now=Date.now()){
  checkedBinding(expected);
  if(!delivery||delivery.role!=='viewer'||!bounded(delivery.id)||!sameBinding(delivery.binding,expected)||!Number.isSafeInteger(delivery.expiresAtMs)||!Number.isSafeInteger(delivery.stopAtMs)||delivery.stopAtMs<=now||delivery.expiresAtMs-now>LIVE_CAP_MS||delivery.stopAtMs>delivery.expiresAtMs-2000)throw Error('Receiver grant scope/expiry invalid');
  const rtc=delivery.rtc;
  if(!rtc||['appId','roomId','userId','streamId','token'].some(k=>!bounded(rtc[k],k==='token'?8192:256))||rtc.roomId==='*'||!Number.isInteger(rtc.maxSeconds)||rtc.maxSeconds<1||rtc.maxSeconds>60||rtc.maxSeconds*1000>delivery.expiresAtMs-now)throw Error('Receiver RTC grant invalid');
  return delivery;
}
