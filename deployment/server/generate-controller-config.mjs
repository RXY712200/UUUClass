#!/usr/bin/env node
// Generate the S5 controller config and materialized credential paths from the
// protected operator file. Run on the Linux host after owner authorization.
// Never prints AppKeys or token values.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { loadProtected, materializeControllerConfig } from "../../integration/media/formal-config.mjs";

const hostPath = process.argv[2];
const referencesPath = process.argv[3];
if (!hostPath || !referencesPath) {
  console.error("usage: generate-controller-config.mjs <host.uuuconfig> <linux-reference-map.json>");
  process.exit(2);
}
const host = JSON.parse(readFileSync(hostPath, "utf8"));
const references = JSON.parse(readFileSync(referencesPath, "utf8"));
if (!host.operatorFile || !host.runtimeDir) throw new Error("host operatorFile/runtimeDir required");
const pool = loadProtected(host.operatorFile);
const materialized = materializeControllerConfig(pool, { dir: host.runtimeDir, references });
host.controllerConfig = materialized.s5Config;
host.credentialMap = materialized.credentialMap;
host.secrets = { ...host.secrets, ...references };
writeFileSync(hostPath, JSON.stringify(host, null, 2) + "\n", { mode: 0o600 });
console.log(JSON.stringify({
  controllerConfig: host.controllerConfig,
  credentialMap: host.credentialMap,
  runtimeDir: host.runtimeDir,
  provisioned: pool.apps.filter((app) => app.status === "provisioned").length,
  credentialFilesExist: Object.values(references).filter((file) => existsSync(file)).length,
}));
