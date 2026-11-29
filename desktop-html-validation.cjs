const { _electron: electron } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const removeLast = (text, value) => text.slice(0, text.lastIndexOf(value)) + text.slice(text.lastIndexOf(value) + value.length);

const valid = `<!DoCtYpE   html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <title>结构课</title>
    <style>h1 { color: #234; }</style>
  </head>
  <body>
    <h1 data-kind="valid">VALID_MARKER</h1>
    <!-- <body>fake</body> -->
    <script>const fake = "<head>";</script>
  </body>
</html>`;

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  const root = process.cwd();
  const data = fs.mkdtempSync(path.join(root, ".html-validation-"));
  const evidence = path.join(root, "evidence/final-product/gui-owner");
  fs.mkdirSync(evidence, { recursive: true });
  let app;
  try {
    app = await electron.launch({
      args: [".", "--no-transport", "--no-sandbox", "--disable-gpu"],
      cwd: root,
      env: {...process.env, UUUCLASS_TEST_USER_DATA: data},
    });
    const teacher = await app.firstWindow();
    await teacher.waitForFunction(() => typeof classroom !== "undefined");
    await teacher.locator("#title").fill("HTML 结构验证");
    await teacher.getByRole("button", { name: "创建课堂", exact: true }).click();
    await teacher.waitForFunction(() => Boolean(c) && !c.ended);

    async function srcdoc(page, html) {
      await page.evaluate((source) => {
        h.setValue(source);
        preview();
      }, html);
      await page.waitForTimeout(80);
      return page.evaluate(() => document.getElementById("preview").srcdoc);
    }
    for (const invalid of [
      "plain text only",
      "<h1>fragment only</h1>",
      removeLast(valid, "</body>"),
      removeLast(valid, "</head>"),
    ]) {
      const doc = await srcdoc(teacher, invalid);
      assert.match(doc, /预览不可用/, doc.slice(0, 300));
      assert.doesNotMatch(doc, /plain text only|fragment only|VALID_MARKER/);
    }
    await teacher.screenshot({ path: path.join(evidence, "html-validation-invalid.png") });
    const validDoc = await srcdoc(teacher, valid);
    assert.match(validDoc, /VALID_MARKER/);
    assert.doesNotMatch(validDoc, /预览不可用/);
    const teacherFrame = () => teacher.frames().find((frame) => frame !== teacher.mainFrame() && frame.url() === "about:srcdoc");
    assert.match(await teacherFrame().locator("h1").innerText(), /VALID_MARKER/);
    await teacher.locator("#refresh").click();
    await teacher.locator("#refresh").click();
    assert.match(await teacherFrame().locator("h1").innerText(), /VALID_MARKER/, "manual refresh recovers the current preview");
    const expandedWidth = (await teacher.locator(".html-editor .CodeMirror").boundingBox()).width;
    await teacher.locator("#togglePreview").uncheck();
    await teacher.waitForFunction(() => document.getElementById("preview").offsetParent === null);
    const collapsedWidth = (await teacher.locator(".html-editor .CodeMirror").boundingBox()).width;
    assert.ok(collapsedWidth > expandedWidth, `${expandedWidth} -> ${collapsedWidth}`);
    assert.equal(await teacher.evaluate(() => document.getElementById("preview").srcdoc), "");
    await teacher.evaluate(() => h.setValue("plain text while collapsed"));
    assert.equal(await teacher.evaluate(() => document.getElementById("preview").srcdoc), "", "collapsed preview does not auto-render");
    await teacher.locator("#togglePreview").check();
    await teacher.waitForFunction(() => document.getElementById("preview").offsetParent !== null);
    assert.match(await teacher.evaluate(() => document.getElementById("preview").srcdoc), /预览不可用/);
    const transition = await srcdoc(teacher, removeLast(valid, "</body>"));
    assert.match(transition, /预览不可用/);
    const restored = await srcdoc(teacher, valid);
    assert.match(restored, /VALID_MARKER/);
    await teacher.screenshot({ path: path.join(evidence, "html-validation-teacher.png") });

    const published = await teacher.evaluate(async () => {
      h.setValue(`<!doctype html><html><head><title>练习</title></head><body><h1>起始</h1></body></html>`);
      s.setValue("");
      return act("publish", {
        title: "HTML 结构练习",
        minutes: 5,
        html: h.getValue(),
        css: "",
        cssMode: "internal",
        cssFilename: "",
        startMode: "custom",
      });
    });
    assert.ok(published);
    const studentPromise = app.waitForEvent("window");
    await teacher.getByRole("button", { name: "打开学生端", exact: true }).click();
    const student = await studentPromise;
    await student.waitForFunction(() => typeof classroom !== "undefined");
    await student.getByRole("button", { name: "加入课堂", exact: true }).click();
    await student.waitForSelector("#studentJoinDialog[open]");
    await student.locator("#joinStudentId").fill("001");
    await student.locator("#joinStudentName").fill("结构学生");
    await student.locator("#joinNow").click();
    await student.waitForFunction(() => !!id && !!e);
    await student.locator("#togglePreview").check();
    await student.waitForFunction(() => document.getElementById("preview").offsetParent !== null);
    await student.waitForFunction(() => document.getElementById("preview").srcdoc.includes("起始"));
    await student.waitForTimeout(150);
    const initialFrame = student.frames().find((frame) => frame !== student.mainFrame() && frame.url() === "about:srcdoc");
    assert.ok(initialFrame, "initial student preview frame exists");
    assert.match(await initialFrame.locator("body").innerText(), /起始/);
    const studentInvalid = await srcdoc(student, "student plain text");
    assert.match(studentInvalid, /预览不可用/);
    await student.evaluate(() => save("draft"));
    const savedHtml = await student.evaluate(() => e.drafts[id].html);
    assert.equal(savedHtml, "student plain text", "draft storage keeps the authored source");
    await student.screenshot({ path: path.join(evidence, "html-validation-student-invalid.png") });
    const studentValid = await srcdoc(student, valid);
    assert.match(studentValid, /VALID_MARKER/);
    assert.doesNotMatch(studentValid, /预览不可用/);
    const previewFrame = student.frames().find((frame) => frame !== student.mainFrame() && frame.url() === "about:srcdoc");
    assert.ok(previewFrame, "student preview frame exists");
    assert.match(await previewFrame.locator("h1").innerText(), /VALID_MARKER/);
    await student.locator("#refresh").click();
    await student.locator("#refresh").click();
    assert.match(await student.frames().find((frame) => frame !== student.mainFrame() && frame.url() === "about:srcdoc").locator("h1").innerText(), /VALID_MARKER/);
    await student.locator("#togglePreview").uncheck();
    await student.waitForFunction(() => document.getElementById("preview").offsetParent === null);
    await student.locator("#togglePreview").check();
    await student.waitForFunction(() => document.getElementById("preview").offsetParent !== null);
    assert.match(await student.frames().find((frame) => frame !== student.mainFrame() && frame.url() === "about:srcdoc").locator("h1").innerText(), /VALID_MARKER/);
    await student.locator("#preview").scrollIntoViewIfNeeded();
    await student.waitForTimeout(200);
    await student.locator("#preview").screenshot({ path: path.join(evidence, "html-validation-student-preview.png") });
    await student.screenshot({ path: path.join(evidence, "html-validation-student.png") });
    console.log("HTML structure validation GUI check passed", { data });
  } finally {
    await app?.close().catch(() => {});
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
