import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Writable} from 'node:stream';
import {EncodedReceiver} from '../src/receiver.mjs';
import {cleanup,write,sleep} from '../src/process.mjs';
import {installElectronAdapter} from '../src/electron-adapter.mjs';
import {inputArgs,config} from '../src/settings.mjs';
const idr=Buffer.from([0,0,0,1,9,0xf0,0,0,0,1,7,0x55,0,0,0,1,8,0x55,0,0,0,1,5,0x55]);
class FakePlayer extends EventEmitter {
  generation=1;frames=[];
  async start(){}
  async accept(f){await sleep(10);this.frames.push(Buffer.from(f.payload));return true;}
  async recover(){this.generation++;}
  async stop(){}
}
test('receiver copies callback memory immediately, rejects replay and fences recovery state',async()=>{
  const player=new FakePlayer(),receiver=new EncodedReceiver({player});await receiver.start();
  const owned=Buffer.from(idr);receiver.push({payload:owned,flags:7,sequence:1n,timestampUs:1n});owned.fill(0);
  assert.equal(receiver.push({payload:idr,flags:7,sequence:1n,timestampUs:2n}),false);
  await sleep(20);assert.deepEqual(player.frames[0],idr);
  receiver.push({payload:idr,flags:7,sequence:3n,timestampUs:3n});assert.equal(receiver.state,'recovering');
  player.emit('presented',{generation:1});assert.equal(receiver.state,'recovering');
  await sleep(25);player.emit('presented',{generation:player.generation});assert.equal(receiver.state,'playing');
  await receiver.stop();assert.equal(receiver.box.bytes,0);
});
test('bounded pipe stall is an error and cleanup still attempts every owned resource',async()=>{
  const blocked=new Writable({write(_b,_e,_cb){}});blocked.on('error',()=>{});
  await assert.rejects(write(blocked,Buffer.alloc(1024),20),/deadline/);blocked.destroy();
  const visited=[];await assert.rejects(cleanup([async()=>{visited.push(1);throw Error('first cleanup failed');},async()=>visited.push(2)]),/first cleanup failed/);assert.deepEqual(visited,[1,2]);
});
test('SDK observer copies before return; explicit discontinuity changes epoch without inventing network IDs',async()=>{
  const player=new FakePlayer(),receiver=new EncodedReceiver({player});await receiver.start();
  const memory=Buffer.from(idr);assert.equal(receiver.observeSDK({payload:memory,timestampUs:10n,streamGeneration:1}),true);memory.fill(0);
  await sleep(20);assert.deepEqual(player.frames[0],idr);
  receiver.observeSDK({payload:idr,timestampUs:11n,streamGeneration:1,discontinuity:true});
  await sleep(20);assert.equal(receiver.epoch,1);assert.equal(player.generation,2);
  assert.equal(receiver.observeSDK({payload:idr,timestampUs:12n,streamGeneration:0}),false);
  await receiver.stop();
});
test('Electron adapter enforces host role/main-frame boundary; renderer cannot inject source config',async()=>{
  let handle;const ipcMain={handle(_c,f){handle=f;},removeHandler(){}};
  const mainFrame={},teacher={mainFrame},student={mainFrame};
  const controller={snapshot:{state:'stopped'},sources:async()=>[],start:async token=>token,stop:async()=>{}};
  installElectronAdapter({ipcMain,controller,roleOf:s=>s===teacher?'teacher':s===student?'student':undefined});
  assert.deepEqual(await handle({sender:student,senderFrame:mainFrame},'state'),controller.snapshot);
  await assert.rejects(handle({sender:student,senderFrame:mainFrame},'stop'),/Teacher/);
  await assert.rejects(handle({sender:teacher,senderFrame:{}},'sources'),/Unauthorized/);
  await assert.rejects(handle({sender:teacher,senderFrame:mainFrame},'start',{source:'display',adapter:0,display:0}),/Unknown/);
});
test('DXGI mapping binds both adapter device and output; missing adapter is rejected',()=>{
  assert.throws(()=>config({source:'display',display:0}),/adapter/);
  const a=inputArgs(config({source:'display',adapter:2,display:1}));
  assert.ok(a.includes('d3d11va=cap:2'));assert.ok(a.includes('cap'));assert.ok(a.some(s=>s.includes('output_idx=1')));
});
