const { _electron: electron } = require("playwright");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const assert = require("node:assert/strict");

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}
async function waitFor(fn, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); }
  return false;
}

(async () => {
  const repo = process.argv[2];
  process.chdir(repo);
  const { startRelay, startRelayAgent } = await import(require("node:url").pathToFileURL(path.join(repo, "integration/relay-fixture.mjs")).href);
  const base = process.env.UUU_CLASS_TEMP || os.tmpdir();
  const teacherData = fs.mkdtempSync(path.join(base, "uuu-t-"));
  const studentData = fs.mkdtempSync(path.join(base, "uuu-s-"));
  const teacherPort = await freePort();
  const relay = await startRelay({ routes: { "route-class": { token: "relay-token", expiresAt: Date.now() + 900000 } } });
  const endpoint = `https://127.0.0.1:${relay.publicPort}`;
  const flags = ["--no-sandbox", "--disable-gpu"];
  const result = { steps: {} };
  let teacherApp, studentApp, agent;
  try {
    teacherApp = await electron.launch({
      executablePath: path.join(repo, "node_modules/electron/dist/electron.exe"),
      args: [".", `--user-data-dir=${teacherData}`, `--transport-port=${teacherPort}`, `--public-endpoint=${endpoint}`,
        "--tls-cert=integration/fixtures/tls/teacher-cert.pem", "--tls-key=integration/fixtures/tls/teacher-key.pem", ...flags],
      cwd: repo, env: { ...process.env, UUUCLASS_TEST_USER_DATA: teacherData },
    });
    const teacher = await teacherApp.firstWindow();
    await teacher.waitForFunction(() => typeof classroom !== "undefined" && typeof state !== "undefined");
    agent = await startRelayAgent({ controlPort: relay.controlPort, route: "route-class", token: "relay-token", targetPort: teacherPort });
    assert.ok(await waitFor(() => agent.connected && !!relay.routes.get("route-class").control), 6000);

    const setup = await teacher.evaluate(async () => {
      await classroom.act("create", { title: "Live class" });
      await classroom.act("importRoster", { records: [{ id: "001", name: "Student One" }] });
      await classroom.act("setCheckDuration", { seconds: 5 });
      await classroom.act("publish", { title: "Exercise", minutes: 30,
        html: '<!doctype html><html><head><meta charset="utf-8"><title>E</title></head><body><h1>Edit</h1></body></html>', css: "" });
      const s = await classroom.act("state");
      return { classroomId: s.classes.at(-1).id, duration: s.classes.at(-1).checkDurationSeconds, bundle: await classroom.joinBundle() };
    });
    assert.equal(setup.duration, 5);
    result.steps.created = { classroomId: setup.classroomId, duration: setup.duration, durationInput: await teacher.locator("#checkDurationSeconds").inputValue() };
    const joinFile = path.join(teacherData, "join.json");
    fs.writeFileSync(joinFile, JSON.stringify(setup.bundle));

    studentApp = await electron.launch({
      executablePath: path.join(repo, "node_modules/electron/dist/electron.exe"),
      args: [".", `--user-data-dir=${studentData}`, `--join-file=${joinFile}`, ...flags],
      cwd: repo, env: { ...process.env, UUUCLASS_TEST_USER_DATA: studentData },
    });
    let studentClosed = false;
    studentApp.process().stderr?.on("data", (b) => { const t = String(b).trim(); if (t) console.log("STUDENT_STDERR", t.slice(0, 300)); });
    studentApp.process().on("exit", (code, signal) => console.log("STUDENT_EXIT", code, signal));
    const student = await studentApp.firstWindow();
    student.on("close", () => { studentClosed = true; console.log("STUDENT_WINDOW_CLOSED"); });
    student.on("crash", () => console.log("STUDENT_PAGE_CRASH"));
    await student.waitForFunction(() => typeof classroom !== "undefined");
    assert.ok(await waitFor(() => student.evaluate(async () => {
      const s = await classroom.joinStatus(); return s.phase === "connecting" || s.phase === "ready";
    })), "student connects");
    await student.getByRole("button", { name: "加入课堂", exact: true }).click();
    await student.waitForSelector("#studentJoinDialog[open]");
    await student.locator("#joinStudentId").fill("001");
    await student.locator("#joinStudentName").fill("Student One");
    await student.locator("#joinNow").click();
    assert.ok(await waitFor(() => student.evaluate(() => id === "001" && !!e && !dirty)), "student joined");
    result.steps.joined = true;

    await teacher.evaluate(() => classroom.act("attendance"));
    assert.ok(await waitFor(() => student.evaluate(() => document.getElementById("studentAttendanceDialog")?.open === true)), "attendance dialog");
    const attendanceUi = await student.evaluate(() => ({
      countdown: document.getElementById("attendanceCountdown")?.textContent || "",
      teacherCountdown: "",
    }));
    await student.locator("#confirmAttendance").click();
    const confirmed = await waitFor(() => teacher.evaluate(async () => {
      const s = await classroom.act("state");
      const round = s.classes.at(-1).attendance.at(-1);
      return round.confirmations && round.confirmations["001"] ? { until: round.until, started: round.started } : null;
    }));
    result.steps.attendance = { ui: attendanceUi, confirmed };
    await new Promise((r) => setTimeout(r, 6000));
    result.steps.attendanceAutoClosed = await teacher.evaluate(async () => {
      const round = (await classroom.act("state")).classes.at(-1).attendance.at(-1);
      return { closed: round.closed, until: round.until };
    });
    result.steps.attendanceCountdownAfter = await student.evaluate(() => document.getElementById("attendanceCountdown")?.textContent || "");

    await teacher.evaluate(() => classroom.act("check", { trigger: "manual" }));
    assert.ok(await waitFor(() => student.evaluate(() => document.getElementById("studentCheckDialog")?.open === true)), "check dialog");
    result.steps.checkUi = await student.evaluate(() => ({ countdown: document.getElementById("checkCountdown")?.textContent || "" }));
    await student.locator("#checkConfirm").click();
    result.steps.check = await waitFor(() => teacher.evaluate(async () => {
      const check = (await classroom.act("state")).classes.at(-1).checks.at(-1);
      return check.confirmed && check.confirmed["001"] ? { until: check.until, trigger: check.trigger, duration: check.until - check.started } : null;
    }));
    result.steps.teacherCountdown = await teacher.locator("#countdowns").textContent();

    await new Promise((r) => setTimeout(r, 5500));
    await teacher.evaluate(() => classroom.act("check", { trigger: "automatic", participants: ["001"] }));
    await waitFor(() => student.evaluate(() => document.getElementById("studentCheckDialog")?.open === true), 8000);
    result.steps.autoCheck = await teacher.evaluate(async () => {
      const check = (await classroom.act("state")).classes.at(-1).checks.at(-1);
      return { trigger: check.trigger, duration: check.until - check.started };
    });

    const png = await teacher.evaluate(() => {
      const c = document.createElement("canvas"); c.width = 96; c.height = 64;
      const x = c.getContext("2d"); x.fillStyle = "rgb(190,40,40)"; x.fillRect(0, 0, 96, 64);
      x.fillStyle = "#fff"; x.fillRect(10, 10, 30, 20);
      return c.toDataURL("image/png");
    });
    await teacher.evaluate(async (dataUrl) => { await classroom.sendImage({ name: "class-photo.png", dataUrl, type: "image/png", size: dataUrl.length }); }, png);
    const material = await waitFor(() => student.evaluate(async () => {
      const m = ((await classroom.act("state")).classes?.at(-1)?.materials || []).at(-1);
      return m ? { id: m.id, name: m.name } : null;
    }), 10000);
    result.steps.materialMeta = material;
    if (material) {
      result.steps.materialDownloadOpen = await student.evaluate(async (m) => {
        const full = ((await classroom.act("state")).classes.at(-1).materials).find((x) => x.id === m.id);
        console.log("MATERIAL_SHAPE", JSON.stringify(full));
        const got = await classroom.retrieveMaterial({ id: full.id, name: full.name, type: full.type || "image/png" });
        if (!got?.ok || !got.dataUrl) return { ok: false, result: got };
        openImageViewer(got.dataUrl, full.name);
        const img = document.getElementById("viewerImage");
        return { ok: true, open: document.getElementById("imageViewer").open, width: img.naturalWidth, height: img.naturalHeight, bytes: got.dataUrl.length };
      }, material);
    }

    await student.evaluate(async () => {
      h.setValue('<!doctype html><html><head><meta charset="utf-8"><title>E</title></head><body><h1>Answer</h1></body></html>');
      await save("submit");
    });
    result.steps.submitted = await waitFor(() => teacher.evaluate(() => Object.keys(e?.submissions || {}).length === 1), 10000);

    await teacher.evaluate(() => classroom.act("end"));
    result.steps.ended = await waitFor(() => student.evaluate(async () => {
      const s = await classroom.act("state");
      return s.classes?.at(-1)?.ended === true || /已结束/.test(document.getElementById("status")?.textContent || "");
    }), 10000);

    result.steps.studentClosed = studentClosed;
    console.log(JSON.stringify({ ok: true, ...result }, null, 2));
  } finally {
    try { agent?.close(); } catch {}
    await relay.close().catch(() => {});
    if (studentApp) await studentApp.close().catch(() => {});
    if (teacherApp) await teacherApp.close().catch(() => {});
  }
})().catch((e) => { console.error("E2E_FAILED", e && e.stack || e); process.exit(1); });
