import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createClassroomAuthority } from "../../integration/authority.mjs";
import { startTeacherTransport } from "../../integration/teacher-host.mjs";
import { createJoinBundle } from "../../integration/join-bundle.mjs";
import { createClassroomTransportClient } from "../../modules/classroom-transport/src/transport.mjs";
const { FrpLifecycle } = createRequire(import.meta.url)("./frp-lifecycle.cjs");

const require = createRequire(import.meta.url);
const { Classroom } = require("../../domain.cjs");
const { Gateway } = require("../../gateway.cjs");
const TLS = "integration/fixtures/tls";
const OTHER_CERT = "integration/fixtures/tls/other-cert.pem";
const CONTROL_TLS = "deployment/business-relay/fixtures";
const FRP_DIR = process.env.FRP_DIR || ".local/frp/frp_0.72.0_windows_amd64";
const frpsExe = path.resolve(FRP_DIR, "frps.exe");
const frpcExe = path.resolve(FRP_DIR, "frpc.exe");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function freePort() {
  return await new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port; s.close(() => resolve(p));
    });
    s.on("error", reject);
  });
}
async function freePortInRange(lo, hi) {
  for (let i = 0; i < 40; i += 1) {
    const p = lo + Math.floor(Math.random() * (hi - lo + 1));
    const ok = await new Promise((resolve) => {
      const s = net.createServer();
      s.once("error", () => resolve(false));
      s.listen(p, "127.0.0.1", () => s.close(() => resolve(true)));
    });
    if (ok) return p;
  }
  throw new Error("no free route port in approved range");
}
async function waitPort(port, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const ok = await new Promise((resolve) => {
      const s = net.connect(port, "127.0.0.1");
      s.once("connect", () => { s.destroy(); resolve(true); });
      s.once("error", () => resolve(false));
    });
    if (ok) return true;
    await sleep(80);
  }
  return false;
}
function start(name, exe, config) {
  const dir = path.dirname(config);
  const p = spawn(exe, ["-c", config], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  p.stdout.on("data", (d) => { log += d; });
  p.stderr.on("data", (d) => { log += d; });
  return { p, log: () => log };
}
async function stop(proc) {
  if (!proc || proc.p.exitCode !== null) return;
  proc.p.kill("SIGTERM");
  await new Promise((r) => { proc.p.once("exit", r); setTimeout(r, 3000); });
  if (proc.p.exitCode === null) {
    proc.p.kill("SIGKILL");
    await new Promise((r) => { proc.p.once("exit", r); setTimeout(r, 2000); });
  }
}

class MemoryCredentialStore {
  constructor() { this.resumeCredential = ""; this.admissionId = ""; }
  getResumeCredential() { return this.resumeCredential; }
  setResumeCredential(v) { this.resumeCredential = v; }
  getAdmissionId() { return this.admissionId; }
  setAdmissionId(v) { this.admissionId = v; }
  clear() { this.resumeCredential = ""; }
}
async function waitUntil(fn, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await fn()) return true; await sleep(50); }
  return false;
}
const secret = (x) => ("adm-" + x).padEnd(40, "x");

test("actual frp loopback relay carries C2 join, draft and submit", async (t) => {
  assert.ok(fs.existsSync(frpsExe) && fs.existsSync(frpcExe), "frp binaries missing at FRP_DIR");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-frp-"));
  const controlPort = await freePort();
  const remotePort = await freePortInRange(45000, 45999);
  const badRemote = await freePortInRange(45000, 45999);
  const classroom = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
  classroom.act("create", { title: "frp C2" });
  classroom.act("importRoster", { records: [{ id: "001", name: "test" }] });
  const authority = createClassroomAuthority({ classroom, gateway: new Gateway(classroom), options: { reconnectGraceMs: 3000000 } });
  const tls = { key: fs.readFileSync(path.join(TLS, "teacher-key.pem")), cert: fs.readFileSync(path.join(TLS, "teacher-cert.pem")) };
  const host = await startTeacherTransport({ authority, port: 0, tls });
  const token = "frp-test-token";
  const frpsCfg = path.join(dir, "frps.toml");
  fs.writeFileSync(frpsCfg, `bindAddr = "127.0.0.1"\nbindPort = ${controlPort}\nauth.method = "token"\nauth.token = "${token}"\ntransport.tls.force = true\ntransport.tls.certFile = "${path.resolve(CONTROL_TLS, "control-server.pem").replaceAll("\\", "/")}"\ntransport.tls.keyFile = "${path.resolve(CONTROL_TLS, "control-server-key.pem").replaceAll("\\", "/")}"\nallowPorts = [{ start = ${Math.min(remotePort, badRemote)}, end = ${Math.max(remotePort, badRemote)} }]\n`);
  const frpcCfg = path.join(dir, "frpc.toml");
  fs.writeFileSync(frpcCfg, `serverAddr = "127.0.0.1"\nserverPort = ${controlPort}\nauth.method = "token"\nauth.token = "${token}"\ntransport.tls.enable = true\ntransport.tls.trustedCaFile = "${path.resolve(CONTROL_TLS, "control-ca.pem").replaceAll("\\", "/")}"\ntransport.tls.serverName = "127.0.0.1"\n\n[[proxies]]\nname = "c2-route"\ntype = "tcp"\nlocalIP = "127.0.0.1"\nlocalPort = ${host.port}\nremotePort = ${remotePort}\n`);
  const frps = start("frps", frpsExe, frpsCfg);
  t.after(() => stop(frps));
  assert.ok(await waitPort(controlPort), "frps control listener: " + frps.log());
  let frpc = null;
  let frpc2 = null;
  frpc = new FrpLifecycle({ frpc: frpcExe, config: frpcCfg, remotePort, remoteHost: "127.0.0.1", localPort: host.port });
  await frpc.start();
  t.after(() => frpc.stop());
  assert.ok(await waitPort(remotePort), "frpc route listener");
  const certificatePem = fs.readFileSync(path.join(TLS, "teacher-cert.pem"), "utf8");
  const bundle = createJoinBundle({
    endpoint: `https://127.0.0.1:${remotePort}`,
    classroomId: classroom.s.classes.at(-1).id,
    certificatePem, expiresAt: Date.now() + 300000, route: "c2-route",
  });
  const store = new MemoryCredentialStore();
  const client = createClassroomTransportClient({ endpoint: bundle.endpoint, credentialStore: store, socketOptions: { ca: [certificatePem] } });
  const badClient = createClassroomTransportClient({ endpoint: bundle.endpoint, credentialStore: new MemoryCredentialStore(), socketOptions: { ca: [fs.readFileSync(OTHER_CERT)] } });
  try {
    client.connect(); badClient.connect();
    assert.ok(await waitUntil(() => client.getState().connected), "student connects through frp");
    await sleep(500);
    assert.equal(badClient.getState().connected, false, "wrong teacher cert must be refused");
    const joined = await client.join({ classroomId: bundle.classroomId, operationId: "join-1", admissionId: secret("frp"), studentId: "001", name: "test" });
    assert.equal(joined.ok, true, JSON.stringify(joined));
    store.setResumeCredential(joined.result.resumeCredential);
    assert.ok(await waitUntil(() => client.getState().ready), "student ready before route restart");
    classroom.act("publish", { title: "frp ex", minutes: 30, html: "<h1>x</h1>", css: "" });
    const exercise = classroom.s.classes.at(-1).exercises.at(-1).id;
    const d = await client.command({ operation: "draft", operationId: "draft-frp", args: { exercise, html: "<h1>draft</h1>", css: "", version: 1 } });
    assert.equal(d.ok, true, JSON.stringify(d));
    const s = await client.command({ operation: "submit", operationId: "submit-frp", args: { exercise, html: "<h1>submit</h1>", css: "", version: 2 } });
    assert.equal(s.ok, true, JSON.stringify(s));
    // Wrong registration token: route must not become reachable.
    const badCfg = path.join(dir, "frpc-bad.toml");
    fs.writeFileSync(badCfg, `serverAddr = "127.0.0.1"\nserverPort = ${controlPort}\nauth.method = "token"\nauth.token = "wrong-token"\ntransport.tls.enable = true\n\n[[proxies]]\nname = "bad"\ntype = "tcp"\nlocalIP = "127.0.0.1"\nlocalPort = ${host.port}\nremotePort = ${badRemote}\n`);
    const badFrpc = start("frpc-bad", frpcExe, badCfg);
    assert.equal(await waitPort(badRemote, 3000), false, "wrong token must not publish route");
    await stop(badFrpc);
    // Actual route process restart and legitimate resume.
    await frpc.stop();
    assert.ok(await waitUntil(() => client.getState().connected === false, 8000), "route loss observed");
    frpc2 = new FrpLifecycle({ frpc: frpcExe, config: frpcCfg, remotePort, remoteHost: "127.0.0.1", localPort: host.port });
    await frpc2.start();
    assert.ok(await waitUntil(() => client.getState().connected, 12000), "student reconnects");
    const rejoined = await client.join({ classroomId: bundle.classroomId, operationId: "join-2", admissionId: secret("frp"), studentId: "001", name: "test" });
    assert.equal(rejoined.ok, true, JSON.stringify(rejoined));
    assert.equal(classroom.s.classes.at(-1).exercises.at(-1).submissions["001"].html, "<h1>submit</h1>");
    await frpc2.stop();
  } finally {
    client.close(); badClient.close(); if (frpc) await frpc.stop(); if (frpc2) await frpc2.stop(); await stop(frps); await host.close(); authority.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
