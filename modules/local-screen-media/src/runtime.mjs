import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import {existsSync,readFileSync} from 'node:fs';
export const shipping=process.env.UUUB_RUNTIME_MODE==='shipping';
export function runtimePaths(){
  if(!shipping)return {ffmpeg:process.env.UUUB_FFMPEG||'ffmpeg',surface:new URL('../.local/surface.exe',import.meta.url),receiver:new URL('../.local/receiver/rtc-receiver.exe',import.meta.url),profile:'development-external'};
  if(process.env.UUUB_FFMPEG)throw Error('External FFmpeg override is forbidden in shipping profile');
  const root=resolve(process.env.UUUB_MEDIA_RUNTIME_ROOT || join(process.resourcesPath || fileURLToPath(new URL('..',import.meta.url)),'media-runtime'));
  const manifest=JSON.parse(readFileSync(join(root,'runtime-manifest.json'),'utf8').replace(/^\uFEFF/,''));
  if(manifest.profile!=='lgpl-mf' || manifest.gpl || manifest.nonfree || !manifest.encoders.includes('h264_mf_software'))throw Error('Invalid shipping media runtime profile');
  const ffmpeg=join(root,'ffmpeg','bin','ffmpeg.exe'),surface=join(root,'native','surface.exe');
  if(!existsSync(ffmpeg) || !existsSync(surface))throw Error('Packaged media runtime is incomplete');
  return {root,ffmpeg,surface:pathToFileURL(surface),receiver:pathToFileURL(join(root,'native','rtc-receiver.exe')),profile:'shipping-lgpl-mf'};
}
