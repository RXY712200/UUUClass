import { spawn } from 'node:child_process';
import {runtimePaths} from './runtime.mjs';
export const runtime=runtimePaths();
export const ffmpeg = runtime.ffmpeg;
export const surface = runtime.surface;
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function deadline(promise, ms, fallback = null) {
  let timer;
  try { return await Promise.race([promise,new Promise(r => timer=setTimeout(() => r(fallback),ms))]); }
  finally { clearTimeout(timer); }
}
export function child(command, args, options = {}) {
  const p = spawn(command, args, { windowsHide: true, stdio: ['pipe','pipe','pipe'], ...options });
  p.failure = undefined; p.stderrTail = ''; p.exitCodeObserved = undefined;
  p.on('error', e => p.failure = e);
  p.stdin?.on('error', e => p.failure = e);
  p.stdout.on('error', e => p.failure = e);
  p.stderr.on('data', b => p.stderrTail = (p.stderrTail + b.toString()).slice(-16384));
  p.done = new Promise(resolve => { p.once('close', (code, signal) => { p.exitCodeObserved = code; resolve({code,signal}); }); });
  return p;
}
export async function stop(p) {
  if (!p || p.exitCodeObserved !== undefined) return;
  p.stdin?.destroy(); p.kill();
  const result = await deadline(p.done,1500);
  if (!result) { p.kill('SIGKILL'); await deadline(p.done,1500); }
  if (p.exitCodeObserved === undefined) throw Error(`Owned process did not exit: ${p.pid}`);
}
export async function write(stream, bytes, ms = 2000) {
  let timer;
  try {
    await Promise.race([new Promise((resolve,reject) => stream.write(bytes, e => e ? reject(e) : resolve())), new Promise((_, reject) => timer = setTimeout(() => reject(Error('Pipe write deadline')), ms))]);
  } finally { clearTimeout(timer); }
}
export async function cleanup(actions) {
  const errors=[];
  for (const action of actions) { try { await action(); } catch(e) { errors.push(e); } }
  if (errors.length) throw new AggregateError(errors, errors.map(e=>e.message).join('; '));
}
export async function finish(p, ms=2500) {
  if (!p) return;
  if (p.exitCodeObserved !== undefined) { if(p.exitCodeObserved!==0)throw Error(`Owned process already exited ${p.exitCodeObserved}`);return; }
  p.stdin.end();
  const result=await deadline(p.done,ms);
  if (!result) { await stop(p); throw Error('Graceful process drain deadline'); }
  if (result.code !== 0) throw Error(`Process drain failed ${result.code}: ${p.stderrTail}`);
}
export function lines(stream, consume) {
  let pending = '';
  stream.on('data', b => {
    pending += b.toString();
    if (pending.length > 65536) { stream.destroy(Error('Diagnostic line bound')); return; }
    let i; while ((i = pending.indexOf('\n')) >= 0) { const line = pending.slice(0,i).trim(); pending = pending.slice(i+1); if (line) consume(line); }
  });
}
export async function boundedRun(command,args,ms=10000,signal) {
  const p = child(command,args); let output = Buffer.alloc(0);
  const abort=()=>{p.failure=Error('Probe cancelled');p.kill();};
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  p.stdout.on('data', b => { if (output.length + b.length <= 4*1024*1024) output = Buffer.concat([output,b]); else { p.failure = Error('Probe output bound'); p.kill(); } });
  const result = await deadline(p.done,ms);
  signal?.removeEventListener('abort',abort);
  if (!result) await stop(p);
  return { code: result?.code ?? -1, output, stderr: p.stderrTail, error: p.failure?.message, timedOut: !result };
}
