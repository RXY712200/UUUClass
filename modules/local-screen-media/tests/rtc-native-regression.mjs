import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {appendFileSync,writeFileSync} from 'node:fs';
import {WindowsRTCBridge} from '../src/rtc-bridge.mjs';
import {rtcPacket} from '../src/rtc-ipc.mjs';
import {AccessUnits,MAX_AU,inspect} from '../src/protocol.mjs';
import {encoderArgs,config} from '../src/settings.mjs';
import {boundedRun,ffmpeg,sleep,deadline,write,runtime,child,stop} from '../src/process.mjs';
assert.equal(runtime.profile,'shipping-lgpl-mf','Run native fixture validation with the shipping candidate, not the GPL development tool');
const log='evidence/b47/rtc-native.jsonl';writeFileSync(log,'');const event=e=>appendFileSync(log,JSON.stringify(e)+'\n');
const helper=fileURLToPath(new URL('../.local/receiver/rtc-receiver.exe',import.meta.url));
const generated=await boundedRun(ffmpeg,['-hide_banner','-loglevel','info','-f','lavfi','-i','testsrc2=size=1920x1080:rate=15','-frames:v','24',...encoderArgs('h264_mf_software',config())],8000);
assert.equal(generated.code,0,generated.stderr);const units=[];const parser=new AccessUnits((payload,flags)=>units.push({payload,flags}));parser.push(generated.output);parser.end();assert.equal(units.length,24);
writeFileSync('evidence/b47/fixture-generation.json',JSON.stringify({source:'synthetic only',frames:units.length,stderr:generated.stderr,backend:'OS Media Foundation software'},null,2));
async function scenario(mode){
  event({event:'scenario',mode});
  const bridge=new WindowsRTCBridge({helperPath:helper,maxMs:10000,fixtureWriterDelay:mode==='backpressure'?150:0});
  const shown=[];let fault;bridge.on('fault',e=>{fault=e;event({event:'bridgeFault',mode,message:e.message});});
  bridge.on('diagnostic',e=>event({mode,...e}));bridge.on('presented',e=>{shown.push(e);event({mode,...e});});bridge.on('nativeStream',e=>event({event:'nativeStream',mode,...e}));
  let sequence=0n;const offer=unit=>bridge.offerFixtureAU({...unit,sequence:++sequence,timestampUs:sequence*66667n});
  try{
    await bridge.start();
    if(mode==='normal'){
      for(const unit of units){offer(unit);await sleep(85);}
      await bridge.stop();assert.ok(shown.length>8);assert.equal(bridge.stats.nativeAUs,24);
    }else if(mode==='stream-generation'){
      for(let i=0;i<8;i++){offer(units[i]);await sleep(85);}
      bridge.selectFixtureStream(2);await sleep(150);
      await write(bridge.process.stdin,rtcPacket({...units[0],sequence:999n,timestampUs:999n,generation:1n,stream:1n}));
      await write(bridge.process.stdin,rtcPacket({...units[0],sequence:999n,timestampUs:999n,generation:2n,stream:2n}));
      for(let i=0;i<10;i++){offer(units[i]);await sleep(85);}
      await bridge.stop();assert.ok(shown.some(e=>e.generation>shown[0].generation));
    }else if(mode==='backpressure'){
      for(let i=0;i<45;i++){offer(units[i%15===0?0:(i%15)]);await sleep(10);}
      await sleep(400);for(let i=0;i<8;i++){offer(units[0]);await sleep(200);}
      await bridge.stop();assert.ok(shown.some(e=>e.generation>1));assert.ok(bridge.receiver.player.stats.decoderRestarts>0);
    }else{
      for(let i=0;i<4;i++){offer(units[i]);await sleep(100);}assert.ok(shown.length>0);
      let bad=rtcPacket({...units[0],sequence:100n,timestampUs:10000000n});
      if(mode==='corrupt')bad[bad.length-1]^=1;
      if(mode==='oversize'){bad=bad.subarray(0,80);bad.writeUInt32LE(MAX_AU+1,40);}
      if(mode==='truncated')bad=bad.subarray(0,90);
      await write(bridge.process.stdin,bad).catch(()=>{});if(mode==='truncated')bridge.process.stdin.end();
      await deadline(bridge.process.done,3000);await bridge.stop({abort:true}).catch(()=>{});assert.ok(fault);assert.notEqual(bridge.process.exitCodeObserved,0);
    }
  }finally{await bridge.stop({abort:!!fault}).catch(e=>{if(!fault)throw e;});}
  const summary=bridge.process.stderrTail.split(/\r?\n/).filter(l=>l.startsWith('{')).map(l=>JSON.parse(l)).find(e=>e.event==='summary');
  assert.ok(summary);assert.equal(summary.sdkInitializations,0);assert.equal(summary.sdkLoaded,false);assert.ok(summary.peakFrames<=2);assert.ok(summary.peakBytes<=4*1024*1024);
  if(mode==='stream-generation')assert.ok(summary.stale>=2);
  if(mode==='backpressure')assert.ok(summary.dropped>0);
  event({event:'result',mode,shown:shown.length,bridge:bridge.stats,native:summary,exit:bridge.process.exitCodeObserved});return {mode,shown:shown.length,...summary,exit:bridge.process.exitCodeObserved};
}
const results=[];for(const mode of ['normal','stream-generation','backpressure','corrupt','truncated','oversize'])results.push(await scenario(mode));
const refused=await boundedRun(helper,['--sdk-receiver'],2000);assert.equal(refused.code,3);assert.match(refused.stderr,/sdkInitialized.*false/);
// Real paused stdout pipe: the writer must time out without blocking callback input.
const stalled=child(helper,['--fixture','--max-ms','5000']);let stalledExit;
try{
  const exit=new Promise(r=>stalled.once('exit',(code,signal)=>r({code,signal})));
  for(let i=1;i<=40;i++)await write(stalled.stdin,rtcPacket({...units[0],sequence:BigInt(i),timestampUs:BigInt(i)*66667n})).catch(()=>{});
  stalledExit=await deadline(exit,4000);assert.ok(stalledExit,'Stalled native writer must terminate within its bound');stalled.stdout.resume();await deadline(stalled.done,1000);assert.notEqual(stalledExit.code,0);
  event({event:'pausedPipeResult',exit:stalledExit,stderr:stalled.stderrTail});
}finally{stalled.stdout.resume();await stop(stalled);}
const cancelling=new WindowsRTCBridge({helperPath:helper});cancelling.on('fault',()=>{});const starting=cancelling.start().catch(e=>e);await cancelling.stop();await starting;assert.ok(!cancelling.process || cancelling.process.exitCodeObserved!==undefined);
writeFileSync('evidence/b47/rtc-results.json',JSON.stringify({ok:true,actualSDKHeadersAndLink:true,sdkInitialized:false,realRoomJoin:false,profile:runtime.profile,refusedWithoutHostOptIn:true,pausedNativePipeTimeout:stalledExit,stopDuringStart:true,results},null,2));console.log(JSON.stringify({ok:true,scenarios:results.length,noSDKInitialization:true,nativePipeToPresentation:true,pausedPipeBound:true}));
