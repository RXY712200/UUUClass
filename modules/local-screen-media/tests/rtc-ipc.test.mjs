import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RTCReader,rtcPacket,privateSession} from '../src/rtc-ipc.mjs';
import {MAX_AU} from '../src/protocol.mjs';
import {WindowsRTCBridge} from '../src/rtc-bridge.mjs';
test('native receiver IPC survives every header/payload split and owns callback data',()=>{
  const data=Buffer.from([0,0,0,1,0x65,0x80]),frames=[];const reader=new RTCReader(f=>frames.push(f));
  const packet=rtcPacket({payload:data,generation:7n,sequence:12n,timestampUs:42n,flags:7});
  for(const b of packet)reader.push(Buffer.from([b]));reader.end();data.fill(0);
  assert.equal(frames.length,1);assert.equal(frames[0].generation,7n);assert.equal(frames[0].sequence,12n);assert.equal(frames[0].payload[4],0x65);
});
test('corrupt, oversize and truncated receiver IPC fail before being delivered',()=>{
  const reader=new RTCReader(()=>assert.fail('must not deliver malformed frame'));
  const corrupt=rtcPacket({payload:Buffer.from('abc')});corrupt[corrupt.length-1]^=1;assert.throws(()=>reader.push(corrupt),/digest/);
  const large=rtcPacket({}).subarray(0,80);large.writeUInt32LE(MAX_AU+1,40);assert.throws(()=>new RTCReader(()=>{}).push(large),/header/);
  const tail=new RTCReader(()=>{});tail.push(rtcPacket({payload:Buffer.from('abc')}).subarray(0,81));assert.throws(()=>tail.end(),/Truncated/);
});
test('main/helper private session is bounded, contains no AppKey field, and rejects unbounded duration',()=>{
  const c={appId:'test-app',roomId:'test-room',userId:'test-user',token:'test-token-not-real',streamId:'test-stream',publisherUserId:'test-publisher',maxSeconds:20,appKey:'NEVER_SERIALIZE_THIS'};
  assert.equal(privateSession(c).includes(Buffer.from(c.appKey)),false);
  assert.equal(privateSession(c).includes(Buffer.from('test-publisher')),true);
  assert.throws(()=>privateSession({...c,publisherUserId:''}),/invalid/);
  assert.throws(()=>privateSession({...c,token:'x'.repeat(8193)}),/bound/);
  assert.doesNotThrow(()=>privateSession({...c,maxSeconds:3600}));
  assert.throws(()=>privateSession({...c,maxSeconds:3601}),/duration/);
});
test('SDK mode requires literal main-process opt-in before creating a native helper',async()=>{
  const bridge=new WindowsRTCBridge({helperPath:'not-used.exe'});bridge.on('fault',()=>{});
  await assert.rejects(bridge.start({mode:'sdk',allowRoomJoin:'true'}),/Host authorization/);
  await bridge.stop({abort:true}).catch(e=>assert.match(e.message,/Host authorization/));assert.equal(bridge.process,undefined);
});
