import {readFileSync,statSync,writeFileSync,unlinkSync} from 'node:fs';
import {LinuxMediaAgent} from './linux-agent.mjs';
import {FormalMediaAgent} from './formal-contract.mjs';
import {createFormalRuntime} from './formal-runtime.mjs';
import {connectServerAgent} from './server-link.mjs';
const path=process.argv[2];if(!path)throw Error('Protected host config path required');
if(process.platform!=='linux')throw Error('Actual S5 native owner requires Linux');
const st=statSync(path);if(st.uid!==process.getuid()||(st.mode&0o077))throw Error('Owner-only host configuration required');
const config=JSON.parse(readFileSync(path,'utf8'));if(!['no-room','formal'].includes(config.mode))throw Error('Media mode not provisioned');
const native=new LinuxMediaAgent(config);
let agent=native;
if(config.mode==='formal'){
  if(!config.operatorFile||!config.provider||!config.secrets)throw Error('Formal operator/provider/secret references required');
  const runtime=await createFormalRuntime({operatorFile:config.operatorFile,providerConfig:config.provider,references:config.secrets,approvals:config.approvals,agent:native,runtimeDir:config.runtimeDir,capMs:config.capMs,leaseMs:config.leaseMs});
  agent=new FormalMediaAgent({runtime,agent:native});
}
const socket=connectServerAgent({...config,ca:readFileSync(config.caFile,'utf8'),agent});
// Bounded private socket lifecycle evidence next to the agent lifecycle log.
socket.on('connect',()=>native.logEvent('socket-connect'));
socket.on('disconnect',(reason)=>native.logEvent('socket-disconnect',{reason:String(reason).slice(0,80)}));
socket.on('connect_error',(error)=>native.logEvent('socket-error',{error:String(error?.message||error).slice(0,160)}));
const readyFile=config.readyFile||process.env.UUUCLASS_READY_FILE||'';
// A stale readiness marker from an earlier owned process must never authorise a start.
if(readyFile){try{unlinkSync(readyFile);}catch{}}
if(readyFile){
  socket.on('connect',()=>writeFileSync(readyFile,String(process.pid),{mode:0o600}));
  socket.on('disconnect',()=>{try{unlinkSync(readyFile);}catch{}});
}
const shutdown=()=>{try{agent.lost();}catch{};try{socket.stopReconnect?.();socket.close();}catch{};if(readyFile){try{unlinkSync(readyFile);}catch{}};setTimeout(()=>process.exit(0),250);};
process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
