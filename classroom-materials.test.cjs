const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64").toString("base64");

test("teacher material metadata is shared and bytes are retrieved explicitly", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-material-"));
  try {
    const domain = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    domain.act("create", { title: "materials" });
    domain.act("importRoster", { records: [{ id: "001", name: "alpha" }] });
    const gateway = new Gateway(domain);
    const added = gateway.command("teacher", 0, "addMaterial", { name: "one.png", type: "image/png", size: 68, data: png });
    const meta = added.classes.at(-1).materials.at(-1);
    assert.ok(meta.id);
    assert.equal(meta.data, undefined);
    gateway.command("student", 1, "join", { id: "001", name: "alpha", token: "t1" });
    const view = gateway.command("student", 1, "state", { id: "001", token: "t1" });
    assert.equal(view.classes.at(-1).materials.at(-1).id, meta.id);
    assert.equal(view.classes.at(-1).materials.at(-1).data, undefined);
    const material = gateway.command("student", 1, "getMaterial", { id: "001", token: "t1", material: meta.id });
    assert.equal(material.material.data, png);
    assert.throws(() => gateway.command("teacher", 0, "addMaterial", { name: "bad.svg", type: "image/svg+xml", data: png }), /Unsupported/);
    const reloaded = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
    assert.equal(reloaded.act("getMaterial", { material: meta.id }).data, png);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("two loopback students retrieve the same material bytes", { timeout: 15000 }, async () => {
  const { createClassroomAuthority } = await import("./integration/authority.mjs");
  const { startTeacherTransport } = await import("./integration/teacher-host.mjs");
  const { createClassroomTransportClient } = await import("./modules/classroom-transport/src/transport.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-material-transport-"));
  const domain = new Classroom(path.join(dir, "classroom.json"), Date.now, {});
  domain.act("create", { title: "materials transport" });
  domain.act("importRoster", { records: [{ id: "001", name: "alpha" }, { id: "002", name: "beta" }] });
  const gateway = new Gateway(domain);
  const authority = await createClassroomAuthority({ classroom: domain, gateway, options: { requireJoinCapability: false } });
  const host = await startTeacherTransport({ authority, port: 0, tls: null });
  const stores = ["a", "b"].map(() => ({ resumeCredential: "", admissionId: "", getResumeCredential() { return this.resumeCredential; }, setResumeCredential(v) { this.resumeCredential = v; }, getAdmissionId() { return this.admissionId; }, setAdmissionId(v) { this.admissionId = v; }, clear() { this.resumeCredential = ""; } }));
  const clients = stores.map((credentialStore) => createClassroomTransportClient({ endpoint: host.endpoint, credentialStore, allowLoopbackHttp: true }));
  try {
    clients.forEach((client) => client.connect());
    for (const client of clients) {
      const deadline = Date.now() + 5000;
      while (!client.getState().connected && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
      assert.equal(client.getState().connected, true);
    }
    const joined = await Promise.all([
      clients[0].join({ classroomId: domain.current().id, operationId: "j1", admissionId: "a".repeat(40), studentId: "001", name: "alpha" }),
      clients[1].join({ classroomId: domain.current().id, operationId: "j2", admissionId: "b".repeat(40), studentId: "002", name: "beta" }),
    ]);
    joined.forEach((item) => assert.equal(item.ok, true, JSON.stringify(item)));
    const added = gateway.command("teacher", 0, "addMaterial", { name: "one.png", type: "image/png", size: 68, data: png });
    const material = added.classes.at(-1).materials.at(-1);
    const got = await Promise.all(clients.map((client) => client.command({ operation: "getMaterial", args: { material: material.id }, requestId: crypto.randomUUID(), operationId: crypto.randomUUID() })));
    got.forEach((item) => {
      assert.equal(item.ok, true, JSON.stringify(item));
      assert.equal(item.result.material.data, png);
    });
    const states = await Promise.all(clients.map((client, i) => client.command({ operation: "state", args: {}, requestId: crypto.randomUUID(), operationId: crypto.randomUUID() })));
    states.forEach((state) => {
      assert.equal(state.result.classes.at(-1).materials.at(-1).id, material.id);
      assert.equal(state.result.classes.at(-1).materials.at(-1).data, undefined);
    });
  } finally {
    clients.forEach((client) => client.close());
    await host.close();
    authority.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
