const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");
const { storePath, validateProfile, loadStore, saveStore, publicExport, readiness, EXPERIMENTAL, startupRouting } = require("./server-profiles.cjs");
const { registerServerProfileIpc } = require("./server-profile-ipc.cjs");

test("server profiles persist safely, reject secrets and mark backends unavailable", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-profiles-"));
  try {
    const file = storePath(dir);
    assert.throws(() => validateProfile({ name: "x", mode: "volcengine-vps", token: "secret" }), /secrets/);
    const profile = validateProfile({ name: "Operator A", mode: "volcengine-vps", endpoint: "https://media.example.test", port: 7000, route: "route-a", appIdPool: ["app-1"] });
    assert.equal(profile.endpoint, "https://media.example.test");
    assert.equal(readiness(profile).ready, false);
    const complete = validateProfile({ name: "Formal", mode: "volcengine-vps", endpoint: "https://media.example.test", port: 7000, route: "route-a", trust: "t", appIdPool: Array.from({ length: 15 }, (_, i) => "app-" + i), hostCapability: "x".repeat(43), liveIngress: {host:"127.0.0.1",port:9000} });
    assert.equal(readiness(complete).ready, false);
    assert.equal(readiness(complete).configured, true);
    assert.equal(readiness(complete).configured, true);
    assert.equal(readiness(complete).live, false);
    assert.equal(readiness(complete, { connected: true, ready: true, authenticated: true, profileId: complete.id, evidence: "socket" }).ready, true);
    assert.equal(readiness(complete, { connected: true, ready: false, authenticated: true, profileId: complete.id, evidence: "socket" }).ready, false);
    assert.deepEqual(readiness(complete).missing, []);
    const experimental = validateProfile({ name: "Self host", mode: "self-hosted-experimental", endpoint: "https://self.example.test" });
    assert.equal(readiness(experimental).experimental, true);
    assert.equal(readiness(experimental).reason, EXPERIMENTAL);
    saveStore(file, { schema: "uuuclass.server-profile/1", selectedId: profile.id, profiles: [profile, experimental] });
    const loaded = loadStore(file);
    assert.equal(loaded.selectedId, profile.id);
    assert.equal(loaded.profiles.length, 2);
    const exported = publicExport(loaded);
    assert.doesNotMatch(exported, /token|secret|password/i);
    assert.match(exported, /Operator A/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("profile IPC is teacher-only and refuses switching during an active classroom", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-profiles-ipc-"));
  try {
    const classroom = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    classroom.act("create", { title: "active" });
    classroom.act("importRoster", { records: [{ id: "001", name: "a" }] });
    const gateway = new Gateway(classroom);
    const handlers = new Map(), roles = new Map([[1, "teacher"], [2, "student"]]);
    registerServerProfileIpc({ ipcMain: { handle: (name, fn) => handlers.set(name, fn) }, roles, classroom, storeFile: storePath(dir), startupSelectedId: "" });
    const frame = {};
    const event = (id) => ({ senderFrame: frame, sender: { id, mainFrame: frame } });
    const saved = handlers.get("server-profiles-save")(event(1), { name: "A", mode: "volcengine-vps", endpoint: "https://a.example.test" });
    assert.equal(saved.profiles.length, 1);
    assert.equal(saved.readiness.ready, false);
    assert.throws(() => handlers.get("server-profiles-select")(event(1), saved.profiles[0].id), /结束当前课堂/);
    assert.throws(() => handlers.get("server-profiles-status")(event(2)), /Teacher only/);
    assert.equal(handlers.get("server-profiles-check")(event(1)).ready, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("profile export/import is explicit, secret-free and bounded", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-profiles-bundle-"));
  try {
    const classroom = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    const handlers = new Map(), roles = new Map([[1, "teacher"]]);
    registerServerProfileIpc({ ipcMain: { handle: (name, fn) => handlers.set(name, fn) }, roles, classroom, storeFile: storePath(dir), startupSelectedId: "" });
    const frame = {}, event = { senderFrame: frame, sender: { id: 1, mainFrame: frame } };
    handlers.get("server-profiles-save")(event, { name: "A", mode: "volcengine-vps", endpoint: "https://a.example.test" });
    const exported = handlers.get("server-profiles-export")(event);
    assert.doesNotMatch(exported, /secret|token|password/i);
    assert.throws(() => handlers.get("server-profiles-import")(event, exported, false), /确认/);
    const imported = handlers.get("server-profiles-import")(event, exported, true);
    assert.equal(imported.profiles.length, 1);
    assert.equal(imported.selectedId, "");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("distinct selected profiles produce distinct endpoint and route without CLI override", () => {
  const a = validateProfile({ name: "A", mode: "volcengine-vps", endpoint: "https://a.example.test", port: 7443, route: "route-a" });
  const b = validateProfile({ name: "B", mode: "volcengine-vps", endpoint: "https://b.example.test", port: 8443, route: "route-b" });
  assert.deepEqual(startupRouting(a), { endpoint: "https://a.example.test:7443", route: "route-a" });
  assert.deepEqual(startupRouting(b), { endpoint: "https://b.example.test:8443", route: "route-b" });
  assert.deepEqual(startupRouting(a, { endpoint: "https://cli.example.test", route: "cli" }), { endpoint: "https://cli.example.test", route: "cli" });
  const experimental = validateProfile({ name: "E", mode: "self-hosted-experimental", endpoint: "https://e.example.test" });
  assert.deepEqual(startupRouting(experimental), { endpoint: "", route: "" });
});

test("main-owned chooser previews and imports selected private file", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-choose-"));
  try {
    const source = path.join(dir, "owner.uuuconfig");
    const profile = validateProfile({ name: "Owner", mode: "volcengine-vps", endpoint: "https://owner.example.test", port: 7443, route: "owner-route", appIdPool: ["app-1"] });
    fs.writeFileSync(source, JSON.stringify({ schema: "uuuclass.server-profile/1", selectedId: profile.id, profiles: [profile] }));
    const classroom = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    const handlers = new Map(), roles = new Map([[1, "teacher"]]);
    registerServerProfileIpc({ ipcMain: { handle: (name, fn) => handlers.set(name, fn) }, roles, classroom, storeFile: storePath(dir), startupSelectedId: "", dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [source] }) } });
    const frame = {}, event = { senderFrame: frame, sender: { id: 1, mainFrame: frame } };
    const preview = await handlers.get("server-profiles-choose")(event);
    assert.equal(preview.profiles.length, 1);
    assert.equal(preview.profiles[0].endpoint, "https://owner.example.test");
    const imported = handlers.get("server-profiles-confirm")(event);
    assert.equal(imported.selectedId, profile.id);
    assert.equal(imported.profiles.length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("protected operator references are local-only and never public", () => {
  const profile = validateProfile({ name: "Protected", mode: "volcengine-vps", endpoint: "https://p.example.test", relayConfigPath: "C:\\protected\\frpc.toml", tlsCertPath: "C:\\protected\\cert.pem" });
  assert.equal(profile.relayConfigPath, "C:\\protected\\frpc.toml");
  assert.throws(() => validateProfile({ name: "Bad", mode: "volcengine-vps", relayConfigPath: "relative.toml" }), /absolute/);
  const exported = publicExport({ schema: "uuuclass.server-profile/1", selectedId: profile.id, profiles: [profile] });
  assert.doesNotMatch(exported, /frpc\.toml|cert\.pem/);
});

test("profile accepts full 15-slot pool and rejects a reduced overflow", () => {
  const pool = Array.from({ length: 15 }, (_, i) => "app-" + String(i + 1).padStart(2, "0"));
  assert.equal(validateProfile({ name: "Pool", mode: "volcengine-vps", appIdPool: pool }).appIdPool.length, 15);
  assert.throws(() => validateProfile({ name: "Pool", mode: "volcengine-vps", appIdPool: [...pool, "app-16"] }), /15/);
});




test("ordinary profile save and public merge preserve main-owned protected values", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-protected-preserve-"));
  try {
    const classroom = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    const handlers = new Map(), roles = new Map([[1, "teacher"]]);
    registerServerProfileIpc({ ipcMain: { handle: (name, fn) => handlers.set(name, fn) }, roles, classroom, storeFile: storePath(dir), startupSelectedId: "" });
    const frame = {}, event = { senderFrame: frame, sender: { id: 1, mainFrame: frame } };
    const first = handlers.get("server-profiles-save")(event, {
      name: "Protected", mode: "volcengine-vps", endpoint: "https://p.example.test",
      relayConfigPath: "C:\\protected\\frpc.toml", tlsKeyPath: "C:\\protected\\key.pem",
      hostCapability: "x".repeat(48), liveIngress: { host: "127.0.0.1", port: 9000 },
    });
    const id = first.profiles[0].id;
    assert.doesNotMatch(JSON.stringify(first), /frpc\.toml|key\.pem|x{48}|127\.0\.0\.1/);
    handlers.get("server-profiles-save")(event, {
      id, name: "Protected renamed", mode: "volcengine-vps", endpoint: "https://p2.example.test",
    });
    const stored = loadStore(storePath(dir)).profiles[0];
    assert.equal(stored.relayConfigPath, "C:\\protected\\frpc.toml");
    assert.equal(stored.tlsKeyPath, "C:\\protected\\key.pem");
    assert.equal(stored.hostCapability.length, 48);
    assert.deepEqual(stored.liveIngress, { host: "127.0.0.1", port: 9000 });
    const exported = handlers.get("server-profiles-export")(event);
    assert.doesNotMatch(exported, /frpc\.toml|key\.pem|x{48}|127\.0\.0\.1/);
    handlers.get("server-profiles-import")(event, exported, true);
    const merged = loadStore(storePath(dir)).profiles[0];
    assert.equal(merged.relayConfigPath, "C:\\protected\\frpc.toml");
    assert.equal(merged.hostCapability.length, 48);
    handlers.get("server-profiles-save")(event, {
      id, name: "Protected renamed", mode: "volcengine-vps", endpoint: "https://p2.example.test",
      clearProtected: ["relayConfigPath", "tlsKeyPath", "hostCapability", "liveIngress"],
    });
    const cleared = loadStore(storePath(dir)).profiles[0];
    assert.equal(cleared.relayConfigPath, "");
    assert.equal(cleared.tlsKeyPath, "");
    assert.equal(cleared.hostCapability, "");
    assert.equal(cleared.liveIngress, null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
