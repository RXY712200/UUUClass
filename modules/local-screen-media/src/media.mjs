import { fileURLToPath } from 'node:url';
import {config,probeBackends} from './settings.mjs';
import {ScreenSource} from './source.mjs';
import {Player} from './player.mjs';
import {Mailbox,pack,WireReader,sha256} from './protocol.mjs';
import {sleep,boundedRun,surface,cleanup} from './process.mjs';
export {config,probeBackends,encoderArgs,inputArgs} from './settings.mjs';
export {ScreenSource,enumerate,inspectSelection} from './source.mjs';
export {Player} from './player.mjs';
export async function runLocal(options = {}, event = () => {}) {
  const c = config(options), seconds = options.seconds ?? 6;
  const signal = options.signal;
  delete c.signal;
  if (!Number.isFinite(seconds) || seconds < 2 || seconds > 60) throw Error('Duration must be 2–60 seconds');
  if (options.slowMs !== undefined && (!Number.isInteger(options.slowMs) || options.slowMs < 0 || options.slowMs > 500)) throw Error('Slow consumer bound: 0–500ms');
  if (options.dropAt !== undefined && (!Number.isInteger(options.dropAt) || options.dropAt < 1 || options.dropAt > 500)) throw Error('Loss sequence bound');
  const probe = options.backend ? {selected:options.backend,hardware:!['libx264','h264_mf_software'].includes(options.backend),attempts:[]} : await probeBackends(c);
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
  source.on('watcherStart', e=>{pids.add(e.pid);event({event:'watcherStart',...e});});
  source.on('sourceState', e => event(e));
  player.on('presented', e => { const t = performance.now()-start; firstPresented ??= t; lastPresented = t; if (recoveryPending && e.generation===recoveryPending) { recoveryMs = performance.now()-requestAt; recoveryPending = false; } event({...e,elapsedMs:t}); });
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
        if (await player.accept(f)) { framesAccepted++; if (lossInjected && recoveryMs === undefined && f.flags === 7) recoveryPending = player.generation; }
        last = f.sequence;
      }
    })().catch(fail);
    const deadline = performance.now()+seconds*1000;
    while (!fault && !stoppedByOwner && performance.now() < deadline) await sleep(50);
    if (fault) throw fault;
  } finally {
    clearInterval(sample); await sampleTask;
    signal?.removeEventListener('abort',onAbort);
    await cleanup([()=>source.stop({abort:!!fault}),async()=>{box.close();await processing;},()=>player.stop({abort:!!fault}),async()=>box.clear()]);
    if(fault)throw fault;
  }
  const elapsedSeconds = (performance.now()-start)/1000;
  const result = {config:c,backend:probe.selected,hardware:probe.hardware,elapsedSeconds,...source.stats,...player.stats,framesAccepted,firstEncodedMs:firstEncoded,firstPresentedMs:firstPresented,lastPresentedMs:lastPresented,measuredBitrate:source.stats.bytes*8/elapsedSeconds,encodedFPS:source.stats.frames/elapsedSeconds,maxFrameGapUs,lossInjected,recoveryMs,nodeRssPeak,queue:{peakFrames:box.peakFrames,peakBytes:box.peakBytes,dropped:box.dropped,remaining:box.bytes},lastSequence:Number(lastSourceSequence||0n),stoppedByOwner,cleanup:true};
  if ((!stoppedByOwner && result.presented < 1) || result.paintErrors) throw Error(`No successful native presentation: ${JSON.stringify(result)}`);
  event({event:'summary',...result}); return result;
}
