import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AccessUnits, Mailbox, MAX_AU, pack, WireReader } from '../src/protocol.mjs';
import { config, inputArgs } from '../src/media.mjs';
const nal = (...types) => Buffer.concat(types.map(t => Buffer.from([0,0,0,1,t,0x80,0x23])));
const idr = nal(9,7,8,5), p = nal(9,1);
const hello = () => { const b=Buffer.alloc(16); [1920,1080,15,1].forEach((v,i)=>b.writeUInt32LE(v,i*4)); return pack({type:1,sequence:0,timestampUs:0,payload:b}); };
test('AUD parser survives every byte boundary and emits owned Annex-B units', () => {
  const frames=[]; const parser=new AccessUnits((bytes,flags)=>frames.push({bytes,flags}));
  const input=Buffer.concat([idr,p,p]); for (const b of input) parser.push(Buffer.from([b])); parser.end();
  assert.equal(frames.length,3); assert.deepEqual(frames.map(f=>f.flags),[7,0,0]);
  assert.deepEqual(frames[0].bytes,idr); input.fill(0); assert.deepEqual(frames[0].bytes,idr);
});
test('AU bound and incomplete recovery rejected', () => {
  assert.throws(()=>new AccessUnits(()=>{}).push(Buffer.alloc(MAX_AU+5)),/bound|exceeds/);
  const parser=new AccessUnits(()=>{}); parser.push(nal(9,5)); assert.throws(()=>parser.end(),/SPS/);
});
test('exactly 2 MiB AU accepts a byte-split following AUD; invalid HELLO flags rejected',()=>{
  const frames=[], parser=new AccessUnits(b=>frames.push(b));
  const full=Buffer.concat([idr,Buffer.alloc(MAX_AU-idr.length,0x55)]);
  parser.push(full); for(const b of p)parser.push(Buffer.from([b])); parser.end();
  assert.equal(frames[0].length,MAX_AU); assert.deepEqual(frames[1],p);
  const bad=hello(); bad[5]=1; assert.throws(()=>new WireReader().accept(bad),/HELLO/);
});
test('S.3 exact offsets, SHA256, first HELLO and monotonic sequences/timestamps',()=>{
  const reader=new WireReader(); reader.accept(hello());
  const wire=pack({flags:7,sequence:1,timestampUs:42,payload:idr});
  assert.equal(wire.toString('ascii',0,4),'US31'); assert.equal(wire.readUInt32LE(24),idr.length);
  assert.deepEqual(reader.accept(wire).payload,idr);
  assert.throws(()=>reader.accept(wire),/sequence/);
  const bad=pack({sequence:2,timestampUs:43,payload:p}); bad[bad.length-1]^=1; assert.throws(()=>reader.accept(bad),/hash/);
  assert.throws(()=>reader.accept(pack({sequence:2,timestampUs:41,payload:p})),/VIDEO/);
  assert.throws(()=>new WireReader().accept(wire),/HELLO/);
});
test('S.3 rejects oversized, reserved, forged flags and post-STOP data',()=>{
  const r=new WireReader(); r.accept(hello());
  const wire=pack({flags:7,sequence:1,timestampUs:1,payload:idr});
  const reserved=Buffer.from(wire); reserved[60]=1; assert.throws(()=>r.accept(reserved),/fields/);
  const forged=Buffer.from(wire); forged[5]=0; assert.throws(()=>r.accept(forged),/VIDEO/);
  assert.throws(()=>pack({sequence:1,timestampUs:1,payload:Buffer.alloc(MAX_AU+1)}),/bound/);
  r.accept(pack({type:5,sequence:2,timestampUs:0,payload:Buffer.alloc(0)})); assert.throws(()=>r.accept(wire),/header/);
});
test('bounded slow consumer drops reference chain and recovers only on complete IDR',async()=>{
  let requests=0; const box=new Mailbox(()=>requests++);
  assert.equal(box.push({payload:p,flags:0}),false);
  box.push({payload:idr,flags:7}); box.push({payload:p,flags:0}); box.push({payload:p,flags:0});
  assert.equal(requests,1); assert.equal(box.queue.length,0); assert.equal(box.waiting,true);
  assert.equal(box.push({payload:p,flags:0}),false); box.push({payload:idr,flags:7});
  assert.deepEqual((await box.take()).payload,idr); box.close(); assert.equal(await box.take(),undefined);
  assert.ok(box.peakFrames<=2); assert.ok(box.peakBytes<=2*MAX_AU); box.clear(); assert.equal(box.bytes,0);
});
test('source selection is explicit and argument-safe; rates bounded',()=>{
  assert.throws(()=>config({source:'window',hwnd:'1;anything'})); assert.throws(()=>config({source:'display'}));
  assert.throws(()=>config({fps:60})); assert.throws(()=>config({bitrate:-1}));
  assert.ok(inputArgs(config({source:'window',hwnd:'123'})).includes('hwnd=123'));
});
