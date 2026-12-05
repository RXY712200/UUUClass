import {randomUUID} from 'node:crypto';

// UUUCLASS main/server contract, NOT a Volcengine API or token implementation.
// No shipped provider adapter is registered. JSON configuration cannot supply one.
// Normal classroom lease bound. The historical 60 s experimental cap remains
// enforced by the no-room coordinator/test composition, not by this wire limit.
export const LIVE_CAP_MS=3600000;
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
  constructor({profile={},provider,allowance,now=Date.now,capMs=LIVE_CAP_MS}={}){this.profile=profile;this.provider=provider;this.allowance=allowance;this.now=now;if(!Number.isSafeInteger(capMs)||capMs<1000||capMs>3600000)throw Error('Media grant cap invalid');this.capMs=capMs;}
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
    // One outstanding interval per participant/role; uncertainty is never a free
    // slot. Once the previous grant's token has expired it can no longer authorise
    // anything, so a fresh grant may proceed instead of blocking the student forever.
    for(const e of this.#entries.values())if(e.binding.classroomId===binding.classroomId&&e.binding.participantId===binding.participantId&&e.role===context.role&&e.state!=='retired'&&!e.accessRevoked&&now<e.expiresAtMs)throw Error('Previous grant retirement unconfirmed');
    // Reconcile proven revocation with the scheduler before a replacement reserve.
    // A fresh grant still needs its own funded reservation; never refund the old one.
    for(const e of this.#entries.values())if(e.binding.classroomId===binding.classroomId&&e.binding.participantId===binding.participantId&&e.role===context.role&&e.accessRevoked&&e.state!=='retired'){
      await this.allowance.revoke?.(e.reservation.id,{localStopped:e.localStopped===true});
    }
    for(const [id,e] of this.#entries)if(e.state==='retired'&&now>=e.expiresAtMs+40000){this.#entries.delete(id);this.#used.delete(id);}
    if(this.#entries.size>=1024)throw Error('Grant retention bound');
    const id=randomUUID(),expiresAtMs=Math.min(context.authorityUntilMs,now+this.capMs);
    if(!Number.isSafeInteger(now)||!Number.isSafeInteger(expiresAtMs+40000))throw Error('Grant clock/deadline invalid');
    // Conservative 1000ms reservation-start margin: the issuer and the S5
    // scheduler read the wall clock independently, so starting the billed
    // interval one second earlier keeps a legitimately issued request inside
    // Python's unchanged `fromMs <= nowMs` bound. Coverage stays tied to the
    // unchanged grant deadline and the extra second only reserves (never
    // reduces) allowance; the grant expiry, privileges and settlement are
    // unchanged.
    const RESERVATION_START_MARGIN_MS=1000;
    const reservationFromMs=Math.max(0,Math.floor((now-RESERVATION_START_MARGIN_MS)/1000)*1000);
    const coverageUntilMs=Math.ceil((expiresAtMs+40000)/1000)*1000;
    const participantSeconds=Math.ceil((coverageUntilMs-reservationFromMs)/1000);
    const entry={id,binding,role:context.role,workerId:context.workerId,expiresAtMs,stopAtMs:expiresAtMs-2000,state:'reserving',fixture:this.fixture,inFlight:true};
    const current=()=>{
      this.assertReady();
      if(entry.retireRequested||entry.state!=='reserving'||!Number.isSafeInteger(this.now())||this.now()>=entry.stopAtMs||
        !context.isCurrent()||!sameBinding(binding,context.binding)||context.role!==entry.role||context.workerId!==entry.workerId||
        context.classroomActive!==true||context.broadcastActive!==true||context.teacherApproved!==true||
        !Number.isSafeInteger(context.authorityUntilMs)||context.authorityUntilMs<expiresAtMs)throw Error('Grant scope retired while issuing');
    };
    this.#entries.set(id,entry);
    try{
      entry.reservation=await this.allowance.reserve({operationId:id,binding:{...binding},role:entry.role,workerId:entry.workerId,fromMs:reservationFromMs,coverageUntilMs,participantSeconds,renewal:context.renewal===true});
      const r=entry.reservation;
      if(r?.approved===false&&r.uncertain===false){entry.explicitRefusal=true;entry.state='retired';this.#entries.delete(id);throw Error('Allowance explicitly refused');}
      if(r?.approved!==true||r.uncertain!==false||r.operationId!==id||r.role!==entry.role||r.workerId!==entry.workerId||!sameBinding(r.binding,binding)||
        !bounded(r.id)||!bounded(r.appId)||!Number.isSafeInteger(r.fromMs)||r.fromMs!==reservationFromMs||
        !Number.isSafeInteger(r.coverageUntilMs)||r.coverageUntilMs<coverageUntilMs||
        !Number.isSafeInteger(r.participantSeconds)||r.participantSeconds<participantSeconds)throw Error('Conservative allowance reservation unavailable');
      entry.reservationApproved=true;
      current(); // No await between this fence and invoking the issuer.
      entry.issuanceAttempted=true;
      const token=await this.provider.issue({operationId:id,binding:{...binding},role:entry.role,workerId:entry.workerId,appId:r.appId,expiresAtMs});
      entry.issuerResponded=true;
      // Retain usable identity even when a late/malformed grant cannot be delivered.
      if(token?.appId===r.appId&&bounded(token.roomId)&&token.roomId!=='*'&&bounded(token.userId))entry.providerIdentity=Object.freeze({appId:token.appId,roomId:token.roomId,userId:token.userId});
      // Internal assertions, not invented vendor privilege constants. Provider
      // subscription privileges are stream-level; video-only is receiver policy.
      const expected=entry.role==='viewer'?['subscribe']:['publish'];
      const publisherOk=entry.role!=='viewer'||bounded(token.publisherUserId);
      if(token?.appId!==r.appId||!bounded(token.roomId)||token.roomId==='*'||!bounded(token.userId)||!bounded(token.streamId)||!publisherOk||!bounded(token.token,8192)||token.expiresAtMs!==expiresAtMs||JSON.stringify(token.privileges)!==JSON.stringify(expected))throw Error('Issuer returned mismatched role/room/expiry');
      current();
      // Leave a margin so the receiver's own clock, which runs later than the
      // server's, never sees a maxSeconds bound beyond the token deadline.
      const maxSeconds=Math.max(1,Math.min(Math.floor(this.capMs/1000),Math.floor((expiresAtMs-this.now()-5000)/1000)));
      entry.rtc=Object.freeze({...entry.providerIdentity,streamId:token.streamId,publisherUserId:entry.role==='viewer'?token.publisherUserId:undefined,token:token.token,maxSeconds});entry.state='issued';
      return this.delivery(id);
    }catch(error){
      entry.issueFailed=true;
      if(!entry.explicitRefusal)entry.state='uncertain';if(!entry.explicitRefusal&&entry.reservation?.id)await this.allowance.uncertain(entry.reservation.id).catch(()=>{});
      const safe = String(error?.message || error).replace(/[^\x20-\x7e]/g, ' ').replace(/\b(token|appkey|secret|password|authorization)\b[^,;]*/ig, '[redacted]').slice(0, 180);
      throw Error('Grant refused: ' + safe + '; any outstanding reservation remains charged');
    }finally{
      entry.inFlight=false;
      if(entry.issueFailed&&entry.reservationApproved){
        if(!entry.issuanceAttempted){
          try{await this.allowance.settle(entry.reservation.id,{operationId:id,confirmedRetirement:true});entry.state='retired';entry.accessRevoked=true;}catch{}
        }else if(entry.providerIdentity){try{await this.retire(id,binding,{localStopped:false});}catch{}}
      }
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
    if(e.state==='retired')return {confirmed:true,accessRevoked:true};
    e.retireRequested=true;e.state='retiring';delete e.rtc;
    // Refuse promptly; pending work is NOT remotely cancelled. Caller may retry
    // only after the real issuer result is known. Never settle ahead of it.
    if(e.inFlight)return {confirmed:false};
    if(!e.reservationApproved||(e.issuanceAttempted&&(!e.issuerResponded||!e.providerIdentity))){
      e.state='uncertain';return {confirmed:false};
    }
    if(e.retireTask)return e.retireTask;
    e.retireTask=this.finishRetirement(e,localStopped);
    try{return await e.retireTask;}finally{delete e.retireTask;}
  }
  async finishRetirement(e,localStopped){
    const id=e.id;e.localStopped=e.localStopped===true||localStopped;localStopped=e.localStopped;
    e.state='retiring';delete e.rtc;
    let receipt,reason="Provider retirement not confirmed";
    try{receipt=await this.provider.retire({operationId:id,binding:e.binding,providerIdentity:e.providerIdentity,role:e.role,workerId:e.workerId,tokenExpiresAtMs:e.expiresAtMs,banUntilMs:e.expiresAtMs+40000,localStopped});}catch(error){reason=String(error?.message||"Provider retirement failed").replace(/(token|secret|password|authorization)[=: ]+[^ ,;]+/gi,"$1=[redacted]").slice(0,180);}
    if(receipt?.reason)reason=String(receipt.reason).slice(0,180);
    const revoked=(receipt?.accessRevoked===true||receipt?.confirmed===true)&&Number.isSafeInteger(receipt.reentryBlockedUntilMs)&&receipt.reentryBlockedUntilMs>=e.expiresAtMs+40000&&receipt.operationId===id;
    if(revoked){
      e.accessRevoked=true;
      if(this.allowance.revoke){
        try{await this.allowance.revoke(e.reservation.id,{localStopped});
          if(localStopped){e.state='retired';return {confirmed:true,accessRevoked:true};}
          e.state='uncertain';return {confirmed:false,accessRevoked:true,reason:'Access revoked; local stop unconfirmed and reservation remains charged'};
        }catch{e.state='uncertain';return {confirmed:false,accessRevoked:true,reason:'Provider access revoked; controller reclamation not confirmed'};}
      }
    }
    if(localStopped===true&&revoked){
      try{await this.allowance.settle(e.reservation.id,{operationId:id,confirmedRetirement:true});e.state='retired';return {confirmed:true,accessRevoked:true};}catch{reason='Provider departure confirmed; allowance settlement not confirmed';}
    }
    e.state='uncertain';if(e.reservation?.id)await this.allowance.uncertain(e.reservation.id).catch(()=>{});return {confirmed:false,accessRevoked:e.accessRevoked===true,reason:localStopped?reason:'Local receiver stop not confirmed; reservation remains charged'};
  }
  info(id){const e=this.#entries.get(id);if(!e)return null;return {id:e.id,binding:{...e.binding},role:e.role,state:e.state,expiresAtMs:e.expiresAtMs,fixture:e.fixture};}
}

// Main-only receiver validator. The token arrives via the private authenticated
// transport path, never through a classroom view/command/preload result.
export function receiverGrant(delivery,expected,now=Date.now(),capMs=LIVE_CAP_MS){
  checkedBinding(expected);
  if(!delivery||delivery.role!=='viewer'||!bounded(delivery.id)||!sameBinding(delivery.binding,expected)||!Number.isSafeInteger(delivery.expiresAtMs)||!Number.isSafeInteger(delivery.stopAtMs)||delivery.stopAtMs<=now||delivery.expiresAtMs-now>capMs||delivery.stopAtMs>delivery.expiresAtMs-2000)throw Error('Receiver grant scope/expiry invalid');
  const rtc=delivery.rtc;
  if(!rtc||['appId','roomId','userId','streamId','publisherUserId','token'].some(k=>!bounded(rtc[k],k==='token'?8192:256))||rtc.roomId==='*'||!Number.isInteger(rtc.maxSeconds)||rtc.maxSeconds<1||rtc.maxSeconds>Math.floor(capMs/1000)||rtc.maxSeconds*1000>delivery.expiresAtMs-now)throw Error('Receiver RTC grant invalid');
  return delivery;
}

