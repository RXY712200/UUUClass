import {EventEmitter} from 'node:events';
import {LocalMediaController} from '../../modules/local-screen-media/src/electron-adapter.mjs';
import {ScreenSource} from '../../modules/local-screen-media/src/source.mjs';
import {S3SourceAdapter} from '../../modules/local-screen-media/src/s3-adapter.mjs';
import {probeBackends} from '../../modules/local-screen-media/src/settings.mjs';
import {WindowsRTCBridge} from '../../modules/local-screen-media/src/rtc-bridge.mjs';
import {EncodedReceiver} from '../../modules/local-screen-media/src/receiver.mjs';
import {Player} from '../../modules/local-screen-media/src/player.mjs';
import {EmbeddedSurface} from './embedded-surface.mjs';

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
  constructor({present,helperPath,leaseMs=6000}){this.present=present;this.helperPath=helperPath;this.leaseMs=leaseMs;this.serial=Promise.resolve();}
  apply(view){this.serial=this.serial.catch(()=>{}).then(()=>this.update(view));return this.serial;}
  async update(view){
    this.lastAt=performance.now();
    if(view?.mustStop||!view?.assignment){await this.stop();return;}
    // No real RTC grant/credentials exist in the initial composition contract.
    // Never silently substitute the synthetic fixture for teacher video.
    if(view.mode==='no-room'){this.status='assigned-no-room';return;}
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
  async tick(){if(this.bridge&&performance.now()-this.lastAt>this.leaseMs)await this.stop();}
  async stop(){const b=this.bridge;this.bridge=null;this.key=null;this.status='stopped';if(b)await b.stop({abort:true});}
}
