"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

function loadMaintenance(dir) {
  fs.copyFileSync(
    path.join(__dirname, "maintenance.cjs"),
    path.join(dir, "maintenance.cjs")
  );
  return require(path.join(dir, "maintenance.cjs"));
}

function provision(dir, password) {
  fs.writeFileSync(
    path.join(dir, "owner-password.cjs"),
    "module.exports = " + JSON.stringify(password) + ";"
  );
}

test("Local owner authentication, window release and revoke", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-maint-"));
  try {
    const { createMaintenance } = loadMaintenance(dir);
    const maintenance = createMaintenance({ userData: dir });

    assert.equal(maintenance.status().provisioned, false);
    assert.throws(() => maintenance.activateLocal("x"), /not provisioned/);

    provision(dir, "owner-pass-1");
    assert.equal(maintenance.status().provisioned, true);

    assert.throws(
      () => maintenance.activateLocal("wrong"),
      /authentication failed/
    );
    assert.equal(maintenance.status().localActive, false);

    const activated = maintenance.activateLocal("owner-pass-1", "");
    assert.equal(activated.localActive, true);

    const release = maintenance.releaseWindow(10);
    assert.equal(release.active, true);
    assert.ok(release.releasedUntil > Date.now());

    const bounded = maintenance.releaseWindow(10000);
    assert.ok(bounded.releasedUntil <= Date.now() + 3601000);

    const revoked = maintenance.deactivateLocal("owner-pass-1");
    assert.equal(revoked.localActive, false);
    assert.equal(revoked.windowRelease.active, false);
    assert.throws(() => maintenance.releaseWindow(10), /not active/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Classroom end clears local maintenance", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-maint-"));
  try {
    provision(dir, "owner-pass-2");

    const { createMaintenance } = loadMaintenance(dir);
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

test("Private password overrides legacy maintenance.json", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-password-"));

  try {
    const salt = crypto.randomBytes(32);
    const N = 16384, r = 8, p = 1;

    fs.writeFileSync(
      path.join(dir, "maintenance.json"),
      JSON.stringify({
        enabled: true,
        salt: salt.toString("base64"),
        hash: crypto.scryptSync(
          "old-owner", salt, 32, { N, r, p }
        ).toString("base64"),
        N, r, p
      })
    );

    const { createMaintenance } = loadMaintenance(dir);
    const maintenance = createMaintenance({ userData: dir });

    assert.equal(maintenance.status().provisioned, false);

    provision(dir, "fixture-owner");

    assert.throws(
      () => maintenance.activateLocal("old-owner"),
      /authentication failed/
    );

    assert.equal(
      maintenance.activateLocal("fixture-owner").localActive,
      true
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});