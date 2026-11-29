// Exact-protocol no-room harness, NOT the Linux S.4 worker or an RTC SDK session.
import assert from 'node:assert/strict';
import {createServer} from 'node:tls';
import {readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {once} from 'node:events';
import {ScreenSource} from '../src/source.mjs';
import {S3SourceAdapter} from '../src/s3-adapter.mjs';
import {EncodedReceiver} from '../src/receiver.mjs';
import {Player} from '../src/player.mjs';
import {WireReader,MAX_AU,sha256} from '../src/protocol.mjs';
import {sleep,deadline} from '../src/process.mjs';
const root='.local/b37-tls/',log='evidence/b37/s3-loopback.jsonl';writeFileSync(log,'');
const event=e=>appendFileSync(log,JSON.stringify(e)+'\n');
function control(type){const h=Buffer.alloc(64);h.write('US31');h[4]=type;return h;}
const credentials={ca:root+'ca.pem',cert:root+'teacher.pem',key:root+'teacher.key',host:'127.0.0.1',servername:'relay.local'};
async function scenario(mode){
  const started=performance.now();
  class SlowPlayer extends Player {async accept(f){if(performance.now()-started>1200 && performance.now()-started<2600)await sleep(180);return super.accept(f);}}
  event({event:'scenario',mode});
  const source=new ScreenSource({source:'synthetic'},'h264_nvenc');let adapter,receiver;
  let encoderStarts=0,hello=false,stop=false,firstPresentedGeneration,gapGeneration,recovered=false,count=0,receivedAfterGap=0;
  let serverError,handlerTask=Promise.resolve();const sockets=new Set();
  source.on('encoderStart',e=>{encoderStarts++;event({event:'encoderStart',pid:e.pid,generation:e.generation});});
  source.on('fault',e=>event({event:'sourceFault',message:e.message}));
  const server=createServer({key:readFileSync(root+'relay.key'),cert:readFileSync(root+'relay.pem'),ca:readFileSync(root+'ca.pem'),requestCert:true,rejectUnauthorized:true,minVersion:'TLSv1.3',maxVersion:'TLSv1.3'},socket=>{
    sockets.add(socket);socket.on('error',()=>{});socket.once('close',()=>sockets.delete(socket));
    handlerTask=(async()=>{
      assert.equal(socket.authorized,true);assert.equal(socket.getPeerCertificate().subject.CN,'teacher.local');
      let pending=Buffer.alloc(0);const reader=new WireReader();
      for await(const b of socket){
        if(pending.length+b.length>MAX_AU+65536+64)throw Error('Harness wire buffer bound');pending=Buffer.concat([pending,b]);
        while(pending.length>=64){
          const size=pending.readUInt32LE(24);if(size>MAX_AU)throw Error('Harness payload bound');if(pending.length<64+size)break;
          const frame=reader.accept(pending.subarray(0,64+size));pending=Buffer.from(pending.subarray(64+size));
          if(frame.type===1){hello=true;assert.equal(encoderStarts,0,'No capture before authenticated READY');
            if(mode==='no-ready')continue;
            receiver=new EncodedReceiver({requestKeyframe:()=>socket.write(control(4)),...(mode==='slow'?{player:new SlowPlayer()}:{})});receiver.on('fault',e=>serverError??=e);
            receiver.on('state',event);receiver.on('diagnostic',e=>event({...e,mode}));
            receiver.on('presented',e=>{firstPresentedGeneration??=e.generation;if((gapGeneration && e.generation>gapGeneration) || (mode==='slow' && e.generation>firstPresentedGeneration))recovered=true;event({...e,mode});});
            await receiver.start();socket.write(control(2));
          }else if(frame.type===3){
            count++;event({event:'ingressAU',mode,sequence:Number(frame.sequence),flags:frame.flags,sha256:sha256(frame.payload).toString('hex')});
            if(mode==='disconnect' && count===5){socket.destroy();return;}
            if(mode==='gap' && count===15){gapGeneration=receiver.player.generation;socket.write(control(4));continue;}
            if(gapGeneration && frame.flags===7)receivedAfterGap++;
            receiver.push(frame);
            // SDK-owned memory may become invalid immediately after callback.
            frame.payload.fill(0);
          }else if(frame.type===5){stop=true;await receiver?.stop();if(mode==='late-truncated-control')socket.write(control(4).subarray(0,20));socket.end();return;}
        }
      }
      if(!stop && !['disconnect','no-ready'].includes(mode))throw Error('Harness truncated stream without STOP');
    })().catch(e=>{serverError??=e;socket.destroy();});
  });
  server.on('tlsClientError',()=>{});server.listen(0,'127.0.0.1');await once(server,'listening');
  adapter=new S3SourceAdapter(source,{...credentials,port:server.address().port,...(mode==='no-ready'?{startupTimeoutMs:500}:{}),...(mode==='wrong-host'?{servername:'wrong.local'}:{}),...(mode==='wrong-ca'?{ca:root+'other-ca.pem'}:{}),...(mode==='wrong-client'?{cert:root+'other-ca.pem',key:root+'other-ca.key'}:{})});
  let faultResolve;const fault=new Promise(r=>faultResolve=r);adapter.on('fault',e=>{event({event:'adapterFault',mode,message:e.message});faultResolve(e);});adapter.on('sent',e=>event({event:'sentAU',mode,...e}));
  let expectedFailure=false;
  try{
    if(['wrong-host','wrong-ca','wrong-client','no-ready'].includes(mode)){
      await assert.rejects(adapter.start());expectedFailure=true;assert.equal(encoderStarts,0);
    }else{
      await adapter.start();
      if(mode==='disconnect'){assert.ok(await deadline(fault,3000));expectedFailure=true;}
      else {await sleep(mode==='gap'||mode==='slow'?3500:1800);if(mode==='late-truncated-control'){expectedFailure=true;await assert.rejects(adapter.stop(),/Truncated/);}else await adapter.stop();await handlerTask;if(serverError)throw serverError;assert.ok(stop);assert.ok(receiver.player.stats.presented>5);if(mode==='gap'){assert.ok(receivedAfterGap>0);assert.ok(recovered,'Native callback belongs to new decoder generation');}if(mode==='slow'){assert.ok(receiver.box.dropped>0);assert.ok(receiver.box.peakFrames<=2);assert.ok(receiver.player.stats.decoderRestarts>0);assert.ok(recovered,'Slow consumer resumes native presentation in a new generation');}}
    }
  }finally{
    await adapter.stop({abort:expectedFailure}).catch(e=>{if(!expectedFailure)throw e;});
    await receiver?.stop({abort:expectedFailure}).catch(e=>{if(!expectedFailure)throw e;});
    for(const s of sockets)s.destroy();await new Promise(r=>server.close(r));await handlerTask;
  }
  const result={mode,hello,stop,encoderStarts,count,recovered,receivedAfterGap,expectedFailure,sent:adapter.stats.sent,queuePeak:adapter.box.peakFrames,remaining:adapter.box.bytes,receiverDrops:receiver?.box.dropped,receiverQueuePeak:receiver?.box.peakFrames,decoderRestarts:receiver?.player.stats.decoderRestarts,presented:receiver?.player.stats.presented};event({event:'result',...result});return result;
}
const results=[];for(const mode of ['normal','gap','slow','disconnect','wrong-host','wrong-ca','wrong-client','no-ready','late-truncated-control'])results.push(await scenario(mode));
writeFileSync('evidence/b37/s3-results.json',JSON.stringify({ok:true,transport:'actual TLS1.3 mutual-auth loopback',ingress:'exact S.3 protocol harness; not native S.4',results},null,2));console.log(JSON.stringify({ok:true,scenarios:results.length}));
