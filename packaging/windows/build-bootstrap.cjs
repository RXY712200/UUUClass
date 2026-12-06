'use strict';
// Small bootstrap payload: official standalone Node plus only JSZip's closure.
const fs=require('node:fs'),path=require('node:path');
function packageCopy(name,from,destination){
 const source=path.dirname(require.resolve(name+'/package.json',{paths:[from]}));
 const target=path.join(destination,'node_modules',name);fs.mkdirSync(path.dirname(target),{recursive:true});
 fs.cpSync(source,target,{recursive:true,filter:p=>!p.slice(source.length).split(path.sep).some(part=>['node_modules','.git','test','tests','examples'].includes(part))});
 const pkg=JSON.parse(fs.readFileSync(path.join(source,'package.json')));
 for(const dep of Object.keys(pkg.dependencies||{}))packageCopy(dep,source,target);
}
function build({root,out,channel}){
 fs.mkdirSync(out,{recursive:true});fs.copyFileSync(path.join(root,'native/core/node.exe'),path.join(out,'node.exe'));
 const scripts=path.join(out,'packaging/windows');fs.mkdirSync(scripts,{recursive:true});
 for(const name of ['atomgit-resolver.cjs','components.cjs','component-cli.cjs'])fs.copyFileSync(path.join(root,'packaging/windows',name),path.join(scripts,name));
 fs.writeFileSync(path.join(out,'channel.json'),JSON.stringify(channel,null,2));packageCopy('jszip',root,out);
}
module.exports={build};
if(require.main===module){const [root,out,channelFile]=process.argv.slice(2);build({root:path.resolve(root),out:path.resolve(out),channel:JSON.parse(fs.readFileSync(channelFile))});}
