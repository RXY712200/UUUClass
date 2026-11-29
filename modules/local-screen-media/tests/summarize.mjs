import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const results=JSON.parse(readFileSync('evidence/results.json'));
const events=readFileSync('evidence/native-final.jsonl','utf8').trim().split('\n').map(l=>JSON.parse(l));
let scenario; const groups=new Map();
for(const e of events) {
  if(e.event==='scenario') {scenario=e.name; groups.set(scenario,[]);}
  if(e.event==='processSample')groups.get(scenario)?.push(e);
}
const metrics=[];
for(const [name,samples] of groups) {
  const byPID=new Map();
  for(const s of samples)if(!s.unavailable){const a=byPID.get(s.pid)||[];a.push(s);byPID.set(s.pid,a);}
  let cpuSeconds=0, maxProcessRss=0, summedPerProcessPeakRss=0, spanMs=0;
  for(const list of byPID.values()) {
    const first=list[0],last=list.at(-1);
    cpuSeconds+=(last.cpu100ns-first.cpu100ns)/1e7;
    spanMs=Math.max(spanMs,last.elapsedMs-first.elapsedMs);
    const peak=Math.max(...list.map(s=>s.rssBytes)); summedPerProcessPeakRss+=peak; maxProcessRss=Math.max(maxProcessRss,peak);
  }
  metrics.push({name,sampleRows:samples.length,processesObserved:byPID.size,cpuSecondsBetweenFirstLastSamples:cpuSeconds,sampleSpanSeconds:spanMs/1000,approxCPUCoreEquivalent:spanMs?cpuSeconds/(spanMs/1000):null,maxSingleProcessRssBytes:maxProcessRss,sumOfPerProcessPeakRssBytes:summedPerProcessPeakRss});
}
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sourceFiles=['build.ps1','package.json','README.md',...readdirSync('src').map(f=>'src/'+f),...readdirSync('tests').map(f=>'tests/'+f),'docs/REUSE.md','docs/CONTRACT.md'];
const sourceSha256=Object.fromEntries(sourceFiles.map(f=>[f,hash(readFileSync(f))]));
const ffmpegPath=process.env.UUUB_FFMPEG||execFileSync('where.exe',['ffmpeg'],{encoding:'utf8'}).trim().split(/\r?\n/)[0];
const compilerPath=execFileSync('where.exe',['g++'],{encoding:'utf8'}).trim().split(/\r?\n/)[0];
const summary={base:'f398f85966e669b1ed168da2839856c6cf09516c',branch:'module/local-screen-media',generatedAtUtc:new Date().toISOString(),node:process.version,unitTests:7,nativeScenarios:results.results.length,backend:results.probeBackend,ffmpegSha256:hash(readFileSync(ffmpegPath)),nativeBinarySha256:hash(readFileSync('.local/surface.exe')),compilerSha256:hash(readFileSync(compilerPath)),fullDesktopDXGIExecuted:false,cloudRTCExecuted:false,glassToGlassMeasured:false,metricsScope:'Node + encoder + decoder + presenter; excludes fixture/watcher/sampling helper; sampled, not total lifetime peaks',metrics,sourceSha256};
writeFileSync('evidence/summary.json',JSON.stringify(summary,null,2));
const lines=['| Source | FPS target | Nominal Mbps | Measured Mbps | Encoded FPS | Presented | First presentation ms | Largest IDR bytes | Queue drops |','| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'];
for(const r of results.results)lines.push(`| ${r.name} | ${r.config.fps} | ${(r.config.bitrate/1e6).toFixed(1)} | ${(r.measuredBitrate/1e6).toFixed(3)} | ${r.encodedFPS.toFixed(2)} | ${r.presented} | ${r.firstPresentedMs.toFixed(1)} | ${r.maxIDRBytes} | ${r.queue.dropped} |`);
writeFileSync('evidence/measurements.md',lines.join('\n')+'\n');
console.log(JSON.stringify({ok:true,sourceFiles:sourceFiles.length,scenarios:results.results.length,metricsGroups:metrics.length}));
