const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");

test("teacher and student app versions exchange without admission rejection", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-version-"));
  try {
    const domain = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    domain.act("create", { title: "versions", teacherVersion: "0.1.0" });
    domain.act("importRoster", { records: [{ id: "001", name: "alpha" }, { id: "002", name: "beta" }] });
    const gateway = new Gateway(domain);
    gateway.command("student", 1, "join", { id: "001", name: "alpha", token: "t1" });
    const state = gateway.command("student", 1, "state", { id: "001", token: "t1", appVersion: "0.1.0-student" });
    assert.equal(state.teacherVersion, "0.1.0");
    const teacher = gateway.command("teacher", 0, "state", {});
    assert.equal(teacher.classes.at(-1).teacherVersion, "0.1.0");
    assert.equal(teacher.classes.at(-1).studentVersions["001"], "0.1.0-student");
    gateway.command("student", 1, "state", { id: "001", token: "t1", appVersion: "0.1.0-rejoin" });
    assert.equal(gateway.command("teacher", 0, "state", {}).classes.at(-1).studentVersions["001"], "0.1.0-rejoin");
    gateway.command("student", 2, "join", { id: "002", name: "beta", token: "t2" });
    const unknown = gateway.command("student", 2, "state", { id: "002", token: "t2" });
    assert.equal(unknown.teacherVersion, "0.1.0");
    assert.equal(gateway.command("teacher", 0, "state", {}).classes.at(-1).studentVersions["002"], undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("remote student proxies report differing versions to teacher", { timeout: 20000 }, async () => {
  const { createClassroomAuthority } = await import("./integration/authority.mjs");
  const { startTeacherTransport } = await import("./integration/teacher-host.mjs");
  const { createJoinBundle } = await import("./integration/join-bundle.mjs");
  const { createStudentTransportProxy } = await import("./integration/student-client.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-version-proxy-"));
  const domain = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
  domain.act("create", { title: "versions", teacherVersion: "0.1.0" });
  domain.act("importRoster", { records: [{ id: "001", name: "alpha" }, { id: "002", name: "beta" }] });
  const gateway = new Gateway(domain);
  const authority = await createClassroomAuthority({ classroom: domain, gateway, options: { requireJoinCapability: false } });
  const tls = { key: fs.readFileSync("integration/fixtures/tls/teacher-key.pem"), cert: fs.readFileSync("integration/fixtures/tls/teacher-cert.pem") };
  const host = await startTeacherTransport({ authority, port: 0, tls });
  const bundle = createJoinBundle({ endpoint: host.endpoint, classroomId: domain.current().id, certificatePem: tls.cert.toString(), expiresAt: Date.now() + 600000 });
  const proxies = [];
  async function make(id, name, version) {
    const proxy = createStudentTransportProxy({ dataDir: path.join(dir, id + version), appVersion: version });
    proxy.configure(JSON.stringify(bundle));
    await proxy.command("student", 1, "join", { id, name });
    const deadline = Date.now() + 8000;
    while (proxy.status().phase !== "ready" && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    assert.equal(proxy.status().phase, "ready");
    await proxy.command("student", 1, "state", {});
    proxies.push(proxy);
  }
  try {
    await make("001", "alpha", "0.1.0-a");
    await make("002", "beta", "0.1.0-b");
    const teacher = gateway.command("teacher", 0, "state", {}).classes.at(-1);
    assert.equal(teacher.teacherVersion, "0.1.0");
    assert.equal(teacher.studentVersions["001"], "0.1.0-a");
    assert.equal(teacher.studentVersions["002"], "0.1.0-b");
  } finally {
    proxies.forEach((p) => p.close());
    await host.close();
    authority.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
