const { _electron: electron } = require("playwright"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  net = require("node:net"),
  assert = require("node:assert/strict");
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
async function waitFor(fn, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}
(async () => {
  const { startRelay, startRelayAgent } = await import(
    "./integration/relay-fixture.mjs"
  );
  const teacherData = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-c2-teacher-"));
  const studentData = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-c2-student-"));
  const wrongData = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-c2-wrong-"));
  const teacherPort = await freePort();
  const relay = await startRelay({
    routes: { "route-c2": { token: "relay-token", expiresAt: Date.now() + 600000 } },
  });
  const relayEndpoint = `https://127.0.0.1:${relay.publicPort}`;
  let teacherApp, studentApp, wrongApp, agent;
  try {
    teacherApp = await electron.launch({
      args: [
        ".",
        `--user-data-dir=${teacherData}`,
        `--transport-port=${teacherPort}`,
        `--public-endpoint=${relayEndpoint}`,
        "--tls-cert=integration/fixtures/tls/teacher-cert.pem",
        "--tls-key=integration/fixtures/tls/teacher-key.pem",
        ...(process.env.UUUCLASS_NO_SANDBOX === "1" ? ["--no-sandbox", "--disable-gpu"] : []),
      ],
      env: {...process.env, UUUCLASS_TEST_USER_DATA: teacherData},
    });
    const teacher = await teacherApp.firstWindow();
    await teacher.waitForFunction(
      () => typeof classroom !== "undefined" && typeof state !== "undefined",
    );
    agent = await startRelayAgent({
      controlPort: relay.controlPort,
      route: "route-c2",
      token: "relay-token",
      targetPort: teacherPort,
    });
    assert.ok(
      await waitFor(() => agent.connected && !!relay.routes.get("route-c2").control),
      6000,
    );
    const setup = await teacher.evaluate(async () => {
      await classroom.act("create", { title: "C.2 中继课堂" });
      await classroom.act("importRoster", {
        records: [{ id: "001", name: "示例甲" }],
      });
      await classroom.act("publish", {
        title: "中继练习",
        minutes: 30,
        html: '<!doctype html><html><head><meta charset="utf-8"><title>中继</title></head><body><h1>中继练习题</h1></body></html>',
        css: "",
      });
      const state = await classroom.act("state");
      return {
        classroomId: state.classes.at(-1).id,
        bundle: await classroom.joinBundle(),
      };
    });
    assert.equal(setup.bundle.endpoint, relayEndpoint);
    assert.equal(setup.bundle.classroomId, setup.classroomId);
    assert.match(setup.bundle.fingerprintSha256, /^[0-9A-F:]+$/);
    const joinFile = path.join(teacherData, "join.json");
    fs.writeFileSync(joinFile, JSON.stringify(setup.bundle));
    // A bundle for a different (but internally consistent) teacher identity:
    // the student must fail closed on the certificate, not trust it.
    const otherCert = fs.readFileSync("integration/fixtures/tls/other-cert.pem", "utf8");
    const wrongBundle = {
      ...setup.bundle,
      certificatePem: otherCert,
      fingerprintSha256: new (require("node:crypto").X509Certificate)(otherCert).fingerprint256,
    };
    const wrongFile = path.join(wrongData, "wrong-join.json");
    fs.writeFileSync(wrongFile, JSON.stringify(wrongBundle));

    studentApp = await electron.launch({
      args: [".", `--user-data-dir=${studentData}`, `--join-file=${joinFile}`, ...(process.env.UUUCLASS_NO_SANDBOX === "1" ? ["--no-sandbox", "--disable-gpu"] : [])], env: {...process.env, UUUCLASS_TEST_USER_DATA: studentData},
    });
    studentApp.process().stderr?.on("data", (chunk) => console.log("STUDENT_STDERR", String(chunk).trim()));
    const student = await studentApp.firstWindow();
    await student.waitForFunction(() => typeof classroom !== "undefined");
    assert.ok(
      await waitFor(() =>
        student.evaluate(async () => {
          const status = await classroom.joinStatus();
          return status.phase === "connecting" || status.phase === "ready";
        }),
      ),
      "student connects through the relay to the teacher authority",
    );
    const status = await student.evaluate(() => classroom.joinStatus());
    assert.equal(status.endpoint, relayEndpoint);
    assert.equal(status.classroomId, setup.classroomId);
    await student
      .getByRole("button", { name: "加入课堂", exact: true })
      .click();
    await student.waitForSelector("#studentJoinDialog[open]");
    await student.locator("#joinStudentId").fill("001");
    await student.locator("#joinStudentName").fill("示例甲");
    await student.locator("#joinNow").click();
    assert.ok(
      await waitFor(() =>
        student.evaluate(() => id === "001" && !!e && !dirty),
      ),
      "student joins over the relay and receives the exercise",
    );
    await student.evaluate(async () => {
      h.setValue(
        '<!doctype html><html><head><meta charset="utf-8"><title>中继</title></head><body><h1>中继提交作品</h1></body></html>',
      );
      await save("submit");
    });
    assert.ok(
      await waitFor(() =>
        teacher.evaluate(() => Object.keys(e?.submissions || {}).length === 1),
      ),
      "teacher authority receives the relayed submission",
    );
    await teacher.waitForFunction(() => {
      const card = document.querySelector("#gallery article");
      return card?.dataset.thumbnailSource === "uploaded";
    }, null, {timeout: 20000});
    await teacher.waitForFunction(() => {
      const img = document.querySelector("#gallery article img");
      return img && img.complete && img.naturalWidth === 1280 && img.naturalHeight === 720;
    }, null, {timeout: 10000});
    const remoteThumb = await teacher.evaluate(() => {
      const img = document.querySelector("#gallery article img");
      return {source: img?.closest("article")?.dataset.thumbnailSource, src: img?.src, width: img?.naturalWidth, height: img?.naturalHeight};
    });
    assert.equal(remoteThumb.source, "uploaded");
    assert.match(remoteThumb.src, /^data:image\/(png|jpeg);base64,/);
    assert.equal(remoteThumb.width, 1280);
    assert.equal(remoteThumb.height, 720);
    assert.equal(
      await student.evaluate(async () => {
        try {
          await classroom.act("publish", { title: "x", minutes: 1 });
          return false;
        } catch {
          return true;
        }
      }),
      true,
      "the student process has no teacher authority",
    );
    assert.equal(
      fs.existsSync(path.join(studentData, "classroom.json")),
      false,
      "the student process owns no local classroom store",
    );

    // Teacher revocation reaches the relayed student session.
    await teacher.evaluate(() => classroom.act("disconnect", { id: "001" }));
    const revoked = await waitFor(() =>
      student.evaluate(
        () =>
          id === "" &&
          document.getElementById("error").textContent.includes("会话已释放"),
      ),
    );
    if (!revoked) {
      console.log("REVOKED_STATE", await student.evaluate(() => ({
        id,
        error: document.getElementById("error").textContent,
        status: document.getElementById("status").textContent,
      })));
    }
    assert.ok(revoked, "revocation fences the relayed student session");
    // Wrong teacher identity: valid bundle shape, different certificate.
    wrongApp = await electron.launch({
      args: [".", `--user-data-dir=${wrongData}`, `--join-file=${wrongFile}`, ...(process.env.UUUCLASS_NO_SANDBOX === "1" ? ["--no-sandbox", "--disable-gpu"] : [])], env: {...process.env, UUUCLASS_TEST_USER_DATA: wrongData},
    });
    const wrong = await wrongApp.firstWindow();
    await wrong.waitForFunction(() => typeof classroom !== "undefined");
    assert.ok(
      await waitFor(async () => {
        const info = await wrong.evaluate(() => classroom.joinStatus());
        return info.phase === "identity-mismatch" || info.phase === "error";
      }, 15000),
      "a substituted teacher certificate is refused by the student app",
    );
    assert.equal(
      await wrong.evaluate(async () => {
        try {
          await classroom.act("join", { id: "001", name: "示例甲" });
          return false;
        } catch {
          return true;
        }
      }),
      true,
      "joining through an unverified teacher identity fails closed",
    );

    console.log(
      JSON.stringify({
        ok: true,
        actualElectron: true,
        relayEndpoint,
        teacherLocalPort: teacherPort,
        studentJoinedThroughRelay: true,
        networkedSubmission: true,
        studentHasNoLocalAuthority: true,
        wrongTeacherIdentityRefused: true,
        teacherRevocationFencesStudent: true,
        remoteThumbnailUploaded: remoteThumb.source === "uploaded",
        remoteThumbnailWidth: remoteThumb.width,
        remoteThumbnailHeight: remoteThumb.height,
      }),
    );
  } finally {
    try { agent?.close(); } catch {}
    await relay.close().catch(() => {});
    if (wrongApp) await wrongApp.close().catch(() => {});
    if (studentApp) await studentApp.close().catch(() => {});
    if (teacherApp) await teacherApp.close().catch(() => {});
    for (const dir of [teacherData, studentData, wrongData])
      fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
