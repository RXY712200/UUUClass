import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createRequire} from "node:module";
import {io} from "socket.io-client";
import {createClassroomAuthority} from "../../authority.mjs";
import {startTeacherTransport} from "../../teacher-host.mjs";
import {createJoinBundle} from "../../join-bundle.mjs";
import {createStudentTransportProxy} from "../../student-client.mjs";
import {TeacherServerLink} from "../server-link.mjs";
import {ClassroomMedia} from "../coordinator.mjs";
import {GrantedReceiver} from "../live-receiver.mjs";
import {installMediaMain, installRemoteStudentMedia} from "../app-main.mjs";

const require = createRequire(import.meta.url);
const {Classroom} = require("../../../domain.cjs");
const {Gateway} = require("../../../gateway.cjs");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class SyntheticBridge {
  constructor() { this.handlers = new Map(); this.started = false; this.stopped = false; }
  on(name, fn) { this.handlers.set(name, fn); return this; }
  emit(name, value = {}) { return this.handlers.get(name)?.(value); }
  async start() {
    this.started = true;
    this.emit("nativeState", {code: 101});
    this.emit("nativeStream", {active: true});
    this.emit("presented", {});
  }
  async stop() { this.stopped = true; }
}

function mediaHost(endpoint, capability, state) {
  const socket = io(endpoint + "/uuu-media-host-v1", {
    transports: ["websocket"],
    auth: {capability},
    rejectUnauthorized: false,
    reconnection: false,
  });
  const ready = new Promise((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
  });
  socket.on("media:control", async (frame, ack) => {
    try {
      const body = frame.body || {};
      const now = Date.now();
      if (frame.op === "start") {
        state.active = {classroom: body.classroom, broadcast: body.broadcast, generation: body.broadcastGeneration, until: now + body.leaseMs};
        return ack({v: "uuuclass.media-host/2", ok: true, leaseExpiresAt: now + 6000, broadcastDeadlineMs: now + 3600000, ingress: {url: "wss://media.example.test/ingest"}});
      }
      if (frame.op === "renew") {
        if (state.active) state.active.until = now + body.leaseMs;
        return ack({v: "uuuclass.media-host/2", ok: true});
      }
      if (frame.op === "command") {
        if (body.op === "demand") {
          const worker = "app-01";
          state.assignment = {viewer: body.viewer, worker, appId: "app-01", generation: body.generation || 1};
          socket.emit("media:event", {
            v: "uuuclass.media-host/2",
            classroom: body.classroom,
            broadcast: body.broadcast,
            broadcastGeneration: body.broadcastGeneration,
            data: {event: "mediaAssignment", viewer: body.viewer, worker, workerGeneration: 1, generation: body.generation || 1},
          });
        }
        return ack({v: "uuuclass.media-host/2", ok: true});
      }
      if (frame.op === "grantIssue") {
        const grant = {
          id: "grant-" + (++state.grantSerial),
          binding: body.binding,
          role: body.role,
          fixture: false,
          expiresAtMs: now + 3600000,
          stopAtMs: now + 3598000,
          rtc: {appId: body.appId, roomId: "room-1", userId: "receiver-" + state.grantSerial, streamId: "stream-1", publisherUserId: "publisher-1", token: "t".repeat(64), maxSeconds: 3598},
        };
        state.grants.set(grant.id, grant);
        return ack({v: "uuuclass.media-host/2", ok: true, result: grant});
      }
      if (frame.op === "grantClaim") {
        const grant = state.grants.get(body.delivery?.id);
        if (!grant) return ack({v: "uuuclass.media-host/2", ok: false, reason: "unknown grant"});
        return ack({v: "uuuclass.media-host/2", ok: true, result: grant});
      }
      if (frame.op === "grantRenew") {
        const old = state.grants.get(body.id);
        const grant = {
          id: "grant-" + (++state.grantSerial),
          binding: old?.binding || body.binding,
          role: "viewer",
          fixture: false,
          expiresAtMs: now + 3600000,
          stopAtMs: now + 3598000,
          rtc: {appId: body.appId, roomId: "room-1", userId: "receiver-" + state.grantSerial, streamId: "stream-1", publisherUserId: "publisher-1", token: "t".repeat(64), maxSeconds: 3598},
        };
        state.grants.set(grant.id, grant);
        return ack({v: "uuuclass.media-host/2", ok: true, result: grant});
      }
      if (frame.op === "grantRetire") return ack({v: "uuuclass.media-host/2", ok: true, result: {confirmed: true}});
      if (frame.op === "status") return ack({v: "uuuclass.media-host/2", ok: true, result: {active: state.active, scopeState: state.active ? "active" : "idle", readiness: {ready: true, configured: 15, provisioned: 15, approved: 15, grantCapMs: 3600000, scopeState: state.active ? "active" : "idle", missing: []}}});
      if (["stop", "finishStop"].includes(frame.op)) {
        if (frame.op === "finishStop") state.active = null;
        return ack({v: "uuuclass.media-host/2", ok: true});
      }
      return ack({v: "uuuclass.media-host/2", ok: false, reason: "unsupported fixture op"});
    } catch (error) {
      return ack({ok: false, reason: error.message});
    }
  });
  return {socket, ready, close() { socket.close(); }};
}

async function waitFor(predicate, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await delay(20);
  }
  return false;
}

test("selected-profile formal flow is authenticated and serialized end to end", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-formal-wire-"));
  const classroom = new Classroom(path.join(dir, "state.json"));
  const gateway = new Gateway(classroom);
  classroom.act("create", {title: "Formal"});
  classroom.act("importRoster", {records: [{id: "001", name: "Synthetic"}]});
  const authority = createClassroomAuthority({classroom, gateway, options: {reconnectGraceMs: 0, requireJoinCapability: true}});
  const certificatePem = fs.readFileSync("integration/fixtures/tls/teacher-cert.pem", "utf8");
  const tls = {cert: certificatePem, key: fs.readFileSync("integration/fixtures/tls/teacher-key.pem", "utf8")};
  const transportHost = await startTeacherTransport({authority, tls});
  const capability = "host-" + "c".repeat(48);
  const server = new TeacherServerLink({transport: transportHost.transport, hostCapability: capability, ingressConfig: {}});
  let sourceStops = 0;
  const media = new ClassroomMedia({
    classroom,
    server,
    source: {async start() {}, async stop() { sourceStops += 1; }},
    mode: "formal",
    grantMs: 2700000,
    appIdPool: ["app-01"],
  });
  authority.setMedia(media);
  media.authorizeOpen();
  const state = {active: null, assignment: null, grants: new Map(), grantSerial: 0};
  const remote = mediaHost(transportHost.endpoint, capability, state);
  t.after(async () => {
    remote.close();
    await transportHost.close().catch(() => {});
    authority.close();
    fs.rmSync(dir, {recursive: true, force: true});
  });
  await remote.ready;
  await media.start("source-token");
  assert.equal(media.snapshot.mode, "formal");
  assert.equal(media.snapshot.state, "ingress-ready");
  assert.equal(media.hostVerified, true);

  const joinCapability = classroom.issueJoinCapability({
    classroomId: classroom.current().id,
    route: "",
    expiresAt: Date.now() + 600000,
  });
  const bundle = createJoinBundle({
    endpoint: `https://127.0.0.1:${transportHost.port}`,
    classroomId: classroom.current().id,
    certificatePem,
    expiresAt: Date.now() + 600000,
    joinCapability,
  });
  const proxy = createStudentTransportProxy({dataDir: path.join(dir, "student"), appVersion: "0.1.0", connectTimeoutMs: 3000});
  t.after(() => proxy.close());
  proxy.configure(JSON.stringify(bundle));
  const joined = await proxy.command("student", 1, "join", {id: "001", name: "Synthetic"});
  assert.ok(joined.identity);

  await proxy.command("student", 1, "mediaDemand", {
    broadcast: media.snapshot.broadcast,
    broadcastGeneration: media.snapshot.broadcastGeneration,
  });
  assert.ok(await waitFor(() => media.view(authority.sessionFor(classroom.current().id, "001")).assignment));
  const view = await proxy.command("student", 1, "mediaStatus");
  assert.equal(view.media.mode, "formal");
  assert.ok(view.media.privateBinding);
  const binding = view.media.privateBinding;
  const grant = await proxy.claimMediaGrant(binding);
  assert.match(grant.rtc.token, /^t+$/);
  assert.equal(grant.rtc.maxSeconds, 3598);
  assert.equal(view.media.privateBinding.subscriptionGeneration, binding.subscriptionGeneration);
  assert.equal(JSON.stringify(view).includes(grant.rtc.token), false, "grant token never enters the classroom view");

  let bridge;
  const receiver = new GrantedReceiver({
    approved: true,
    fixture: false,
    sdkDirectory: "C:\\sdk-fixture",
    now: Date.now,
    bridgeFactory: () => (bridge = new SyntheticBridge()),
    port: {
      ready: () => true,
      acquire: () => proxy.claimMediaGrant(binding),
      renew: (id, expected, proof) => proxy.renewMediaGrant(id, expected, proof),
      retire: (id, expected, proof) => proxy.retireMediaGrant(id, expected, proof),
    },
  });
  t.after(() => receiver.stop().catch(() => {}));
  await receiver.start(binding);
  assert.equal(receiver.status, "playing");
  assert.equal(bridge.started, true);
  const renewed = await receiver.renew();
  assert.ok(renewed.id);
  assert.equal(receiver.status, "playing");
  await receiver.stop();
  assert.equal(receiver.status, "stopped");
  await media.stop("test-stop");
  assert.equal(sourceStops > 0, true);
});


test("app-main composes the selected formal profile and remote media fails closed without SDK", async () => {
  const handlers = new Map();
  const namespace = { use() {}, on() {} };
  const profile = {
    mode: "volcengine-vps",
    endpoint: "https://media.example.test",
    route: "formal-route",
    appIdPool: Array.from({length: 15}, (_, index) => "app-" + (index + 1)),
    hostCapability: "h".repeat(48),
    liveIngress: {
      host: "127.0.0.1", port: 9000,
      ca: "integration/fixtures/tls/teacher-cert.pem",
      cert: "integration/fixtures/tls/teacher-cert.pem",
      key: "integration/fixtures/tls/teacher-key.pem",
    },
  };
  let setMedia = null;
  const service = {s: {classes: []}, current() { throw Error("no classroom"); }};
  const mediaMain = installMediaMain({
    ipcMain: {handle: (name, fn) => handlers.set(name, fn)},
    roles: new Map(),
    BrowserWindow: {getAllWindows: () => []},
    powerMonitor: {getSystemIdleTime: () => 0},
    dialog: {showMessageBox: async () => ({response: 1})},
    service,
    gateway: {bindings: new Map(), valid: () => false},
    authority: {setMedia: (value) => { setMedia = value; }},
    transportHost: {transport: {io: {of: () => namespace}}},
    profile,
  });
  assert.equal(mediaMain.media.mode, "formal");
  assert.equal(setMedia, mediaMain.media);
  await mediaMain.shutdown().catch(() => {});
  const remoteHandlers = new Map();
  const remote = await installRemoteStudentMedia({
    ipcMain: {handle: (name, fn) => remoteHandlers.set(name, fn)},
    proxy: {info: () => ({phase: "ready"}), authorityAge: () => 0, expireTeacherAuthority() {}},
    roles: new Map([[1, "student"]]),
    privateLive: null,
  });
  const result = await remote.apply(
    {id: 1, send() {}},
    {media: {state: "assigned", mode: "formal", assignment: {worker: "w", generation: 1}, privateBinding: {classroomId: "c"}}},
  );
  assert.equal(result.media.assignment.worker, "w");
  await remote.close();
});
