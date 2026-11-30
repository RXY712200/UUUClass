#!/usr/bin/env node
// Generate the actual S5 host controller wrapper consumed by server_agent.py.
// Run only after owner inputs/authorization. Never prints AppKeys or tokens.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { loadProtected, materializeControllerConfig } from "../../integration/media/formal-config.mjs";

const hostPath = process.argv[2];
const referencesPath = process.argv[3];
if (!hostPath || !referencesPath) {
  console.error("usage: generate-controller-config.mjs <host.uuuconfig> <linux-reference-map.json>");
  process.exit(2);
}
const host = JSON.parse(readFileSync(hostPath, "utf8").replace(/^\uFEFF/, ""));
const references = JSON.parse(readFileSync(referencesPath, "utf8").replace(/^\uFEFF/, ""));
if (!host.operatorFile || !host.runtimeDir) throw new Error("host operatorFile/runtimeDir required");
const pool = loadProtected(host.operatorFile);
const materialized = materializeControllerConfig(pool, { dir: host.runtimeDir, references });
mkdirSync(host.runtimeDir, { recursive: true, mode: 0o700 });
const tls = ["cert", "key", "ca"];
for (const key of tls) if (!host[key]) throw new Error(`host ${key} TLS path required`);
if (!Number.isSafeInteger(host.seconds) || host.seconds < 10 || host.seconds > 3600)
  throw new Error("host seconds (approved session duration 10..3600) required");
const approved = host.approvals && ["ownerApproved", "providerContractApproved", "accountPolicyApproved", "assetRightsApproved"].every((key) => host.approvals[key] === true);
const allowLive = host.allowLive === true;
if (allowLive && !approved) throw new Error("allowLive requires all explicit approvals");
const controllerConfig = join(host.runtimeDir, "formal-controller.json");
const wrapper = {
  mode: "formal",
  allowLive,
  credentialMap: materialized.credentialMap,
  config: materialized.s5Config,
  ledger: host.ledger || join(host.runtimeDir, "usage.sqlite"),
  supervisor: host.supervisor || join("/opt/uuuclass/app/current/modules/server-media/evidence/build", "s4_native_supervisor"),
  "worker-binary": host.workerBinary || join("/opt/uuuclass/app/current/modules/server-media/evidence/build", "s4_worker"),
  cert: host.cert,
  key: host.key,
  ca: host.ca,
  trace: host.trace || "/var/log/uuuclass-s5-trace.jsonl",
  seconds: host.seconds,
};
writeFileSync(controllerConfig, JSON.stringify(wrapper, null, 2) + "\n", { mode: 0o600 });
host.controllerConfig = controllerConfig;
host.credentialMap = materialized.credentialMap;
host.secrets = { ...host.secrets, ...references };
writeFileSync(hostPath, JSON.stringify(host, null, 2) + "\n", { mode: 0o600 });
console.log(JSON.stringify({
  controllerConfig,
  credentialMap: host.credentialMap,
  runtimeDir: host.runtimeDir,
  provisioned: pool.apps.filter((app) => app.status === "provisioned").length,
  allowLive,
  credentialFilesExist: Object.values(references).filter((file) => existsSync(file)).length,
}));
