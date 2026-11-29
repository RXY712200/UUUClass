const { _electron: electron } = require("playwright");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  const data = fs.mkdtempSync(path.join(process.cwd(), ".gui-data-"));
  const shots = path.join(process.cwd(), "evidence", "final-product", "gui-owner");
  fs.mkdirSync(shots, { recursive: true });
  const app = await electron.launch({
    args: [".", `--user-data-dir=${data}`, "--no-transport", "--no-sandbox", "--disable-gpu"],
    cwd: process.cwd(),
    env: {...process.env, UUUCLASS_TEST_USER_DATA: data},
  });
  try {
    const teacher = await app.firstWindow();
    await teacher.setViewportSize({ width: 1440, height: 900 });
    await teacher.waitForFunction(() => typeof classroom !== "undefined");
    await teacher.screenshot({ path: path.join(shots, "teacher-fresh.png") });
    await teacher.evaluate(() => dispatchPanel("server-profile"));
    await teacher.waitForSelector("#serverProfileDialog[open]");
    assert.equal(await teacher.locator("#serverProfileChoice").count(), 1);
    await teacher.getByRole("button", { name: "关闭", exact: true }).click();
    await teacher.locator("#title").fill("GUI 验收课堂");
    await teacher.getByRole("button", { name: "创建课堂", exact: true }).click();
    await teacher.waitForFunction(() => Boolean(c) && !c.ended);
    await teacher.getByRole("button", { name: "学生名单", exact: true }).click();
    await teacher.waitForSelector("#membersDialog[open]");
    const box = await teacher.locator("#membersDialog").boundingBox();
    assert.ok(box.width > 1000, `members width ${box.width}`);
    assert.ok(box.height > 600, `members height ${box.height}`);
    assert.equal(
      await teacher.locator("#memberContents tr[data-student-id]").count(),
      0,
      "fresh classroom must not show a phantom student",
    );
    await teacher.screenshot({ path: path.join(shots, "teacher-members-empty.png") });
    await teacher.locator("#membersDialog .dialog-close").click();

    await teacher.getByRole("button", { name: "发起签到", exact: true }).click();
    const studentPromise = app.waitForEvent("window");
    await teacher.getByRole("button", { name: "打开学生端", exact: true }).click();
    const student = await studentPromise;
    await student.setViewportSize({ width: 1440, height: 900 });
    await student.waitForFunction(() => typeof id === "string");
    assert.equal(await student.locator("#confirmAttendance").count(), 0);
    assert.equal(await student.locator("#controls #importJoinInfo").count(), 0);
    assert.equal(await student.locator("#media-panel").count(), 1);
    const mediaBox = await student.locator("#media-panel").boundingBox();
    assert.ok(mediaBox.y < 220, `media panel should be upper, y=${mediaBox.y}`);
    await student.screenshot({ path: path.join(shots, "student-before-join.png") });
    await student.getByRole("button", { name: "加入课堂", exact: true }).click();
    await student.waitForSelector("#studentJoinDialog[open]");
    await student.screenshot({ path: path.join(shots, "student-join-dialog.png") });
    await student.locator("#joinStudentId").fill("999");
    await student.locator("#joinStudentName").fill("旁听学生");
    await student.getByRole("button", { name: "加入课堂", exact: true }).last().click();
    await student.waitForFunction(() => id.length > 0);
    await student.waitForSelector("#studentAttendanceDialog[open]", { timeout: 5000 });
    await student.screenshot({ path: path.join(shots, "student-attendance-dialog.png") });
    await student.getByRole("button", { name: "确认签到", exact: true }).click();
    await student.waitForSelector("#studentAttendanceDialog[open]", { state: "detached", timeout: 5000 }).catch(() => {});
    await teacher.getByRole("button", { name: "课堂抽查", exact: true }).click();
    await student.waitForSelector("#studentCheckDialog[open]", { timeout: 5000 });
    await student.screenshot({ path: path.join(shots, "student-check-dialog.png") });
    await student.getByRole("button", { name: "我在课堂", exact: true }).click();

    await teacher.getByRole("button", { name: "学生名单", exact: true }).click();
    await teacher.waitForSelector("#membersDialog[open]");
    assert.equal(await teacher.locator("#memberContents tr[data-student-id]").count(), 1);
    assert.match(await teacher.locator("#memberContents").innerText(), /未知1号/);
    assert.match(await teacher.locator("#memberContents").innerText(), /在线/);
    await teacher.screenshot({ path: path.join(shots, "teacher-members-joined.png") });
    await teacher.locator("#membersDialog .dialog-close").click();
    await teacher.setViewportSize({ width: 1024, height: 700 });
    await teacher.getByRole("button", { name: "学生名单", exact: true }).click();
    await teacher.waitForSelector("#membersDialog[open]");
    const smallBox = await teacher.locator("#membersDialog").boundingBox();
    assert.ok(smallBox.width <= 1024 && smallBox.height <= 700);
    assert.equal(
      await teacher.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
      "the 1024px workbench must not overflow horizontally",
    );
    assert.equal(await teacher.locator(".member-policy-select").count(), 1);
    await teacher.screenshot({ path: path.join(shots, "teacher-members-1024.png") });
    await teacher.locator("#membersDialog .dialog-close").click();
    await student.setViewportSize({ width: 1024, height: 700 });
    const smallMedia = await student.locator("#media-panel").boundingBox();
    assert.ok(smallMedia.y < 300, "media bar remains in the upper workbench at 1024px");
    assert.equal(
      await student.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
      "the student workbench must not overflow horizontally at 1024px",
    );
    await student.screenshot({ path: path.join(shots, "student-1024.png") });
    console.log("GUI owner check passed", { data, shots });
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
