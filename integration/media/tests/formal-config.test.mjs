"use strict";
import test from "node:test";
import assert from "node:assert/strict";
import { missingFields, normalize, loadProtected, toS5Config } from "../formal-config.mjs";

export function completePool() {
  const apps = Array.from({ length: 15 }, (_, i) => {
    const slot = String(i + 1).padStart(2, "0");
    return {
      slot,
      appId: "app-" + slot,
      room: "room-" + slot,
      publisherUserRef: "pub-" + slot,
      subscriberUserRef: "sub-" + slot,
      tokenIssuerRef: "secret://issuer/" + slot,
      publisherCredentialRef: "secret://publisher/" + slot,
      status: "provisioned",
      capacity: 8,
      budgetMinutes: 120,
    };
  });
  return {
    schema: "uuuclass.operator-provisioning/1",
    provider: { name: "volcengine-rtc", region: "cn-north-1" },
    apps,
    allowance: {
      approvedAppIds: apps.map((a) => a.appId),
      mediaUnitConversion: "audio=1;videoHD=2",
      expiryPolicy: "renew-before-expiry",
      overagePolicy: "prohibited",
    },
    server: {
      endpoint: "https://relay.example.invalid",
      port: 443,
      route: "classroom",
      trustReference: "operator-trust",
      tokenIssuerEndpoint: "private-issuer",
    },
  };
}

test("all 15 provisioned slots validate; missing slots are reported", () => {
  const pool = completePool();
  const ok = normalize(pool);
  assert.equal(ok.apps.length, 15);
  assert.deepEqual(ok.missing, []);
  const broken = completePool();
  broken.apps[3].appId = "";
  assert.ok(missingFields(broken).includes("slot:04.appId"));
  broken.apps[4].status = "provisioned";
  broken.apps[4].tokenIssuerRef = "";
  assert.ok(missingFields(broken).includes("slot:05.tokenIssuerRef"));
  assert.throws(() => normalize(broken));
  const duplicate = completePool();
  duplicate.apps[1].appId = duplicate.apps[0].appId;
  assert.throws(() => normalize(duplicate), /duplicate/);
});

test("a smaller configured pool works without local allowance approval", () => {
  const pool = completePool();
  pool.apps = pool.apps.slice(0, 2);
  delete pool.allowance;
  assert.equal(normalize(pool).apps.length, 2);
  assert.equal(toS5Config(pool).apps.length, 2);
});

test("disabled slots are legal but provisioned slots require refs and budget", () => {
  const pool = completePool();
  pool.apps[0].status = "disabled";
  pool.apps[0].tokenIssuerRef = "";
  pool.apps[0].publisherCredentialRef = "";
  assert.equal(normalize(pool).apps[0].status, "disabled");
  pool.apps[0].status = "provisioned";
  assert.throws(() => normalize(pool));
});

test("the full pool converts to the existing S5 15-app config", () => {
  const config = toS5Config(completePool());
  assert.equal(config.apps.length, 15);
  assert.deepEqual(config.apps[0], {
    app_id: "app-01",
    room_id: "room-01",
    publisher_uid: "pub-01",
    subscriber_uid: "sub-01",
    token_ref: "secret://publisher/01",
    status: "provisioned",
    capacity: 8,
    budget_minutes: 120,
  });
  assert.deepEqual(config.memory, {});
});

test("the owner's protected operator file is read-only and reports missing labels", (t) => {
  const file = "C:/Users/rxy71/.uuuclass/operator.uuuconfig";
  try {
    const pool = loadProtected(file, { allowIncomplete: true });
    assert.equal(pool.apps.length, 15);
    assert.equal(pool.apps.filter((app) => app.appId).length, 15);
    // The owner file may be complete or still lack allowance/server labels; both
    // are valid. Diagnostics must never contain concrete AppIds.
    if (pool.missing.length > 0) {
      assert.ok(pool.missing.some((item) => item.startsWith("allowance.") || item.startsWith("server.")));
      assert.doesNotMatch(JSON.stringify(pool.missing), /app-[0-9]/);
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    t.skip("owner operator file not present in this environment");
  }
});

test("omitted legacy subscriber reference serializes as a valid empty placeholder",()=>{
 const pool=completePool();for(const app of pool.apps)delete app.subscriberUserRef;
 assert.ok(toS5Config(pool).apps.every(app=>app.subscriber_uid === ""));
});
