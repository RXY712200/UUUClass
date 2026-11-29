import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {StudentMedia} from '../windows-host.mjs';
import {AccessUnits} from '../../../modules/local-screen-media/src/protocol.mjs';
const helperPath=process.env.UUU_S6_RECEIVER_HELPER;if(!helperPath)throw Error('Explicit accepted Windows no-room helper path required');
const units=[];const parser=new AccessUnits((payload,flags)=>units.push({payload,flags}));parser.push(Buffer.from(readFileSync(new URL('../../../modules/server-media/tests/fixtures/s5.h264.b64',import.meta.url),'utf8'),'base64'));parser.end();
let frames=0;const diagnostics=[],pids=[];
const media=new StudentMedia({helperPath,present:async frame=>{assert.equal(frame.bgra.length,1920*1080*4);assert.equal(frame.width,1920);assert.ok(frame.generation>0);frames++;}});
await media.fixtureStart({broadcast:'authorized-fixture',generation:1,maxMs:10000});
const bridge=media.bridge;bridge.on('diagnostic',e=>{diagnostics.push(e);if(e.pid)pids.push(e.pid);});
assert.equal(media.status,'fixture-helper-ready');assert.equal(frames,0,'helper-ready is not presented');
let seq=0n;
for(const unit of units){media.lastAt=performance.now();assert.equal(media.fixtureFrame({...unit,sequence:++seq,timestampUs:seq*66667n},'retired:0'),false);media.fixtureFrame({...unit,sequence:seq,timestampUs:seq*66667n},media.key);await new Promise(r=>setTimeout(r,85));}
const end=performance.now()+2500;while(!frames&&performance.now()<end)await new Promise(r=>setTimeout(r,20));
assert.ok(frames>0,'actual FFmpeg decoded BGRA crossed native callback pipe and embedded sink');assert.equal(media.status,'playing-fixture');
await media.apply({mustStop:true});assert.equal(media.bridge,null);assert.equal(media.fixtureFrame(units[0],'authorized-fixture:1'),false);
assert.equal(bridge.process.exitCodeObserved!==undefined,true);
const result={ok:true,fixtureOnly:true,realSDKJoined:false,actualNativeCallbackPipe:true,actualFFmpegDecode:true,embeddedBGRAAckSink:true,actualElectronCanvas:false,decodedFrames:frames,nativeAUs:bridge.stats.nativeAUs,diagnostics};
writeFileSync(new URL('../../../evidence/s6/windows-composition.json',import.meta.url),JSON.stringify(result,null,2));console.log(JSON.stringify({...result,diagnostics:undefined}));
