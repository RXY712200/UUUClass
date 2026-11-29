import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {boundedRun,surface} from '../src/process.mjs';
const dir='evidence/b37/';
const jsonLines=f=>readFileSync(dir+f,'utf8').split(/\r?\n/).filter(l=>l.trim().startsWith('{')).map(l=>JSON.parse(l));
const display=jsonLines('authorized-dxgi.jsonl'),native=jsonLines('lifecycle.jsonl'),tls=jsonLines('s3-loopback.jsonl');
const capture=display.find(e=>e.event==='summary');assert.ok(capture);assert.equal(capture.frames,capture.decoded);assert.equal(capture.frames,capture.presented);
assert.equal(capture.config.adapter,0);assert.equal(capture.config.display,0);assert.equal(capture.discardedTailBytes,0);
const source=display.find(e=>e.event==='encoderStart');assert.ok(source.selection.identity);
const tlsResults=JSON.parse(readFileSync(dir+'s3-results.json'));assert.equal(tlsResults.results.length,9);
for(const f of ['lifecycle-test.log','electron-smoke.log','failure-regression.jsonl','presentation-generation.jsonl','presentation-regression.jsonl'])assert.ok(jsonLines(f).some(e=>e.ok===true),f);
const unit=readFileSync(dir+'unit-final.log','utf8');assert.match(unit,/tests 12/);assert.match(unit,/fail 0/);
for(const f of ['lifecycle-test-error.log','electron-smoke-error.log','failure-regression-error.log','s3-test-error.log','presentation-generation-error.log','authorized-dxgi-error.log'])assert.equal(readFileSync(dir+f,'utf8').trim(),'',f);
const roles=new Map();
for(const e of display){if(e.event==='encoderStart')roles.set(e.pid,'teacher capture + encode');if(e.event==='decoderStart')roles.set(e.pid,'student decode');if(e.event==='surfaceStart')roles.set(e.pid,'student native presentation');}
const grouped=new Map();for(const e of display.filter(e=>e.event==='processSample' && !e.unavailable)){if(!grouped.has(e.pid))grouped.set(e.pid,[]);grouped.get(e.pid).push(e);}
const attribution=[];for(const [pid,rows] of grouped){const first=rows[0],last=rows.at(-1),span=(last.elapsedMs-first.elapsedMs)/1000,cpu=(last.cpu100ns-first.cpu100ns)/1e7;attribution.push({role:roles.get(pid)||'local Node controller/framing',pid,samples:rows.length,sampleSpanSeconds:span,cpuSeconds:cpu,cpuCoreEquivalent:span?cpu/span:null,peakSampledRssBytes:Math.max(...rows.map(e=>e.rssBytes)),peakSampledPrivateBytes:Math.max(...rows.map(e=>e.privateBytes))});}
const pids=[...new Set([...display,...native,...tls].map(e=>e.pid).filter(Number.isInteger))];
const checked=await boundedRun(fileURLToPath(surface),['--metrics',...pids.map(String)],3000);assert.equal(checked.code,0);
writeFileSync(dir+'cleanup-proof.jsonl',checked.output);
for(const row of checked.output.toString().trim().split(/\r?\n/).filter(Boolean).map(l=>JSON.parse(l)))assert.equal(row.unavailable,true,`Observed PID still available: ${row.pid}; inspect identity, never kill by recycled PID`);
const hash=b=>createHash('sha256').update(b).digest('hex');
const walk=folder=>readdirSync(folder,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(folder+'/'+e.name):[folder+'/'+e.name]);
const files=['package.json','package-lock.json','build.ps1','README.md',...walk('src'),...walk('demo'),...walk('tests'),...walk('docs')];
const sourceSha256=Object.fromEntries(files.map(f=>[f,hash(readFileSync(f,'utf8').replace(/\r\n/g,'\n'))]));
const summary={assignment:'78bf7f54b2c5d73e5c4254e9aee7d4db9d699494 §37.1',base:'252763001b386d90318e665b73847375b2acac3b',serverDonor:'8824e2a3526d23d3a82b0c2b65df9385ab6a9e1b',applicationDonor:'3cc2a2234cec3b6a6df2fac8da54557ba252ced9',generatedAtUtc:new Date().toISOString(),acceptedBaselineEvidencePreserved:true,unitTests:12,tlsScenarios:9,actualS4NativeIngressExecuted:false,ingressProof:'exact US31 TLS1.3 mutual-auth loopback harness',cloudRTCExecuted:false,ownerAuthorizedCapture:{adapter:0,output:0,sourceIdentity:source.selection.identity,device:source.selection.device,requestedSeconds:5,capture},sampledAttribution:attribution,metricsLimits:'5-second local run; excludes short enumeration/sampling helpers; sampled CPU/RSS only, no GPU utilization/scan-out/physical latency claim',observedPidsUnavailableAfterTests:pids.length,nativeBinarySha256:hash(readFileSync('.local/surface.exe')),sourceHashNormalization:'UTF-8 source with CRLF normalized to LF',sourceSha256};
writeFileSync(dir+'summary.json',JSON.stringify(summary,null,2));
console.log(JSON.stringify({ok:true,unitTests:12,tlsScenarios:9,captured:capture.frames,decoded:capture.decoded,presented:capture.presented,observedPidsClean:pids.length}));
