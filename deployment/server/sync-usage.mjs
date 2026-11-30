#!/usr/bin/env node
// Server-only usage refresh: official ListUsages -> observations -> Python ledger reconcile.
// No AppIds or credentials are printed. Run on the protected Linux host.
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { createVolcengineProvider } from "../../integration/media/provider-volcengine.mjs";

const hostPath = process.argv[2];
if (!hostPath) throw new Error("host config path required");
const host = JSON.parse(fs.readFileSync(hostPath, "utf8").replace(/^\uFEFF/, ""));
if (!host.operatorFile || !host.provider || !host.secrets)
  throw new Error("operator/provider/secrets required");
const operator = JSON.parse(fs.readFileSync(host.operatorFile, "utf8"));
const provider = createVolcengineProvider({ config: host.provider, references: host.secrets });
const now = new Date();
const billingNow = new Date(now.getTime() + 8 * 3600000);
const start = new Date(Date.UTC(billingNow.getUTCFullYear(), billingNow.getUTCMonth(), 1) - 8 * 3600000);
const period = billingNow.toISOString().slice(0, 7);
const fmt = (d) => d.toISOString().replace(/\.\d{3}Z$/, "+00:00");
const observations = [];
for (const app of operator.apps) {
  const result = await provider.usage({ appId: app.appId, startTime: fmt(start), endTime: fmt(now) });
  const rows = Array.isArray(result?.Usages) ? result.Usages : [];
  const minutes = rows.reduce((sum, row) =>
    sum + ["Audio", "VideoSDM", "VideoSD", "VideoHD", "Video2K", "Video4K"]
      .reduce((value, key) => value + (Number(row[key]) || 0), 0), 0);
  if (minutes <= 0) { await new Promise((resolve) => setTimeout(resolve, 650)); continue; }
  const watermark = Math.max(...rows.map((row) => Date.parse(row.TimeStamp) || 0));
  if (!Number.isSafeInteger(watermark) || watermark <= 0) continue;
  observations.push({ appId: app.appId, seconds: minutes * 60, watermarkMs: watermark });
  await new Promise((resolve) => setTimeout(resolve, 650));
}
const runtime = host.runtimeDir || "/opt/uuuclass/private/runtime";
const file = `${runtime}/usage-observations.json`;
const ledger = host.ledger || `${runtime}/usage.sqlite`;
fs.mkdirSync(runtime, { recursive: true, mode: 0o700 });
fs.writeFileSync(file, JSON.stringify(observations), { mode: 0o600 });
const script = new URL("../../modules/server-media/src/s5_usage_sync.py", import.meta.url).pathname;
const run = spawnSync(process.env.PYTHON || "python3", [script, ledger, file, period], { encoding: "utf8" });
if (run.status !== 0) throw new Error("usage ledger sync failed: " + String(run.stderr || run.error || "").slice(0, 500));
console.log(JSON.stringify({ refreshedApps: observations.length, ledger, output: run.stdout.trim() }));

