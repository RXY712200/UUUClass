import { fileURLToPath } from 'node:url';
import { runLocal, probeBackends } from './media.mjs';
import { boundedRun, ffmpeg, surface } from './process.mjs';
const [command,...argv] = process.argv.slice(2);
const options = {};
for (let i=0;i<argv.length;i+=2) {
  const key = argv[i]?.replace(/^--/,'');
  if (!['source','adapter','display','hwnd','seconds','fps','bitrate','backend','dropAt','slowMs'].includes(key) || argv[i+1] === undefined) throw Error('Unknown/missing option');
  options[key] = ['source','hwnd','backend'].includes(key) ? argv[i+1] : Number(argv[i+1]);
}
try {
  if (command === 'probe') console.log(JSON.stringify(await probeBackends(options),null,2));
  else if (command === 'sources' || command === 'displays') {
    const result = await boundedRun(fileURLToPath(surface),[command === 'sources'?'--sources':'--displays']);
    process.stdout.write(result.output); if (result.code) throw Error('Source enumeration failed');
  } else if (command === 'run') {
    if (!options.source) throw Error('Explicit --source required; no implicit desktop capture');
    const controller = new AbortController(), cancel = () => controller.abort();
    process.on('SIGINT',cancel); process.on('SIGTERM',cancel);
    try { await runLocal({...options,signal:controller.signal},e => console.log(JSON.stringify(e))); }
    finally { process.off('SIGINT',cancel); process.off('SIGTERM',cancel); }
  } else throw Error('Use probe, sources, displays, or run --source synthetic|display|window');
} catch(e) { console.error(JSON.stringify({event:'failure',message:e.message})); process.exitCode=1; }
