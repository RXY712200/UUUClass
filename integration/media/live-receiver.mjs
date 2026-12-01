import {receiverGrant,sameBinding} from './live-grants.mjs';

// Node main only. The port must authenticate the caller and derive binding from
// current server records, never from renderer-supplied IDs. No product port is
// registered until account, issuer, retirement and settlement are approved.
export class GrantedReceiver {
  constructor({port,bridgeFactory,sdkDirectory,approved=false,fixture=false,now=Date.now,onStatus=()=>{}}={}){
    Object.assign(this,{port,bridgeFactory,sdkDirectory,approved,fixture,now,onStatus});
    this.epoch=0;this.used=new Set();this.status='disabled';
  }
  statusChanged(status){this.status=status;this.onStatus(status);}
  async start(binding){
    if(this.starting)throw Error('Receiver start already pending');
    this.starting=true;
    try{return await this.begin(binding);}finally{this.starting=false;}
  }
  async begin(binding){
    const epoch=++this.epoch;
    await this.retire();
    if(epoch!==this.epoch)throw Error('Receiver start retired');
    if(!this.approved||!this.port||this.port.ready?.()!==true||typeof this.bridgeFactory!=='function'||!this.sdkDirectory)throw Error('Approved private media grant path unavailable');
    if(this.fixture&&this.bridgeFactory.syntheticOnly!==true)throw Error('Synthetic grants require a synthetic bridge');
    this.statusChanged('grant-pending');
    let grant;
    try{
      grant=await this.port.acquire(binding);
      // Retain even malformed deliveries for private retirement; never log them.
      this.grant=grant;
      receiverGrant(grant,binding,this.now());
      if(epoch!==this.epoch||this.used.has(grant.id)||grant.fixture!==this.fixture)throw Error('Receiver grant retired/replayed/profile mismatch');
      this.used.add(grant.id);
      await this.startBridge(grant,binding,epoch);
    }catch(error){
      this.lastFailure=error instanceof Error?error.message:'Receiver failure';
      // Keep the concrete refusal reason; retirement uncertainty must not mask it.
      try{await this.retire();}catch{}
      throw Error('Private media receiver start refused: '+String(this.lastFailure).slice(0,180));
    }
  }
  async startBridge(grant,binding,epoch){
    const bridge=this.bridge=this.bridgeFactory({maxMs:Math.min(3600000,grant.stopAtMs-this.now())});
    const current=()=>epoch===this.epoch&&this.bridge===bridge&&sameBinding(this.grant?.binding,binding);
    bridge.on('nativeState',e=>{if(current())this.statusChanged(e.code===101?'room-joined':'helper-ready');});
    bridge.on('nativeStream',e=>{if(current())this.statusChanged(e.active?'stream-bound':'stream-unbound');});
    bridge.on('presented',()=>{if(current())this.statusChanged(this.fixture?'playing-synthetic':'playing');});
    bridge.on('fault',()=>{if(current())void this.stop().catch(()=>{});});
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
      let localStopped=true;
      try{await bridge.stop({abort:true});}catch{localStopped=false;}
      if(!localStopped)throw Error('Local receiver stop unconfirmed');
      const grant=await this.port.renew(oldGrant.id,oldGrant.binding,{localStopped:true});
      receiverGrant(grant,oldGrant.binding,this.now());
      if(epoch!==this.epoch||this.used.has(grant.id)||grant.fixture!==this.fixture)throw Error('Renewed receiver grant retired/replayed/profile mismatch');
      this.used.add(grant.id);this.grant=grant;
      await this.startBridge(grant,oldGrant.binding,epoch);
      return grant;
    })().catch(async error=>{
      this.lastFailure=error instanceof Error?error.message:'Receiver renewal failed';
      this.approved=false;
      this.statusChanged('retirement-uncertain');
      throw Error('Private media renewal refused');
    }).finally(()=>{this.renewing=null;});
    return this.renewing;
  }
  async stop(){++this.epoch;return this.retire();}
  async retire(){
    if(this.retiring)return this.retiring;
    const bridge=this.bridge,grant=this.grant;this.bridge=null;clearTimeout(this.timer);this.timer=null;clearTimeout(this.renewTimer);this.renewTimer=null;
    this.retiring=(async()=>{
      let localStopped=true;
      try{if(bridge)await bridge.stop({abort:true});}catch{localStopped=false;}
      if(grant){
        let confirmed=false;
        try{confirmed=(await this.port.retire(grant.id,grant.binding,{localStopped}))?.confirmed===true;}catch{}
        if(!confirmed){
          // Keep the grant and stay retryable: a later retirement may confirm once
          // the provider observes the user out of the room. Accounting is unchanged
          // and a new acquisition is blocked until this one is settled or expired.
          this.grant=grant;this.retirementPending=true;
          this.statusChanged('retirement-uncertain');
          throw Error('Media retirement unconfirmed; explicit reconciliation required');
        }
      }
      this.grant=null;this.retirementPending=false;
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
      return authority.renew(id,binding,proof);
    },
    // Retirement is permitted for a retired session's exact opaque binding; it
    // can only stop/reconcile its own existing grant, never issue a fresh one.
    retire:(id,binding,proof)=>authority.retire(id,binding,proof),
  };
}
