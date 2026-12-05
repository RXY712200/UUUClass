import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {writeFileSync,appendFileSync} from 'node:fs';
import {shipping} from '../src/runtime.mjs';
import {encoderArgs,config,probeBackends} from '../src/settings.mjs';
import {runLocal} from '../src/media.mjs';
import {child,stop,lines,deadline,boundedRun,ffmpeg,surface,runtime} from '../src/process.mjs';
assert.equal(shipping,true);assert.equal(runtime.profile,'shipping-lgpl-mf');
const log='evidence/b47/shipping-runtime.jsonl';writeFileSync(log,'');const event=e=>appendFileSync(log,JSON.stringify(e)+'\n');
const license=await boundedRun(ffmpeg,['-L']);assert.equal(license.code,0);assert.match(license.stderr+license.output.toString(),/Lesser General Public License/);
assert.throws(()=>encoderArgs('libx264',config()),/shipping/);
const probe=await probeBackends();writeFileSync('evidence/b47/shipping-probe.json',JSON.stringify(probe,null,2));assert.equal(probe.selected,'h264_mf_software');assert.equal(probe.hardware,false);
let fixture;
try{
  fixture=child(fileURLToPath(surface),['--fixture']);const ready=await deadline(new Promise(r=>lines(fixture.stdout,l=>{const e=JSON.parse(l);if(e.event==='ready')r(e);})),2000);assert.ok(ready);
  const result=await runLocal({source:'window',hwnd:ready.hwnd,backend:probe.selected,seconds:2},event);
  assert.ok(result.presented>0);assert.equal(result.hardware,false);assert.equal(result.forcedStops,0);
  writeFileSync('evidence/b47/shipping-results.json',JSON.stringify({ok:true,profile:runtime.profile,cleanPath:process.env.PATH,actualOwnedWindow:true,noOwnerDesktopCapture:true,softwareFallback:probe.selected,libx264Rejected:true,results:result},null,2));
  console.log(JSON.stringify({ok:true,actualOwnedWindowEncodeDecodePresent:true,shippingBinary:ffmpeg,softwareFallback:true,presented:result.presented}));
}finally{await stop(fixture);}
