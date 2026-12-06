const fs=require('fs'),path=require('path');
const dir=__dirname;
const flash=fs.readFileSync(path.join(dir,'flash-log.csv'),'utf8').trim().split(/\r?\n/).map(l=>l.split(',').map(Number)).filter(a=>a.length===2);
const samples=fs.readFileSync(path.join(dir,'latency-samples.csv'),'utf8').trim().split(/\r?\n/).map(l=>l.split(',').map(Number)).filter(a=>a.length===2);
const first=samples[0][0],last=samples[samples.length-1][0];
const rows=[];
for(const [t,state] of flash){if(t<first-1000||t>last)continue;const hit=samples.find(([st,cls])=>st>=t&&cls===state);if(hit)rows.push({toggle:t,detect:hit[0],latencyMs:hit[0]-t});}
const lat=rows.map(r=>r.latencyMs).sort((a,b)=>a-b),mean=lat.reduce((a,b)=>a+b,0)/Math.max(1,lat.length),pct=p=>lat[Math.min(lat.length-1,Math.max(0,Math.ceil(p*lat.length)-1))];
const out={samples:rows.length,meanMs:+mean.toFixed(1),medianMs:pct(0.5),p95Ms:pct(0.95),maxMs:lat.at(-1),minMs:lat[0],windowMs:last-first,rows};
fs.writeFileSync(path.join(dir,'latency-result.json'),JSON.stringify(out,null,2));
console.log(JSON.stringify({...out,rows:undefined},null,1));
