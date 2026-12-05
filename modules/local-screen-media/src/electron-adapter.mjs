import {EventEmitter} from 'node:events';
import {randomUUID} from 'node:crypto';
import {ScreenSource,enumerate} from './source.mjs';
import {EncodedReceiver} from './receiver.mjs';
import {probeBackends} from './settings.mjs';
import {cleanup} from './process.mjs';

// Media-only adapter: no classroom, roster, student identity or admission policy.
export class LocalMediaController extends EventEmitter {
  constructor({backend}={}){super();this.backend=backend;this.catalog=new Map();this.snapshot={state:'stopped',demo:true,transport:'local encoded callback; no RTC'};}
  publish(state,extra={}){this.snapshot={...this.snapshot,state,...extra};this.emit('state',this.snapshot);}
  async sources(){
    const windows=await enumerate('window'),displays=await enumerate('display');this.catalog.clear();
    const choices=[{label:'合成测试源（不采集屏幕）',config:{source:'synthetic'}},
      ...windows.filter(w=>w.identity).map(w=>({label:`窗口：${w.title}`,config:{source:'window',hwnd:w.hwnd,identity:w.identity}})),
      ...displays.filter(d=>d.attached).map(d=>({label:`显示器：适配器 ${d.adapter}／输出 ${d.output}（${d.width}×${d.height}）`,config:{source:'display',adapter:d.adapter,display:d.output,identity:d.identity}}))];
    return choices.map(c=>{const token=randomUUID();this.catalog.set(token,c.config);return {token,label:c.label};});
  }
  async displaySources(){
    const displays=(await enumerate('display')).filter(d=>d.attached);
    const previous=new Map([...this.catalog].map(([token,c])=>[JSON.stringify(c),token]));
    this.catalog.clear();
    return displays.map((d,index)=>{
      const config={source:'display',adapter:d.adapter,display:d.output,identity:d.identity};
      const token=previous.get(JSON.stringify(config))||randomUUID();this.catalog.set(token,config);
      return {token,label:(displays.length===1?'整个屏幕':`整个屏幕 ${index+1}`)+`（${d.width}×${d.height}）`};
    });
  }
  start(token){
    if(this.session)return Promise.reject(Error('Media session already active'));
    const c=this.catalog.get(token);if(!c)return Promise.reject(Error('Select a current source explicitly'));
    const s=this.session={closed:false,abortController:new AbortController()};this.publish('starting',{error:undefined,firstPresentation:false});
    s.startTask=(async()=>{
      try{
        if(!this.backend)this.backend=(await probeBackends({signal:s.abortController.signal})).selected;
        if(s.closed)return;
        const source=s.source=new ScreenSource(c,this.backend),receiver=s.receiver=new EncodedReceiver({requestKeyframe:()=>source.requestKeyframe()});
        const fail=e=>{s.error??=e;this.publish('error',{error:e.message});void this.stop().catch(()=>{});};
        source.on('fault',fail);receiver.on('fault',fail);
        receiver.on('state',e=>{if(!s.closed && !s.error)this.publish(e.state);});
        receiver.on('presented',e=>{if(!s.closed && !s.error)this.publish('playing',{firstPresentation:true,generation:e.generation,decodedOrdinal:e.decodedOrdinal});});
        source.on('accessUnit',f=>{try{if(!s.closed || !s.abort)receiver.push(f);}catch(e){fail(e);}});
        await receiver.start();if(!s.closed)await source.start();
      }catch(e){if(!s.closed){s.error??=e;this.publish('error',{error:e.message});}await cleanup([()=>s.source?.stop({abort:true}),()=>s.receiver?.stop({abort:true})]);if(this.session===s)this.session=undefined;if(s.error)throw e;}
    })();return s.startTask;
  }
  stop(){
    const s=this.session;if(!s)return Promise.resolve(this.snapshot);
    if(s.stopTask)return s.stopTask;s.closed=true;s.abort=!!s.error;s.abortController.abort();
    s.stopTask=(async()=>{
      let error;
      try{await cleanup([()=>s.source?.stop({abort:s.abort}),async()=>{await s.startTask?.catch(e=>{s.error??=e;});},()=>s.receiver?.stop({abort:s.abort})]);}catch(e){error=e;s.error??=e;}
      if(this.session===s)this.session=undefined;
      this.publish(s.error?'error':'stopped',{error:s.error?.message});if(error)throw error;return this.snapshot;
    })();return s.stopTask;
  }
}

export function installElectronAdapter({ipcMain,roleOf,controller}){
  const channel='uuu-b-media-v1';
  ipcMain.handle(channel,async(event,op,args)=>{
    const role=roleOf(event.sender);
    if(!role || event.senderFrame!==event.sender.mainFrame)throw Error('Unauthorized media caller');
    if(op==='state')return controller.snapshot;
    if(role!=='teacher')throw Error('Teacher media authorization required');
    if(op==='sources')return controller.sources();
    if(op==='start' && typeof args?.sourceToken==='string')return controller.start(args.sourceToken);
    if(op==='stop')return controller.stop();
    throw Error('Unknown media operation');
  });
  return ()=>ipcMain.removeHandler(channel);
}
