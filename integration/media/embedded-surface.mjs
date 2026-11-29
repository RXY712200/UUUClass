import {EventEmitter} from 'node:events';
import {Writable,PassThrough} from 'node:stream';
// UBF1 sink for the existing B Player. One decoded frame waits for one canvas ACK.
export class EmbeddedSurface extends EventEmitter {
  constructor(present,{timeoutMs=1000}={}){
    super();this.stdout=new PassThrough();this.stderrTail='';this.generation=0;
    this.done=new Promise(resolve=>this.resolve=resolve);
    this.stdin=new Writable({highWaterMark:1920*1080*4+32,write:(buffer,_,callback)=>{
      void this.consume(buffer,present,timeoutMs).then(()=>callback(),callback);
    },final:callback=>{this.end(0);callback();}});
    this.stdin.on('error',()=>this.end(1));
  }
  async consume(buffer,present,ms){
    if(buffer.length<32||buffer.toString('ascii',0,4)!=='UBF1')throw Error('UBF1 presentation header');
    const size=buffer.readUInt32LE(24),generation=Number(buffer.readBigUInt64LE(8)),ordinal=Number(buffer.readBigUInt64LE(16));
    if(!size){this.generation=Math.max(this.generation,generation);return;}
    if(size!==1920*1080*4||buffer.length!==size+32)throw Error('Presentation frame bound');
    if(generation<this.generation)return;this.generation=generation;
    let timer;
    try{await Promise.race([present({generation,decodedOrdinal:ordinal,width:1920,height:1080,bgra:buffer.subarray(32)}),new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('Student render acknowledgment deadline')),ms))]);}
    finally{clearTimeout(timer);}
    if(generation!==this.generation)return;
    this.stdout.write(JSON.stringify({event:'presented',generation,decodedOrdinal:ordinal,pixelSampleHash:buffer.readUInt32LE(32),presentation:'embedded-canvas-ack'})+'\n');
  }
  end(code){if(this.exitCodeObserved!==undefined)return;this.exitCodeObserved=code;this.stdout.end();this.resolve({code});}
  kill(){this.stdin.destroy();this.end(0);}
}
