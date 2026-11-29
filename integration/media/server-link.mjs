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
    this.ingressConfig=ingressConfig;this.pending=0;
    this.ns=transport.io.of(NS);
    this.ns.use((s,next)=>next(equal(s.handshake.auth?.capability,hostCapability)&&!this.socket?undefined:Error('Unauthorized media host')));
    this.ns.on('connection',s=>{
      this.socket=s;s.on('disconnect',()=>{if(this.socket===s){this.socket=null;this.emit('lost');}});
      s.on('media:event',e=>{if(this.socket===s&&bounded(e))this.emit('event',e);});
    });
  }
  async rpc(op,body={}){
    if(!this.socket?.connected)throw Error('Configured Linux media host is not connected');
    const limit=op.startsWith('grant')?16384:8192;
    if(this.pending>=128||!bounded(body,limit))throw Error('Media host request bound');
    this.pending++;
    try{return await new Promise((resolve,reject)=>this.socket.timeout(op==='stop'?30000:8000).emit('media:control',{request:randomUUID(),op,body},(error,result)=>error?reject(Error('Media host ACK deadline')):result?.ok===false?reject(Error(result.reason||'Media host refused')):resolve(result)));}
    finally{this.pending--;}
  }
  async start(scope){const result=await this.rpc('start',scope);if(!result?.ingress||typeof result.ingress!=='object')throw Error('Media host did not return an ingress');return {ingress:{...result.ingress,...this.ingressConfig},noRoom:scope?.mode==='no-room',leaseExpiresAt:result.leaseExpiresAt,broadcastDeadlineMs:result.broadcastDeadlineMs};}
  request(body){return this.rpc('command',body);}
  renew(body){return this.rpc('renew',body);}
  finishStop(body){return this.rpc('finishStop',body);}
  async status(body={}){return (await this.rpc('status',body))?.result||null;}
  async grantIssue(body){return (await this.rpc('grantIssue',body))?.result;}
  async grantClaim(body){return (await this.rpc('grantClaim',body))?.result;}
  async grantRenew(body){return (await this.rpc('grantRenew',body))?.result;}
  async grantRetire(body){return (await this.rpc('grantRetire',body))?.result;}
  async retire(body){return (await this.rpc('retire',body))?.result;}
  stop(body){return this.socket?.connected?this.rpc('stop',body):Promise.reject(Error('Server cleanup unconfirmed; server lease must expire'));}
}

export function connectServerAgent({endpoint,ca,hostCapability,agent,allowLoopbackHttp=false}){
  const url=new URL(endpoint);
  if(url.protocol!=='https:'&&!(allowLoopbackHttp&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)))throw Error('Authenticated teacher TLS route required');
  const socket=io(endpoint+NS,{transports:['websocket'],auth:{capability:hostCapability},ca,rejectUnauthorized:true,reconnection:false});
  socket.on('media:control',async(q,ack)=>{
    if(!bounded(q)||typeof q?.request!=='string')return ack({ok:false,reason:'Invalid host frame'});
    try{ack(await agent.handle(q));}catch(e){ack({ok:false,reason:e.message});}
  });
  socket.on('disconnect',()=>agent.lost());
  agent.on('event',e=>{if(socket.connected&&bounded(e))socket.emit('media:event',e);});
  return socket;
}
