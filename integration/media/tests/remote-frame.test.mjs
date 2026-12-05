import test from "node:test";
import assert from "node:assert/strict";
import {installRemoteStudentMedia} from "../app-main.mjs";

const binding = {
  classroomId: "class-1", sessionId: "session-1", participantId: "participant-1",
  broadcastId: "broadcast-1", broadcastGeneration: 1,
  subscriptionGeneration: 1, workerGeneration: 1,
};

class SyntheticBridge {
  static syntheticOnly = true;
  constructor(present) { this.present = present; this.handlers = new Map(); }
  on(name, fn) { this.handlers.set(name, fn); return this; }
  emit(name, value = {}) { return this.handlers.get(name)?.(value); }
  async start() {
    this.emit("nativeState", {code: 101});
    this.emit("nativeStream", {active: true});
    this.emit("presented", {});
    await this.present({width: 1920, height: 1080, bgra: new Uint8Array(1920 * 1080 * 4), generation: 1, decodedOrdinal: 1});
  }
  async stop() {}
}

test("remote student status and first frame ACK survive the actual main IPC path", async (t) => {
  const handlers = new Map(), statuses = [];
  let acks = 0;
  const sender = {
    id: 4,
    send(channel, value) {
      if (channel === "uuu-media-state-v1") statuses.push(value);
      if (channel === "uuu-media-frame-v1") {
        setImmediate(async () => {
          acks += 1;
          await handlers.get("media-frame-ack")({senderFrame: frame, sender: {id: 4, mainFrame: frame}}, value.key);
        });
      }
    },
  };
  const at = Date.now();
  const frame = {};
  const bridgeFactory = (options) => {
    assert.equal(typeof options.present, "function");
    return new SyntheticBridge(options.present);
  };
  bridgeFactory.syntheticOnly = true;
  const remote = await installRemoteStudentMedia({
    ipcMain: {handle: (name, fn) => handlers.set(name, fn)},
    proxy: {info: () => ({phase: "ready"}), authorityAge: () => 0, expireTeacherAuthority() {}},
    roles: new Map([[4, "student"]]),
    privateLive: {
      approved: true,
      fixture: true,
      sdkDirectory: "C:\\sdk-fixture",
      port: {
        ready: () => true,
        acquire: async (expected) => ({
          id: "grant-frame", binding: expected, role: "viewer", fixture: true,
          expiresAtMs: at + 3600000, stopAtMs: at + 3598000,
          rtc: {appId: "app-1", roomId: "room-1", userId: "user-1", streamId: "stream-1", publisherUserId: "publisher-1", token: "t".repeat(20), maxSeconds: 3598},
        }),
        renew: async () => { throw Error("not used"); },
        retire: async () => ({confirmed: true}),
      },
      bridgeFactory,
    },
  });
  t.after(() => remote.close());
  const result = await remote.apply(sender, {
    media: {
      state: "assigned", mode: "formal", broadcast: "broadcast-1", broadcastGeneration: 1,
      assignment: {worker: "worker-1", generation: 1}, privateBinding: binding,
    },
  });
  assert.equal(result.media.mode, "formal");
  assert.ok(statuses.some((value) => ["stream-bound", "playing"].includes(value.state)));
  assert.equal(acks, 1);
  assert.ok(statuses.every((value) => !JSON.stringify(value).includes("t".repeat(20))));
});


test("remote media watchdog preserves business authority while connected", async (t) => {
  let age = 0, phase = "ready", expired = 0;
  const remote = await installRemoteStudentMedia({
    ipcMain: {handle() {}},
    proxy: {
      authorityAge: () => age,
      info: () => ({phase}),
      expireTeacherAuthority() { expired += 1; phase = "revoked"; },
    },
    roles: new Map(),
    privateLive: null,
  });
  t.after(() => remote.close());
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  age = 7000; phase = "ready";
  await wait(650);
  assert.equal(expired, 0, "media-only failure with healthy business authority must not revoke");
  age = 31000; phase = "disconnected";
  await wait(650);
  assert.equal(expired, 1, "sustained business authority loss retires the session");
  const sender = {id: 1, isDestroyed: () => false, send() {}};
  await remote.apply(sender, {media: {state: "playing", classroom: "class", broadcast: "new-broadcast"}}).catch(() => {});
  age = 31000; phase = "disconnected";
  await wait(650);
  assert.equal(expired, 2, "a new authenticated broadcast re-arms liveness enforcement");
});
