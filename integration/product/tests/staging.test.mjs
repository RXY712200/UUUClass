import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
const require=createRequire(import.meta.url),{stageApplication}=require('../../../build-demo.cjs');
test('actual staged product main/preload imports and role handlers coexist',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-product-stage-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const app=path.join(dir,'app');stageApplication(app);
 for(const file of ['media-ui.js','local-document.cjs','statistics.cjs','integration/media/app-main.mjs','integration/media/embedded-surface.mjs','modules/local-screen-media/src/rtc-bridge.mjs','modules/local-screen-media/src/runtime.mjs'])assert.ok(fs.existsSync(path.join(app,file)),file);
 assert.ok(!fs.existsSync(path.join(app,'modules/local-screen-media/.local')));
 assert.deepEqual(fs.readdirSync(path.join(app,'modules/server-media')).sort(), ['runtime-assets.json']);
 assert.ok(!fs.existsSync(path.join(app,'modules/server-media/src')));
 for(const role of ['teacher','student']){
   const data=path.join(dir,role);fs.mkdirSync(data);
   const run=spawnSync(process.execPath,[path.resolve('integration/product/tests/staged-main-fixture.cjs'),app,role,data],{encoding:'utf8',timeout:10000,windowsHide:true});
   assert.equal(run.status,0,role+'\n'+run.stdout+'\n'+run.stderr);
   const result=JSON.parse(run.stdout.trim().split(/\r?\n/).at(-1));assert.equal(result.actualStagedMain,true);
   console.log('STAGED_ROLE '+JSON.stringify(result));
 }
});
