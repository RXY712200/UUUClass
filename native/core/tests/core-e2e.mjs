// End-to-end proof of the native client architecture: one authoritative teacher
// core, one remote student core that owns no Classroom, connected over the real
// TLS relay path with the real join bundle.
//
// Run: node native/core/tests/core-e2e.mjs
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
const node = process.execPath;
const coreEntry = path.join(repo, "native", "core", "main.cjs");

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function startCore(args) {
  const child = spawn(node, [coreEntry, ...args], { cwd: repo, stdio: ["pipe", "pipe", "pipe"] });
  let buffer = "";
  let nextId = 1;
  const waiting = new Map();
  const events = [];
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      if (!line.trim()) continue;
      const message = JSON.parse(line);
      if (message.id && waiting.has(message.id)) {
        const { resolve, reject, operation } = waiting.get(message.id);
        waiting.delete(message.id);
        if (message.ok) resolve(message.result);
        else reject(new Error(`${operation}: ${message.error?.message || "core error"}`));
      } else if (message.event) {
        events.push(message);
      }
    }
  });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("core start timeout")), 20000);
    const check = setInterval(() => {
      if (events.some((item) => item.event === "core.ready")) {
        clearInterval(check);
        clearTimeout(timer);
        resolve();
      }
    }, 20);
  });
  return {
    child,
    events,
    ready,
    call(op, args = {}) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(new Error(`timeout: ${op}`));
        }, 30000);
        waiting.set(id, { operation: op + (args?.op ? "/" + args.op : ""),
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
        child.stdin.write(JSON.stringify({ id, op, args }) + "\n");
      });
    },
    async close() {
      try {
        await this.call("shutdown", { promptStatistics: false });
      } catch {
        /* ignore */
      }
      child.kill();
    },
  };
}

async function until(fn, timeout = 20000, label = "condition") {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`timed out waiting for ${label}`);
}

const { startRelay, startRelayAgent } = await import(
  new URL("../../../integration/relay-fixture.mjs", import.meta.url).href
);

const teacherData = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-native-teacher-"));
const studentData = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-native-student-"));
const teacherPort = await freePort();
const relay = await startRelay({
  routes: { "route-native": { token: "relay-token-native", expiresAt: Date.now() + 600000 } },
});
const relayEndpoint = `https://127.0.0.1:${relay.publicPort}`;
let teacher;
let teacherHeartbeat;
let student;
let agent;
const results = [];
function record(name, detail) {
  results.push({ name, ...detail });
  console.log(`PASS ${name}`);
}

try {
  teacher = startCore([
    "--role=teacher",
    `--data=${teacherData}`,
    "--version=0.1.0",
    `--transport-port=${teacherPort}`,
    `--public-endpoint=${relayEndpoint}`,
    `--tls-cert=${path.join(repo, "integration", "fixtures", "tls", "teacher-cert.pem")}`,
    `--tls-key=${path.join(repo, "integration", "fixtures", "tls", "teacher-key.pem")}`,
  ]);
  await teacher.ready;
  // Emulate the normal WPF heartbeat while collection waits five seconds.
  teacherHeartbeat = setInterval(() => { void teacher.call("media-idle", { seconds: 0 }).catch(() => {}); }, 2000);
  const hello = await teacher.call("hello");
  assert.equal(hello.role, "teacher");
  record("teacher core owns the teacher role", { role: hello.role, version: hello.version });

  await teacher.call("command", { op: "create", args: { title: "原生迁移课堂" } });
  await teacher.call("command", {
    op: "importRoster",
    args: { records: [{ id: "001", name: "示例甲" }] },
  });
  await teacher.call("command", {
    op: "publish",
    args: {
      title: "第一题：页面标题",
      minutes: 30,
      html: '<!doctype html><html><head><meta charset="utf-8"><title>练习</title></head><body><h1>请把标题改成你的名字</h1></body></html>',
      css: "",
    },
  });
  const transport = await teacher.call("transport");
  assert.equal(transport.enabled, true);
  assert.equal(transport.tls, true);
  record("teacher transport with TLS is live", transport);

  const bundle = await teacher.call("join-bundle");
  assert.ok(bundle.joinCapability, "join capability must be issued per export");
  const joinFile = path.join(teacherData, "join.json");
  fs.writeFileSync(joinFile, JSON.stringify(bundle));
  record("teacher issues a scoped join bundle", {
    endpoint: bundle.endpoint,
    classroomId: bundle.classroomId,
    hasCapability: true,
  });

  agent = await startRelayAgent({
    controlPort: relay.controlPort,
    route: "route-native",
    token: "relay-token-native",
    targetPort: teacherPort,
  });
  await until(
    () => agent.connected && !!relay.routes.get("route-native").control,
    8000,
    "relay agent",
  );

  student = startCore([
    "--role=student",
    `--data=${studentData}`,
    "--version=0.1.0",
    `--join-file=${joinFile}`,
  ]);
  await student.ready;
  const studentHello = await student.call("hello");
  assert.equal(studentHello.role, "student");
  assert.equal(studentHello.remote, true);
  assert.equal(fs.existsSync(path.join(studentData, "classroom.json")), false);
  record("student core has no local Classroom", {
    role: studentHello.role,
    localClassroomFile: false,
  });

  await until(
    async () => ["connecting", "ready"].includes((await student.call("join-status")).phase),
    15000,
    "student transport connected",
  );
  const status = await student.call("join-status");
  record("student connects to the teacher authority", {
    phase: status.phase,
    endpoint: status.endpoint,
  });

  const join = await student.call("command", { op: "join", args: { id: "001", name: "示例甲" } });
  assert.equal(join.ok !== false, true);
  await until(
    async () => (await student.call("join-status")).phase === "ready",
    15000,
    "student admission ready",
  );
  record("student admission becomes ready through the real join capability", {
    phase: (await student.call("join-status")).phase,
  });
  const studentState = await student.call("command", { op: "state", args: {} });
  assert.equal(studentState.classes.at(-1).title, "原生迁移课堂");
  assert.equal(studentState.classes.at(-1).exercises.at(-1).title, "第一题：页面标题");
  record("student renders authoritative classroom state", {
    classroom: studentState.classes.at(-1).title,
    exercise: studentState.classes.at(-1).exercises.at(-1).title,
  });

  let teacherOnlyRejected = false;
  let teacherOnlyMessage = "no error";
  try {
    const forged = await student.call("command", { op: "create", args: { title: "伪造课堂" } });
    teacherOnlyMessage = `returned ${JSON.stringify(forged).slice(0, 120)}`;
  } catch (error) {
    teacherOnlyMessage = error.message;
    teacherOnlyRejected = !/no error/i.test(error.message);
  }
  assert.equal(
    teacherOnlyRejected,
    true,
    `student create must fail, got: ${teacherOnlyMessage}`,
  );
  assert.match(teacherOnlyMessage, /Teacher only|Unauthorized|不允许|操作失败|失败|Only|not permitted/i);
  record("student cannot create an authoritative classroom", {
    rejected: true,
    message: teacherOnlyMessage,
  });

  await teacher.call("command", { op: "attendance", args: {} });
  const studentAttendance = await student.call("command", { op: "state", args: {} });
  const openAttendance = studentAttendance.classes.at(-1).attendance.at(-1);
  assert.ok(openAttendance.until - openAttendance.started >= 9000);
  await student.call("command", { op: "confirm", args: {} });
  const teacherAfterAttendance = await teacher.call("state");
  const confirmed = teacherAfterAttendance.classes.at(-1).attendance.at(-1).confirmations["001"];
  assert.ok(confirmed);
  await teacher.call("command", { op: "closeAttendance", args: { check: openAttendance.id } });
  record("attendance round with authoritative deadline and confirmation", {
    durationMs: openAttendance.until - openAttendance.started,
    confirmed: !!confirmed,
  });

  await teacher.call("command", { op: "setCheckDuration", args: { seconds: 15 } });
  const checkStart = await teacher.call("command", { op: "check", args: { trigger: "manual" } });
  assert.notEqual(checkStart?.ok, false, `teacher check failed: ${JSON.stringify(checkStart).slice(0, 200)}`);
  const studentCheckState = await student.call("command", { op: "state", args: {} });
  const openCheck = studentCheckState.check;
  assert.ok(openCheck, "student view must expose the pending classroom check");
  assert.equal(openCheck.trigger, "manual");
  const teacherCheckState = await teacher.call("state");
  const authoritativeCheck = teacherCheckState.classes.at(-1).checks.at(-1);
  assert.equal(authoritativeCheck.until - authoritativeCheck.started, 15000);
  assert.equal(openCheck.until, authoritativeCheck.until);
  await student.call("command", { op: "checkRespond", args: { decision: "confirm" } });
  const teacherAfterCheck = await teacher.call("state");
  const checkRecord = teacherAfterCheck.classes.at(-1).checks.at(-1);
  assert.ok(checkRecord.confirmed["001"]);
  record("teacher-configured check duration drives the student countdown", {
    seconds: (authoritativeCheck.until - authoritativeCheck.started) / 1000,
    sameDeadline: openCheck.until === authoritativeCheck.until,
    confirmed: true,
  });

  const exercise = (await teacher.call("state")).classes.at(-1).exercises.at(-1);
  const answerHtml =
    '<!doctype html><html><head><meta charset="utf-8"><title>示例甲</title></head><body><h1>示例甲</h1></body></html>';
  await student.call("command", {
    op: "draft",
    args: { exercise: exercise.id, html: answerHtml, css: "", version: 1 },
  });
  await student.call("command", {
    op: "submit",
    args: { exercise: exercise.id, html: answerHtml, css: "", version: 2 },
  });
  const teacherSubmitted = await teacher.call("state");
  const submission = teacherSubmitted.classes.at(-1).exercises.at(-1).submissions["001"];
  assert.ok(submission, "teacher must see the immutable submission");
  assert.equal(submission.version, 2);
  assert.match(submission.html, /示例甲/);
  record("draft then immutable submit reaches the teacher authority", {
    version: submission.version,
    at: submission.at,
  });

  const thumb = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  ).toString("base64");
  const rejectedThumb = await student.call("submit-thumbnail", {
    exercise: exercise.id,
    version: submission.version,
    image: "data:image/png;base64," + thumb,
    width: 1,
    height: 1,
  });
  assert.equal(rejectedThumb.ok, false);
  record("thumbnail upload rejects invalid dimensions", rejectedThumb);

  await teacher.call("send-image", { name: "sample.png", dataUrl: "data:image/png;base64," + thumb });
  const withMaterial = await student.call("command", { op: "state" });
  const material = withMaterial.classes.at(-1).materials.at(-1);
  assert.match(material.sha256, /^[0-9a-f]{64}$/);
  const firstDownload = await student.call("retrieve-material", material);
  fs.writeFileSync(firstDownload.path, "intentionally corrupt test bytes");
  const repairedDownload = await student.call("retrieve-material", material);
  assert.deepEqual(fs.readFileSync(repairedDownload.path), Buffer.from(thumb, "base64"));
  const cachedDownload = await student.call("retrieve-material", material);
  assert.equal(cachedDownload.cached, true);
  record("student repairs a corrupt image cache against authenticated metadata", { cacheVerified: true });

  await teacher.call("command", { op: "stop", args: { exercise: exercise.id } });
  await until(async () => (await teacher.call("state")).classes.at(-1).exercises.at(-1).closed, 8000, "first exercise closes");
  await teacher.call("command", { op: "publish", args: { title: "收卷测试", minutes: 10, html: "", css: "" } });
  const next = (await student.call("command", { op: "state" })).classes.at(-1).exercises.at(-1);
  await teacher.call("command", { op: "stop", args: { exercise: next.id } });
  const collection = (await student.call("command", { op: "state" })).classes.at(-1).exercises.at(-1);
  assert.equal(typeof collection.collecting, "number");
  const snapshot = { exercise: next.id, html: "<html><body>未完成", css: "p {", cssMode: "external", cssFilename: "", version: 1 };
  await student.call("command", { op: "submit", args: { ...snapshot, collect: true } });
  const collected = (await teacher.call("state")).classes.at(-1).exercises.at(-1).submissions["001"];
  assert.equal(collected.html, snapshot.html);
  assert.equal(collected.css, snapshot.css);
  assert.equal(collected.automatic, true);
  record("forced collection preserves unfinished HTML and CSS over TLS", { automatic: true });

  await teacher.call("command", { op: "end", args: {} });
  const endedState = await student.call("command", { op: "state", args: {} });
  assert.ok(endedState.classes.at(-1).ended);
  record("teacher end reaches the student as authority", { ended: true });

  const diagnosticsFolder = await teacher.call("diagnostics-folder");
  assert.ok(fs.existsSync(diagnosticsFolder));
  record("diagnostic log directory exists", { exists: true });

  fs.mkdirSync(path.join(repo, "native", "evidence"), { recursive: true });
  fs.writeFileSync(
    path.join(repo, "native", "evidence", "core-e2e.json"),
    JSON.stringify(
      {
        schema: "uuuclass.native-core-e2e/1",
        node: process.version,
        transport: "TLS relay fixture over 127.0.0.1",
        checks: results,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`\n${results.length} checks passed`);
} finally {
  clearInterval(teacherHeartbeat);
  if (student) await student.close();
  if (teacher) await teacher.close();
  if (agent) agent.close?.();
  relay.close?.();
}
