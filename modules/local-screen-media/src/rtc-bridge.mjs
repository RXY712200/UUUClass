import {EventEmitter} from 'node:events';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {EncodedReceiver} from './receiver.mjs';
import {Mailbox} from './protocol.mjs';
import {rtcPacket,RTCReader,privateSession} from './rtc-ipc.mjs';
import {child,write,deadline,stop,cleanup,runtime} from './process.mjs';

// Main/helper-only API. Never expose sessionConfig or SDK paths through preload.
export class WindowsRTCBridge extends EventEmitter {
  constructor({helperPath=fileURLToPath(runtime.receiver),receiver=new EncodedReceiver(),maxMs=12000,fixtureWriterDelay=0}={}){
    super();if(!Number.isInteger(maxMs)||maxMs<500||maxMs>3600000)throw Error('Native helper lifetime bound');
    this.helperPath=helperPath;this.receiver=receiver;this.maxMs=maxMs;this.fixtureWriterDelay=fixtureWriterDelay;
    this.fixtureGeneration=1n;
    this.frames=new Mailbox(()=>this.requestKeyframe());this.controls=new Map();this.stats={offered:0,nativeAUs:0,retiredPackets:0};
    receiver.requestKeyframe=()=>this.requestKeyframe();receiver.box.requestKeyframe=()=>this.requestKeyframe();
    receiver.on('fault',e=>this.fail(e));receiver.on('state',e=>this.emit('state',e));receiver.on('presented',e=>this.emit('presented',e));receiver.on('diagnostic',e=>this.emit('diagnostic',e));
  }
  fail(e){if(this.failure)return;this.failure=e;this.frames.clear();this.frames.close();this.wake?.();this.emit('fault',e);void this.stop({abort:true}).catch(()=>{});}
  requestKeyframe(){
    if(!this.closing){this.controls.set(4,{type:4});this.wake?.();}
    this.emit('keyframeRequest');
  }
  start(options={}){
    if(this.started)return Promise.reject(Error('Receiver helper already used'));this.started=true;
    this.startTask=this.begin(options).catch(e=>{if(!this.startCancelled)this.fail(e);throw e;});return this.startTask;
  }
  async begin({mode='fixture',sessionConfig,sdkDirectory,allowRoomJoin=false}){
    if(mode!=='fixture' && mode!=='sdk')throw Error('Receiver mode invalid');
    if(mode==='sdk' && allowRoomJoin!==true)throw Error('Host authorization for RTC room join required');
    if(!existsSync(this.helperPath))throw Error('Windows RTC helper unavailable; build against the external pinned SDK');
    const args=[mode==='fixture'?'--fixture':'--sdk-receiver','--max-ms',String(this.maxMs)];
    let secret;
    if(mode==='sdk'){
      if(typeof sdkDirectory!=='string' || !sdkDirectory)throw Error('Trusted external SDK directory required');
      secret=privateSession(sessionConfig);args.push('--allow-room-join','--sdk-dir',sdkDirectory);
    }else if(this.fixtureWriterDelay)args.push('--fixture-writer-delay-ms',String(this.fixtureWriterDelay));
    await this.receiver.start();
    if(this.closing){secret?.fill(0);throw Error('Receiver start cancelled');}
    const p=this.process=child(this.helperPath,args);this.emit('diagnostic',{event:'rtcHelperStart',pid:p.pid,mode});
    const lifetime=mode==='sdk'?Math.min(this.maxMs,sessionConfig.maxSeconds*1000):this.maxMs;
    this.lifeTimer=setTimeout(()=>{this.fail(Error('RTC helper lifetime deadline'));void stop(p).catch(()=>{});},lifetime);
    let readyResolve,readyReject;const ready=new Promise((r,j)=>{readyResolve=r;readyReject=j;});ready.catch(()=>{});
    this.cancelStart=()=>readyReject(Error('Receiver start cancelled'));
    const parser=new RTCReader(f=>{
      if(f.type===1){this.emit('nativeState',{code:f.status});readyResolve(true);}
      else if(f.type===2){
        if(f.stream!==1n || f.generation>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Native stream status binding invalid');
        if(this.latestGeneration===undefined || f.generation>this.latestGeneration){this.latestGeneration=f.generation;this.receiver.retireCurrentStream();}
        this.emit('nativeStream',{stream:f.stream.toString(),generation:f.generation.toString(),active:f.status===1});
      }
      else if(f.type===4)this.requestKeyframe();
      else if(f.type===5){this.donePacket=true;if(f.status)throw Error('Native RTC helper reported failure');}
      else if(f.type===3){
        if(f.stream!==1n || f.generation>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Native RTC stream binding invalid');
        this.stats.nativeAUs++;
        if(this.latestGeneration!==undefined && f.generation<this.latestGeneration){this.stats.retiredPackets++;return;}
        this.latestGeneration=f.generation;
        this.receiver.push({...f,epoch:Number(f.generation)});
      }else throw Error('Unexpected native RTC output');
    });
    p.stdout.on('data',b=>{try{parser.push(b);}catch(e){this.fail(e);}});
    p.done.then(r=>{clearTimeout(this.lifeTimer);if(this.abortExpected){readyReject(Error('Receiver start cancelled'));return;}try{parser.end();if(r.code!==0 || !this.donePacket)throw Error(`RTC helper exit ${r.code} without successful STOP`);}catch(e){readyReject(e);this.fail(e);}});
    this.writer=(async()=>{
      for(;;){
        let f;
        if(this.controls.size){const [key,value]=this.controls.entries().next().value;this.controls.delete(key);f=value;}
        else if(this.frames.queue.length)f=await this.frames.take();
        else if(this.closing || this.failure)break;
        else {await new Promise(r=>this.wake=r);this.wake=undefined;continue;}
        if(this.failure)throw this.failure;
        await write(p.stdin,rtcPacket(f));
      }
    })().catch(e=>this.fail(e));
    try{
      if(!await deadline(ready,2500))throw Error('Native RTC helper readiness deadline');
      if(this.closing)throw Error('Receiver start cancelled');
      if(secret)await write(p.stdin,rtcPacket({type:7,payload:secret}));
      this.startComplete=true;
    }finally{secret?.fill(0);}
  }
  offerFixtureAU(frame){
    if(!this.process || this.closing || this.failure)return false;
    this.stats.offered++;const accepted=this.frames.push({...frame,generation:this.fixtureGeneration,stream:1n,payload:Buffer.from(frame.payload)});this.wake?.();return accepted;
  }
  selectFixtureStream(generation){
    if(this.closing)throw Error('Receiver closing');this.fixtureGeneration=BigInt(generation);this.frames.clear();this.controls.set(2,{type:2,generation:this.fixtureGeneration,stream:1n});this.wake?.();
  }
  stop({abort=false}={}){
    if(this.closeTask)return this.closeTask;this.closing=true;if(abort||this.failure)this.frames.clear();this.frames.close();this.wake?.();
    if(!this.startComplete){this.startCancelled=true;this.cancelStart?.();abort=true;}
    this.abortExpected=abort&&!this.failure;
    this.closeTask=(async()=>{
      let error;
      try{await cleanup([
        ()=>this.startTask?.catch(e=>{if(!this.startCancelled)throw e;}),
        ()=>this.writer,
        async()=>{if(!this.process)return;if(abort || this.failure){await stop(this.process);return;}await write(this.process.stdin,rtcPacket({type:5}));this.process.stdin.end();if(!await deadline(this.process.done.then(()=>true),4000))throw Error('Native RTC shutdown deadline');},
        ()=>stop(this.process),
        ()=>this.receiver.stop({abort:abort||!!this.failure}),
      ]);}catch(e){error=e;}
      this.localStopConfirmed = (!this.process || this.process.exitCodeObserved !== undefined) && this.receiver.localStopConfirmed === true;
      clearTimeout(this.lifeTimer);this.frames.clear();this.controls.clear();if(this.failure)throw this.failure;if(error)throw error;
    })();return this.closeTask;
  }
}
