import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {writeFileSync,appendFileSync} from 'node:fs';
import {ScreenSource,inspectSelection} from '../src/source.mjs';
import {runLocal} from '../src/media.mjs';
import {child,stop,surface,lines,deadline,sleep} from '../src/process.mjs';
const log='evidence/b37/lifecycle.jsonl';writeFileSync(log,'');const event=e=>appendFileSync(log,JSON.stringify(e)+'\n');
let fixture;
try{
  fixture=child(fileURLToPath(surface),['--fixture']);
  const ready=await deadline(new Promise(r=>lines(fixture.stdout,l=>{const e=JSON.parse(l);if(e.event==='ready')r(e);})),2000);assert.ok(ready);
  event({event:'fixture',pid:fixture.pid,hwnd:ready.hwnd});
  const selection=await inspectSelection({source:'window',hwnd:ready.hwnd});assert.ok(selection.identity);
  const wrong=new ScreenSource({source:'window',hwnd:ready.hwnd,identity:'wrong-owner'},'h264_nvenc');let wrongStarts=0;wrong.on('encoderStart',()=>wrongStarts++);
  await assert.rejects(wrong.start(),/identity/);await wrong.stop();assert.equal(wrongStarts,0);event({event:'identityMismatchRejectedBeforeCapture',ok:true});
  const early=new ScreenSource({source:'synthetic'},'h264_nvenc');const starting=early.start();await early.stop();await starting;assert.equal(early.process,undefined);event({event:'stopDuringStart',ok:true});
  const race=new ScreenSource({source:'synthetic'},'h264_nvenc');let launches=0;
  race.on('encoderStart',e=>{launches++;event({event:'raceEncoder',pid:e.pid});});race.on('encoderExit',e=>event({event:'raceExit',...e}));race.on('fault',e=>event({event:'unexpectedRaceFault',message:e.message}));
  const first=new Promise(r=>race.once('accessUnit',r));await race.start();await deadline(first,2000);
  const restarting=race.restart();await race.stop();await restarting;assert.equal(launches,1);assert.equal(race.stats.forcedStops,0);assert.ok(race.stats.flushedFinalAUs>=1);event({event:'restartStopRace',ok:true,...race.stats});
  const watched=new ScreenSource({source:'window',hwnd:ready.hwnd,identity:selection.identity},'h264_nvenc');
  watched.on('encoderStart',e=>event({event:'watchedEncoder',pid:e.pid}));watched.on('watcherStart',e=>event({event:'watcher',pid:e.pid}));
  let faultResolve;const fault=new Promise(r=>faultResolve=r);watched.on('fault',e=>{event({event:'expectedWatcherFault',message:e.message});faultResolve(e);});
  await watched.start();await sleep(300);await stop(watched.watcher);assert.ok(await deadline(fault,2000));await watched.stop({abort:true});assert.notEqual(watched.process.exitCodeObserved,undefined);event({event:'watcherDeathStopsCapture',ok:true});
  const local=await runLocal({source:'window',hwnd:ready.hwnd,identity:selection.identity,backend:'h264_nvenc',seconds:2},event);
  assert.equal(local.frames,local.decoded,'Normal stop drains every encoded AU into decoder');assert.equal(local.discardedTailBytes,0);assert.equal(local.forcedStops,0);
  event({event:'normalDrainComplete',frames:local.frames,decoded:local.decoded,presented:local.presented});
  console.log(JSON.stringify({ok:true,identityBeforeCapture:true,stopDuringStart:true,restartStopFence:true,watcherDeathStopsCapture:true,finalAUFlushed:true,encodedEqualsDecoded:true}));
}finally{await stop(fixture);}
