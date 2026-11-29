// B-owned live-source adaptation of the existing S.3 Node TLS sender contract.
// Donor: server-media 8824e2a3526d23d3a82b0c2b65df9385ab6a9e1b.
import {EventEmitter} from 'node:events';
import {connect,checkServerIdentity} from 'node:tls';
import {isIP} from 'node:net';
import {readFileSync} from 'node:fs';
import {Mailbox,pack,sha256} from './protocol.mjs';
import {deadline,write,cleanup} from './process.mjs';

export class S3SourceAdapter extends EventEmitter {
  constructor(source,options){
    super();this.source=source;this.options=options;this.box=new Mailbox(()=>source.requestKeyframe());
    this.sequence=0n;this.stats={sent:0,keyframeRequests:0};
  }
  fail(e){
    if(this.failure)return;this.failure=e;this.box.clear();this.box.close();this.emit('state',{state:'error',code:'MEDIA_INGRESS_FAILED'});this.emit('fault',e);
    this.aborting=true;this.socket?.destroy();void this.source.stop({abort:true}).catch(x=>this.emit('cleanupFault',x));
  }
  start(){
    if(this.startTask || this.closing)return Promise.reject(Error('S3 adapter already used/stopped'));
    this.startTask=this.begin().catch(async e=>{
      this.startError=e;
      if(!this.cancelled)this.fail(e);
      this.aborting=true;this.socket?.destroy();this.box.clear();this.box.close();
      try{await cleanup([()=>this.source.stop({abort:true}),()=>this.pump,async()=>{if(this.closed && !await deadline(this.closed.then(()=>true),1000))throw Error('Startup socket cleanup deadline');}]);}
      finally{this.detach();}
      throw e;
    });return this.startTask;
  }
  detach(){if(this.onAU)this.source.off('accessUnit',this.onAU);if(this.onFault)this.source.off('fault',this.onFault);}
  async begin(){
    const o=this.options;
    const startupTimeoutMs=o.startupTimeoutMs??30000;
    if(!Number.isInteger(startupTimeoutMs) || startupTimeoutMs<100 || startupTimeoutMs>60000)throw Error('S.3 startup deadline must be 100–60000ms');
    const startupDeadline=performance.now()+startupTimeoutMs,remaining=()=>Math.max(1,startupDeadline-performance.now());
    if(!o.host || !Number.isInteger(o.port) || o.port<1 || o.port>65535 || !o.ca || !o.cert || !o.key)throw Error('Explicit mTLS endpoint and certificate files required');
    const identity=o.servername||o.host;
    const tls={host:o.host,port:o.port,ca:readFileSync(o.ca),cert:readFileSync(o.cert),key:readFileSync(o.key),minVersion:'TLSv1.3',maxVersion:'TLSv1.3',rejectUnauthorized:true};
    if(isIP(identity))tls.checkServerIdentity=(_host,cert)=>checkServerIdentity(identity,cert);else tls.servername=identity;
    const socket=this.socket=connect(tls);
    let secureResolve,secureReject,readyResolve,readyReject;
    const secure=new Promise((r,j)=>{secureResolve=r;secureReject=j;});
    const ready=new Promise((r,j)=>{readyResolve=r;readyReject=j;});ready.catch(()=>{});
    this.abortStartup=()=>{const e=Error('S3 start cancelled');secureReject(e);readyReject(e);};
    socket.once('secureConnect',()=>{if(socket.authorized)secureResolve(true);else secureReject(Error('Relay TLS authorization failed'));});
    socket.on('error',e=>{secureReject(e);readyReject(e);if(!this.cancelled)this.fail(e);});
    socket.on('close',()=>{const e=Error('Relay disconnected before STOP/drain');secureReject(e);readyReject(e);if(!this.stopSent && !this.aborting)this.fail(e);});
    let pending=Buffer.alloc(0);
    socket.on('end',()=>{if(this.cancelled)return;if(pending.length)this.fail(Error('Truncated S.3 control frame'));else if(!this.stopSent && !this.aborting)this.fail(Error('Relay ended before STOP'));else socket.end();});
    socket.on('data',chunk=>{
      if(this.cancelled)return;
      try{
        if(pending.length+chunk.length>4096)throw Error('S.3 control buffer bound');
        pending=Buffer.concat([pending,chunk]);
        while(pending.length>=64){
          const h=pending.subarray(0,64),type=h[4];
          // Native S.4 zero-initializes the hash of empty control payloads.
          const digest=h.subarray(28,60),emptyHash=sha256(Buffer.alloc(0));
          if(h.toString('ascii',0,4)!=='US31' || ![2,4,5].includes(type) || h[5] || h.readUInt16LE(6) || h.readUInt32LE(24) || h.readUInt32LE(60) || (!digest.equals(Buffer.alloc(32)) && !digest.equals(emptyHash)))throw Error('Invalid S.3 control frame');
          pending=Buffer.from(pending.subarray(64));
          if(type===2){if(this.ready)throw Error('Duplicate READY');this.ready=true;readyResolve(true);this.emit('state',{state:'ready'});}
          else if(type===4){if(!this.ready)throw Error('KEYFRAME before READY');this.stats.keyframeRequests++;this.source.requestKeyframe();this.emit('keyframeRequest');}
          else {if(!this.stopSent)throw Error('Relay requested STOP');socket.end();}
        }
      }catch(e){readyReject(e);this.fail(e);}
    });
    this.closed=new Promise(r=>socket.once('close',r));
    if(!await deadline(secure,Math.min(3000,remaining())))throw Error('TLS handshake deadline');
    if(this.closing)throw Error('S3 start cancelled');
    const hello=Buffer.alloc(16);[1920,1080,this.source.c.fps,1].forEach((n,i)=>hello.writeUInt32LE(n,i*4));
    await write(socket,pack({type:1,sequence:0,timestampUs:0,payload:hello}),Math.min(2000,remaining()));
    if(!await deadline(ready,remaining()))throw Error('S.3 READY/startup deadline');
    if(this.closing)throw Error('S3 start cancelled');
    this.onAU=f=>{try{if(!this.failure)this.box.push({...f,payload:Buffer.from(f.payload)});}catch(e){this.fail(e);}};
    this.onFault=e=>this.fail(e);this.source.on('accessUnit',this.onAU);this.source.on('fault',this.onFault);
    this.pump=(async()=>{
      for(;;){const f=await this.box.take();if(!f)break;if(this.failure)throw this.failure;await write(socket,pack(f),2000);this.sequence=f.sequence;this.stats.sent++;this.emit('sent',{sequence:Number(f.sequence),sha256:sha256(f.payload).toString('hex'),flags:f.flags});}
    })().catch(e=>this.fail(e));
    if(!await deadline(this.source.start().then(()=>true),remaining()))throw Error('Source startup deadline');
    if(this.failure)throw this.failure;if(this.closing)throw Error('S3 start cancelled');this.startComplete=true;this.emit('state',{state:'streaming'});
  }
  stop({abort=false}={}){
    if(this.closeTask)return this.closeTask;this.closing=true;this.aborting=abort||!!this.failure;
    if(!this.startComplete){this.cancelled=true;this.aborting=true;this.abortStartup?.();}
    if(this.aborting)this.socket?.destroy();
    this.closeTask=(async()=>{
      let cleanupError;
      try{await cleanup([
        ()=>this.startTask?.catch(e=>{if(!this.cancelled)this.startError??=e;}),
        ()=>this.source.stop({abort:this.aborting}),
        async()=>{this.box.close();await this.pump;},
        async()=>{
          if(this.socket && !this.aborting && !this.failure && this.ready){
            const sequence=this.source.sequence>this.sequence?this.source.sequence+1n:this.sequence+1n;
            await write(this.socket,pack({type:5,sequence,timestampUs:0,payload:Buffer.alloc(0)}));this.stopSent=true;
            if(!await deadline(this.closed.then(()=>true),3000))throw Error('S.3 STOP close deadline');
          }
        },
      ]);}catch(e){cleanupError=e;}
      this.box.clear();this.socket?.destroy();
      this.detach();
      if(this.failure)throw this.failure;if(cleanupError)throw cleanupError;
      this.emit('state',{state:'stopped'});
    })();return this.closeTask;
  }
}
