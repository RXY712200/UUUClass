import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {child,stop,surface,lines,deadline,write,sleep} from '../src/process.mjs';
const p=child(fileURLToPath(surface),['--present-framed','32','18']);const events=[];let resolveReady,resolveFrame;
const ready=new Promise(r=>resolveReady=r);
lines(p.stdout,l=>{const e=JSON.parse(l);events.push(e);if(e.event==='ready')resolveReady();if(e.event==='presented')resolveFrame?.(e);console.log(JSON.stringify(e));});
function packet(generation,ordinal,color){
  const payload=color?Buffer.alloc(32*18*4):Buffer.alloc(0);if(color)for(let i=0;i<payload.length;i+=4)payload.set(color,i);
  const h=Buffer.alloc(32);h.write('UBF1');h.writeUInt32LE(color?1:0,4);h.writeBigUInt64LE(BigInt(generation),8);h.writeBigUInt64LE(BigInt(ordinal),16);h.writeUInt32LE(payload.length,24);return Buffer.concat([h,payload]);
}
try{
  assert.notEqual(await deadline(ready.then(()=>true),2000),null);
  let frame=new Promise(r=>resolveFrame=r);await write(p.stdin,packet(1,1,[0,0,255,255]));assert.equal((await deadline(frame,1000))?.generation,1);
  await write(p.stdin,packet(2,0));await write(p.stdin,packet(1,0));await write(p.stdin,packet(1,2,[0,255,0,255]));await sleep(30);
  assert.equal(events.filter(e=>e.event==='presented').length,1,'Old generation must not present after reset');
  frame=new Promise(r=>resolveFrame=r);await write(p.stdin,packet(2,1,[255,0,0,255]));const e=await deadline(frame,1000);
  assert.equal(e.generation,2);assert.equal(e.decodedOrdinal,1);assert.equal(e.frontPixel,16711680);
  p.stdin.end();assert.equal((await deadline(p.done,2000))?.code,0);
  console.log(JSON.stringify({ok:true,nativeGenerationFence:true,oldGenerationDiscarded:true,ordinalIsRawDecodedFrameNotAU:true}));
}finally{await stop(p);}
