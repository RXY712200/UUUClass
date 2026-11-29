import assert from 'node:assert/strict';
import { Player, runLocal } from '../src/media.mjs';
import { deadline, boundedRun, ffmpeg } from '../src/process.mjs';
const player=new Player(); let faultResolve;
player.on('fault',e=>faultResolve?.(e));
try {
  await player.start();
  await assert.rejects(player.accept({payload:Buffer.alloc(2*1024*1024+1),flags:7}),/bound/);
  await assert.rejects(player.accept({payload:Buffer.from('invalid data'),flags:0}),/Invalid/);
  const failure=new Promise(r=>faultResolve=r);
  // Structurally framed but invalid codec syntax is rejected by the mature decoder.
  const broken=Buffer.from([0,0,0,1,9,0xf0,0,0,0,1,7,0xff,0,0,0,1,8,0xff,0,0,0,1,5,0xff]);
  await player.accept({payload:broken,flags:7});
  const error=await deadline(failure,4000); assert.ok(error); console.log(JSON.stringify({event:'expectedInvalidCodecFailure',message:error.message}));
} finally { await player.stop({abort:true}).catch(e=>assert.match(e.message,/3-second startup bound/)); }
// Missing executable and owned-process timeout both terminate within the bound.
const missing=await boundedRun('UUUCLASS_NONEXISTENT_EXECUTABLE',[],1000); assert.ok(missing.error);
const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),1000);
try {
  const r=await runLocal({source:'synthetic',backend:'h264_nvenc',seconds:5,signal:controller.signal});
  assert.equal(r.stoppedByOwner,true); assert.ok(r.elapsedSeconds<2.5); assert.ok(r.presented>0);
} finally { clearTimeout(timer); }
console.log(JSON.stringify({ok:true,invalidData:true,oversize:true,decoderNoOutputBound:true,missingExecutable:true,ownerStop:true,cleanup:true}));
