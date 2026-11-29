const { _electron: electron } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const submitted = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>缩略图</title><style>h1{color:#1b6f5a} p{color:#345}</style></head><body><h1>学生端缩略图作品</h1>${Array.from({length: 80}, (_, i) => `<p>内容 ${i}</p>`).join("")}</body></html>`;

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  const root = process.cwd();
  const data = fs.mkdtempSync(path.join(root, ".thumbnail-upload-"));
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
    await teacher.locator("#title").fill("缩略图课堂");
    await teacher.getByRole("button", { name: "创建课堂", exact: true }).click();
    await teacher.waitForFunction(() => Boolean(c));
    await teacher.evaluate(async () => {
      await classroom.act("importRoster", {records: [{id: "001", name: "学生甲"}]});
      await classroom.act("publish", {title: "缩略图练习", minutes: 10, html: BUILTIN_HTML, css: ""});
      await update();
    });
    const pending = app.waitForEvent("window");
    await teacher.getByRole("button", { name: "打开学生端", exact: true }).click();
    const student = await pending;
    await student.waitForFunction(() => typeof classroom !== "undefined");
    await student.getByRole("button", { name: "加入课堂", exact: true }).click();
    await student.waitForSelector("#studentJoinDialog[open]");
    await student.locator("#joinStudentId").fill("001");
    await student.locator("#joinStudentName").fill("学生甲");
    await student.locator("#joinNow").click();
    await student.waitForFunction(() => !!id && !!e);
    const saved = await student.evaluate(async (html) => {
      h.setValue(html);
      await save("submit");
      return {html: e.submissions[id]?.html, version: e.submissions[id]?.version};
    }, submitted);
    assert.equal(saved.html, submitted);
    assert.ok(saved.version >= 1);
    const probe = await student.evaluate(async () => await classroom.uploadSubmissionThumbnail({
      exercise: e.id,
      version: e.submissions[id].version,
      html: e.submissions[id].html,
      css: e.submissions[id].css,
      cssMode: e.submissions[id].cssMode,
      cssFilename: e.submissions[id].cssFilename,
    }));
    console.log("thumbnail probe", probe);
    await teacher.waitForTimeout(2000);
    console.log("teacher gallery", await teacher.evaluate(() => ({
      revision: c?.thumbnailRevision,
      source: document.querySelector("#gallery article")?.dataset.thumbnailSource,
      text: document.querySelector("#gallery article")?.innerText,
      cards: document.querySelectorAll("#gallery article").length,
    })));
    await teacher.waitForFunction(() => {
      const card = document.querySelector("#gallery article");
      return card?.dataset.thumbnailSource === "uploaded";
    }, null, {timeout: 15000});
    const thumb = await teacher.evaluate(() => {
      const card = document.querySelector("#gallery article img");
      return {source: card?.closest("article")?.dataset.thumbnailSource, src: card?.src, width: card?.naturalWidth, height: card?.naturalHeight, text: card?.closest("article")?.innerText};
    });
    assert.equal(thumb.source, "uploaded");
    assert.match(thumb.src, /^data:image\/(png|jpeg);base64,/);
    assert.ok(thumb.src.length < 180 * 1024 * 1.4, `thumbnail bytes ${thumb.src.length}`);
    assert.match(thumb.text, /学生端缩略图已接收/);
    assert.equal(thumb.width, 1280);
    assert.equal(thumb.height, 720);
    // A malformed/optional companion must not replace or reject the canonical source.
    const rejected = await student.evaluate(async () => classroom.uploadSubmissionThumbnail({
      exercise: e.id,
      version: e.submissions[id].version,
      html: "fragment without document structure",
      css: "",
      cssMode: "internal",
      cssFilename: "",
    }));
    assert.equal(rejected.ok, false);
    assert.equal(await student.evaluate(() => e.submissions[id].html), submitted);
    await teacher.screenshot({ path: path.join(evidence, "thumbnail-uploaded-gallery.png") });
    console.log("distributed thumbnail check passed", { data, thumb: {source: thumb.source, bytes: thumb.src.length} });
  } finally {
    await app?.close().catch(() => {});
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
