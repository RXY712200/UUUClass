const { _electron: electron } = require("playwright"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const EXTERNAL =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="lesson.css"></head><body><h1>甲的作品</h1></body></html>';
const NO_REFERENCE =
  '<!doctype html><html><head><meta charset="utf-8"><title>没有引用</title></head><body><h1>乙的作品</h1></body></html>';
const LEGACY =
  '<!doctype html><html><head><meta charset="utf-8"><title>旧格式</title></head><body><h1>丙的作品</h1></body></html>';
async function previewFrame(page, marker) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const frame = page.frames().find((item) => item.url() === "about:srcdoc");
    if (frame) {
      const text = await frame
        .evaluate(
          () => document.readyState + "|" + (document.body?.textContent || ""),
        )
        .catch(() => "");
      if (text.includes("complete") && text.includes(marker)) return frame;
    }
    await page.waitForTimeout(100);
  }
  throw Error("sandboxed preview frame did not load: " + marker);
}
(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-review-"));
  let app;
  try {
    // First session: build a classroom whose submissions become history.
    app = await electron.launch({ args: [".", `--user-data-dir=${data}`, ...(process.env.UUUCLASS_NO_SANDBOX === "1" ? ["--no-sandbox", "--disable-gpu"] : [])], env: {...process.env, UUUCLASS_TEST_USER_DATA: data} });
    let teacher = await app.firstWindow();
    await teacher.waitForFunction(
      () => typeof classroom !== "undefined" && typeof state !== "undefined",
    );
    const history = await teacher.evaluate(
      async ({ external, noReference, legacy }) => {
        await classroom.act("create", { title: "历史课堂" });
        await classroom.act("importRoster", {
          records: [
            { id: "001", name: "示例甲" },
            { id: "002", name: "示例乙" },
            { id: "003", name: "示例丙" },
          ],
        });
        await classroom.act("publish", {
          title: "外部样式练习",
          minutes: 30,
          html: external,
          css: "",
          cssPolicy: "choice",
        });
        const state = await classroom.act("state"),
          c = state.classes.at(-1),
          e = c.exercises.at(-1);
        await classroom.act("join", { id: "001", token: "t1" });
        await classroom.act("submit", {
          id: "001",
          token: "t1",
          exercise: e.id,
          html: external,
          css: "h1{color:navy}",
          cssMode: "external",
          cssFilename: "lesson.css",
        });
        await classroom.act("join", { id: "002", token: "t2" });
        await classroom.act("submit", {
          id: "002",
          token: "t2",
          exercise: e.id,
          html: noReference,
          css: "h1{color:green}",
          cssMode: "external",
          cssFilename: "lesson.css",
        });
        await classroom.act("join", { id: "003", token: "t3" });
        await classroom.act("submit", {
          id: "003",
          token: "t3",
          exercise: e.id,
          html: legacy,
          css: "h1{color:purple}",
        });
        await classroom.act("stop", { exercise: e.id });
        await classroom.act("end");
        await classroom.act("create", { title: "当前课堂" });
        return { classroom: c.id, exercise: e.id };
      },
      { external: EXTERNAL, noReference: NO_REFERENCE, legacy: LEGACY },
    );
    await app.close();

    // Rewrite one stored answer in the pre-named-CSS format: real legacy data
    // has no cssMode/cssFilename fields at all.
    const file = path.join(data, "classroom.json");
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    const stored = saved.classes[0].exercises[0].submissions["003"];
    delete stored.cssMode;
    delete stored.cssFilename;
    stored.css = "h1{color:purple}";
    fs.writeFileSync(file, JSON.stringify(saved));

    // Second session reviews the historical submissions from the reloaded store.
    app = await electron.launch({ args: [".", `--user-data-dir=${data}`, ...(process.env.UUUCLASS_NO_SANDBOX === "1" ? ["--no-sandbox", "--disable-gpu"] : [])], env: {...process.env, UUUCLASS_TEST_USER_DATA: data} });
    teacher = await app.firstWindow();
    await teacher.waitForFunction(
      () => typeof classroom !== "undefined" && typeof state !== "undefined",
    );
    await teacher.evaluate(async () => {
      await classroom.act("create", { title: "纠错课堂" });
      await update();
    });
    await teacher
      .getByRole("button", { name: "浏览课堂历史", exact: true })
      .click();
    const card = teacher
      .locator("#records article")
      .filter({ hasText: "历史课堂" });
    assert.equal(
      await card.getByRole("button", { name: /复制为纠错练习/ }).count(),
      3,
      "every historical submission exposes the correction copy action",
    );

    // Historical review applies HTML, named CSS, filename and provenance.
    await card.getByRole("button", { name: /批阅 .*001/ }).click();
    await teacher.waitForFunction(
      () => document.getElementById("reviewDiagnostics").textContent.length > 0,
    );
    const reviewed = await teacher.evaluate(() => ({
      html: h.getValue(),
      css: s.getValue(),
      filename: document.getElementById("cssFilename").value,
      external: document.getElementById("externalCSS").checked,
      legacy: legacyPreviewCSS,
      policy: document.getElementById("cssPolicy").value,
      source: correctionSource,
      title: document.getElementById("exerciseTitle").textContent,
      diagnostics: document.getElementById("reviewDiagnostics").textContent,
    }));
    assert.match(reviewed.html, /甲的作品/);
    assert.equal(reviewed.css, "h1{color:navy}");
    assert.equal(reviewed.filename, "lesson.css");
    assert.equal(reviewed.external, true);
    assert.equal(reviewed.legacy, false);
    assert.equal(reviewed.source, undefined);
    assert.match(reviewed.title, /历史课堂 \/ 外部样式练习 \/ 001/);
    assert.match(reviewed.diagnostics, /未发现可诊断的问题/);
    assert.ok(!reviewed.diagnostics.includes("提示："));
    await teacher.waitForFunction(() =>
      document.getElementById("preview").srcdoc.includes("甲的作品"),
    );
    const frame = await previewFrame(teacher, "甲的作品");
    await frame.waitForFunction(
      () => {
        const heading = document.querySelector("h1");
        return heading && getComputedStyle(heading).color === "rgb(0, 0, 128)";
      },
      null,
      { timeout: 5000 },
    );

    // Missing named reference is reported as a warning, not a failure.
    await card.getByRole("button", { name: /批阅 .*002/ }).click();
    await teacher.waitForFunction(() =>
      document
        .getElementById("reviewDiagnostics")
        .textContent.includes("没有引用 lesson.css"),
    );
    const warning = await teacher.evaluate(() => ({
      diagnostics: document.getElementById("reviewDiagnostics").textContent,
      filename: document.getElementById("cssFilename").value,
    }));
    assert.match(warning.diagnostics, /提示：/);
    assert.ok(!warning.diagnostics.includes("问题："));
    assert.equal(warning.filename, "lesson.css");

    // Legacy snapshots keep their injected-CSS rendering.
    await card.getByRole("button", { name: /批阅 .*003/ }).click();
    await teacher.waitForFunction(() =>
      document
        .getElementById("reviewDiagnostics")
        .textContent.includes("旧格式作答"),
    );
    const legacy = await teacher.evaluate(() => ({
      legacy: legacyPreviewCSS,
      external: document.getElementById("externalCSS").checked,
      css: s.getValue(),
      filename: document.getElementById("cssFilename").value,
    }));
    assert.equal(legacy.legacy, true);
    assert.equal(legacy.external, true);
    assert.equal(legacy.css, "h1{color:purple}");
    assert.equal(legacy.filename, "");
    const legacyFrame = await previewFrame(teacher, "丙的作品");
    await legacyFrame.waitForFunction(
      () => {
        const heading = document.querySelector("h1");
        return heading && getComputedStyle(heading).color === "rgb(128, 0, 128)";
      },
      null,
      { timeout: 5000 },
    );

    // Historical copy carries the submission mode, filename and provenance.
    await card.getByRole("button", { name: /复制为纠错练习/ }).nth(1).click();
    const copied = await teacher.evaluate(() => ({
      source: correctionSource,
      filename: document.getElementById("cssFilename").value,
      css: s.getValue(),
      policy: document.getElementById("cssPolicy").value,
      external: document.getElementById("externalCSS").checked,
      title: document.getElementById("title").value,
    }));
    assert.deepEqual(copied.source, {
      classroom: history.classroom,
      exercise: history.exercise,
      student: "002",
    });
    assert.equal(copied.filename, "lesson.css");
    assert.equal(copied.css, "h1{color:green}");
    assert.equal(copied.policy, "external");
    assert.equal(copied.external, true);
    assert.equal(copied.title, "纠错练习");

    await teacher
      .getByRole("button", { name: "发布练习", exact: true })
      .click();
    await teacher
      .waitForFunction(() => state.classes.at(-1).exercises.length === 1)
      .catch(async (error) => {
        console.error(
          await teacher.evaluate(
            () => document.getElementById("error").textContent,
          ),
        );
        throw error;
      });
    const published = await teacher.evaluate(() => {
      const c = state.classes.at(-1),
        e = c.exercises.at(-1);
      return {
        source: e.source,
        css: e.css,
        cssFilename: e.cssFilename,
        cssPolicy: e.cssPolicy,
        html: e.html,
      };
    });
    assert.deepEqual(published.source, {
      classroom: history.classroom,
      exercise: history.exercise,
      student: "002",
    });
    assert.equal(published.css, "h1{color:green}");
    assert.equal(published.cssFilename, "lesson.css");
    assert.equal(published.cssPolicy, "external");
    assert.match(published.html, /乙的作品/);

    // Students receive the exercise but never the provenance or source names.
    const waiting = app.waitForEvent("window");
    await teacher.evaluate(() => classroom.student());
    const student = await waiting;
    await student.waitForLoadState();
    await student.waitForFunction(() => typeof state !== "undefined");
    await student
      .getByRole("button", { name: "加入课堂", exact: true })
      .click();
    await student.waitForSelector("#studentJoinDialog[open]");
    await student.locator("#joinStudentId").fill("999");
    await student.locator("#joinStudentName").fill("旁听学生");
    await student.locator("#joinNow").click();
    await student.waitForFunction(() => !!id && !!e);
    const view = await student.evaluate(() => classroom.act("state"));
    const text = JSON.stringify(view);
    assert.ok(!text.includes('"source"'), "student view must not expose source");
    assert.ok(!text.includes("示例甲"), "student view must not expose source names");
    assert.ok(
      !text.includes(history.classroom),
      "student view must not expose the source classroom",
    );
    const exercise = view.classes.at(-1).exercises.at(-1);
    assert.equal(exercise.cssFilename, "lesson.css");
    assert.equal(exercise.cssPolicy, "external");
    console.log(
      JSON.stringify({
        ok: true,
        actualElectron: true,
        historicalReviewMetadata: true,
        historicalCorrectionCopy: true,
        namedCssReferenceWarning: true,
        legacyRenderingPreserved: true,
        provenancePreserved: true,
        studentAnonymity: true,
        reviewedCssRendered: true,
      }),
    );
  } finally {
    if (app) await app.close().catch(() => {});
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
