import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {TeacherServerLink} from '../server-link.mjs';

const capability='c'.repeat(48);
function harness(){
  const ns=new EventEmitter();
  let middleware=null;ns.use=fn=>{middleware=fn;};
  const link=new TeacherServerLink({transport:{io:{of:()=>ns}},hostCapability:capability,ingressConfig:{}});
  const lost=[];link.on('lost',()=>lost.push(true));
  const socket=auth=>{
    const s=new EventEmitter();s.connected=true;s.handshake={auth};s.disconnects=0;
    s.disconnect=()=>{s.disconnects++;s.connected=false;s.emit('disconnect');};
    return s;
  };
  const accept=s=>{let denied=null;middleware(s,error=>{denied=error||null;});if(denied)return denied;ns.emit('connection',s);return null;};
  return {ns,link,lost,socket,accept};
}

test('only the authenticated capability is accepted',()=>{
  const h=harness();
  assert.match(h.accept(h.socket({capability:'x'.repeat(48)})).message,/Unauthorized/);
  assert.equal(h.link.socket,undefined);
  assert.equal(h.accept(h.socket({capability})),null);
  assert.ok(h.link.socket);
  assert.equal(h.lost.length,0);
});

test('a live replacement retires the previous socket and reports one loss',()=>{
  const h=harness();
  const first=h.socket({capability}),second=h.socket({capability});
  h.accept(first);
  h.accept(second);
  assert.equal(h.link.socket,second);
  assert.equal(first.connected,false);
  assert.equal(first.disconnects,1);
  assert.equal(h.lost.length,1);
});

test('a stale replacement is adopted without an extra loss; a late old disconnect is ignored',()=>{
  const h=harness();
  const first=h.socket({capability}),second=h.socket({capability});
  h.accept(first);
  first.connected=false; // transport already gone but not yet observed by the link
  h.accept(second);
  assert.equal(h.lost.length,0);
  assert.equal(h.link.socket,second);
  first.emit('disconnect');
  assert.equal(h.link.socket,second);
  assert.equal(h.lost.length,0);
  second.emit('disconnect');
  assert.equal(h.link.socket,null);
  assert.equal(h.lost.length,1);
});

test('media events are only accepted from the currently adopted host',()=>{
  const h=harness();
  const first=h.socket({capability}),second=h.socket({capability});
  h.accept(first);
  const events=[];h.link.on('event',e=>events.push(e));
  first.emit('media:event',{a:1});
  h.accept(second);
  first.emit('media:event',{a:2});
  second.emit('media:event',{a:3});
  assert.deepEqual(events.map(e=>e.a),[1,3]);
});
