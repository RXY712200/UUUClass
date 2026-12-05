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

test('private embedded verifier wins over an old local credential',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uuu-verifier-'));
 try{
  const salt=crypto.randomBytes(32),N=16384,r=8,p=1;
  const embedded={enabled:true,salt:salt.toString('base64'),hash:crypto.scryptSync('fixture-owner',salt,32,{N,r,p}).toString('base64'),N,r,p};
  fs.copyFileSync(path.join(__dirname,'maintenance.cjs'),path.join(dir,'maintenance.cjs'));
  fs.writeFileSync(path.join(dir,'owner-verifier.cjs'),'module.exports='+JSON.stringify(embedded)+';');
  const oldSalt=crypto.randomBytes(32);
  fs.writeFileSync(path.join(dir,'maintenance.json'),JSON.stringify({enabled:true,salt:oldSalt.toString('base64'),hash:crypto.scryptSync('old-owner',oldSalt,32,{N,r,p}).toString('base64'),N,r,p}));
  const privateMaintenance=require(path.join(dir,'maintenance.cjs'));
  assert.equal(privateMaintenance.verifyPassword(privateMaintenance.loadProvisioning(dir),'fixture-owner'),true);
  assert.equal(privateMaintenance.verifyPassword(privateMaintenance.loadProvisioning(dir),'old-owner'),false);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
