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
connectServerAgent({...config,ca:readFileSync(config.caFile,'utf8'),agent});
process.once('SIGTERM',()=>agent.lost());process.once('SIGINT',()=>agent.lost());
