import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { AccessUnits, Mailbox, pack, WireReader, sha256, inspect, MAX_AU } from './protocol.mjs';
import { child, stop, sleep, write, lines, boundedRun, ffmpeg, surface, deadline } from './process.mjs';

const base = ['-hide_banner','-loglevel','info','-nostdin','-filter_threads','1'];
export function config(c = {}) {
  const out = { fps: 15, bitrate: 1500000, source: 'synthetic', ...c };
  if (![10,15].includes(out.fps) || ![800000,1000000,1500000,2000000].includes(out.bitrate)) throw Error('Unsupported FPS/bitrate');
  if (!['synthetic','display','window'].includes(out.source)) throw Error('Select synthetic, display or window explicitly');
  if (out.source === 'display' && (!Number.isInteger(out.display) || out.display < 0 || out.display > 15)) throw Error('Explicit display index required');
  if (out.source === 'window' && !/^[1-9][0-9]{0,19}$/.test(String(out.hwnd || ''))) throw Error('Explicit window HWND required');
  return out;
}
export function encoderArgs(backend, c) {
  const options = {
    h264_mf: ['-hw_encoding','1','-rate_control','cbr','-scenario','display_remoting'],
    h264_qsv: ['-preset','veryfast','-look_ahead','0'],
    h264_nvenc: ['-preset','p1','-tune','ull','-rc','cbr','-zerolatency','1','-delay','0','-rc-lookahead','0'],
    h264_amf: ['-usage','ultralowlatency','-rc','cbr'],
    libx264: ['-preset','ultrafast','-tune','zerolatency','-x264-params','repeat-headers=1:scenecut=0'],
  };
  if (!options[backend]) throw Error('Unknown encoder backend');
  return ['-an','-c:v',backend,...options[backend],'-b:v',String(c.bitrate),'-maxrate',String(c.bitrate),'-bufsize',String(c.bitrate),'-g',String(c.fps),'-bf','0','-bsf:v','h264_mp4toannexb,h264_metadata=aud=remove,h264_metadata=aud=insert','-flush_packets','1','-f','h264','pipe:1'];
}
export function inputArgs(c) {
  if (c.source === 'synthetic') return ['-re','-readrate_initial_burst','0','-readrate_catchup','1','-f','lavfi','-i',`testsrc2=size=1920x1080:rate=${c.fps}`];
  if (c.source === 'display') return ['-f','lavfi','-i',`ddagrab=output_idx=${c.display}:framerate=${c.fps}:draw_mouse=0,hwdownload,format=bgra`];
  return ['-f','gdigrab','-framerate',String(c.fps),'-draw_mouse','0','-i',`hwnd=${c.hwnd}`];
}
const filter = 'scale=1920:1080:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,format=nv12';

export async function probeBackends(c = {}) {
  c = config(c); const attempts = []; let selected;
  for (const backend of ['h264_mf','h264_qsv','h264_nvenc','h264_amf','libx264']) {
    const args = [...base,'-f','lavfi','-i',`testsrc2=size=1920x1080:rate=${c.fps}`,'-frames:v','3','-vf',filter,...encoderArgs(backend,c)];
    const r = await boundedRun(ffmpeg,args,8000); let frames = 0, error;
    try { const parser = new AccessUnits(() => frames++); parser.push(r.output); parser.end(); } catch(e) { error = e.message; }
    const ok = r.code === 0 && frames === 3 && !error;
    attempts.push({backend,hardware:backend !== 'libx264',ok,exitCode:r.code,timedOut:r.timedOut,frames,error,stderr:r.stderr,args});
    if (ok) { selected = backend; break; }
  }
  if (!selected) throw Error(`No usable encoder: ${JSON.stringify(attempts)}`);
  return {selected,hardware:selected !== 'libx264',attempts};
}

export class ScreenSource extends EventEmitter {
  constructor(c, backend) {
    super(); this.c = config(c); this.backend = backend; this.sequence = 0n; this.lastTimestamp = -1n;
    this.stats = {frames:0,bytes:0,idrs:0,maxIDRBytes:0,restarts:0}; this.running = false; this.restarting = false; this.requested = false;
  }
  requestKeyframe() { this.requested = true; }
  async start() {
    if (this.hasStarted) throw Error('Source already used; create a new instance for a new stream');
    this.hasStarted = true;
    this.running = true; this.startedAt = process.hrtime.bigint();
    this.control = setInterval(() => { if (this.requested && !this.restarting && this.running && performance.now() - (this.lastRestart ?? 0) > 1000) { this.requested = false; this.lastRestart = performance.now(); void this.restart().catch(e => this.emit('fault',e)); } },100);
    if (this.c.source === 'window') {
      this.watcher = child(fileURLToPath(surface),['--watch',String(this.c.hwnd)]);
      let initial = true;
      lines(this.watcher.stdout, line => {
        try {
          const s = JSON.parse(line); this.emit('sourceState',s);
          if (!s.valid || s.minimized || s.width < 2 || s.height < 2) this.emit('fault',Error(s.minimized ? 'Selected window minimized; explicitly restart after restore' : 'Selected window disappeared'));
          else if (!initial) this.requestKeyframe();
          initial = false;
        } catch(e) { this.emit('fault',e); }
      });
      this.watcher.done.then(() => { if (this.running && this.watcher.failure) this.emit('fault',this.watcher.failure); });
    }
    this.launch();
  }
  launch() {
    const args = [...base,...inputArgs(this.c),'-vf',filter + (this.c.source === 'synthetic' ? ',realtime' : ''),...encoderArgs(this.backend,this.c)];
    const p = this.process = child(ffmpeg,args); this.emit('encoderStart',{pid:p.pid,backend:this.backend,args});
    let n = 0;
    const parser = new AccessUnits((payload, flags) => {
      if (this.process !== p || !this.running) return;
      if (n++ === 0 && flags !== 7) throw Error('Encoder did not start with SPS/PPS/IDR');
      const now = (process.hrtime.bigint()-this.startedAt)/1000n;
      const timestampUs = now > this.lastTimestamp ? now : this.lastTimestamp+1n;
      this.lastTimestamp = timestampUs;
      this.stats.frames++; this.stats.bytes += payload.length;
      if (flags === 7) { this.stats.idrs++; this.stats.maxIDRBytes = Math.max(this.stats.maxIDRBytes,payload.length); }
      this.emit('accessUnit',{type:3,flags,sequence:++this.sequence,timestampUs,payload});
    });
    p.stdout.on('data', b => { try { parser.push(b); } catch(e) { this.emit('fault',e); } });
    p.done.then(({code}) => {
      this.emit('encoderExit',{pid:p.pid,code,stderr:p.stderrTail});
      if (this.process === p && this.running && !this.restarting) this.emit('fault',Error(`Capture/encoder exited ${code}: ${p.stderrTail}`));
    });
  }
  async restart() {
    if (!this.running || this.restarting) return;
    if (this.stats.restarts >= 12) throw Error('Bounded encoder restart budget exhausted');
    this.restarting = true;
    try { await stop(this.process); if (this.running) { this.stats.restarts++; this.launch(); } }
    finally { this.restarting = false; }
  }
  async stop() {
    this.running = false; clearInterval(this.control);
    await Promise.all([stop(this.process),stop(this.watcher)]);
  }
}

export class Player extends EventEmitter {
  stats = {decoded:0,presented:0,decoderRestarts:0,paintErrors:0,uniquePixelSamples:0}; hashes = new Set();
  async start() {
    if (this.surface) throw Error('Player already started; construct a new player to restart');
    this.surface = child(fileURLToPath(surface),['--present','1920','1080']);
    this.emit('diagnostic',{event:'surfaceStart',pid:this.surface.pid});
    this.surface.stdout.on('error', e => this.emit('fault',e));
    lines(this.surface.stdout, line => {
      try {
        const event = JSON.parse(line);
        if (event.event !== 'presented') this.emit('diagnostic',event);
        if (event.event === 'presented') {
          this.stats.presented = event.frame; this.stats.decoded = event.received;
          if (this.hashes.size < 256) this.hashes.add(event.pixelSampleHash);
          this.stats.uniquePixelSamples = this.hashes.size; this.emit('presented',event);
          clearTimeout(this.firstFrameTimer);
        }
        if (event.event === 'paintError') { this.stats.paintErrors++; this.emit('fault',Error('Native paint failed')); }
      } catch(e) { this.emit('fault',e); }
    });
    this.surface.done.then(r => { if (!this.stopping) this.emit('fault',Error(`Playback surface closed: ${r.code}`)); });
    this.needIDR = true; this.decoder = undefined;
  }
  createDecoder() {
    const p = this.decoder = child(ffmpeg,[...base,'-max_alloc','67108864','-threads','2','-max_pixels','2088960','-flags','low_delay','-probesize','32','-analyzeduration','0','-fpsprobesize','0','-f','h264','-i','pipe:0','-an','-vf','scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2','-pix_fmt','bgra','-fps_mode','passthrough','-threads','2','-f','rawvideo','pipe:1']);
    this.emit('diagnostic',{event:'decoderStart',pid:p.pid});
    clearTimeout(this.firstFrameTimer);
    this.firstFrameTimer = setTimeout(() => { if (this.decoder === p && !this.stopping) this.emit('fault',Error('No native presented frame within decoder 3-second startup bound')); },3000);
    p.stdout.pipe(this.surface.stdin,{end:false});
    p.done.then(r => { this.emit('diagnostic',{event:'decoderExit',code:r.code,stderr:p.stderrTail}); if (!this.stopping && this.decoder === p) this.emit('fault',Error(`Decoder exited ${r.code}: ${p.stderrTail}`)); });
  }
  // Input adapter for S encoded observer: supply owned Annex-B AU + metadata.
  async accept(frame) {
    if (!this.surface || this.stopping) throw Error('Player is not running');
    if (!Buffer.isBuffer(frame.payload) || frame.payload.length > MAX_AU) throw Error('Decoder payload bound');
    const info = inspect(frame.payload);
    if (!info.vcl || info.flags !== frame.flags || ((info.flags & 1) && info.flags !== 7)) throw Error('Invalid decoder access unit');
    if (this.needIDR && frame.flags !== 7) return false;
    if (!this.decoder) this.createDecoder();
    this.needIDR = false; await write(this.decoder.stdin,frame.payload); return true;
  }
  async recover() {
    clearTimeout(this.firstFrameTimer);
    const p = this.decoder; this.decoder = undefined;
    p?.stdout.unpipe(this.surface.stdin);
    await stop(p); this.stats.decoderRestarts++; this.needIDR = true;
  }
  async stop() {
    this.stopping = true;
    clearTimeout(this.firstFrameTimer);
    await stop(this.decoder);
    this.surface?.stdin.end();
    if (this.surface) {
      await deadline(this.surface.done,1000);
      await stop(this.surface);
    }
  }
}

export async function runLocal(options = {}, event = () => {}) {
  const c = config(options), seconds = options.seconds ?? 6;
  const signal = options.signal;
  delete c.signal;
  if (!Number.isFinite(seconds) || seconds < 2 || seconds > 60) throw Error('Duration must be 2–60 seconds');
  if (options.slowMs !== undefined && (!Number.isInteger(options.slowMs) || options.slowMs < 0 || options.slowMs > 500)) throw Error('Slow consumer bound: 0–500ms');
  if (options.dropAt !== undefined && (!Number.isInteger(options.dropAt) || options.dropAt < 1 || options.dropAt > 500)) throw Error('Loss sequence bound');
  const probe = options.backend ? {selected:options.backend,hardware:options.backend !== 'libx264',attempts:[]} : await probeBackends(c);
  event({event:'backend',...probe});
  const source = new ScreenSource(c,probe.selected), player = new Player(), reader = new WireReader();
  const box = new Mailbox(() => source.requestKeyframe());
  const hello = Buffer.alloc(16); hello.writeUInt32LE(1920); hello.writeUInt32LE(1080,4); hello.writeUInt32LE(c.fps,8); hello.writeUInt32LE(1,12);
  reader.accept(pack({type:1,sequence:0,timestampUs:0,payload:hello}));
  let fault, firstEncoded, firstPresented, lastPresented, framesAccepted = 0, lossInjected = false, recoveryPending = false, requestAt;
  let stoppedByOwner = signal?.aborted ?? false;
  const onAbort = () => { stoppedByOwner = true; };
  signal?.addEventListener('abort',onAbort,{once:true});
  const start = performance.now(); let recoveryMs, lastSourceSequence, maxFrameGapUs = 0, previousTimestamp;
  const fail = e => { fault ||= e; box.close(); };
  source.on('fault',fail); player.on('fault',fail);
  const pids = new Set([process.pid]);
  let sampling = false, sampleTask, nodeRssPeak = 0;
  const sample = setInterval(() => {
    nodeRssPeak = Math.max(nodeRssPeak,process.memoryUsage().rss);
    if (sampling) return; sampling = true;
    sampleTask = boundedRun(fileURLToPath(surface),['--metrics',...Array.from(pids,String)],1000).then(r => {
      for (const line of r.output.toString().trim().split('\n').filter(Boolean)) event({event:'processSample',elapsedMs:performance.now()-start,...JSON.parse(line)});
    }).catch(fail).finally(() => sampling=false);
  },500);
  player.on('diagnostic',e=>{if(e.pid) pids.add(e.pid); event(e);});
  source.on('encoderStart', e => {pids.add(e.pid); event({event:'encoderStart',...e});});
  source.on('encoderExit', e => event({event:'encoderExit',...e}));
  source.on('sourceState', e => event(e));
  player.on('presented', e => { const t = performance.now()-start; firstPresented ??= t; lastPresented = t; if (recoveryPending) { recoveryMs = performance.now()-requestAt; recoveryPending = false; } event({...e,elapsedMs:t}); });
  source.on('accessUnit', f => {
    try {
      const frame = reader.accept(pack(f)); firstEncoded ??= performance.now()-start;
      if (previousTimestamp !== undefined) maxFrameGapUs = Math.max(maxFrameGapUs,Number(frame.timestampUs-previousTimestamp));
      previousTimestamp = frame.timestampUs; lastSourceSequence = frame.sequence;
      if (options.dropAt && !lossInjected && Number(frame.sequence) >= options.dropAt) {
        lossInjected = true; box.clear(); requestAt = performance.now(); source.requestKeyframe();
        box.waiting = true; event({event:'injectedLoss',sequence:Number(frame.sequence)}); return;
      }
      box.push(frame);
      event({event:'accessUnit',sequence:Number(frame.sequence),timestampUs:Number(frame.timestampUs),bytes:frame.payload.length,flags:frame.flags,sha256:sha256(frame.payload).toString('hex')});
    } catch(e) { fail(e); }
  });
  let processing;
  try {
    await player.start(); await source.start();
    processing = (async () => {
      let last;
      for (;;) {
        const f = await box.take(); if (!f) break;
        if (last !== undefined && f.sequence !== last+1n) await player.recover();
        // Bounded temporary consumer stall, followed by normal drain/recovery.
        if (options.slowMs && performance.now()-start >= 1500 && performance.now()-start < 3000) await sleep(options.slowMs);
        if (await player.accept(f)) { framesAccepted++; if (lossInjected && recoveryMs === undefined && f.flags === 7) recoveryPending = true; }
        last = f.sequence;
      }
    })().catch(fail);
    const deadline = performance.now()+seconds*1000;
    while (!fault && !stoppedByOwner && performance.now() < deadline) await sleep(50);
    if (fault) throw fault;
  } finally {
    clearInterval(sample); await sampleTask;
    signal?.removeEventListener('abort',onAbort);
    await source.stop(); box.close(); await processing; await player.stop(); box.clear();
  }
  const elapsedSeconds = (performance.now()-start)/1000;
  const result = {config:c,backend:probe.selected,hardware:probe.hardware,elapsedSeconds,...source.stats,...player.stats,framesAccepted,firstEncodedMs:firstEncoded,firstPresentedMs:firstPresented,lastPresentedMs:lastPresented,measuredBitrate:source.stats.bytes*8/elapsedSeconds,encodedFPS:source.stats.frames/elapsedSeconds,maxFrameGapUs,lossInjected,recoveryMs,nodeRssPeak,queue:{peakFrames:box.peakFrames,peakBytes:box.peakBytes,dropped:box.dropped,remaining:box.bytes},lastSequence:Number(lastSourceSequence||0n),stoppedByOwner,cleanup:true};
  if ((!stoppedByOwner && result.presented < 1) || result.paintErrors) throw Error(`No successful native presentation: ${JSON.stringify(result)}`);
  event({event:'summary',...result}); return result;
}
