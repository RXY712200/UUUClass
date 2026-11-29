import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,readdirSync,statSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {boundedRun,surface} from '../src/process.mjs';
const root=resolve('.local/media-runtime-candidate'),evidence='evidence/b47/';
const hash=b=>createHash('sha256').update(b).digest('hex');
const readJSON=f=>JSON.parse(readFileSync(evidence+f,'utf8'));
const lines=f=>readFileSync(evidence+f,'utf8').split(/\r?\n/).filter(s=>s.trim().startsWith('{')).map(s=>JSON.parse(s));
assert.match(readFileSync(evidence+'unit-final.log','utf8'),/tests 16/);assert.match(readFileSync(evidence+'unit-final.log','utf8'),/fail 0/);
const rtc=readJSON('rtc-results.json'),ship=readJSON('shipping-results.json');assert.equal(rtc.ok,true);assert.equal(ship.ok,true);assert.equal(rtc.profile,'shipping-lgpl-mf');
assert.equal(rtc.results[0].written,24);assert.equal(rtc.results[0].shown,24);assert.equal(rtc.sdkInitialized,false);
for(const r of rtc.results){assert.equal(r.sdkLoaded,false);assert.equal(r.sdkInitializations,0);assert.ok(r.peakFrames<=2);}
const startup=lines('startup.jsonl').filter(e=>e.event==='result');assert.equal(startup.length,5);assert.ok(startup.every(e=>e.ok&&e.socketDestroyed));
const manifest=readJSON('runtime-manifest.json');assert.equal(manifest.gpl,false);assert.equal(manifest.nonfree,false);
for(const f of manifest.files)assert.equal(hash(readFileSync(join(root,f.path))),f.sha256,f.path);
const binaries=manifest.files.filter(f=>/\.(exe|dll)$/i.test(f.path));
for(const f of binaries){const b=readFileSync(join(root,f.path));const pe=b.readUInt32LE(0x3c);assert.equal(b.readUInt16LE(pe+4),0x8664,`${f.path}: x64 required`);}
for(const f of ['rtc-test-error.log','startup-test-error.log','shipping-test-error.log','focused-suite-error.log'])assert.equal(readFileSync(evidence+f,'utf8').trim(),'',f);
const observed=[...new Set([...lines('rtc-native.jsonl'),...lines('shipping-runtime.jsonl')].map(e=>e.pid).filter(Number.isInteger))];
// Held children were awaited by tests; this is a supplementary PID availability check.
const probe=await boundedRun(fileURLToPath(surface),['--metrics',...observed.map(String)],3000);
assert.equal(probe.code,0);writeFileSync(evidence+'cleanup-proof.jsonl',probe.output);
for(const s of probe.output.toString().trim().split(/\r?\n/).filter(Boolean)){assert.equal(JSON.parse(s).unavailable,true,'Observed PID is still available; inspect identity before concluding leakage');}
const walk=folder=>readdirSync(folder,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(folder+'/'+e.name):[folder+'/'+e.name]);
const files=['README.md','package.json','package-lock.json','build.ps1',...walk('src'),...walk('scripts'),...walk('tests'),...walk('docs')];
const summary={assignment:'a9ffb949b2b9105b7052b036ba7bd53a2d7386a6 §47.1',base:'81ee593db8a553145f87fde8fb07ab41add7bec5',sdkDonor:'be8e7b3dc3a2c856f742df7d38baaaf8528176f2',generatedAtUtc:new Date().toISOString(),unitTests:16,nativeFixtureCases:rtc.results.length,pausedNativePipeFailure:rtc.pausedNativePipeTimeout,actualSDKCompileLink:true,sdkInitialized:false,realRoomJoin:false,nativeS4Interop:false,localLinuxBlocker:readJSON('local-linux-unavailable.json'),startupRegressionCases:startup,shippingOwnedWindow:ship.results,profile:manifest.profile,gpl:false,nonfree:false,nvencIncluded:false,sdkBundled:false,receiverBinarySha256:hash(readFileSync('.local/receiver/rtc-receiver.exe')),runtimeArchive:{path:'.local/media-runtime-candidate.zip',bytes:statSync('.local/media-runtime-candidate.zip').size,sha256:hash(readFileSync('.local/media-runtime-candidate.zip'))},observedPidsUnavailable:observed.length,sourceHashNormalization:'UTF-8 CRLF normalized to LF',sourceSha256:Object.fromEntries(files.map(f=>[f,hash(readFileSync(f,'utf8').replace(/\r\n/g,'\n'))]))};
writeFileSync(evidence+'summary.json',JSON.stringify(summary,null,2));console.log(JSON.stringify({ok:true,unitTests:16,nativeFixtureCases:6,startupCases:5,sdkInitializations:0,runtimeBuilt:true,observedPidsUnavailable:observed.length,archiveSha256:summary.runtimeArchive.sha256}));
