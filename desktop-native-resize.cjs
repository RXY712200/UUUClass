const { _electron: electron } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  const root = process.cwd();
  const data = fs.mkdtempSync(path.join(root, ".native-gui-data-"));
  const other = fs.mkdtempSync(path.join(root, ".native-gui-other-"));
  const evidence = path.join(root, "evidence/final-product/gui-owner");
  fs.mkdirSync(evidence, { recursive: true });
  const { Classroom } = require(path.join(root, "domain.cjs"));
  const seeded = new Classroom(path.join(data, "classroom.json"));
  seeded.act("create", { title: "GUI 验收课堂" });
  seeded.act("joinUnknown", { token: "seed-token", claimedId: "999", claimedName: "旁听学生" });
  seeded.act("end");
  let app;
  try {
    app = await electron.launch({
      args: [".", "--no-transport", "--no-sandbox", "--disable-gpu", `--user-data-dir=${other}`],
      cwd: root,
      env: {...process.env, UUUCLASS_TEST_USER_DATA: data},
    });
    const teacher = await app.firstWindow();
    await teacher.waitForFunction(() => typeof classroom !== "undefined");
    assert.equal(await app.evaluate(({app}) => app.getPath("userData")), data, "env test data path owns the session");
    assert.equal(fs.existsSync(path.join(other, "classroom.json")), false, "ignored CLI data path stays empty");
    const initialStatus = await teacher.locator("#status").innerText();
    assert.match(initialStatus, /上一课堂已结束/, initialStatus);
    assert.doesNotMatch(initialStatus, /GUI 验收课堂|旁听学生|未知1号/);
    assert.equal((await teacher.locator("#participantNotices").innerText()).trim(), "");
    assert.equal((await teacher.locator("#exerciseTitle").innerText()).trim(), "暂无进行中的课堂");
    await teacher.getByRole("button", { name: "浏览课堂历史", exact: true }).click();
    const history = await teacher.locator("#records").innerText();
    assert.match(history, /GUI 验收课堂/);
    await teacher.screenshot({ path: path.join(evidence, "native-history-ended.png") });

    await teacher.locator("#title").fill("新的当前课堂");
    await teacher.getByRole("button", { name: "创建课堂", exact: true }).click();
    await teacher.waitForFunction(() => c?.title === "新的当前课堂");
    const freshStatus = await teacher.locator("#status").innerText();
    assert.match(freshStatus, /新的当前课堂/);
    assert.doesNotMatch(freshStatus, /旁听学生|未知1号|GUI 验收课堂/);
    assert.equal((await teacher.locator("#exerciseTitle").innerText()).trim(), "尚未发布练习");

    const content = await app.evaluate(({BrowserWindow}) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.setContentSize(1000, 650);
      return win.getContentBounds();
    });
    await teacher.waitForFunction(({width, height}) => innerWidth <= width + 2 && innerHeight <= height + 2, content);
    const small = await teacher.evaluate(() => ({
      innerWidth, innerHeight,
      answer: document.getElementById("answer").getBoundingClientRect().toJSON(),
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    assert.ok(small.answer.width > 550, JSON.stringify(small));
    assert.ok(small.scrollWidth <= small.clientWidth + 2, JSON.stringify(small));
    await teacher.screenshot({ path: path.join(evidence, "native-teacher-1000x650.png") });

    await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1200, 800));
    await teacher.waitForTimeout(250);
    const wide = await teacher.evaluate(() => ({
      innerWidth, innerHeight,
      answer: document.getElementById("answer").getBoundingClientRect().toJSON(),
    }));
    assert.ok(wide.answer.width > small.answer.width + 100, `${small.answer.width} -> ${wide.answer.width}`);
    await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].maximize());
    await teacher.waitForFunction(() => innerWidth > 1200);
    const maximized = await teacher.evaluate(() => ({
      innerWidth, innerHeight,
      answer: document.getElementById("answer").getBoundingClientRect().toJSON(),
    }));
    assert.ok((await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].isMaximized())) === true);
    assert.ok(maximized.answer.width >= wide.answer.width);
    await teacher.screenshot({ path: path.join(evidence, "native-teacher-maximized.png") });
    await app.evaluate(({BrowserWindow}) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.unmaximize();
      win.setContentSize(1100, 720);
    });
    await teacher.waitForFunction(() => innerWidth <= 1102);
    assert.equal(await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].isMaximized()), false);

    const studentPromise = app.waitForEvent("window");
    await teacher.getByRole("button", { name: "打开学生端", exact: true }).click();
    const student = await studentPromise;
    await student.waitForFunction(() => typeof classroom !== "undefined");
    const studentContent = await app.evaluate(({BrowserWindow}) => {
      const wins = BrowserWindow.getAllWindows();
      const win = wins.find((item) => item.getTitle().includes("学生端")) || wins[wins.length - 1];
      win.setContentSize(1000, 650);
      return win.getContentBounds();
    });
    await student.waitForFunction(({width, height}) => innerWidth <= width + 2 && innerHeight <= height + 2, studentContent);
    const studentSmall = await student.evaluate(() => ({
      innerWidth, innerHeight,
      answer: document.getElementById("answer").getBoundingClientRect().toJSON(),
      media: document.getElementById("media-panel").getBoundingClientRect().toJSON(),
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    assert.ok(studentSmall.answer.width > 500, JSON.stringify(studentSmall));
    assert.ok(studentSmall.media.width > 500, JSON.stringify(studentSmall));
    assert.ok(studentSmall.scrollWidth <= studentSmall.clientWidth + 2, JSON.stringify(studentSmall));
    await student.screenshot({ path: path.join(evidence, "native-student-1000x650.png") });
    await app.evaluate(({BrowserWindow}) => {
      const wins = BrowserWindow.getAllWindows();
      (wins.find((item) => item.getTitle().includes("学生端")) || wins[wins.length - 1]).maximize();
    });
    await student.waitForFunction(() => innerWidth > 1000);
    await student.screenshot({ path: path.join(evidence, "native-student-maximized.png") });
    console.log("native resize/history/isolation check passed", { data, other });
  } finally {
    await app?.close().catch(() => {});
    fs.rmSync(data, { recursive: true, force: true });
    fs.rmSync(other, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
