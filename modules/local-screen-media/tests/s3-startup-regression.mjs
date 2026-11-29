// Regression of B adapter startup/cancel only. Not new S.4 interoperability proof.
import assert from 'node:assert/strict';
import {EventEmitter,once} from 'node:events';
import {createServer} from 'node:tls';
import {createServer as createTCPServer} from 'node:net';
import {readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {S3SourceAdapter} from '../src/s3-adapter.mjs';
import {sleep} from '../src/process.mjs';
const cert='.local/b37-tls/',log='evidence/b47/startup.jsonl';writeFileSync(log,'');const event=e=>appendFileSync(log,JSON.stringify(e)+'\n');
class Source extends EventEmitter {c={fps:15};sequence=0n;async start(){this.active=true;this.starts=(this.starts||0)+1;}async stop(){this.active=false;}}
async function run(mode){
  const source=new Source(),sockets=new Set();let timer;
  const server=mode==='tls-cancel'?createTCPServer(socket=>{sockets.add(socket);socket.on('error',()=>{});socket.on('data',()=>{});socket.once('close',()=>sockets.delete(socket));}):createServer({key:readFileSync(cert+'relay.key'),cert:readFileSync(cert+'relay.pem'),ca:readFileSync(cert+'ca.pem'),requestCert:true,rejectUnauthorized:true,minVersion:'TLSv1.3'},socket=>{
    sockets.add(socket);socket.on('error',()=>{});socket.once('close',()=>sockets.delete(socket));let hello=false,pending=Buffer.alloc(0);
    socket.on('data',chunk=>{
      pending=Buffer.concat([pending,chunk]);
      while(pending.length>=64){const size=pending.readUInt32LE(24);if(pending.length<64+size)return;const type=pending[4];pending=Buffer.from(pending.subarray(64+size));
        if(!hello && type===1){hello=true;if(mode==='delay'){timer=setTimeout(()=>{assert.equal(source.active,undefined);const b=Buffer.alloc(64);b.write('US31');b[4]=2;socket.write(b);},5500);} }
        else if(type===5)socket.end();
      }
    });
  });server.on('tlsClientError',()=>{});server.listen(0,'127.0.0.1');await once(server,'listening');
  const adapter=new S3SourceAdapter(source,{host:'127.0.0.1',port:server.address().port,servername:mode==='bad-identity'?'wrong.local':'relay.local',ca:cert+'ca.pem',cert:cert+'teacher.pem',key:cert+'teacher.key',startupTimeoutMs:mode==='timeout'?150:8000});adapter.on('fault',e=>event({mode,event:'fault',message:e.message}));
  const started=performance.now();
  try{
    if(mode==='cancel' || mode==='tls-cancel'){
      const start=adapter.start().catch(e=>e);await sleep(30);await adapter.stop();const e=await start;assert.match(e.message,/cancel|disconnect|ended/i);assert.equal(source.active,false);assert.ok(performance.now()-started<1500);
    }else if(mode==='delay'){
      await adapter.start();assert.ok(performance.now()-started>5000);assert.equal(source.starts,1);await adapter.stop();
    }else{
      await assert.rejects(adapter.start());assert.equal(source.active,false);assert.ok(adapter.socket.destroyed);assert.equal(source.listenerCount('accessUnit'),0);await adapter.stop({abort:true}).catch(()=>{});
    }
    assert.equal(source.listenerCount('accessUnit'),0);assert.equal(source.active,false);event({event:'result',mode,ok:true,elapsedMs:performance.now()-started,sourceStarts:source.starts||0,socketDestroyed:adapter.socket.destroyed});
  }finally{clearTimeout(timer);await adapter.stop({abort:true}).catch(()=>{});for(const s of sockets)s.destroy();await new Promise(r=>server.close(r));}
}
for(const mode of ['delay','cancel','tls-cancel','timeout','bad-identity'])await run(mode);
console.log(JSON.stringify({ok:true,delayedReadyBeyondFiveSeconds:true,noCaptureBeforeReady:true,cancelSettles:true,beginFailureCleansSocketAndSource:true,nativeS4Proof:false}));
