const { _electron: electron } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const large = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>大作品</title><style>p{margin:6px}</style></head>
<body><h1>大提交作品</h1>${Array.from({length: 160}, (_, i) => `<p>第 ${i} 段用于撑高预览与作品卡片，保持侧栏稳定。</p>`).join("")}</body></html>`;

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  const root = process.cwd();
  const data = fs.mkdtempSync(path.join(root, ".sidebar-layout-"));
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
    await teacher.locator("#title").fill("侧栏稳定性课堂");
    await teacher.getByRole("button", { name: "创建课堂", exact: true }).click();
    await teacher.waitForFunction(() => Boolean(c));
    await teacher.evaluate(async () => {
      await classroom.act("importRoster", {records: [{id: "001", name: "甲"}, {id: "002", name: "乙"}]});
      await classroom.act("publish", {title: "大作品练习", minutes: 10, html: BUILTIN_HTML, css: ""});
      await update();
    });
    const height = () => teacher.locator("#controls").boundingBox();
    const initial = await height();
    assert.ok(initial.height >= 600, JSON.stringify(initial));
    const openStudent = async (id, name) => {
      const before = new Set(app.windows());
      await teacher.getByRole("button", { name: "打开学生端", exact: true }).click();
      let page = null;
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline && !page) {
        page = app.windows().find((item) => !before.has(item) && item.url().includes("index.html"));
        if (!page) await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.ok(page, "student BrowserWindow opens");
      await page.waitForFunction(() => typeof classroom !== "undefined");
      await page.getByRole("button", { name: "加入课堂", exact: true }).click();
      await page.waitForSelector("#studentJoinDialog[open]");
      await page.locator("#joinStudentId").fill(id);
      await page.locator("#joinStudentName").fill(name);
      await page.locator("#joinNow").click();
      await page.waitForFunction(() => !!id && !!e);
      return page;
    };
    const first = await openStudent("001", "甲");
    await first.evaluate(async (html) => { h.setValue(html); await save("submit"); }, large);
    const second = await openStudent("002", "乙");
    await second.evaluate(async (html) => { h.setValue(html); await save("submit"); }, large);
    await teacher.waitForFunction(() => document.querySelectorAll("#gallery article").length === 2);
    await teacher.waitForTimeout(400);
    const withGallery = await height();
    assert.ok(Math.abs(withGallery.height - initial.height) <= 2, `${initial.height} -> ${withGallery.height}`);
    await teacher.screenshot({ path: path.join(evidence, "sidebar-gallery-large.png") });
    await teacher.getByRole("button", { name: "查看源码与网页", exact: true }).first().click();
    await teacher.waitForTimeout(400);
    const withPreview = await height();
    assert.ok(Math.abs(withPreview.height - initial.height) <= 2, `${initial.height} -> ${withPreview.height}`);
    assert.equal(await teacher.evaluate(() => document.body.scrollWidth <= document.documentElement.clientWidth), true);
    await teacher.getByRole("button", { name: "复制为纠错练习", exact: true }).first().click();
    await teacher.waitForTimeout(200);
    const withCorrection = await height();
    assert.ok(Math.abs(withCorrection.height - initial.height) <= 2, `${initial.height} -> ${withCorrection.height}`);
    const native = await app.evaluate(({BrowserWindow}) => {
      const win = BrowserWindow.getAllWindows().find((item) => item.getTitle().includes("教师端"));
      win.setContentSize(1000, 650);
      return win.getContentBounds();
    });
    await teacher.waitForTimeout(300);
    const small = await height();
    assert.ok(small.height > 500 && small.height < initial.height, `${small.height}`);
    assert.equal(await teacher.evaluate(() => document.getElementById("controls").scrollHeight >= document.getElementById("controls").clientHeight), true);
    await teacher.screenshot({ path: path.join(evidence, "sidebar-native-small.png") });
    console.log("teacher sidebar layout check passed", { data, initial: initial.height, small: small.height, native });
  } finally {
    await app?.close().catch(() => {});
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
