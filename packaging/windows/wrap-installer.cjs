// Build-time only. End users need only the resulting single EXE.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const source=__dirname,root=path.resolve(source,'../..');
function run(tool,args){const r=spawnSync(tool,args,{stdio:'inherit',windowsHide:true});if(r.error||r.status!==0)throw r.error||Error(`${tool} failed: ${r.status}`);}
function wrap(installer){
  installer=path.resolve(installer);
  const dir=path.join(root,'.local','installer-bootstrap');fs.mkdirSync(dir,{recursive:true});
  const rc=path.join(dir,'bootstrap.rc'),obj=path.join(dir,'bootstrap.o'),exe=path.join(dir,'bootstrap.exe');
  fs.writeFileSync(rc,`1 24 "${path.join(source,'installer-bootstrap.manifest').replaceAll('\\','/')}"\n`);
  run(process.env.UUUCLASS_WINDRES||'windres',[rc,obj]);
  run(process.env.UUUCLASS_CC||'gcc',[path.join(source,'installer-bootstrap.c'),obj,'-o',exe,'-municode','-mwindows','-O2','-static','-s','-Wl,--dynamicbase,--nxcompat','-lshell32','-lole32','-ladvapi32']);
  const payload=fs.readFileSync(installer);
  if(payload.subarray(-8).toString()==='UUUNSIS1')throw Error('Installer is already wrapped');
  if(payload.subarray(0,2).toString()!=='MZ')throw Error('Expected NSIS PE payload');
  const footer=Buffer.alloc(16);footer.writeBigUInt64LE(BigInt(payload.length));footer.write('UUUNSIS1',8);
  const originals=path.join(path.dirname(installer),'original-nsis');fs.mkdirSync(originals,{recursive:true});
  const hash=require('node:crypto').createHash('sha256').update(payload).digest('hex');
  const preserved=path.join(originals,path.basename(installer)+'.'+hash+'.exe');
  if(!fs.existsSync(preserved))fs.copyFileSync(installer,preserved,fs.constants.COPYFILE_EXCL);
  else if(require('node:crypto').createHash('sha256').update(fs.readFileSync(preserved)).digest('hex')!==hash)throw Error('Preserved payload hash mismatch');
  const temporary=installer+'.bootstrap-tmp';fs.writeFileSync(temporary,Buffer.concat([fs.readFileSync(exe),payload,footer]));fs.renameSync(temporary,installer);
}
if(require.main===module){if(process.argv.length!==3)throw Error('Usage: node wrap-installer.cjs installer.exe');wrap(process.argv[2]);}
module.exports={wrap};
