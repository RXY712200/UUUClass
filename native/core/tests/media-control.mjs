// Native media control plane: teacher lifecycle, idle stop, authorization,
// break-before-make, teacher loss and student views. Real RTC publication and
// capture need the packaged media runtime and the owner's provider profile; this
// test drives the real coordinator with an injected server/source instead.
import { EventEmitter } from "node:events";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
const require = createRequire(import.meta.url);
const { createTeacherMedia, createUnavailableMedia } = require(path.join(repo, "native", "core", "media-teacher.cjs"));

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  assert.ok(ok, name + " " + detail);
}

class FakeServer extends EventEmitter {
  constructor() {
    super();
    this.started = 0;
    this.stopped = 0;
    this.renewed = 0;
    this.requests = [];
    this.scope = null;
    this.failStart = false;
  }
  async status() {
    return {
      readiness: { ready: true, missing: [] },
      active: this.scope ? { broadcast: this.scope.broadcast, generation: this.scope.broadcastGeneration } : null,
    };
  }
  async start(scope) {
    if (this.failStart) throw new Error("media host refused");
    this.started += 1;
    this.scope = scope;
    return { broadcastDeadlineMs: Date.now() + 60 * 60 * 1000 };
  }
  async stop(scope) {
    this.stopped += 1;
    this.scope = null;
  }
  async renew() {
    this.renewed += 1;
  }
  async request(request) {
    this.requests.push(request);
    return { ok: true };
  }
  emitEvent(event) {
    this.emit("event", event);
  }
}

class FakeSource {
  constructor() {
    this.starts = [];
    this.stops = 0;
    this.token = null;
  }
  sources() {
    return [
      { token: "screen:1", label: "显示器 1", kind: "screen" },
      { token: "window:7", label: "浏览器窗口", kind: "window" },
    ];
  }
  async start(token, ingress) {
    if (!token) throw new Error("Explicit current source required");
    if (this.token) throw new Error("One encoder only");
    this.token = token;
    this.starts.push({ token, ingress });
  }
  async stopCapture() {
    this.stops += 1;
  }
  async stop() {
    this.token = null;
  }
}

const service = {
  s: { classes: [{ id: "cls-media-1", ended: false }] },
  ended: false,
  act(op) {
    if (op === "end") this.s.classes[0].ended = true;
  },
  current() {
    return this.s.classes.at(-1);
  },
};
const logs = [];
const diagnostics = { log: (level, area, message, data) => logs.push({ level, area, message, data }) };
const events = [];
const send = (message) => events.push(message);

let clock = 0;
let idle = 0;
const server = new FakeServer();
const source = new FakeSource();
const boundAuthority = { media: null, setMedia(value) { this.media = value; } };
const control = await createTeacherMedia({
  service,
  diagnostics,
  authority: boundAuthority,
  transportHost: null,
  profile: { mode: "volcengine-vps", appIdPool: ["app-1"] },
  send,
  overrides: {
    source,
    server,
    mode: "formal",
    tickMs: 0,
    now: () => clock,
    idleSeconds: () => idle,
  },
});
const media = control.media;

try {
  // 1. A broadcast requires the explicit teacher classroom open.
  await assert.rejects(() => media.start("screen:1"), /Explicit teacher classroom open required/);
  await control.afterCommand("create", { ok: true, classes: [{ id: "cls-media-1" }] });
  check("create authorizes media open", media.openClass === "cls-media-1");

  // 2. Start reaches ingress-ready through the real coordinator.
  const started = await media.start("screen:1");
  check("start reaches ingress-ready", started.state === "ingress-ready", started.state);
  check("server start was called once", server.started === 1, String(server.started));
  check("encoder received the selected source", source.starts[0]?.token === "screen:1");
  check("media state was published to the window", events.some((item) => item.event === "media.state" && item.data.state === "ingress-ready"));

  // 3. Break-before-make: a second broadcast is refused while one is live.
  await assert.rejects(() => media.start("window:7"), /Broadcast already active/);
  check("break-before-make refuses a second encoder", source.starts.length === 1);

  // 4. 30 s idle warns, explicit continue resets, 40 s idle stops.
  idle = 31;
  clock += 31_000;
  await control.tick();
  check("idle warning is published", media.snapshot.state === "idle-warning", media.snapshot.state);
  check("idle warning carries the 10 s countdown", media.snapshot.seconds === 10, String(media.snapshot.seconds));
  media.continueBroadcast();
  check("continue restores ingress-ready", media.snapshot.state === "ingress-ready", media.snapshot.state);
  clock += 41_000;
  idle = 41;
  await control.tick();
  check("long idle stops the broadcast", media.snapshot.state === "stopped", media.snapshot.state);
  check("long idle reason is the system idle rule", media.snapshot.reason === "teacher-system-idle", media.snapshot.reason);
  check("cleanup reached the media server", server.stopped >= 1, String(server.stopped));

  // 5. Student view: no assignment before demand, assignment after it.
  const record = {
    classroomId: "cls-media-1",
    participantId: "p-1",
    identityId: "001",
    sessionId: "s-1",
    generation: 1,
  };
  const idleView = media.view(record);
  check("view stops a student without a broadcast", idleView.mustStop === true);

  await media.start("screen:1");
  const demand = await media.command(record, "mediaDemand", {
    broadcast: media.broadcast,
    broadcastGeneration: media.generation,
  });
  check("student demand is answered", demand && typeof demand === "object");
  const assignedView = media.view(record);
  check("student receives a view for the current session", assignedView.mustStop === false, JSON.stringify(assignedView.mustStop));
  check("demand reached the media server", server.requests.some((item) => item.op === "demand"));

  // 6. A stale broadcast intent is refused.
  await assert.rejects(
    () => media.command(record, "mediaDemand", { broadcast: "retired", broadcastGeneration: 99 }),
    /Retired broadcast intent/,
  );

  // 7. Allowance hard stop ends the broadcast.
  server.emitEvent({
    event: "broadcastAllowanceStopped",
    classroom: media.classId,
    broadcast: media.broadcast,
    broadcastGeneration: media.generation,
  });
  await new Promise((resolve) => setTimeout(resolve, 30));
  check("allowance stop ends the broadcast", media.snapshot.state === "stopped", media.snapshot.state);
  check("allowance stop has its own reason", media.snapshot.reason === "insufficient-allowance", media.snapshot.reason);

  // 8. Teacher loss ends the classroom and stops media.
  await control.afterCommand("create", { ok: true, classes: [{ id: "cls-media-1" }] });
  await media.start("screen:1");
  clock += 10_000;
  await media.tick();
  check("teacher loss ends the classroom", service.s.classes[0].ended === true);
  check("teacher loss stops the broadcast", media.snapshot.state === "stopped", media.snapshot.state);
  check("teacher loss reason is recorded", media.snapshot.reason === "teacher-lease-expired", media.snapshot.reason);

  // 9. The unavailable control plane still answers honestly and refuses start.
  const unavailable = createUnavailableMedia("媒体运行时缺失");
  check("unavailable state is explicit", unavailable.state().reason.includes("媒体运行时缺失"));
  await assert.rejects(() => unavailable.ops["media-start"]({}), /媒体控制面不可用/);
  check("unavailable media keeps the classroom result", (await unavailable.afterCommand("state", { ok: true })).media.state === "stopped");
} finally {
  await control.shutdown().catch(() => {});
  const record = {
    at: new Date().toISOString(),
    suite: "native/core/tests/media-control.mjs",
    checks,
    passed: checks.every((item) => item.ok),
  };
  fs.mkdirSync(path.join(repo, "native", "evidence"), { recursive: true });
  fs.writeFileSync(path.join(repo, "native", "evidence", "media-control.json"), JSON.stringify(record, null, 2));
  console.log(JSON.stringify({ passed: record.passed, checks: checks.length, failed: checks.filter((c) => !c.ok).map((c) => c.name) }, null, 2));
}
