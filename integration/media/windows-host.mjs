import {EventEmitter} from 'node:events';
import {LocalMediaController} from '../../modules/local-screen-media/src/electron-adapter.mjs';
import {ScreenSource} from '../../modules/local-screen-media/src/source.mjs';
import {S3SourceAdapter} from '../../modules/local-screen-media/src/s3-adapter.mjs';
import {probeBackends} from '../../modules/local-screen-media/src/settings.mjs';
import {WindowsRTCBridge} from '../../modules/local-screen-media/src/rtc-bridge.mjs';
import {EncodedReceiver} from '../../modules/local-screen-media/src/receiver.mjs';
import {Player} from '../../modules/local-screen-media/src/player.mjs';
import {EmbeddedSurface} from './embedded-surface.mjs';
import {GrantedReceiver} from './live-receiver.mjs';
import {sameBinding} from './live-grants.mjs';

export class TeacherScreenSource extends EventEmitter {
  constructor(){super();this.catalog=new LocalMediaController();}
  sources(){return this.catalog.displaySources();}
  async start(token,ingress){
    const config=this.catalog.catalog.get(token);if(!config)throw Error('Explicit current source required');
    if(this.sender)throw Error('One encoder only');
    const backend=(await probeBackends()).selected;
    if(!backend)throw Error('H.264 encoder unavailable');
    const source=new ScreenSource(config,backend),sender=new S3SourceAdapter(source,ingress);this.sender=sender;
    sender.on('fault',e=>this.emit('fault',e));await sender.start();
  }
  get activeDisplay(){const s=this.sender?.source;return s?.running&&!s.closing&&!s.failure&&s.c.source==='display'?{device:s.selection.device,identity:s.selection.identity}:null;}
  async stopCapture(){await this.sender?.source?.stop();}
  async stop(){const sender=this.sender;this.sender=null;if(sender)await sender.stop();}
}
// Main-only receiver. No token/config travels through renderer preload.
export class StudentMedia {
  constructor({present,helperPath,leaseMs=6000,privateLive,onStatus,onDiagnostic}={}){
    this.present=present;this.helperPath=helperPath;this.leaseMs=leaseMs;this.serial=Promise.resolve();this.onStatus=onStatus;
    if(privateLive){
      const custom=privateLive.bridgeFactory;
      const bridgeFactory=({maxMs,binding})=>{
        const presentBound=frame=>present({...frame,mediaBinding:binding});
        if(custom)return custom({maxMs,binding,present:presentBound});
        return new WindowsRTCBridge({
          helperPath,maxMs,
          receiver:new EncodedReceiver({player:new Player({surfaceFactory:()=>new EmbeddedSurface(presentBound)})}),
        });
      };
      if(custom?.syntheticOnly===true)bridgeFactory.syntheticOnly=true;
      this.live=new GrantedReceiver({...privateLive,bridgeFactory,onDiagnostic,onStatus:status=>{this.status=status;this.onStatus?.(status);}});
    }
  }
  get lastFailure(){return this.live?.lastFailure||"";}
  apply(view){
    if(view?.authenticated!==false)this.lastAt=performance.now();
    const revision=this.revision=(this.revision||0)+1;
    if(view?.mustStop||!view?.assignment||view.mode==='no-room')void this.live?.stop().catch(()=>{});
    this.serial=this.serial.catch(()=>{}).then(()=>revision===this.revision?this.update(view):undefined);return this.serial;
  }
  async update(view){
    if(view?.authenticated!==false)this.lastAt=performance.now();
    if(view?.mustStop||!view?.assignment){
      // A teacher-ended broadcast can no longer be retired on the server. Attempt the
      // normal stop once; if the scope is already gone, drop the local reference
      // without claiming settlement (the reservation stays charged server-side).
      // Never abandon while the owned helper's local stop is unconfirmed.
      const ended=["stopping","stopped","cleanup-uncertain","media-failed"].includes(view?.state);
      if(this.live?.retirementPending){
        // Only a confirmed local stop (or the absence of any owned helper) permits
        // dropping the pending grant; otherwise the helper may still be running.
        if(ended && (!this.live.grantHadBridge || this.live.localStopConfirmed===true)) this.live.abandon();
        await this.stop();return;
      }
      try{await this.stop();}
      catch(error){
        if(ended && this.live && (!this.live.grantHadBridge || this.live.localStopConfirmed===true)) this.live.abandon();
        else throw error;
      }
      return;
    }
    // No real RTC grant/credentials exist in the initial composition contract.
    // Never silently substitute the synthetic fixture for teacher video.
    if(view.mode==='no-room'){await this.live?.stop();this.status='assigned-no-room';return;}
    if(view?.authenticated===false)return;
    if(this.live){
      // Repeated identical views never restart a healthy receiver. A real
      // assignment/worker/subscription change yields a different authoritative
      // binding and follows the retire-then-reacquire lifecycle.
      if(this.live.starting)return;
      if(this.live.bridge&&sameBinding(this.live.grant?.binding,view.privateBinding))return;
      await this.live.start(view.privateBinding);return;
    }
    throw Error('Live receiver grant provisioning not established');
  }
  async fixtureStart({broadcast,generation,maxMs=12000}){
    await this.stop();this.lastAt=performance.now();this.key=`${broadcast}:${generation}`;
    const player=new Player({surfaceFactory:()=>new EmbeddedSurface(this.present)});
    const receiver=new EncodedReceiver({player});
    this.bridge=new WindowsRTCBridge({helperPath:this.helperPath,receiver,maxMs});
    this.bridge.on('presented',()=>{this.status='playing-fixture';});
    this.bridge.on('fault',()=>{this.status='media-failed';});
    this.status='fixture-helper-starting';await this.bridge.start();this.status='fixture-helper-ready';
  }
  fixtureFrame(frame,key){return key===this.key&&this.bridge?.offerFixtureAU(frame);}
  async tick(){if((this.bridge||this.live)&&performance.now()-this.lastAt>this.leaseMs)await this.stop();}
  async stop(){const b=this.bridge;this.bridge=null;this.key=null;this.status='stopped';try{if(b)await b.stop({abort:true});}finally{await this.live?.stop();}}
}
