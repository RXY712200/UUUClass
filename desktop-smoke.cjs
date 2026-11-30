const { _electron: electron } = require("playwright");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  assert = require("node:assert/strict");
(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-desktop-"));
  let app = await electron.launch({ args: [".", `--user-data-dir=${data}`, ...(process.env.UUUCLASS_NO_SANDBOX === "1" ? ["--no-sandbox", "--disable-gpu"] : [])], env: {...process.env, UUUCLASS_TEST_USER_DATA: data} });
  try {
    const teacher = await app.firstWindow();
    await teacher.setViewportSize({ width: 1440, height: 900 });
    await teacher.context().setOffline(true);
    await teacher.waitForFunction(
      () => typeof classroom !== "undefined" && typeof h !== "undefined",
    );
    await teacher.locator("#title").fill("本地教学演示");
    await teacher
      .getByRole("button", { name: "创建课堂", exact: true })
      .click();
    await teacher
      .getByRole("button", { name: "导入名单", exact: true })
      .click();
    await teacher.locator("#importDialog summary").click();
    await teacher.locator("#first").fill("202616010410000000001");
    await teacher.locator("#last").fill("202616010410000000003");
    await teacher
      .getByRole("button", { name: "生成学号范围（追加）", exact: true })
      .click();
    assert.ok(
      (await teacher.locator("#roster").inputValue()).includes(
        "202616010410000000002",
      ),
    );
    await teacher.locator("#file").setInputFiles({
      name: "synthetic-roster.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("001\n002"),
    });
    await teacher.waitForFunction(
      () => document.getElementById("roster").value === "001\n002",
    );
    await teacher
      .getByRole("button", { name: "保存名单", exact: true })
      .click();
    await teacher.locator("#importDialog summary").click();
    await teacher
      .locator("#importDialog")
      .getByRole("button", { name: "关闭", exact: true })
      .click();
    await teacher
      .getByRole("button", { name: "发起签到", exact: true })
      .click();
    const ExcelJS = require("exceljs");
    const rosterBook = new ExcelJS.Workbook(),
      rosterSheet = rosterBook.addWorksheet("名单");
    rosterSheet.addRow(["001", "示例学生甲"]);
    rosterSheet.addRow(["002", null]);
    rosterSheet.addRow([null, "示例学生乙"]);
    await teacher
      .getByRole("button", { name: "导入名单", exact: true })
      .click();
    await teacher.locator("#excelRoster").setInputFiles({
      name: "synthetic-roster.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from(await rosterBook.xlsx.writeBuffer()),
    });
    await teacher.waitForFunction(
      () => c?.students?.["001"]?.name === "示例学生甲",
    );
    await teacher
      .locator("#importDialog")
      .getByRole("button", { name: "关闭", exact: true })
      .click();
    await teacher.locator("#title").fill("练习：设置标题颜色");
    await teacher.evaluate(() => {
      h.setValue("<h1>课堂练习</h1>");
      s.setValue("");
    });
    await teacher
      .getByRole("button", { name: "发布练习", exact: true })
      .click();
    await teacher
      .getByRole("button", { name: "打开学生端", exact: true })
      .click();
    let windows = app.windows();
    while (windows.length < 2) {
      await new Promise((r) => setTimeout(r, 100));
      windows = app.windows();
    }
    const student = windows[1];
    await student.waitForLoadState();
    await student.setViewportSize({ width: 1440, height: 900 });
    await student
      .getByRole("button", { name: "加入课堂", exact: true })
      .click();
    await student.waitForSelector("#studentJoinDialog[open]");
    await student.locator("#joinStudentId").fill("001");
    await student.locator("#joinStudentName").fill("示例学生甲");
    await student.locator("#joinNow").click();
    await student.waitForFunction(() => id === "001" && e);
    await student
      .getByRole("button", { name: "确认签到", exact: true })
      .click();
    const unknownWindow = app.waitForEvent("window");
    await teacher.evaluate(() => classroom.student());
    const unmatched = await unknownWindow;
    await unmatched.waitForLoadState();
    await unmatched
      .getByRole("button", { name: "加入课堂", exact: true })
      .click();
    await unmatched.waitForSelector("#studentJoinDialog[open]");
    await unmatched.locator("#joinStudentId").fill("999");
    await unmatched.locator("#joinStudentName").fill("未匹配示例");
    await unmatched.locator("#joinNow").click();
    await unmatched.waitForFunction(() => identityLabel === "未知1号");
    await unmatched
      .getByRole("button", { name: "确认签到", exact: true })
      .click();
    await unmatched.evaluate(async () => {
      h.setValue("<h1>未知学生的作品</h1>");
      s.setValue("");
      await save("submit");
    });
    await unmatched.waitForFunction(() => Boolean(e?.submissions[id]));
    await student.evaluate(async () => {
      h.setValue("first draft");
      const pending = save("draft");
      h.setValue("newer edit");
      await pending;
      if (!dirty) throw Error("Save acknowledgment erased newer edits");
      await save("draft");
    });
    await student.locator("#externalCSS").check();
    await student.locator("#cssFilename").fill("style.css");
    await student.evaluate(async () => {
      h.setValue(
        '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="style.css"></head><body><h1>我的课堂练习</h1><p>使用 CSS 设置文字颜色与间距。</p><script>parent.hacked=true</script></body></html>',
      );
      s.setValue("h1{color:#286449;margin:24px} p{margin:24px;color:#555}");
      await save("draft");
    });
    await student
      .getByRole("button", { name: "提交作答", exact: true })
      .click();
    await student
      .waitForFunction(() => Boolean(e?.submissions[id]))
      .catch(async (error) => {
        console.error(
          await student.evaluate(() => ({
            error: document.getElementById("error").textContent,
            id,
            dirty,
            saving,
            exercise: e,
          })),
        );
        throw error;
      });
    assert.equal(
      await student.evaluate(async () => {
        try {
          await classroom.act("end");
          return false;
        } catch {
          return true;
        }
      }),
      true,
    );
    await teacher.waitForTimeout(1500);
    assert.equal(await teacher.locator("#gallery article").count(), 4);
    await teacher
      .getByRole("button", { name: "查看源码与网页" })
      .first()
      .click();
    await teacher.waitForTimeout(500);
    const preview = teacher.frames().find((f) => f.url() === "about:srcdoc");
    assert.ok(preview, "preview frame exists");
    assert.equal(
      await preview.evaluate(() => typeof window.classroom),
      "undefined",
    );
    assert.equal(await teacher.evaluate(() => window.hacked), undefined);
    await teacher.evaluate(() => window.scrollTo(0, 0));
    await teacher.screenshot({ path: "workbench-evidence.png" });
    await teacher.locator("#gallery").scrollIntoViewIfNeeded();
    await teacher.waitForTimeout(500);
    await teacher.screenshot({ path: "desktop-evidence.png", fullPage: false });
    await teacher.evaluate(async () => {
      const state = await classroom.act("state"),
        c = state.classes[0],
        e = c.exercises[0];
      await classroom.act("stop", { exercise: e.id });
      await classroom.act("publish", {
        title: "Correction",
        minutes: 1,
        html: e.submissions["001"].html,
        css: "",
        source: { classroom: c.id, student: "001", exercise: e.id },
      });
      await classroom.act("end");
    });
    await teacher.evaluate(async () => {
      await classroom.act("create", { title: "课堂作品展示" });
      const ids = Array.from({ length: 120 }, (_, i) =>
        String(i + 1).padStart(3, "0"),
      );
      await classroom.act("roster", { text: ids.join(",") });
      await classroom.act("publish", {
        title: "网页布局练习",
        minutes: 3,
        html: "",
        css: "",
      });
      const state = await classroom.act("state");
      const exercise = state.classes.at(-1).exercises[0].id;
      for (const id of ids) {
        await classroom.act("join", { id, token: id });
        await classroom.act("submit", {
          id,
          token: id,
          exercise,
          html:
            '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="style.css"></head><body><h1>作品 ' +
            id +
            "</h1><div>网页渲染内容</div></body></html>",
          cssMode: "external",
          cssFilename: "style.css",
          css: "h1 {color:navy}",
        });
      }
    });
    await teacher.waitForFunction(
      () =>
        document.querySelectorAll("#gallery article").length === 120 &&
        Object.keys(e.submissions).length === 120,
    );
    await teacher.evaluate(() =>
      document.querySelector("#gallery article:last-child").scrollIntoView(),
    );
    await teacher.waitForFunction(
      () => {
        const img = document.querySelector("#gallery article:last-child img");
        return img && img.complete && img.naturalWidth === 1280 && img.naturalHeight === 720;
      },
      {},
      { timeout: 180000 },
    );
    await teacher.evaluate(() =>
      document.querySelector("#gallery article:first-child").scrollIntoView(),
    );
    await teacher.waitForFunction(
      () => {
        const img = document.querySelector("#gallery article:first-child img");
        return img && img.complete && img.naturalWidth === 1280 && img.naturalHeight === 720;
      },
      {},
      { timeout: 180000 },
    );
    assert.equal(
      await teacher.evaluate(() => document.querySelector("#gallery article:last-child")?.dataset.thumbnailSource),
      "rendered",
      "a submission without a student thumbnail uses the teacher fallback",
    );
    const measurement = await teacher.evaluate(() => ({
      items: document.querySelectorAll("#gallery article").length,
      activePreviewDocuments: [
        ...document.querySelectorAll("#gallery iframe"),
      ].filter((f) => f.srcdoc).length,
    }));
    measurement.memory = await app.evaluate(({ app }) =>
      app.getAppMetrics().map((m) => ({ type: m.type, memory: m.memory })),
    );
    fs.writeFileSync(
      "gallery-measurements.json",
      JSON.stringify(measurement, null, 2),
    );
    assert.equal(measurement.items, 120);
    await teacher.screenshot({ path: "gallery-120-evidence.png" });
    await app.close();
    app = await electron.launch({ args: [".", `--user-data-dir=${data}`, ...(process.env.UUUCLASS_NO_SANDBOX === "1" ? ["--no-sandbox", "--disable-gpu"] : [])], env: {...process.env, UUUCLASS_TEST_USER_DATA: data} });
    const restarted = await app.firstWindow();
    await restarted.waitForFunction(() => typeof classroom !== "undefined");
    const restored = await restarted.evaluate(() => classroom.act("state"));
    assert.equal(restored.classes.length, 2);
    assert.equal(
      Object.keys(restored.classes[1].exercises[0].submissions).length,
      120,
    );
    assert.deepEqual(restored.classes[1].sessions, {});
    console.log(
      "PASS: actual Electron teacher/student, attendance, publish, immutable submission, denied student teacher action, gallery, correction and classroom end",
    );
  } finally {
    await app.close();
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
