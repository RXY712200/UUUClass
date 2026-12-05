import {EventEmitter} from 'node:events';
import {timingSafeEqual,randomUUID} from 'node:crypto';
import {io} from 'socket.io-client';

const NS='/uuu-media-host-v1';
const bounded=(x,max=8192)=>Buffer.byteLength(JSON.stringify(x))<=max;
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
// Private host credential is NEVER part of a classroom join bundle or renderer state.
export class TeacherServerLink extends EventEmitter {
  constructor({transport,hostCapability,ingressConfig}){
    super();if(typeof hostCapability!=='string'||hostCapability.length<43)throw Error('Protected host capability required');
    this.ingressConfig=ingressConfig;this.pending=0;this.renewSequence=0;
    this.ns=transport.io.of(NS);
    // A host reconnects with the same authenticated capability after its transport
    // restarts. The newest authorized session becomes the only live host; a stale
    // or duplicate socket is retired explicitly instead of being silently adopted.
    this.ns.use((s,next)=>next(equal(s.handshake.auth?.capability,hostCapability)?undefined:Error('Unauthorized media host')));
    this.ns.on('connection',s=>{
      const previous=this.socket;
      const replaced=!!previous&&previous!==s&&previous.connected;
      this.socket=s;
      if(previous&&previous!==s)previous.disconnect(true);
      // A live host replacement is a loss for the old scope: the teacher stops the
      // broadcast instead of continuing it on a host that never started that scope.
      if(replaced)this.emit('lost');
      s.on('disconnect',()=>{if(this.socket===s){this.socket=null;this.emit('lost');}});
      s.on('media:event',e=>{if(this.socket===s&&bounded(e))this.emit('event',e);});
    });
  }
  async rpc(op,body={}){
    if(!this.socket?.connected)throw Error('Configured Linux media host is not connected');
    const limit=op.startsWith('grant')?16384:8192;
    if(this.pending>=128||!bounded(body,limit))throw Error('Media host request bound');
    this.pending++;
    const frame={request:randomUUID(),op,body,expiresAt:Date.now()+60000};
    const send=()=>new Promise((resolve,reject)=>this.socket.timeout(op==='grantRenew'?50000:op.startsWith('grant')?30000:op==='stop'?30000:op==='renew'?2500:8000).emit('media:control',frame,(error,result)=>error?reject(Error('Media host ACK deadline')):result?.ok===false?reject(Error(result.reason||'Media host refused')):resolve(result)));
    try{try{return await send();}catch(error){if(op.startsWith('grant')&&/ACK deadline/.test(error.message)&&this.socket?.connected)return await send();throw error;}}
    finally{this.pending--;}
  }
  async start(scope){const result=await this.rpc('start',scope);if(!result?.ingress||typeof result.ingress!=='object')throw Error('Media host did not return an ingress');return {ingress:{...result.ingress,...Object.fromEntries(['host','port','ca','cert','key','servername'].filter(k=>this.ingressConfig?.[k]).map(k=>[k,this.ingressConfig[k]]))},noRoom:scope?.mode==='no-room',leaseExpiresAt:result.leaseExpiresAt,broadcastDeadlineMs:result.broadcastDeadlineMs};}
  request(body){return this.rpc('command',body);}
  renew(body){return this.rpc('renew',{...body,renewSequence:++this.renewSequence});}
  finishStop(body){return this.rpc('finishStop',body);}
  async status(body={}){return (await this.rpc('status',body))?.result||null;}
  async grantIssue(body){return (await this.rpc('grantIssue',body))?.result;}
  async grantClaim(body){return (await this.rpc('grantClaim',body))?.result;}
  async grantRenew(body){return (await this.rpc('grantRenew',body))?.result;}
  async grantRetire(body){return (await this.rpc('grantRetire',body))?.result;}
  async retire(body){return (await this.rpc('retire',body))?.result;}
  stop(body){return this.socket?.connected?this.rpc('stop',body):Promise.reject(Error('Server cleanup unconfirmed; server lease must expire'));}
}

export function connectServerAgent({endpoint,ca,hostCapability,agent,allowLoopbackHttp=false,reconnect=true,reconnectDelayMs=500,reconnectDelayMaxMs=5000}){
  const url=new URL(endpoint);
  if(url.protocol!=='https:'&&!(allowLoopbackHttp&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)))throw Error('Authenticated teacher TLS route required');
  const socket=io(endpoint+NS,{
    transports:['websocket'],auth:{capability:hostCapability},ca,rejectUnauthorized:true,
    reconnection:reconnect!==false,reconnectionAttempts:Infinity,
    reconnectionDelay:reconnectDelayMs,reconnectionDelayMax:reconnectDelayMaxMs,randomizationFactor:0.5,timeout:10000,
  });
  // The teacher may not be listening yet, or its media namespace may not exist for a
  // few hundred milliseconds after a transport restart. Socket.IO treats a denied
  // namespace handshake as terminal (socket.active=false), so retry it explicitly
  // with the same bounded backoff the manager uses for transport failures.
  let retryTimer=null,delay=reconnectDelayMs,closed=false,established=false;
  const schedule=()=>{
    if(closed||reconnect===false||retryTimer)return;
    retryTimer=setTimeout(()=>{retryTimer=null;if(!closed)socket.connect();},delay);
    delay=Math.min(Math.round(delay*2),reconnectDelayMaxMs);
  };
  socket.on('connect',()=>{established=true;delay=reconnectDelayMs;clearTimeout(retryTimer);retryTimer=null;});
  socket.on('connect_error',()=>{if(!socket.active)schedule();});
  socket.on('media:control',async(q,ack)=>{
    if(!bounded(q)||typeof q?.request!=='string')return ack({ok:false,reason:'Invalid host frame'});
    try{ack(await agent.handle(q));}catch(e){ack({ok:false,reason:e.message});}
  });
  socket.on('disconnect',()=>{
    // The retired scope must never be resurrected by a later reconnect.
    if(established){established=false;agent.lost();}
  });
  agent.on('event',e=>{if(socket.connected&&bounded(e))socket.emit('media:event',e);});
  socket.stopReconnect=()=>{
    closed=true;clearTimeout(retryTimer);retryTimer=null;
    if(socket.io?.opts)socket.io.opts.reconnection=false;
  };
  return socket;
}
