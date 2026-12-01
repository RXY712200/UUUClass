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
  sources(){return this.catalog.sources();}
  async start(token,ingress){
    const config=this.catalog.catalog.get(token);if(!config)throw Error('Explicit current source required');
    if(this.sender)throw Error('One encoder only');
    const backend=(await probeBackends()).selected;
    if(!backend)throw Error('H.264 encoder unavailable');
    const source=new ScreenSource(config,backend),sender=new S3SourceAdapter(source,ingress);this.sender=sender;
    sender.on('fault',e=>this.emit('fault',e));await sender.start();
  }
  async stopCapture(){await this.sender?.source?.stop();}
  async stop(){const sender=this.sender;this.sender=null;if(sender)await sender.stop();}
}
// Main-only receiver. No token/config travels through renderer preload.
export class StudentMedia {
  constructor({present,helperPath,leaseMs=6000,privateLive,onStatus}={}){
    this.present=present;this.helperPath=helperPath;this.leaseMs=leaseMs;this.serial=Promise.resolve();this.onStatus=onStatus;
    if(privateLive){
      const custom=privateLive["bridgeFactory"];const bridgeFactory=custom?(options=>custom({...options,present})):(({maxMs})=>new WindowsRTCBridge({helperPath,receiver:new EncodedReceiver({player:new Player({surfaceFactory:()=>new EmbeddedSurface(present)})}),maxMs}));
      if(custom?.syntheticOnly===true)bridgeFactory.syntheticOnly=true;
      this.live=new GrantedReceiver({...privateLive,bridgeFactory,onStatus:status=>{this.status=status;this.onStatus?.(status);}});
    }
  }
  apply(view){
    const revision=this.revision=(this.revision||0)+1;
    if(view?.mustStop||!view?.assignment||view.mode==='no-room')void this.live?.stop().catch(()=>{});
    this.serial=this.serial.catch(()=>{}).then(()=>revision===this.revision?this.update(view):undefined);return this.serial;
  }
  async update(view){
    this.lastAt=performance.now();
    if(view?.mustStop||!view?.assignment){await this.stop();return;}
    // No real RTC grant/credentials exist in the initial composition contract.
    // Never silently substitute the synthetic fixture for teacher video.
    if(view.mode==='no-room'){await this.live?.stop();this.status='assigned-no-room';return;}
    if(this.live){
      // Generation-only differences describe the same live subscription; tearing
      // the receiver down for them would retire an already-issued grant in a loop.
      const current=this.live.grant?.binding,next=view.privateBinding;
      const sameSubscription=current&&next&&["classroomId","sessionId","participantId","broadcastId"].every(k=>current[k]===next[k]);
      if(this.live.bridge&&sameSubscription)return;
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
