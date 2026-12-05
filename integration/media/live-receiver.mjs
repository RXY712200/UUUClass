import {receiverGrant,sameBinding} from './live-grants.mjs';

// Node main only. The port must authenticate the caller and derive binding from
// current server records, never from renderer-supplied IDs. No product port is
// registered until account, issuer, retirement and settlement are approved.
export class GrantedReceiver {
  constructor({port,bridgeFactory,sdkDirectory,approved=false,fixture=false,now=Date.now,onStatus=()=>{},onDiagnostic=()=>{}}={}){
    Object.assign(this,{port,bridgeFactory,sdkDirectory,approved,fixture,now,onStatus,onDiagnostic});
    this.epoch=0;this.used=new Map();this.status='disabled';
    // Real local-stop bookkeeping for retirement retries: never infer a successful
    // local stop merely because the bridge reference was cleared.
    this.grantHadBridge=false;this.localStopConfirmed=undefined;this.pendingBridge=null;
  }
  statusChanged(status){this.status=status;this.onStatus(status);}
  async start(binding){
    if(this.starting)throw Error('Receiver start already pending');
    this.starting=true;
    try{return await this.begin(binding);}finally{this.starting=false;}
  }
  async begin(binding){
    const epoch=++this.epoch;
    // A token past its own expiry can no longer authorise anything. Releasing it
    // here unblocks an ordinary new session; the server keeps the reservation
    // charged because no confirmed retirement exists (no false settlement). This is
    // never allowed while an owned helper with an unconfirmed local stop is pending.
    if(this.grant&&this.retirementPending&&this.now()>=(this.grant.expiresAtMs||0)
      &&(!this.grantHadBridge||this.localStopConfirmed===true)){
      this.grant=null;this.retirementPending=false;this.grantHadBridge=false;this.localStopConfirmed=undefined;this.pendingBridge=null;
    }
    await this.retire();
    if(epoch!==this.epoch)throw Error('Receiver start retired');
    if(!this.approved||!this.port||this.port.ready?.()!==true||typeof this.bridgeFactory!=='function'||!this.sdkDirectory)throw Error('Approved private media grant path unavailable');
    if(this.fixture&&this.bridgeFactory.syntheticOnly!==true)throw Error('Synthetic grants require a synthetic bridge');
    this.statusChanged('grant-pending');
    this.lastFailure='';
    let grant;
    try{
      grant=await this.port.acquire(binding);
      // Retain even malformed deliveries for private retirement; never log them.
      this.grant=grant;
      receiverGrant(grant,binding,this.now());
      if(epoch!==this.epoch||this.used.has(grant.id)||grant.fixture!==this.fixture)throw Error('Receiver grant retired/replayed/profile mismatch');
      for(const [id,until] of this.used)if(until<=this.now())this.used.delete(id);
      this.used.set(grant.id,grant.expiresAtMs);
      await this.startBridge(grant,binding,epoch);
    }catch(error){
      this.lastFailure=error instanceof Error?error.message:'Receiver failure';
      // Keep the concrete refusal reason; retirement uncertainty must not mask it.
      try{await this.retire();}catch{}
      throw Error('Private media receiver start refused: '+String(this.lastFailure).slice(0,180));
    }
  }
  async startBridge(grant,binding,epoch){
    const bridge=this.bridge=this.bridgeFactory({maxMs:Math.min(3600000,grant.stopAtMs-this.now()), binding:Object.freeze({...binding})});
    this.grantHadBridge=true;this.localStopConfirmed=false;this.pendingBridge=null;
    const current=()=>epoch===this.epoch&&this.bridge===bridge&&sameBinding(this.grant?.binding,binding);
    bridge.on('nativeState',e=>{if(current()&&!['playing','playing-synthetic'].includes(this.status))this.statusChanged(e.code===101?'room-joined':'helper-ready');});
    bridge.on('nativeStream',e=>{if(current())this.statusChanged(e.active?'stream-bound':'stream-unbound');});
    bridge.on('presented',()=>{if(current())this.statusChanged(this.fixture?'playing-synthetic':'playing');});
    bridge.on('fault',error=>{if(current()){this.lastFailure=String(error?.message||error).slice(0,240);this.onDiagnostic({event:'receiver-fault',reason:this.lastFailure,nativeAUs:bridge.stats?.nativeAUs,received:bridge.receiver?.stats?.received,accepted:bridge.receiver?.stats?.accepted,decoded:bridge.receiver?.player?.stats?.decoded,restarts:bridge.receiver?.player?.stats?.decoderRestarts,decoderError:bridge.receiver?.player?.decoder?.stderrTail?.slice(-1200)});void this.stop().catch(()=>{});}});
    this.timer=setTimeout(()=>void this.stop().catch(()=>{}),Math.max(1,grant.stopAtMs-this.now()));this.timer.unref?.();
    this.scheduleRenewal(grant,epoch);
    this.statusChanged('helper-starting');
    await bridge.start({mode:'sdk',allowRoomJoin:true,sdkDirectory:this.sdkDirectory,sessionConfig:grant.rtc});
    if(!current())throw Error('Receiver start retired');
  }
  scheduleRenewal(grant,epoch){
    clearTimeout(this.renewTimer);this.renewTimer=null;
    const remaining=grant.stopAtMs-this.now();
    // Renew well before the grant stop boundary; short experimental grants use
    // their explicit stop instead of an unsafe late renewal.
    if(remaining<120000)return;
    this.renewTimer=setTimeout(()=>{
      if(epoch!==this.epoch||!this.grant||this.grant.id!==grant.id)return;
      this.renew().catch(()=>void this.stop().catch(()=>{}));
    },remaining-60000);
    this.renewTimer.unref?.();
  }
  async renew(){
    if(this.renewing)return this.renewing;
    if(typeof this.port?.renew!=='function'||!this.grant||!this.bridge)throw Error('Receiver renewal unavailable');
    const oldGrant=this.grant;
    const epoch=++this.epoch;
    const bridge=this.bridge;this.bridge=null;clearTimeout(this.timer);this.timer=null;clearTimeout(this.renewTimer);this.renewTimer=null;
    this.renewing=(async()=>{
      this.pendingBridge=bridge;
      this.localStopConfirmed=false;
      await bridge.stop({abort:true});
      this.pendingBridge=null;
      this.localStopConfirmed=true;
      const grant=await this.port.renew(oldGrant.id,oldGrant.binding,{localStopped:true});
      this.grant=grant;
      receiverGrant(grant,oldGrant.binding,this.now());
      if(epoch!==this.epoch||this.used.has(grant.id)||grant.fixture!==this.fixture)throw Error('Renewed receiver grant retired/replayed/profile mismatch');
      for(const [id,until] of this.used)if(until<=this.now())this.used.delete(id);
      this.used.set(grant.id,grant.expiresAtMs);this.grant=grant;
      await this.startBridge(grant,oldGrant.binding,epoch);
      return grant;
    })().catch(async error=>{
      this.lastFailure=error instanceof Error?error.message:'Receiver renewal failed';
      // Transient failure preserves explicit approval; retirement still fences reacquisition.
      this.statusChanged('retirement-uncertain');
      throw Error('Private media renewal refused');
    }).finally(()=>{this.renewing=null;});
    return this.renewing;
  }
  async stop(){++this.epoch;return this.retire();}
  // The authoritative broadcast ended, so the grant can no longer be retired on the
  // server. Drop the local reference without claiming settlement: the reservation
  // stays charged server-side, and the helper has already been stopped by the view.
  abandon(){
    this.retirementPending=false;this.grant=null;this.grantHadBridge=false;
    this.localStopConfirmed=undefined;this.pendingBridge=null;
    this.statusChanged('stopped');
  }
  async retire(){
    if(this.retiring)return this.retiring;
    const bridge=this.bridge||this.pendingBridge,grant=this.grant;
    this.bridge=null;clearTimeout(this.timer);this.timer=null;clearTimeout(this.renewTimer);this.renewTimer=null;
    const hadBridge=!!bridge||this.grantHadBridge===true;
    this.retiring=(async()=>{
      // The local-stop proof comes from a real stop of the owned helper (or from
      // the absence of any owned helper). A missing reference after a failed stop
      // is unknown, never a success.
      this.lastRetirementError="";
      let localStopped=hadBridge?this.localStopConfirmed===true:true;
      if(bridge){
        try{await bridge.stop({abort:true});localStopped=true;this.localStopConfirmed=true;this.pendingBridge=null;}
        catch(error){localStopped=bridge.localStopConfirmed===true;this.lastRetirementError=localStopped?"":String(error?.message||error).slice(0,240);this.localStopConfirmed=localStopped;this.pendingBridge=localStopped?null:bridge;}
      }else if(hadBridge&&this.localStopConfirmed!==true){
        localStopped=false;
      }
      if(grant){
        let confirmed=false;
        try{const receipt=await this.port.retire(grant.id,grant.binding,{localStopped});confirmed=localStopped&&(receipt?.confirmed===true||receipt?.accessRevoked===true);if(!confirmed&&receipt?.reason)this.lastRetirementError=String(receipt.reason).slice(0,240);}catch(error){this.lastRetirementError=String(error?.message||error).slice(0,240);}
        if(!confirmed){
          // Keep the grant and stay retryable: a later retirement may confirm once
          // the provider observes the user out of the room. Accounting is unchanged
          // and a new acquisition is blocked until this one is settled or expired.
          this.grant=grant;this.retirementPending=true;this.grantHadBridge=hadBridge;
          this.statusChanged('retirement-uncertain');
          throw Error('Media retirement unconfirmed; explicit reconciliation required'+(this.lastRetirementError?': '+this.lastRetirementError:''));
        }
      }
      this.grant=null;this.retirementPending=false;this.grantHadBridge=false;this.localStopConfirmed=undefined;this.pendingBridge=null;
      this.statusChanged('stopped');
    })();
    try{return await this.retiring;}finally{this.retiring=null;}
  }
}

// In-process trusted main/server adapter. Authentication and current-scope checks
// are mandatory callbacks. This is not an Internet transport or a provider API.
export function privateGrantPort(authority,authenticatedContext){
  return {
    ready:()=>authority.readiness().ready,
    async acquire(expected){
      const context=await authenticatedContext();
      if(!context||typeof context.isCurrent!=='function'||!context.isCurrent()||!sameBinding(context.binding,expected))throw Error('Authenticated media scope unavailable');
      const grant=await authority.issue(context);
      if(!context.isCurrent()){await authority.retire(grant.id,grant.binding);throw Error('Media scope changed during delivery');}
      return authority.claim(grant,context.binding,context.role);
    },
    async renew(id,binding,proof){
      const context=await authenticatedContext();
      if(!context||typeof context.isCurrent!=='function'||!context.isCurrent()||!sameBinding(context.binding,binding))throw Error('Authenticated media scope unavailable');
      const old=authority.info(id);
      if(!old||!['issued','claimed'].includes(old.state)||!sameBinding(old.binding,binding)||old.role!==context.role)throw Error('Only a current issued/claimed grant can be renewed');
      const retired=await authority.retire(id,binding,proof);
      if(retired?.confirmed!==true&&!(proof?.localStopped===true&&retired?.accessRevoked===true))throw Error('Grant renewal retirement unconfirmed');
      if(!context.isCurrent())throw Error('Authenticated media scope unavailable');
      const grant=await authority.issue({...context,renewal:true});
      if(!context.isCurrent()){await authority.retire(grant.id,grant.binding,{localStopped:true});throw Error('Media scope changed during delivery');}
      return authority.claim(grant,context.binding,context.role);
    },
    // Retirement is permitted for a retired session's exact opaque binding; it
    // can only stop/reconcile its own existing grant, never issue a fresh one.
    retire:(id,binding,proof)=>authority.retire(id,binding,proof),
  };
}
