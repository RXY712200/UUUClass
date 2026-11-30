const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
test('bootstrap locates unsigned and certificate-table payloads without physical-EOF assumptions',{skip:process.platform!=='win32'},t=>{
  const available=spawnSync('gcc',['--version'],{windowsHide:true});
  if(available.error){t.skip('Windows bootstrap build requires GCC');return;}
  const root=path.resolve(__dirname,'../..');fs.mkdirSync(path.join(root,'.local'),{recursive:true});
  const dir=fs.mkdtempSync(path.join(root,'.local','footer-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const source=path.join(dir,'test.c'),exe=path.join(dir,'test.exe');
  fs.writeFileSync(source,`#define wWinMain bootstrap_unused_entry
#include "${path.join(__dirname,'installer-bootstrap.c').replaceAll('\\','/')}"
int main(int argc,char **argv){if(argc!=2)return 9;HANDLE h=CreateFileA(argv[1],GENERIC_READ,FILE_SHARE_READ,NULL,OPEN_EXISTING,0,NULL);if(h==INVALID_HANDLE_VALUE)return 10;LARGE_INTEGER n,start;PayloadFooter footer;GetFileSizeEx(h,&n);BOOL ok=payload_footer(h,n.QuadPart,&footer,&start);CloseHandle(h);if(ok)printf("%llu %lld\\n",(unsigned long long)footer.bytes,(long long)start.QuadPart);return ok?0:8;}`);
  const build=spawnSync('gcc',[source,'-o',exe,'-O2','-static','-s','-lshell32','-lole32','-ladvapi32','-luser32'],{encoding:'utf8',windowsHide:true});assert.equal(build.status,0,build.stderr);
  const base=fs.readFileSync(exe),pe=base.readUInt32LE(0x3c),security=pe+24+112+4*8;
  const footer=Buffer.alloc(16);footer.writeBigUInt64LE(4096n);footer.write('UUUNSIS1',8);
  const check=(label,bytes,valid,start)=>{const fixture=path.join(dir,'fixture.exe');fs.writeFileSync(fixture,bytes);const result=spawnSync(exe,[fixture],{encoding:'utf8',windowsHide:true});assert.equal(result.status,valid?0:8,label+result.stderr);if(valid)assert.equal(result.stdout.trim(),`4096 ${start}`,label);};
  check('unsigned',Buffer.concat([base,Buffer.alloc(4096),footer]),true,base.length);
  for(let fill=0;fill<8;fill++){
    const body=Buffer.concat([base,Buffer.alloc(fill),Buffer.alloc(4096),footer]),padding=(8-body.length%8)%8;
    // Structurally representative WIN_CERTIFICATE, deliberately NOT a trusted signature.
    const certificate=Buffer.alloc(16);certificate.writeUInt32LE(16);certificate.writeUInt16LE(0x200,4);certificate.writeUInt16LE(2,6);
    const bytes=Buffer.concat([body,Buffer.alloc(padding),certificate]);bytes.writeUInt32LE(body.length+padding,security);bytes.writeUInt32LE(certificate.length,security+4);
    check('certificate padding '+padding,bytes,true,base.length+fill);
    if(fill===0){const invalid=Buffer.from(bytes);invalid.writeUInt32LE(bytes.length+20,security);check('invalid certificate range',invalid,false);}
  }
});
