import {EventEmitter} from 'node:events';
import {fileURLToPath} from 'node:url';
import {BASE} from './settings.mjs';
import {inspect,MAX_AU} from './protocol.mjs';
import {child,stop,write,finish,lines,cleanup,ffmpeg,surface} from './process.mjs';
const RAW_BYTES=1920*1080*4;
function rawHeader(generation,ordinal,size){
  const b=Buffer.alloc(32);b.write('UBF1');b.writeUInt32LE(size?1:0,4);b.writeBigUInt64LE(BigInt(generation),8);b.writeBigUInt64LE(BigInt(ordinal),16);b.writeUInt32LE(size,24);return b;
}
export class Player extends EventEmitter {
  constructor({surfaceFactory}={}){super();this.surfaceFactory=surfaceFactory;}
  stats={decoded:0,presented:0,decoderRestarts:0,paintErrors:0,uniquePixelSamples:0,stalePresentations:0};
  hashes=new Set();generation=0;pendingOperations=0;pendingBytes=0;chain=Promise.resolve();
  fail(e){if(this.failure)return;this.failure=e;this.emit('fault',e);}
  async start(){
    if(this.surface || this.stopping)throw Error('Player already used');
    this.surface=this.surfaceFactory?this.surfaceFactory():child(fileURLToPath(surface),['--present-framed','1920','1080']);
    this.emit('diagnostic',{event:'surfaceStart',pid:this.surface.pid});
    lines(this.surface.stdout,line=>{
      try{
        const e=JSON.parse(line);
        if(e.event!=='presented')this.emit('diagnostic',e);
        if(e.event==='presented'){
          if(e.generation!==this.generation){this.stats.stalePresentations++;return;}
          this.stats.presented++;
          if(this.hashes.size<256)this.hashes.add(e.pixelSampleHash);
          this.stats.uniquePixelSamples=this.hashes.size;
          clearTimeout(this.firstFrameTimer);
          this.emit('presented',e);
        }
        if(e.event==='paintError'){this.stats.paintErrors++;this.fail(Error('Native paint failed'));}
      }catch(e){this.fail(e);}
    });
    this.surface.done.then(r=>{if(!this.stopping)this.fail(Error(`Playback surface closed ${r.code}`));});
    this.needIDR=true;
  }
  serial(bytes,operation){
    if(this.stopping)return Promise.reject(Error('Player stopping'));
    if(this.pendingOperations>=2 || this.pendingBytes+bytes>MAX_AU*2)return Promise.reject(Error('Player operation/backpressure bound'));
    this.pendingOperations++;this.pendingBytes+=bytes;
    const task=this.chain.then(()=>operation());
    this.chain=task.catch(()=>{});
    return task.finally(()=>{this.pendingOperations--;this.pendingBytes-=bytes;});
  }
  async createDecoder(){
    const generation=++this.generation;
    await write(this.surface.stdin,rawHeader(generation,0,0));
    const p=this.decoder=child(ffmpeg,[...BASE,'-max_alloc','67108864','-threads','2','-max_pixels','2088960','-flags','low_delay','-probesize','32','-analyzeduration','0','-fpsprobesize','0','-f','h264','-i','pipe:0','-an','-vf','scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2','-pix_fmt','bgra','-fps_mode','passthrough','-threads','2','-f','rawvideo','pipe:1']);
    this.emit('diagnostic',{event:'decoderStart',pid:p.pid,generation});
    clearTimeout(this.firstFrameTimer);
    this.firstFrameTimer=setTimeout(()=>{if(this.decoder===p)this.fail(Error('No native presented frame within decoder 8-second startup bound'));},8000);
    p.pump=(async()=>{
      let frame=Buffer.allocUnsafe(RAW_BYTES),offset=0,ordinal=0;
      for await(const chunk of p.stdout){
        if(generation!==this.generation)break;
        let at=0;
        while(at<chunk.length){
          const n=Math.min(RAW_BYTES-offset,chunk.length-at);chunk.copy(frame,offset,at,at+n);offset+=n;at+=n;
          if(offset===RAW_BYTES){
            if(generation!==this.generation)return;
            this.stats.decoded++;
            await write(this.surface.stdin,Buffer.concat([rawHeader(generation,++ordinal,RAW_BYTES),frame]));
            offset=0;
          }
        }
      }
      if(offset && !p.discard)throw Error('Truncated decoded raw frame');
    })();
    p.pump.catch(e=>{if(!p.discard)this.fail(e);});
    p.done.then(r=>{
      this.emit('diagnostic',{event:'decoderExit',pid:p.pid,generation,code:r.code,stderr:p.stderrTail});
      if(!p.planned && this.decoder===p)this.fail(Error(`Decoder exited ${r.code}: ${p.stderrTail}`));
    });
  }
  accept(frame){
    if(!this.surface || this.stopping)return Promise.reject(Error('Player is not running'));
    if(!Buffer.isBuffer(frame.payload) || frame.payload.length>MAX_AU)return Promise.reject(Error('Decoder payload bound'));
    const info=inspect(frame.payload);
    if(!info.vcl || info.flags!==frame.flags || ((info.flags&1) && info.flags!==7))return Promise.reject(Error('Invalid decoder access unit'));
    if(this.pendingOperations>=2 || this.pendingBytes+frame.payload.length>MAX_AU*2)return Promise.reject(Error('Player operation/backpressure bound'));
    const payload=Buffer.from(frame.payload);
    return this.serial(payload.length,async()=>{
      if(this.failure)throw this.failure;
      if(this.needIDR && frame.flags!==7)return false;
      if(!this.decoder)await this.createDecoder();
      this.needIDR=false;await write(this.decoder.stdin,payload);return true;
    });
  }
  recover(){return this.serial(0,async()=>{
    clearTimeout(this.firstFrameTimer);++this.generation;
    const p=this.decoder;this.decoder=undefined;this.needIDR=true;
    if(p){p.planned=true;p.discard=true;await cleanup([()=>stop(p),()=>p.pump.catch(e=>{if(!p.discard)throw e;})]);}
    await write(this.surface.stdin,rawHeader(this.generation,0,0));
    this.stats.decoderRestarts++;
  });}
  stop({abort=false}={}){
    if(this.closeTask)return this.closeTask;
    this.stopping=true;clearTimeout(this.firstFrameTimer);
    this.closeTask=(async()=>{
      try { await cleanup([
        ()=>this.chain,
        async()=>{const p=this.decoder;if(!p)return;p.planned=true;if(abort || this.failure){p.discard=true;await stop(p);}else await finish(p);},
        async()=>{if(this.decoder)await this.decoder.pump.catch(e=>{if(!this.decoder.discard)throw e;});},
        ()=>finish(this.surface),
        ()=>stop(this.decoder),
        ()=>stop(this.surface),
      ]); } finally { this.localStopConfirmed = (!this.decoder || this.decoder.exitCodeObserved !== undefined) && (!this.surface || this.surface.exitCodeObserved !== undefined); }
      if(this.failure)throw this.failure;
    })();return this.closeTask;
  }
}
