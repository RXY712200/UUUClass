"use strict";
// Real Electron teacher/student path through a real frps/frpc route.
const { _electron: electron } = require("playwright");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), net = require("node:net");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { FrpLifecycle, waitPort } = require("./frp-lifecycle.cjs");
const FRP = process.env.FRP_DIR || ".local/frp/frp_0.72.0_windows_amd64";
const FRPS = path.resolve(FRP, "frps.exe"), FRPC = path.resolve(FRP, "frpc.exe");
const FIXTURE = path.resolve("deployment/business-relay/fixtures");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function freePort() { return new Promise((res, rej) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p=s.address().port; s.close(()=>res(p)); }); s.on("error", rej); }); }
async function waitFor(fn, timeout=20000) { const e=Date.now()+timeout; while(Date.now()<e){ if(await fn()) return true; await sleep(100);} return false; }
function startFrps(config) {
  const p = spawn(FRPS, ["-c", config], { stdio: ["ignore","pipe","pipe"] });
  let log=""; p.stdout.on("data",d=>log+=d); p.stderr.on("data",d=>log+=d);
  return { p, log:()=>log };
}
async function stopFrps(x) { if(!x || x.p.exitCode!==null) return; x.p.kill("SIGTERM"); await new Promise(r=>{x.p.once("exit",r);setTimeout(r,2000)}); if(x.p.exitCode===null) x.p.kill("SIGKILL"); }
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"uuu-frp-app-"));
  const childEnv = { ...process.env }; delete childEnv.ELECTRON_RUN_AS_NODE;
  const teacherData = fs.mkdtempSync(path.join(os.tmpdir(),"uuu-frp-t-"));
  const studentData = fs.mkdtempSync(path.join(os.tmpdir(),"uuu-frp-s-"));
  const controlPort = await freePort(), routePort = await freePort(), teacherPort = await freePort();
  const token = "frp-app-test-token";
  const frpsCfg = path.join(dir,"frps.toml"), frpcCfg = path.join(dir,"frpc.toml");
  const p = (x)=>path.resolve(FIXTURE,x).replaceAll("\\","/");
  fs.writeFileSync(frpsCfg, `bindAddr = "127.0.0.1"\nbindPort = ${controlPort}\nauth.method = "token"\nauth.token = "${token}"\ntransport.tls.force = true\ntransport.tls.certFile = "${p("control-server.pem")}"\ntransport.tls.keyFile = "${p("control-server-key.pem")}"\nallowPorts = [{ start = ${routePort}, end = ${routePort} }]\n`);
  fs.writeFileSync(frpcCfg, `serverAddr = "127.0.0.1"\nserverPort = ${controlPort}\nauth.method = "token"\nauth.token = "${token}"\ntransport.tls.enable = true\ntransport.tls.trustedCaFile = "${p("control-ca.pem")}"\ntransport.tls.serverName = "127.0.0.1"\n\n[[proxies]]\nname = "app-route"\ntype = "tcp"\nlocalIP = "127.0.0.1"\nlocalPort = ${teacherPort}\nremotePort = ${routePort}\n`);
  const frps = startFrps(frpsCfg);
  let teacherApp, studentApp, frpc, joinFile;
  try {
    assert.ok(await waitPort(controlPort), "frps ready: " + frps.log());
    teacherApp = await electron.launch({
      args: [".", `--user-data-dir=${teacherData}`, `--transport-port=${teacherPort}`,
        `--public-endpoint=https://127.0.0.1:${routePort}`, "--route=app-route",
        "--tls-cert=integration/fixtures/tls/teacher-cert.pem",
        "--tls-key=integration/fixtures/tls/teacher-key.pem"],
      env: childEnv,
    });
    const teacher = await teacherApp.firstWindow();
    await teacher.waitForFunction(() => typeof classroom !== "undefined");
    assert.ok(await waitFor(() => waitPort(teacherPort), 10000), "teacher local TLS transport");
    frpc = new FrpLifecycle({ frpc: FRPC, config: frpcCfg, remotePort: routePort, localPort: teacherPort });
    await frpc.start();
    assert.equal(frpc.status().ready, true, "frpc actual registered route");
    const setup = await teacher.evaluate(async () => {
      await classroom.act("create", { title: "frp app" });
      await classroom.act("importRoster", { records: [{ id: "001", name: "test" }] });
      await classroom.act("publish", { title: "frp ex", minutes: 30, html: "<h1>frp</h1>", css: "" });
      const state = await classroom.act("state");
      return { classroomId: state.classes.at(-1).id, bundle: await classroom.joinBundle() };
    });
    assert.equal(setup.bundle.endpoint, `https://127.0.0.1:${routePort}`);
    joinFile = path.join(teacherData, "join.json");
    fs.writeFileSync(joinFile, JSON.stringify(setup.bundle));
    studentApp = await electron.launch({ args: [".", `--user-data-dir=${studentData}`, `--join-file=${joinFile}`],
      env: childEnv });
    const student = await studentApp.firstWindow();
    await student.waitForFunction(() => typeof classroom !== "undefined");
    assert.ok(await waitFor(() => student.evaluate(() => typeof id !== "undefined" && id !== "")), "student joins via frp");
    await student.evaluate(async () => { h.setValue("<!doctype html><html><body><h1>frp submit</h1></body></html>"); await save("submit"); });
    assert.ok(await waitFor(() => teacher.evaluate(() => Object.keys(e?.submissions || {}).length === 1)), "teacher receives submit");
    // Route stop/restart and student resume through same join credentials.
    await frpc.stop();
    assert.ok(await waitFor(() => student.evaluate(() => classroom.joinStatus().phase !== "ready"), 15000), "route loss observed");
    frpc = new FrpLifecycle({ frpc: FRPC, config: frpcCfg, remotePort: routePort, localPort: teacherPort });
    await frpc.start();
    assert.ok(await waitFor(() => student.evaluate(() => classroom.joinStatus().phase === "ready"), 20000), "student recovers via frp");
    console.log(JSON.stringify({ ok:true, actualElectron:true, actualFrp:true, teacherPort, routePort,
      joinViaFrp:true, submitViaFrp:true, routeRestartRecovery:true, received:true }));
  } finally {
    if (frpc) await frpc.stop().catch(()=>{});
    if (studentApp) await studentApp.close().catch(()=>{});
    if (teacherApp) await teacherApp.close().catch(()=>{});
    await stopFrps(frps);
    for (const d of [teacherData, studentData, dir]) fs.rmSync(d,{recursive:true,force:true});
  }
})().catch((e)=>{ console.error(e); process.exitCode=1; });
