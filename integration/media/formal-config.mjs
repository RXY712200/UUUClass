"use strict";
// Formal operator pool configuration (server-only, never shipped to clients).
// The 15 slots are the product capacity contract; active workers remain
// demand-driven. All secrets are references resolved by the protected host.
import fs from "node:fs";
import path from "node:path";

const SCHEMA = "uuuclass.operator-provisioning/1";
const SLOT_COUNT = 15;
const STATUS = new Set(["provisioned", "disabled", "unknown"]);
const REF = /^secret:\/\/[A-Za-z0-9_./-]{1,220}$/;
const ID = /^[A-Za-z0-9_.-]{1,128}$/;

function missingFields(operator) {
  const missing = [];
  if (!operator || operator.schema !== SCHEMA) missing.push("schema");
  const apps = Array.isArray(operator?.apps) ? operator.apps : [];
  if (apps.length !== SLOT_COUNT) missing.push(`apps[${SLOT_COUNT}]`);
  for (let i = 0; i < SLOT_COUNT; i += 1) {
    const slot = String(i + 1).padStart(2, "0");
    const app = apps[i];
    if (!app || app.slot !== slot) {
      missing.push(`slot:${slot}`);
      continue;
    }
    for (const key of ["appId", "room", "publisherUserRef"])
      if (!app[key]) missing.push(`slot:${slot}.${key}`);
    // subscriberUserRef is intentionally optional: each authenticated session
    // receives its own ephemeral receiver identity at grant time.
    if (app.subscriberUserRef && !ID.test(app.subscriberUserRef)) missing.push(`slot:${slot}.subscriberUserRef`);
    if (!STATUS.has(app.status)) missing.push(`slot:${slot}.status`);
    if (app.status === "provisioned") {
      for (const key of ["tokenIssuerRef", "publisherCredentialRef"])
        if (!app[key]) missing.push(`slot:${slot}.${key}`);
      if (!(app.capacity > 0) || !(app.budgetMinutes > 0))
        missing.push(`slot:${slot}.capacity/budgetMinutes`);
    }
  }
  const allowance = operator?.allowance || {};
  for (const key of ["approvedAppIds", "mediaUnitConversion", "expiryPolicy", "overagePolicy"])
    if (!allowance[key] || (Array.isArray(allowance[key]) && !allowance[key].length))
      missing.push(`allowance.${key}`);
  const server = operator?.server || {};
  for (const key of ["endpoint", "port", "route", "trustReference", "tokenIssuerEndpoint"])
    if (!server[key]) missing.push(`server.${key}`);
  return missing;
}

function normalize(operator, { allowIncomplete = false } = {}) {
  const missing = missingFields(operator);
  if (missing.length && !allowIncomplete)
    throw new Error("formal pool incomplete: " + missing.slice(0, 12).join(", "));
  const apps = (operator.apps || []).slice(0, SLOT_COUNT).map((app, index) => {
    const slot = String(index + 1).padStart(2, "0");
    if (app.slot !== slot) throw new Error("slot order mismatch: " + slot);
    for (const key of ["appId", "room", "publisherUserRef", "subscriberUserRef", "tokenIssuerRef", "publisherCredentialRef"])
      if (app[key] && !(ID.test(app[key]) || REF.test(app[key]))) throw new Error(`invalid ${slot}.${key}`);
    if (app.status === "provisioned") {
      for (const key of ["tokenIssuerRef", "publisherCredentialRef"])
        if (!REF.test(app[key] || "")) throw new Error(`provisioned ${slot}.${key} must be a secret ref`);
    }
    return Object.freeze({
      slot,
      appId: app.appId,
      room: app.room,
      publisherUserRef: app.publisherUserRef,
      subscriberUserRef: app.subscriberUserRef,
      tokenIssuerRef: app.tokenIssuerRef,
      publisherCredentialRef: app.publisherCredentialRef,
      status: app.status,
      capacity: Number(app.capacity) || 0,
      budgetMinutes: Number(app.budgetMinutes) || 0,
    });
  });
  const appIds = apps.filter((app) => app.status === "provisioned" && app.appId).map((app) => app.appId);
  if (new Set(appIds).size !== appIds.length) throw new Error("duplicate provisioned appId");
  const approved = operator.allowance?.approvedAppIds || [];
  if (!allowIncomplete) {
    if (approved.length !== SLOT_COUNT) throw new Error("allowance.approvedAppIds must list 15 AppIds");
    for (const id of appIds) if (!approved.includes(id)) throw new Error("approvedAppIds does not cover " + id);
  }
  return Object.freeze({
    schema: SCHEMA,
    apps: Object.freeze(apps),
    allowance: Object.freeze({
      approvedAppIds: Object.freeze([...approved]),
      mediaUnitConversion: operator.allowance.mediaUnitConversion,
      expiryPolicy: operator.allowance.expiryPolicy,
      overagePolicy: operator.allowance.overagePolicy,
    }),
    server: Object.freeze({ ...operator.server }),
    missing,
  });
}

function loadProtected(file, { allowIncomplete = false, fsImpl = fs } = {}) {
  const stat = fsImpl.statSync(file);
  if (process.platform !== "win32" && stat.uid !== process.getuid())
    throw new Error("operator config must be owner-owned");
  if (process.platform !== "win32" && (stat.mode & 0o077))
    throw new Error("operator config must be owner-only (0600)");
  const raw = JSON.parse(fsImpl.readFileSync(file, "utf8"));
  return normalize(raw, { allowIncomplete });
}

function resolveSecret(ref, references) {
  if (!REF.test(ref || "")) throw new Error("secret reference required");
  const target = references?.[ref];
  if (!target) throw new Error("unresolved secret reference");
  return path.resolve(target);
}

function toS5Config(pool, { memory = {} } = {}) {
  const normalized = normalize(pool);
  return {
    apps: normalized.apps
      .filter((app) => app.status === "provisioned")
      .map((app) => ({
        app_id: app.appId,
        room_id: app.room,
        publisher_uid: app.publisherUserRef,
        subscriber_uid: app.subscriberUserRef || "",
        token_ref: app.publisherCredentialRef,
        status: app.status,
        capacity: app.capacity,
        budget_minutes: app.budgetMinutes,
      })),
    memory,
  };
}

function materializeControllerConfig(pool, { dir, references = {}, fsImpl = fs } = {}) {
  const normalized = normalize(pool);
  if (!dir) throw new Error("protected runtime directory required");
  fsImpl.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const resolved = new Map();
  for (const app of normalized.apps.filter((item) => item.status === "provisioned")) {
    const file = references[app.publisherCredentialRef];
    if (!file) throw new Error("unresolved publisher credential " + app.slot);
    if (!fsImpl.existsSync(file)) {
      // Bootstrap an empty owner-only placeholder; the runtime overwrites it
      // with a freshly issued per-broadcast publisher token before demand.
      fsImpl.mkdirSync(path.dirname(file), { recursive: true });
      fsImpl.writeFileSync(file, "", { mode: 0o600 });
    } else {
      const stat = fsImpl.statSync(file);
      if (!stat.isFile()) throw new Error("publisher credential must be a regular file: " + app.slot);
      if (process.platform !== "win32" && (stat.uid !== process.getuid() || (stat.mode & 0o077)))
        throw new Error("publisher credential must be owner-only: " + app.slot);
    }
    resolved.set(app.publisherCredentialRef, path.resolve(file));
  }
  const s5Config = path.join(dir, "formal-s5-apps.json");
  const credentialMap = path.join(dir, "formal-credentials.json");
  fsImpl.writeFileSync(s5Config, JSON.stringify(toS5Config(normalized)), { mode: 0o600 });
  fsImpl.writeFileSync(credentialMap, JSON.stringify(Object.fromEntries(resolved)), { mode: 0o600 });
  return { s5Config, credentialMap };
}

export { SCHEMA, SLOT_COUNT, missingFields, normalize, loadProtected, resolveSecret, toS5Config, materializeControllerConfig };
