import {EventEmitter} from 'node:events';
import {Mailbox,MAX_AU,inspect} from './protocol.mjs';
import {Player} from './player.mjs';
import {cleanup} from './process.mjs';

// Call push synchronously inside the SDK callback. It copies before returning.
// Ordinals in native events identify raw decoder output, never an input AU.
export class EncodedReceiver extends EventEmitter {
  constructor({requestKeyframe=()=>{},player=new Player()}={}){
    super();this.player=player;this.requestKeyframe=requestKeyframe;this.box=new Mailbox(requestKeyframe);
    this.state='stopped';this.stats={received:0,accepted:0,gaps:0,replays:0};
    player.on('fault',e=>this.fail(e));
    player.on('diagnostic',e=>this.emit('diagnostic',e));
    player.on('presented',e=>{if(e.generation<(this.minimumPresentedGeneration??0))return;this.setState('playing');this.emit('presented',e);});
  }
  setState(state){if(this.state!==state){this.state=state;this.emit('state',{state});}}
  retireCurrentStream(){this.box.clear();this.minimumPresentedGeneration=this.player.generation+1;this.setState('recovering');}
  fail(e){if(this.failure)return;this.failure=e;this.setState('error');this.box.close();this.emit('fault',e);}
  async start(){
    if(this.started)throw Error('Receiver already used');this.started=true;await this.player.start();this.setState('waiting');
    this.pump=(async()=>{
      let lastSequence,lastEpoch;
      for(;;){
        const f=await this.box.take();if(!f)break;
        if(this.failure)throw this.failure;
        if(lastSequence!==undefined && (f.epoch!==lastEpoch || f.sequence!==lastSequence+1n)){
          this.setState('recovering');await this.player.recover();
        }
        if(await this.player.accept(f))this.stats.accepted++;
        lastSequence=f.sequence;lastEpoch=f.epoch;
      }
    })().catch(e=>this.fail(e));
  }
  observeSDK({payload,timestampUs,streamGeneration,discontinuity=false}){
    if(!this.started || this.closing || this.failure)return false;
    if(!Buffer.isBuffer(payload) || !payload.length || payload.length>MAX_AU)throw Error('SDK callback payload bound');
    if(!Number.isSafeInteger(streamGeneration) || streamGeneration<0)throw Error('SDK stream generation required');
    if(this.sdkGeneration!==undefined && streamGeneration<this.sdkGeneration)return false;
    if(this.sdkGeneration!==streamGeneration || discontinuity){
      this.sdkGeneration=streamGeneration;this.sdkEpoch=(this.epoch??-1)+1;this.sdkSequence=0n;
    }
    // This counter orders callbacks locally; it is NOT a sender/network AU ID.
    const flags=inspect(payload).flags;
    return this.push({payload,timestampUs,sequence:++this.sdkSequence,epoch:this.sdkEpoch,flags});
  }
  push(frame){
    if(!this.started || this.closing || this.failure)return false;
    if(!Buffer.isBuffer(frame.payload) || !frame.payload.length || frame.payload.length>MAX_AU)throw Error('Receiver payload bound');
    const info=inspect(frame.payload);
    if(!info.vcl || info.flags!==frame.flags || ((frame.flags&1) && frame.flags!==7))throw Error('Receiver invalid AU');
    const sequence=BigInt(frame.sequence),timestampUs=BigInt(frame.timestampUs),epoch=frame.epoch??0;
    if(!Number.isSafeInteger(epoch) || epoch<0 || sequence<1n || timestampUs<0n)throw Error('Receiver invalid metadata');
    if(this.epoch!==undefined && epoch<this.epoch){this.stats.replays++;return false;}
    if(this.epoch===epoch && this.lastSequence!==undefined && (sequence<=this.lastSequence || timestampUs<=this.lastTimestamp)) {this.stats.replays++;return false;}
    if(this.lastSequence!==undefined && (epoch!==this.epoch || sequence!==this.lastSequence+1n)){
      this.stats.gaps++;this.minimumPresentedGeneration=this.player.generation+1;this.box.clear();this.setState('recovering');this.requestKeyframe();
    }
    this.epoch=epoch;this.lastSequence=sequence;this.lastTimestamp=timestampUs;this.stats.received++;
    const accepted=this.box.push({...frame,sequence,timestampUs,epoch,payload:Buffer.from(frame.payload)});
    if(!accepted){this.minimumPresentedGeneration=this.player.generation+1;this.setState('recovering');}
    return accepted;
  }
  stop({abort=false}={}){
    if(this.closeTask)return this.closeTask;this.closing=true;
    if(abort || this.failure)this.box.clear();this.box.close();
    this.closeTask=(async()=>{
      try { await cleanup([()=>this.pump,()=>this.player.stop({abort:abort || !!this.failure}),async()=>this.box.clear()]); } finally { this.localStopConfirmed = this.player.localStopConfirmed === true; }
      this.setState(this.failure?'error':'stopped');if(this.failure)throw this.failure;
    })();return this.closeTask;
  }
}
