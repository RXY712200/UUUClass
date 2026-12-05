import assert from 'node:assert/strict';
process.env.UUUB_FFMPEG='D:/Teacher/media-runtime/ffmpeg/bin/ffmpeg.exe';
const {ScreenSource}=await import('../../../modules/local-screen-media/src/source.mjs');
const s=new ScreenSource({source:'synthetic',fps:15},'h264_mf_software');let failure;s.on('fault',e=>failure=e);
try{await s.start();const end=Date.now()+8000;while(s.stats.frames<45&&Date.now()<end){s.requestKeyframe();await new Promise(r=>setTimeout(r,100));}assert(!failure,failure?.message);assert(s.stats.frames>=30);assert(s.stats.idrs>=2);assert.equal(s.stats.restarts,0);console.log(JSON.stringify({actualH264:true,frames:s.stats.frames,idrs:s.stats.idrs,remoteRequestsDoNotRestartEncoder:true}));}finally{await s.stop({abort:true});}
