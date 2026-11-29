// Finite actual local run. Only the owned fixture HWND is captured, never desktop.
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runLocal, probeBackends, ScreenSource } from '../src/media.mjs';
import { child, stop, surface, lines, deadline, sleep, boundedRun } from '../src/process.mjs';
mkdirSync('evidence',{recursive:true});
const raw='evidence/native-final.jsonl'; writeFileSync(raw,'');
const event=e=>appendFileSync(raw,JSON.stringify(e)+'\n');
const results=[];
const probe=await probeBackends(); writeFileSync('evidence/backend-probe-final.json',JSON.stringify(probe,null,2));
async function scenario(name,options) {
  event({event:'scenario',name});
  const result=await runLocal({...options,backend:probe.selected},event);
  assert.ok(result.presented>=5); assert.ok(result.decoded>=result.presented);
  assert.equal(result.queue.remaining,0); assert.ok(result.queue.peakFrames<=2);
  assert.equal(result.paintErrors,0); assert.ok(result.uniquePixelSamples>1);
  results.push({name,...result});
}
let fixture;
try {
  fixture=child(fileURLToPath(surface),['--fixture']);
  const ready=await deadline(new Promise(resolve=>lines(fixture.stdout,l=>{ const e=JSON.parse(l); if(e.event==='ready') resolve(e); })),3000);
  assert.ok(ready?.hwnd,'Owned native source readiness');
  event({event:'ownedFixture',...ready,pid:fixture.pid});
  for (const fps of [10,15]) for (const bitrate of [1000000,1500000,2000000])
    await scenario(`window-${fps}-${bitrate}`,{source:'window',hwnd:ready.hwnd,fps,bitrate,seconds:4});
  await scenario('synthetic-15-1500000',{source:'synthetic',seconds:5});
  await scenario('synthetic-loss-recovery',{source:'synthetic',seconds:5,dropAt:20});
  assert.ok(results.at(-1).recoveryMs>0,'Actually presented recovery frame');
  await scenario('synthetic-slow-consumer',{source:'synthetic',seconds:5,slowMs:200});
  assert.ok(results.at(-1).queue.dropped>0);
  // Explicit source resize triggers one encoder replacement; no parallel encode.
  setTimeout(()=>fixture.stdin.write('resize\n'),1500);
  await scenario('window-resize',{source:'window',hwnd:ready.hwnd,seconds:4});
  assert.ok(results.at(-1).restarts>=1);
  setTimeout(()=>fixture.stdin.write('minimize\n'),1200);
  let minimized=false;
  try { await runLocal({source:'window',hwnd:ready.hwnd,seconds:4,backend:probe.selected},event); }
  catch(e) { minimized=/minimized/.test(e.message); event({event:'expectedMinimizeFailure',message:e.message}); }
  assert.ok(minimized);
  await stop(fixture); fixture=undefined;
  let disappeared=false;
  try { await runLocal({source:'window',hwnd:ready.hwnd,seconds:2,backend:probe.selected},event); }
  catch(e) { disappeared=/disappeared|exited/.test(e.message); event({event:'expectedSourceFailure',message:e.message}); }
  assert.ok(disappeared);
  // Explicit software fallback remains usable; not mislabeled as hardware.
  event({event:'scenario',name:'software-fallback'});
  const software=await runLocal({source:'synthetic',backend:'libx264',seconds:3},event);
  assert.equal(software.hardware,false); results.push({name:'software-fallback',...software});
  writeFileSync('evidence/results.json',JSON.stringify({ok:true,actualCapture:'owned HWND via Windows GDI',syntheticSeparate:true,probeBackend:probe.selected,minimized,disappeared,results},null,2));
  console.log(JSON.stringify({ok:true,scenarios:results.length,backend:probe.selected}));
} finally { await stop(fixture); }
