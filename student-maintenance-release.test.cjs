"use strict";
// Student-local maintenance: real authentication arguments, the approved window
// restriction release and its bounds. The IPC adapter passes positional arguments,
// which is exactly what the native window now sends.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createMaintenance, loadProvisioning, verifyPassword } = require("./maintenance.cjs");

function provision(dir, password) {
  const salt = crypto.randomBytes(16);
  const N = 16384;
  const r = 8;
  const p = 1;
  const hash = crypto.scryptSync(password, salt, 32, { N, r, p, maxmem: 128 * 1024 * 1024 });
  fs.writeFileSync(
    path.join(dir, "maintenance.json"),
    JSON.stringify({
      enabled: true,
      salt: salt.toString("base64"),
      hash: hash.toString("base64"),
      N,
      r,
      p,
    }),
  );
}

test("a provisioned local owner can authenticate, release the window restriction and revoke", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-maint-"));
  try {
    const maintenance = createMaintenance({ userData: dir });
    assert.equal(maintenance.status().provisioned, false);
    assert.throws(() => maintenance.activateLocal("x"), /not provisioned/);

    provision(dir, "owner-pass-1");
    assert.equal(maintenance.status().provisioned, true);
    assert.throws(() => maintenance.activateLocal("wrong"), /authentication failed/);
    assert.equal(maintenance.status().localActive, false);

    const activated = maintenance.activateLocal("owner-pass-1", "");
    assert.equal(activated.localActive, true);
    // Releasing the window restriction requires the active local session.
    const release = maintenance.releaseWindow(10);
    assert.equal(release.active, true);
    assert.ok(release.releasedUntil > Date.now());
    assert.equal(maintenance.status().windowRelease.active, true);

    const bounded = maintenance.releaseWindow(10000);
    assert.ok(bounded.releasedUntil <= Date.now() + 60 * 60 * 1000 + 1000, "release is capped at one hour");

    const revoked = maintenance.deactivateLocal("owner-pass-1");
    assert.equal(revoked.localActive, false);
    assert.equal(revoked.windowRelease.active, false, "revoking maintenance clears the release");
    assert.throws(() => maintenance.releaseWindow(10), /not active/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("classroom end clears the local release so policy is enforced again", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-maint-"));
  try {
    provision(dir, "owner-pass-2");
    const maintenance = createMaintenance({ userData: dir });
    maintenance.activateLocal("owner-pass-2", "");
    maintenance.releaseWindow(5);
    assert.equal(maintenance.status().windowRelease.active, true);
    maintenance.clearLocal();
    assert.equal(maintenance.status().windowRelease.active, false);
    assert.equal(maintenance.status().localActive, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('signed private initializer replaces old credentials and rejects an invalid replacement',()=>{
 const {initializePrivateMaintenance}=require('./maintenance.cjs');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-first-launch-'));
 try{
  const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519');const salt=crypto.randomBytes(32),N=16384,r=8,p=1;
  const provisioning={enabled:true,salt:salt.toString('base64'),hash:crypto.scryptSync('fixture-owner',salt,32,{N,r,p}).toString('base64'),N,r,p};
  const init=path.join(dir,'private-init.json');fs.writeFileSync(init,JSON.stringify({provisioning,signature:crypto.sign(null,Buffer.from(JSON.stringify(provisioning)),privateKey).toString('base64')}));
  const userData=path.join(dir,'ordinary-student');assert.equal(initializePrivateMaintenance({userData,initializationFile:init,publicKey}),true);
  const maintenance=createMaintenance({userData});maintenance.activateLocal('fixture-owner','class:identity');assert.equal(maintenance.releaseWindow(10).active,true);maintenance.deactivateLocal('fixture-owner');assert.equal(maintenance.windowReleaseStatus().active,false);
  const old={...provisioning,salt:crypto.randomBytes(32).toString('base64')};old.hash=crypto.scryptSync('old-owner',Buffer.from(old.salt,'base64'),32,{N,r,p}).toString('base64');
  fs.writeFileSync(path.join(userData,'maintenance.json'),JSON.stringify(old));
  assert.equal(initializePrivateMaintenance({userData,initializationFile:init,publicKey}),true);
  const replaced=fs.readFileSync(path.join(userData,'maintenance.json'),'utf8');
  assert.equal(verifyPassword(loadProvisioning(userData),'fixture-owner'),true);
  assert.equal(verifyPassword(loadProvisioning(userData),'old-owner'),false);
  fs.writeFileSync(init,JSON.stringify({provisioning,signature:'invalid'}));
  assert.throws(()=>initializePrivateMaintenance({userData,initializationFile:init,publicKey}),/签名无效/);
  assert.equal(fs.readFileSync(path.join(userData,'maintenance.json'),'utf8'),replaced);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
