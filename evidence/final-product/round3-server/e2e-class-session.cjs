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
  const teacherData = fs.mkdtempSync(path.join(base, "uuu-live-t-"));
  const pasteData = fs.mkdtempSync(path.join(base, "uuu-live-p-"));
  const fileData = fs.mkdtempSync(path.join(base, "uuu-live-f-"));
  const teacherPort = await freePort();
  const relay = await startRelay({ routes: { "r": { token: "relay-token", expiresAt: Date.now() + 900000 } } });
  const endpoint = `https://127.0.0.1:${relay.publicPort}`;
  const flags = ["--no-sandbox", "--disable-gpu"];
  const out = { steps: {} };
  let teacherApp, pasteApp, fileApp, agent;
  try {
    teacherApp = await electron.launch({ executablePath: path.join(repo, "node_modules/electron/dist/electron.exe"),
      args: [".", `--user-data-dir=${teacherData}`, `--transport-port=${teacherPort}`, `--public-endpoint=${endpoint}`, "--route=r",
        "--tls-cert=integration/fixtures/tls/teacher-cert.pem", "--tls-key=integration/fixtures/tls/teacher-key.pem", ...flags],
      cwd: repo, env: { ...process.env, UUUCLASS_TEST_USER_DATA: teacherData } });
    const teacher = await teacherApp.firstWindow();
    await teacher.waitForFunction(() => typeof classroom !== "undefined" && typeof state !== "undefined");
    agent = await startRelayAgent({ controlPort: relay.controlPort, route: "r", token: "relay-token", targetPort: teacherPort });
    assert.ok(await waitFor(() => agent.connected && !!relay.routes.get("r").control), 6000);
    global.__out = out.steps;
    out.steps.setup = await teacher.evaluate(async () => {
      await classroom.act("create", { title: "Live class" });
      await classroom.act("importRoster", { records: [{ id: "001", name: "Paste Student" }, { id: "002", name: "File Student" }] });
      await classroom.act("setCheckDuration", { seconds: 5 });
      await classroom.act("publish", { title: "Exercise", minutes: 30,
        html: '<!doctype html><html><head><meta charset="utf-8"><title>E</title></head><body><h1>Edit</h1></body></html>', css: "" });
      const s = await classroom.act("state");
      return { classroomId: s.classes.at(-1).id, duration: s.classes.at(-1).checkDurationSeconds, joinText: JSON.stringify(await classroom.joinBundle()) };
    });
    // Teacher copy action through the real clipboard IPC.
    await teacher.getByRole("button", { name: "复制课堂加入文本", exact: true }).click();
    await teacher.waitForTimeout(500);
    out.steps.copyUiMessage = await teacher.locator("#error").textContent();
    out.steps.copyIpc = await teacher.evaluate(async () => await classroom.copyJoinText());
    await teacher.waitForTimeout(300);
    out.steps.clipboardJoinText = await teacherApp.evaluate(({ clipboard }) => {
      const text = clipboard.readText();
      let parsed = null;
      try { parsed = JSON.parse(text); } catch {}
      return { length: text.length, hasCapability: /joinCapability/.test(text), parsed: !!parsed, oneLine: !/[\r\n]/.test(text), matches: text === JSON.stringify(parsed) };
    });

    pasteApp = await electron.launch({ executablePath: path.join(repo, "node_modules/electron/dist/electron.exe"),
      args: [".", "--role=student", `--user-data-dir=${pasteData}`, ...flags], cwd: repo, env: { ...process.env, UUUCLASS_TEST_USER_DATA: pasteData } });
    const student = await pasteApp.firstWindow();
    await student.waitForFunction(() => typeof classroom !== "undefined");
    await student.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent === "加入课堂"), null, { timeout: 15000 });
    await student.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent === "加入课堂"); if (b) b.click(); });
    await student.waitForSelector("#studentJoinDialog[open]");
    assert.equal(await student.locator("#otherJoinMethods").evaluate((el) => el.open), false, "other methods collapsed");
    await student.locator("#joinText").fill(out.steps.setup.joinText);
    out.steps.joinTextLength = (await student.locator("#joinText").inputValue()).length;
    await student.locator("#applyJoinText").click();
    await waitFor(() => student.evaluate(async () => {
      const s = await classroom.joinStatus(); return s.phase === "connecting" || s.phase === "ready";
    }), 15000);
    out.steps.pasteJoinStatus = await student.locator("#joinStatus").textContent();
    out.steps.afterApplyText = await student.locator("#joinText").inputValue();
    await student.locator("#joinStudentId").fill("001");
    await student.locator("#joinStudentName").fill("Paste Student");
    await student.locator("#joinNow").click();
    const pasteJoined = await waitFor(() => student.evaluate(() => id === "001" && !!e && !dirty), 30000);
    out.steps.pasteJoin = pasteJoined;
    if (!pasteJoined) out.steps.pasteJoinDebug = await student.evaluate(() => ({
      id, phase: null,
      status: document.getElementById("status")?.textContent,
      joinStatus: document.getElementById("joinStatus")?.textContent,
      dialog: document.getElementById("studentJoinDialog")?.open,
      error: document.getElementById("error")?.textContent,
    }));
    assert.ok(pasteJoined, "paste-joined student: " + JSON.stringify(out.steps.pasteJoinDebug || {}));

    // Existing JSON file import must still work through the collapsed section.
    const joinFile = path.join(teacherData, "join.json");
    fs.writeFileSync(joinFile, JSON.stringify(JSON.parse(out.steps.setup.joinText)));
    fileApp = await electron.launch({ executablePath: path.join(repo, "node_modules/electron/dist/electron.exe"),
      args: [".", `--user-data-dir=${fileData}`, `--join-file=${joinFile}`, ...flags], cwd: repo, env: { ...process.env, UUUCLASS_TEST_USER_DATA: fileData } });
    const student2 = await fileApp.firstWindow();
    await student2.waitForFunction(() => typeof classroom !== "undefined");
    await student2.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent === "加入课堂"); if (b) b.click(); });
    await student2.waitForSelector("#studentJoinDialog[open]");
    await student2.locator("#joinStudentId").fill("002");
    await student2.locator("#joinStudentName").fill("File Student");
    await student2.locator("#joinNow").click();
    assert.ok(await waitFor(() => student2.evaluate(() => id === "002" && !!e && !dirty)), "file-joined student");
    out.steps.fileJoin = true;

    await teacher.evaluate(() => classroom.act("attendance"));
    assert.ok(await waitFor(() => student.evaluate(() => document.getElementById("studentAttendanceDialog")?.open === true)), "attendance dialog");
    out.steps.attendanceCountdown = await student.locator("#attendanceCountdown").textContent();
    await student.locator("#confirmAttendance").click();
    assert.ok(await waitFor(() => teacher.evaluate(async () => {
      const s = await classroom.act("state"); const r = s.classes.at(-1).attendance.at(-1);
      return !!(r.confirmations && r.confirmations["001"]);
    })), "attendance confirm");
    out.steps.attendance = true;

    await teacher.evaluate(() => classroom.act("check", { trigger: "manual" }));
    assert.ok(await waitFor(() => student.evaluate(() => document.getElementById("studentCheckDialog")?.open === true)), "check dialog");
    out.steps.checkCountdown = await student.locator("#checkCountdown").textContent();
    await student.locator("#checkConfirm").click();
    assert.ok(await waitFor(() => teacher.evaluate(async () => {
      const c = (await classroom.act("state")).classes.at(-1).checks.at(-1);
      return !!(c.confirmed && c.confirmed["001"]);
    })), "check confirm");
    out.steps.check = true;

    const png = await teacher.evaluate(() => {
      const c = document.createElement("canvas"); c.width = 96; c.height = 64;
      const x = c.getContext("2d"); x.fillStyle = "rgb(190,40,40)"; x.fillRect(0, 0, 96, 64); x.fillStyle = "#fff"; x.fillRect(10, 10, 30, 20);
      return c.toDataURL("image/png");
    });
    await teacher.evaluate(async (d) => { await classroom.sendImage({ name: "class-photo.png", dataUrl: d, type: "image/png", size: d.length }); }, png);
    const material = await waitFor(() => student.evaluate(async () => {
      const m = ((await classroom.act("state")).classes?.at(-1)?.materials || []).at(-1);
      return m ? { id: m.id, type: m.type, name: m.name } : null;
    }), 15000);
    out.steps.materialMeta = material;
    if (!material) throw new Error("material metadata did not arrive");
    out.steps.image = await student.evaluate(async () => {
      const deadline = Date.now() + 20000;
      let full = null;
      while (Date.now() < deadline && !full) {
        const s = await classroom.act("state");
        full = s.classes?.at(-1)?.materials?.at(-1) || null;
        if (!full) await new Promise((r) => setTimeout(r, 200));
      }
      if (!full) return { ok: false, error: "no material in student state" };
      const got = await classroom.retrieveMaterial(full);
      openImageViewer(got.dataUrl, full.name);
      const img = document.getElementById("viewerImage");
      const opened = Date.now() + 5000;
      while (Date.now() < opened && (!img.complete || !img.naturalWidth)) await new Promise((r) => setTimeout(r, 100));
      return { ok: got.ok, path: got.path, open: document.getElementById("imageViewer").open, width: img.naturalWidth, height: img.naturalHeight, type: full.type };
    });
    out.steps.materialsDir = fs.existsSync(path.join(pasteData, "materials")) ? fs.readdirSync(path.join(pasteData, "materials")) : [];

    await student.evaluate(async () => {
      h.setValue('<!doctype html><html><head><meta charset="utf-8"><title>E</title></head><body><h1>Answer</h1></body></html>');
      await save("submit");
    });
    assert.ok(await waitFor(() => teacher.evaluate(() => Object.keys(e?.submissions || {}).length >= 1)), "teacher received submission");
    out.steps.submission = true;
    out.steps.thumbnail = await waitFor(() => teacher.evaluate(() => {
      const card = document.querySelector("#gallery article");
      return card?.dataset.thumbnailSource === "uploaded";
    }), 15000);

    await teacher.evaluate(() => classroom.act("end"));
    out.steps.ended = await waitFor(() => student.evaluate(async () => ((await classroom.act("state")).classes?.at(-1)?.ended === true)), 10000);
    console.log(JSON.stringify({ ok: true, ...out }, null, 2));
  } finally {
    try { agent?.close(); } catch {}
    await relay.close().catch(() => {});
    for (const app of [fileApp, pasteApp, teacherApp]) if (app) await app.close().catch(() => {});
  }
})().catch((e) => { console.error("E2E_FAILED", e && e.stack || e); console.error("STEPS", JSON.stringify(global.__out || {})); process.exit(1); });
