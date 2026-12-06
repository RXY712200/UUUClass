'use strict';
// Owner-only local acceptance feed. No uploads or external listeners.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
function start({root,port=18743,initial='1.0.0'}){
 const selected=path.join(root,'selected-version.txt');if(!fs.existsSync(selected))fs.writeFileSync(selected,initial);
 return http.createServer((req,res)=>{
  try{
   const u=new URL(req.url,'http://127.0.0.1');
   if(u.pathname==='/api/v5/repos/Phoenix3084/UUUClass/releases/latest'){
    if(u.searchParams.get('type')!=='latest'){res.writeHead(400);return res.end('type=latest required');}
    const version=fs.readFileSync(selected,'utf8').trim();if(!/^\d+\.\d+\.\d+$/.test(version))throw Error('Invalid selected fixture version');
    res.setHeader('content-type','application/json');return res.end(JSON.stringify({tag_name:'v'+version,prerelease:false,draft:false}));
   }
   const match=/^\/api\/v5\/repos\/Phoenix3084\/UUUClass\/releases\/([^/]+)\/attach_files\/([^/]+)\/download$/.exec(u.pathname);
   if(!match)throw Error('Not found');const tag=decodeURIComponent(match[1]),name=decodeURIComponent(match[2]);
   if(!/^v\d+\.\d+\.\d+$/.test(tag)||!/^[A-Za-z0-9._-]+$/.test(name))throw Error('Invalid attachment');
   const file=path.join(root,'releases',tag,name);if(!fs.statSync(file).isFile())throw Error('Missing attachment');res.setHeader('content-length',fs.statSync(file).size);fs.createReadStream(file).pipe(res);
  }catch{res.writeHead(404);res.end('Fixture attachment unavailable');}
 }).listen(port,'127.0.0.1');
}
module.exports={start};
if(require.main===module){const root=path.resolve(process.argv[2]||'.');const server=start({root,port:Number(process.argv[3]||18743)});server.on('listening',()=>console.log('PRIVATE FIXTURE ONLY: http://127.0.0.1:'+server.address().port+'; selected-version.txt controls the two-version acceptance feed.'));}
