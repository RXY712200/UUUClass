import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {ClassroomMedia} from './coordinator.mjs';
import {TeacherServerLink} from './server-link.mjs';
import {TeacherScreenSource,StudentMedia} from './windows-host.mjs';
import {createFormalTeacherLink,formalReadiness} from './formal-client-runtime.mjs';

export function installMediaMain({ipcMain,roles,BrowserWindow,powerMonitor,dialog,service,gateway,authority,transportHost,configPath,profile}){
  const source=new TeacherScreenSource();let server=null;let mode='no-room';
  if(configPath){const config=JSON.parse(readFileSync(configPath,'utf8'));if(config.mode!=='no-room')throw Error('Live RTC composition is not provisioned');}
  const formal=formalReadiness(profile,{transportReady:!!transportHost,grantPortReady:!!transportHost,sdkReady:true});
  if(profile?.mode==='volcengine-vps'&&formal.ready&&transportHost){
    try{server=createFormalTeacherLink({transport:transportHost.transport,profile});mode='formal';}
    catch(error){server=null;mode='formal';}
  }
  const media=new ClassroomMedia({classroom:service,server,source,idleSeconds:()=>powerMonitor.getSystemIdleTime(),mode,appIdPool:profile?.appIdPool||[]});
  if(profile?.mode==='volcengine-vps'&&!formal.ready)
    media.snapshot={...media.snapshot,mode:'formal',reason:'正式媒体未就绪：'+formal.missing.join('、')};
  authority.setMedia(media);
  const students=new Map(),pendingFrames=new Map();
  function record(client){const b=gateway.bindings.get(client);if(!b||!gateway.valid(b))throw Error('Authenticated classroom session required');
    const c=service.current();return {classroomId:c.id,identityId:b.id,participantId:c.presence[b.id].participantId,sessionId:createHash('sha256').update(b.token).digest('hex'),generation:1};}
  function receiver(sender){if(students.has(sender.id))return students.get(sender.id);
    const r=new StudentMedia({present:frame=>new Promise((resolve,reject)=>{
      if(pendingFrames.has(sender.id))return reject(Error('Embedded frame bound'));
      const key=`${frame.generation}:${frame.decodedOrdinal}`;const timer=setTimeout(()=>{pendingFrames.delete(sender.id);reject(Error('Renderer did not acknowledge frame'));},900);
      pendingFrames.set(sender.id,{key,resolve:()=>{clearTimeout(timer);resolve();}});sender.send('uuu-media-frame-v1',{...frame,key});
    })});students.set(sender.id,r);return r;}
  ipcMain.handle('media-frame-ack',(event,key)=>{if(event.senderFrame!==event.sender.mainFrame||roles.get(event.sender.id)!=='student')throw Error('Unauthorized frame ACK');const p=pendingFrames.get(event.sender.id);if(p?.key===key){pendingFrames.delete(event.sender.id);p.resolve();}});
  ipcMain.handle('media-control',async(event,op,args={})=>{
    if(event.senderFrame!==event.sender.mainFrame||!roles.has(event.sender.id))throw Error('Unauthorized media frame');
    if(op==='state')return media.snapshot;
    if(roles.get(event.sender.id)!=='teacher')throw Error('Teacher broadcast authorization required');
    if(op==='sources')return source.sources();
    if(op==='start')return media.start(args.sourceToken);
    if(op==='stop')return media.stop();
    if(op==='continue')return media.continueBroadcast();
    throw Error('Unknown media control');
  });
  media.on('state',state=>{
    for(const w of BrowserWindow.getAllWindows())if(!w.isDestroyed())w.webContents.send('uuu-media-state-v1',state);
    if(state.state==='idle-warning')void dialog.showMessageBox({type:'warning',title:'屏幕广播即将停止',message:'电脑已30秒无操作，10秒后停止广播。课堂和作业会保留。',buttons:['继续广播','立即停止广播'],defaultId:0,cancelId:1}).then(answer=>{if(media.broadcast===state.broadcast&&media.generation===state.broadcastGeneration){if(answer.response===0)media.continueBroadcast();else void media.stop('teacher-idle-stop');}});
  });
  source.on('fault',e=>void media.fail(e));
  const timer=setInterval(()=>{media.heartbeat();for(const r of students.values())void r.tick();void media.tick().catch(e=>media.fail(e));},500);timer.unref?.();
  return {media,
    async before(role,client,op,args){if(role==='student'&&op.startsWith('media'))return media.command(record(client),op,args);},
    async after(role,sender,op,args,result){
      if(role==='teacher'){if(op==='create'&&result?.ok!==false)media.authorizeOpen();if(op==='end')await media.stop('classroom-ended');return {...result,media:media.snapshot};}
      let r;try{r=record(sender.id);}catch{return result;}
      if(['checkAck','checkRespond'].includes(op))await media.checkEvent(r,op,args);
      const view=media.view(r);await receiver(sender).apply(view);return {...result,media:view};
    },
    async shutdown(){clearInterval(timer);try{if(!service.current().ended)service.act('end');}catch{}await Promise.allSettled([...students.values()].map(r=>r.stop()));await media.stop('teacher-exit');},
  };
}

export async function installRemoteStudentMedia({ipcMain,proxy,roles,privateLive=null,helperPath}){
  const {StudentMedia}=await import('./windows-host.mjs');
  const receivers=new Map(),views=new Map(),senders=new Map(),pendingAcks=new Map();
  let expired=false;
  function publicView(id){
    return views.get(id)||{state:'stopped',mode:'no-room',reason:'Live receiver grant not provisioned'};
  }
  function mergedStatus(base,status){
    const known=["grant-pending","helper-starting","helper-ready","room-joined","stream-bound","playing","retirement-uncertain","media-failed","stopped"];
    return {...base,receiverStatus:status,state:known.includes(status)?status:base.state};
  }
  function publishStatus(sender,status){
    const base=views.get(sender.id);if(!base)return;
    const next=mergedStatus(base,status);views.set(sender.id,next);
    try{if(!sender.isDestroyed?.())sender.send('uuu-media-state-v1',next);}catch{}
  }
  const get=sender=>{
    if(!receivers.has(sender.id)){
      senders.set(sender.id,sender);
      receivers.set(sender.id,new StudentMedia({
        present:frame=>new Promise((resolve,reject)=>{
          const key=`${frame.generation}:${frame.decodedOrdinal}`;
          sender.send('uuu-media-frame-v1',{...frame,key});
          const timer=setTimeout(()=>{pendingAcks.delete(sender.id);reject(Error('Renderer did not acknowledge frame'));},900);
          pendingAcks.set(sender.id,{key,resolve:()=>{clearTimeout(timer);resolve();}});
        }),
        helperPath,
        privateLive:privateLive||undefined,
        onStatus:status=>publishStatus(sender,status),
      }));
    }
    return receivers.get(sender.id);
  };
  ipcMain.handle('media-frame-ack',(event,key)=>{if(event.senderFrame!==event.sender.mainFrame||roles.get(event.sender.id)!=='student')throw Error('Unauthorized frame ACK');const p=pendingAcks.get(event.sender.id);if(p?.key===key){pendingAcks.delete(event.sender.id);p.resolve();}});
  ipcMain.handle('media-control',(event,op)=>{if(event.senderFrame!==event.sender.mainFrame||roles.get(event.sender.id)!=='student')throw Error('Unauthorized media caller');if(op!=='state')throw Error('Teacher broadcast authorization required');return publicView(event.sender.id);});
  let receiversPaused=false, authorityExpired=false, watchdogScope="";
  const timer=setInterval(()=>{
    if(authorityExpired)return;
    const age=proxy.authorityAge();
    if(age>30000){
      authorityExpired=true;
      // Media heartbeat expiry alone must not revoke business authority. A
      // sustained absence of successful authenticated business commands does:
      // this aligns with the existing 30 s classroom reconnect grace.
      proxy.expireTeacherAuthority();
      for(const r of receivers.values())void r.stop();
      return;
    }
    if(!receiversPaused&&age>6000){
      receiversPaused=true;
      for(const r of receivers.values())void r.stop();
    } else if(receiversPaused&&age<1000&&proxy.info().phase==="ready"){
      receiversPaused=false;
    }
  },500);timer.unref?.();
  return {
    async apply(sender,result){
      if(result?.media){
        const view={...result.media};
        const scope=view.broadcast ? `${view.classroom || ""}:${view.broadcast}` : "";
        // A new authenticated broadcast is a new media lifecycle. Reset both
        // watchdog states so a previous teacher-loss retirement cannot disable
        // liveness enforcement for the new classroom/session.
        if(scope && scope!==watchdogScope){watchdogScope=scope;receiversPaused=false;authorityExpired=false;}
        views.set(sender.id,view);
        try{await get(sender).apply(view);}catch(error){
          const failed={...view,state:'media-failed',receiverStatus:'media-failed',reason:error.message};
          views.set(sender.id,failed);
          try{if(!sender.isDestroyed?.())sender.send('uuu-media-state-v1',failed);}catch{}
        }
        result={...result,media:publicView(sender.id)};
      }
      return result;
    },
    close(){clearInterval(timer);return Promise.allSettled([...receivers.values()].map(r=>r.stop()));},
  };
}
