import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {formalReadiness, createFormalTeacherLink, createFormalReceiver} from "./formal-client-runtime.mjs";
import {receiverGrant} from "./live-grants.mjs";

const binding = {
  classroomId: "class-1", sessionId: "session-1", participantId: "participant-1",
  broadcastId: "broadcast-1", broadcastGeneration: 1,
  subscriptionGeneration: 1, workerGeneration: 1,
};

test("formal desktop runtime is fail-closed until every authenticated dependency exists", () => {
  const empty = formalReadiness({mode: "volcengine-vps", appIdPool: []});
  assert.equal(empty.ready, false);
  assert.deepEqual(empty.missing, [
    "15 operator AppIds", "endpoint", "route", "protected host capability",
    "live ingress", "authenticated teacher transport", "authenticated grant port",
    "pinned receiver SDK",
  ]);
  const profile = {
    mode: "volcengine-vps", appIdPool: Array.from({length: 15}, (_, i) => `app-${i + 1}`),
    endpoint: "https://host.example.test", route: "route-1",
    hostCapability: "x".repeat(43), liveIngress: {host:"127.0.0.1",port:9000,ca:"integration/fixtures/tls/teacher-cert.pem",cert:"integration/fixtures/tls/teacher-cert.pem",key:"integration/fixtures/tls/teacher-key.pem"},
  };
  assert.equal(formalReadiness(profile).ready, false);
  assert.equal(formalReadiness(profile, {transportReady: true, grantPortReady: true, sdkReady: true}).ready, true);
});

test("teacher link uses the existing authenticated host boundary", () => {
  let used = 0;
  const transport = {io: {of: () => ({use: () => { used += 1; }, on: () => {}})}};
  const link = createFormalTeacherLink({transport, profile: {hostCapability: "x".repeat(43), liveIngress: {room: "r"}}});
  assert.equal(used, 1);
  assert.equal(typeof link.rpc, "function");
});

test("receiver uses the existing grant claim/retire lifecycle", async () => {
  const at = Date.now();
  let retired = 0;
  const port = {
    ready: () => true,
    acquire: async (expected) => {
      assert.deepEqual(expected, binding);
      return {
        id: "grant-1", binding, role: "viewer", fixture: false, expiresAtMs: at + 50000, stopAtMs: at + 40000,
        rtc: {appId: "app-1", roomId: "room-1", userId: "user-1", publisherUserId: "publisher-1", streamId: "stream-1", token: "t".repeat(20), maxSeconds: 2},
      };
    },
    retire: async () => { retired += 1; return {confirmed: true}; },
  };
  class Bridge extends EventEmitter {
    async start() { this.emit("nativeState", {code: 101}); this.emit("presented"); }
    async stop() {}
  }
  const receiver = createFormalReceiver({port, bridgeFactory: () => new Bridge(), sdkDirectory: "C:\\sdk", approved: true, now: Date.now});
  await receiver.start(binding);
  assert.equal(receiver.status, "playing");
  await receiver.stop();
  assert.equal(retired, 1);
});






test("normal-duration receiver grants are bounded and synthetic approval is explicit", async () => {
  const at = Date.now();
  const delivery = {
    id: "grant-long", binding, role: "viewer", fixture: false,
    expiresAtMs: at + 3600000, stopAtMs: at + 3598000,
    rtc: {appId: "app-1", roomId: "room-1", userId: "user-1", streamId: "stream-1", publisherUserId: "publisher-1", token: "t".repeat(20), maxSeconds: 3598},
  };
  assert.equal(receiverGrant(delivery, binding, at).id, "grant-long");
  assert.throws(() => receiverGrant({...delivery, rtc: {...delivery.rtc, maxSeconds: 3601}}, binding, at), /RTC grant/);
  const unapproved = createFormalReceiver({port: {ready: () => true}, bridgeFactory: () => ({}), sdkDirectory: "C:\\sdk"});
  await assert.rejects(() => unapproved.start(binding), /unavailable|refused/i);
});
