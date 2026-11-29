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
async function waitFor(fn, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}
(async () => {
  const teacherData = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-c1-teacher-"));
  const studentData = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-c1-student-"));
  const port = await freePort();
  let teacherApp, studentApp;
  try {
    // Teacher process: owns the classroom authority and the transport server.
    teacherApp = await electron.launch({
      args: [".", `--user-data-dir=${teacherData}`, `--transport-port=${port}`],
    });
    const teacher = await teacherApp.firstWindow();
    await teacher.waitForFunction(
      () => typeof classroom !== "undefined" && typeof state !== "undefined",
    );
    const setup = await teacher.evaluate(async () => {
      await classroom.act("create", { title: "C.1 网络课堂" });
      await classroom.act("importRoster", {
        records: [{ id: "001", name: "示例甲" }],
      });
      await classroom.act("publish", {
        title: "网络练习",
        minutes: 30,
        html: '<!doctype html><html><head><meta charset="utf-8"><title>网络课堂</title></head><body><h1>网络练习题</h1></body></html>',
        css: "",
      });
      const state = await classroom.act("state");
      const current = state.classes.at(-1);
      await update();
      return {
        classroomId: current.id,
        exerciseId: current.exercises.at(-1).id,
      };
    });
    const transport = await teacher.evaluate(() => classroom.transport());
    assert.equal(transport.enabled, true, "teacher transport must be listening");
    assert.equal(transport.classroomId, setup.classroomId);
    assert.match(transport.endpoint, new RegExp(`^http://127\\.0\\.0\\.1:${port}$`));
    await teacher.waitForFunction(() =>
      document.getElementById("status").textContent.includes("学生端连接"),
    );

    // Separate student application process: no local classroom authority.
    studentApp = await electron.launch({
      args: [
        ".",
        `--user-data-dir=${studentData}`,
        `--endpoint=${transport.endpoint}`,
        `--classroom=${setup.classroomId}`,
      ],
    });
    const student = await studentApp.firstWindow();
    await student.waitForFunction(() => typeof classroom !== "undefined");
    await student.locator("#studentId").fill("001");
    await student.locator("#studentName").fill("示例甲");
    await student
      .getByRole("button", { name: "加入课堂", exact: true })
      .click();
    assert.ok(
      await waitFor(() =>
        student.evaluate(() => id === "001" && !!e && !saving && !dirty),
      ),
      "student joins over the transport and receives the published exercise",
    );
    assert.equal(
      await student.evaluate(() => h.getValue().includes("网络练习题")),
      true,
      "student editor receives the authoritative exercise template",
    );
    assert.equal(
      fs.existsSync(path.join(studentData, "classroom.json")),
      false,
      "the student process must not own a local classroom store",
    );

    await student.evaluate(async () => {
      h.setValue(
        '<!doctype html><html><head><meta charset="utf-8"><title>网络课堂</title></head><body><h1>网络提交作品</h1></body></html>',
      );
      await save("submit");
    });
    assert.ok(
      await waitFor(() =>
        student.evaluate(() => Boolean(e?.submissions?.[id])),
      ),
      "submission acknowledged through the transport",
    );
    // The teacher-owned authority sees exactly one committed submission.
    assert.ok(
      await waitFor(() =>
        teacher.evaluate(
          () => Object.keys(e?.submissions || {}).length === 1,
        ),
      ),
      "teacher authority receives the networked submission",
    );

    // Teacher-only capabilities do not exist in the student process.
    assert.equal(
      await student.evaluate(async () => {
        try {
          await classroom.importRoster(new Uint8Array([1, 2, 3]));
          return false;
        } catch {
          return true;
        }
      }),
      true,
      "student process must reject teacher roster import",
    );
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
      "student process must reject teacher operations",
    );

    // Teacher revocation reaches the networked student session.
    await teacher.evaluate(() => classroom.act("disconnect", { id: "001" }));
    assert.ok(
      await waitFor(() =>
        student.evaluate(
          () =>
            id === "" &&
            document
              .getElementById("error")
              .textContent.includes("会话已释放"),
        ),
      ),
      "revoked student session is fenced and explained",
    );
    console.log(
      JSON.stringify({
        ok: true,
        actualElectron: true,
        separateTeacherStudentProcesses: true,
        loopbackTransportJoin: true,
        authoritativeExercise: true,
        networkedSubmission: true,
        studentHasNoLocalAuthority: true,
        teacherOnlyDeniedInStudentProcess: true,
        teacherRevocationFencesStudent: true,
        endpoint: transport.endpoint,
      }),
    );
  } finally {
    if (studentApp) await studentApp.close().catch(() => {});
    if (teacherApp) await teacherApp.close().catch(() => {});
    fs.rmSync(teacherData, { recursive: true, force: true });
    fs.rmSync(studentData, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
