const { _electron: electron } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  const root = process.cwd();
  const data = fs.mkdtempSync(path.join(root, ".statistics-gui-"));
  let app;
  try {
    const launch = async () => {
      app = await electron.launch({
        args: [".", "--no-transport", "--no-sandbox", "--disable-gpu"],
        cwd: root,
        env: {...process.env, UUUCLASS_TEST_USER_DATA: data},
      });
      const page = await app.firstWindow();
      await page.waitForFunction(() => typeof classroom !== "undefined");
      await app.evaluate(({dialog}) => {
        globalThis.__statsPrompts = 0;
        const original = dialog.showMessageBox.bind(dialog);
        dialog.showMessageBox = async (...args) => {
          const options = args.at(-1) || {};
          if (options.title === "保存学生统计") {
            globalThis.__statsPrompts += 1;
            return {response: 1};
          }
          return original(...args);
        };
      });
      return page;
    };
    let teacher = await launch();
    await teacher.locator("#title").fill("空课堂");
    await teacher.getByRole("button", { name: "创建课堂", exact: true }).click();
    await teacher.waitForFunction(() => c?.title === "空课堂");
    await teacher.getByRole("button", { name: "结束课堂", exact: true }).click();
    await teacher.waitForTimeout(700);
    assert.equal(await app.evaluate(() => globalThis.__statsPrompts), 0, "empty classroom must not prompt");
    await teacher.locator("#title").fill("真实课堂");
    await teacher.getByRole("button", { name: "创建课堂", exact: true }).click();
    await teacher.waitForFunction(() => c?.title === "真实课堂");
    const studentPromise = app.waitForEvent("window");
    await teacher.getByRole("button", { name: "打开学生端", exact: true }).click();
    const student = await studentPromise;
    await student.waitForFunction(() => typeof classroom !== "undefined");
    await student.getByRole("button", { name: "加入课堂", exact: true }).click();
    await student.waitForSelector("#studentJoinDialog[open]");
    await student.locator("#joinStudentId").fill("001");
    await student.locator("#joinStudentName").fill("真实学生");
    await student.locator("#joinNow").click();
    await student.waitForFunction(() => !!id);
    await teacher.getByRole("button", { name: "结束课堂", exact: true }).click();
    await teacher.waitForFunction(() => !c);
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(await app.evaluate(() => globalThis.__statsPrompts), 1, "real participation must prompt once");
    await app.close();
    teacher = await launch();
    assert.match(await teacher.locator("#status").innerText(), /上一课堂已结束/);
    assert.equal(await app.evaluate(() => globalThis.__statsPrompts), 0, "restart with only history starts without a prompt");
    console.log("empty/real statistics prompt GUI check passed", { data });
  } finally {
    await app?.close().catch(() => {});
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
