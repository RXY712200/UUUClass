import { AccessUnits, Mailbox, pack, WireReader, sha256, inspect, MAX_AU } from './protocol.mjs';
import { child, stop, sleep, write, lines, boundedRun, ffmpeg, surface, deadline } from './process.mjs';
import {shipping} from './runtime.mjs';

export const BASE = ['-hide_banner','-loglevel','info','-nostdin','-filter_threads','1'];
export function config(c = {}) {
  const out = { fps: 15, bitrate: 1500000, source: 'synthetic', ...c };
  if (![10,15].includes(out.fps) || ![800000,1000000,1500000,2000000].includes(out.bitrate)) throw Error('Unsupported FPS/bitrate');
  if (!['synthetic','display','window'].includes(out.source)) throw Error('Select synthetic, display or window explicitly');
  if (out.source === 'display' && (!Number.isInteger(out.adapter) || out.adapter < 0 || out.adapter > 15)) throw Error('Explicit adapter index required');
  if (out.source === 'display' && (!Number.isInteger(out.display) || out.display < 0 || out.display > 15)) throw Error('Explicit display index required');
  if (out.source === 'window' && !/^[1-9][0-9]{0,19}$/.test(String(out.hwnd || ''))) throw Error('Explicit window HWND required');
  return out;
}
export function encoderArgs(backend, c) {
  const options = {
    h264_mf: ['-hw_encoding','1','-flags','low_delay','-rate_control','cbr','-scenario','display_remoting'],
    h264_mf_software: ['-hw_encoding','0','-flags','low_delay','-rate_control','cbr','-scenario','display_remoting'],
    h264_qsv: ['-preset','veryfast','-look_ahead','0'],
    h264_nvenc: ['-preset','p1','-tune','ull','-rc','cbr','-zerolatency','1','-delay','0','-rc-lookahead','0'],
    h264_amf: ['-usage','ultralowlatency','-rc','cbr'],
    libx264: ['-preset','ultrafast','-tune','zerolatency','-x264-params','repeat-headers=1:scenecut=0'],
  };
  if (!options[backend]) throw Error('Unknown encoder backend');
  if(shipping && !['h264_mf','h264_mf_software'].includes(backend))throw Error('Encoder not allowed by shipping runtime profile');
  return ['-an','-c:v',backend==='h264_mf_software'?'h264_mf':backend,...options[backend],'-b:v',String(c.bitrate),'-maxrate',String(c.bitrate),'-bufsize',String(c.bitrate),'-g',String(c.fps),'-bf','0','-bsf:v','h264_mp4toannexb,h264_metadata=aud=remove,h264_metadata=aud=insert','-flush_packets','1','-f','h264','pipe:1'];
}
export function inputArgs(c) {
  if (c.source === 'synthetic') return ['-re','-readrate_initial_burst','0','-readrate_catchup','1','-f','lavfi','-i',`testsrc2=size=1920x1080:rate=${c.fps}`];
  if (c.source === 'display') return ['-init_hw_device',`d3d11va=cap:${c.adapter}`,'-filter_hw_device','cap','-f','lavfi','-i',`ddagrab=output_idx=${c.display}:framerate=${c.fps}:draw_mouse=1,hwdownload,format=bgra`];
  return ['-f','gdigrab','-framerate',String(c.fps),'-draw_mouse','1','-i',`hwnd=${c.hwnd}`];
}
export const FILTER = 'scale=1920:1080:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,format=nv12';

export async function probeBackends(c = {}) {
  c = config(c); const attempts = []; let selected;
  for (const backend of shipping?['h264_mf','h264_mf_software']:['h264_mf','h264_qsv','h264_nvenc','h264_amf','libx264']) {
    if(c.signal?.aborted)throw Error('Encoder probe cancelled');
    const args = [...BASE,'-f','lavfi','-i',`testsrc2=size=1920x1080:rate=${c.fps}`,'-frames:v','3','-vf',FILTER,...encoderArgs(backend,c)];
    const r = await boundedRun(ffmpeg,args,8000,c.signal); let frames = 0, error;
    try { const parser = new AccessUnits(() => frames++); parser.push(r.output); parser.end(); } catch(e) { error = e.message; }
    const ok = r.code === 0 && frames === 3 && !error;
    attempts.push({backend,hardware:!['libx264','h264_mf_software'].includes(backend),ok,exitCode:r.code,timedOut:r.timedOut,frames,error,stderr:r.stderr,args});
    if (ok) { selected = backend; break; }
  }
  if (!selected) throw Error(`No usable encoder: ${JSON.stringify(attempts)}`);
  return {selected,hardware:!['libx264','h264_mf_software'].includes(selected),attempts};
}
