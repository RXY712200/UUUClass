import {sha256,MAX_AU} from './protocol.mjs';
export const RTC_HEADER=80;
export function rtcPacket({type=3,flags=0,generation=1n,sequence=0n,timestampUs=0n,stream=1n,status=0,payload=Buffer.alloc(0)}){
  if(!Buffer.isBuffer(payload) || payload.length>MAX_AU)throw Error('RTC IPC payload bound');
  const h=Buffer.alloc(RTC_HEADER);h.write('UR47');h[4]=type;h[5]=flags;
  h.writeBigUInt64LE(BigInt(generation),8);h.writeBigUInt64LE(BigInt(sequence),16);h.writeBigUInt64LE(BigInt(timestampUs),24);h.writeBigUInt64LE(BigInt(stream),32);
  h.writeUInt32LE(payload.length,40);h.writeUInt32LE(status,44);sha256(payload).copy(h,48);return Buffer.concat([h,payload]);
}
export class RTCReader {
  pending=Buffer.alloc(0);
  constructor(consume){this.consume=consume;}
  push(chunk){
    if(this.pending.length+chunk.length>MAX_AU+RTC_HEADER+65536)throw Error('RTC IPC staging bound');
    this.pending=Buffer.concat([this.pending,chunk]);
    while(this.pending.length>=RTC_HEADER){
      const h=this.pending,size=h.readUInt32LE(40);
      if(h.toString('ascii',0,4)!=='UR47' || h[6] || h[7] || ![1,2,3,4,5,7].includes(h[4]) || h[5]>7 || size>MAX_AU)throw Error('Invalid RTC IPC header');
      if(this.pending.length<RTC_HEADER+size)break;
      const payload=Buffer.from(this.pending.subarray(RTC_HEADER,RTC_HEADER+size));
      if(!sha256(payload).equals(h.subarray(48,80)))throw Error('RTC IPC digest mismatch');
      const f={type:h[4],flags:h[5],generation:h.readBigUInt64LE(8),sequence:h.readBigUInt64LE(16),timestampUs:h.readBigUInt64LE(24),stream:h.readBigUInt64LE(32),status:h.readUInt32LE(44),payload};
      this.pending=Buffer.from(this.pending.subarray(RTC_HEADER+size));this.consume(f);
    }
  }
  end(){if(this.pending.length)throw Error('Truncated RTC IPC output');}
}
export function privateSession(config){
  const parts=[];
  for(const [key,max] of [['appId',256],['roomId',256],['userId',256],['token',8192],['streamId',256],['publisherUserId',256]]){
    const text=config[key];if(typeof text!=='string' || !text || text.includes('\0'))throw Error('Private receiver configuration invalid');
    const b=Buffer.from(text,'utf8');if(b.length>max)throw Error('Private receiver configuration bound');const h=Buffer.alloc(4);h.writeUInt32LE(b.length);parts.push(h,b);
  }
  if(!Number.isInteger(config.maxSeconds)||config.maxSeconds<1||config.maxSeconds>3600)throw Error('Receiver duration bound');
  const seconds=Buffer.alloc(4);seconds.writeUInt32LE(config.maxSeconds);return Buffer.concat([...parts,seconds]);
}
