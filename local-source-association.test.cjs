const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
const {associateCssFile,writeSourceFile,readSourceFile}=require('./local-source.cjs');
test('Save As associates Chinese sibling CSS and preserves markup, subsequent autosave and rename',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-css-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let value={html:'<!doctype html><head><link rel="stylesheet" href="old.css"><link rel="stylesheet" href="https://example.com/site.css"></head><body>作业</body>',css:'body{color:red}',cssMode:'external',cssFilename:'old.css'};
 value=associateCssFile(path.join(dir,'作业 一.html'),value);assert.equal(value.cssFilename,'作业 一.css');assert.match(value.html,/https:\/\/example.com\/site.css/);const result=writeSourceFile(path.join(dir,'作业 一.html'),value);assert.equal(readSourceFile(result.path).css,value.css);
 value=associateCssFile(path.join(dir,'作业二.htm'),value);assert.equal(value.cssFilename,'作业二.css');assert.match(value.html,/href="%E4/);writeSourceFile(path.join(dir,'作业二.htm'),value);writeSourceFile(path.join(dir,'作业二.htm'),{...value,css:'body{color:blue}'});assert.equal(readSourceFile(path.join(dir,'作业二.htm')).css,'body{color:blue}');
 assert.equal(associateCssFile(path.join(dir,'空白.html'),{cssMode:'external',html:'',css:''}).cssFilename,'空白.css');assert.deepEqual(associateCssFile('x.html',{cssMode:'internal',html:'hello'}),{cssMode:'internal',html:'hello'});
});
