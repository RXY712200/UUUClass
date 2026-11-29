import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { child, stop, surface, lines, deadline, write } from '../src/process.mjs';
// Known solid frames check the real client DC after its completed buffered blit.
const p=child(fileURLToPath(surface),['--present','1920','1080']);
let readyResolve, frameResolve;
const ready = new Promise(r=>readyResolve=r);
lines(p.stdout,line=>{const e=JSON.parse(line); if(e.event==='ready')readyResolve(e); if(e.event==='presented')frameResolve?.(e);});
try {
  assert.ok(await deadline(ready,2000));
  for(let i=0;i<12;i++) {
    const rgba=i%2===0 ? [0,0,255,255] : [255,0,0,255];
    const bytes=Buffer.alloc(1920*1080*4);
    for(let j=0;j<bytes.length;j+=4)bytes.set(rgba,j);
    const frame=new Promise(r=>frameResolve=r); await write(p.stdin,bytes);
    const e=await deadline(frame,2000); assert.ok(e,'Native presentation callback');
    assert.equal(e.doubleBuffered,true); assert.equal(e.frontPixel,i%2===0 ? 255 : 16711680);
    assert.equal(e.frame,i+1); console.log(JSON.stringify(e));
  }
  p.stdin.end(); const result=await deadline(p.done,2000); assert.equal(result?.code,0);
  console.log(JSON.stringify({ok:true,knownSolidFrames:12,actualFrontSurfaceReadback:true,doubleBuffered:true}));
} finally { await stop(p); }
