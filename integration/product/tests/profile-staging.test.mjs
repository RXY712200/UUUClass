import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

const require = createRequire(import.meta.url);
const { stageApplication } = require("../../../build-demo.cjs");
const { saveStore, storePath, validateProfile } = require("../../../server-profiles.cjs");

test("actual staged teacher startup consumes selected server profile safely", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-profile-stage-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const app = path.join(dir, "app");
  stageApplication(app);
  for (const file of ["server-profiles.cjs", "server-profile-ipc.cjs", "integration/media/app-main.mjs"])
    assert.ok(fs.existsSync(path.join(app, file)), file);
  const data = path.join(dir, "teacher-data");
  fs.mkdirSync(data);
  const profile = validateProfile({ name: "Operator A", mode: "volcengine-vps", endpoint: "https://media.example.test", port: 7000, route: "route-a" });
  saveStore(storePath(data), { schema: "uuuclass.server-profile/1", selectedId: profile.id, profiles: [profile] });
  const run = spawnSync(process.execPath, [path.resolve("integration/product/tests/staged-main-fixture.cjs"), app, "teacher", data], { encoding: "utf8", timeout: 15000, windowsHide: true, env: { ...process.env, UUUCLASS_STAGE_TRANSPORT: "1" } });
  assert.equal(run.status, 0, run.stdout + "\n" + run.stderr);
  const result = JSON.parse(run.stdout.trim().split(/\r?\n/).at(-1));
  assert.equal(result.actualStagedMain, true);
  assert.equal(result.profileSelectedId, profile.id);
  assert.equal(result.profileReady, false);
});
