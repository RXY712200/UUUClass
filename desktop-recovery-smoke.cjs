const { _electron: electron } = require("playwright"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  assert = require("node:assert/strict");
(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-a-recovery-"));
  let app;
  const launch = async () => {
    app = await electron.launch({ args: [".", `--user-data-dir=${data}`] });
    const p = await app.firstWindow();
    await p.waitForFunction(
      () => typeof classroom !== "undefined" && typeof state !== "undefined",
    );
    return p;
  };
  const studentWindow = async (teacher) => {
    const next = app.waitForEvent("window");
    await teacher.evaluate(() => classroom.student());
    const p = await next;
    await p.waitForLoadState();
    await p.waitForFunction(() => typeof state !== "undefined");
    return p;
  };
  try {
    let teacher = await launch();
    assert.match(await teacher.title(), /教师端/);
    const labels = await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu().items.map((item) => item.label),
    );
    assert.deepEqual(labels, ["课堂", "编辑", "查看", "设置", "诊断", "统计", "帮助", "窗口"]);
    await teacher
      .getByRole("button", { name: "导入名单", exact: true })
      .click();
    assert.ok(await teacher.locator("#importDialog").isVisible());
    assert.match(
      await teacher.locator("#importDialog").innerText(),
      /不要表头/,
    );
    await teacher
      .locator("#importDialog")
      .getByRole("button", { name: "关闭", exact: true })
      .click();
    assert.equal(await teacher.locator("#controls .excel-import").count(), 0);
    assert.equal(await teacher.locator("#rosterNames").count(), 0);
    await teacher.evaluate(async () => {
      await classroom.act("create", { title: "恢复与竞态验证" });
      await classroom.act("publish", {
        title: "原练习",
        minutes: 100,
        html: "<h1>initial</h1>",
        css: "",
      });
      await update();
    });
    let student = await studentWindow(teacher);
    await student.locator("#studentId").fill("unmatched");
    await student.locator("#studentName").fill("示例未知");
    await student
      .getByRole("button", { name: "加入课堂", exact: true })
      .click();
    await student.waitForFunction(() => identityLabel === "未知1号" && !!e);
    await teacher.evaluate(() => update());
    await teacher
      .getByRole("button", { name: "学生名单", exact: true })
      .click();
    assert.match(
      await teacher.locator("#membersDialog").innerText(),
      /当前在线 1 人（已知 0，未知 1）/,
    );
    assert.match(
      await teacher.locator("#membersDialog").innerText(),
      /示例未知/,
    );
    await teacher
      .locator("#membersDialog")
      .getByRole("button", { name: "关闭", exact: true })
      .click();
    const identity = await student.evaluate(async () => {
      h.setValue("<h1>restored-private</h1>");
      await save("draft");
      return id;
    });
    await student.reload();
    await student.waitForFunction(() => !!id && !!e);
    await student.evaluate(async () => {
      h.setValue("<h1>after-reload</h1>");
      await save("draft");
    });
    assert.equal(
      await student.evaluate(() => e.drafts[id].html),
      "<h1>after-reload</h1>",
    );
    await app.close();
    teacher = await launch();
    student = await studentWindow(teacher);
    await student
      .getByRole("button", { name: "恢复此设备上次未知身份", exact: true })
      .click();
    await student.waitForFunction(
      (expected) => id === expected && !!e,
      identity,
    );
    assert.equal(
      await student.evaluate(() => h.getValue()),
      "<h1>after-reload</h1>",
    );
    // Delay a draft, queue submission, then publish a different exercise.
    await student.evaluate(() => {
      window.originalAct = act;
      window.gate = new Promise((resolve) => (window.releaseSave = resolve));
      act = async (op, args) => {
        if (op === "draft") await window.gate;
        return window.originalAct(op, args);
      };
      h.setValue("OLD QUEUED ANSWER");
      window.oldExercise = e.id;
      window.pendingSave = save("draft");
      save("submit");
    });
    await student.waitForFunction(() => saving && !!submitRequested);
    await teacher.evaluate(async () => {
      const s = await classroom.act("state"),
        e = s.classes.at(-1).exercises.at(-1);
      await classroom.act("stop", { exercise: e.id });
      await classroom.act("publish", {
        title: "新练习",
        minutes: 100,
        html: "NEW TEMPLATE",
        css: "",
      });
    });
    await student.evaluate(async () => {
      window.releaseSave();
      await window.pendingSave;
      act = window.originalAct;
      await update();
    });
    assert.equal(await student.evaluate(() => !!e.submissions[id]), false);
    assert.ok(
      await student.evaluate(() =>
        sessionStorage.getItem("pending:" + window.oldExercise + ":" + id),
      ),
    );
    assert.equal(await student.evaluate(() => h.getValue()), "NEW TEMPLATE");
    await student
      .getByRole("button", { name: "查看未提交暂存", exact: true })
      .click();
    assert.ok(
      (
        await student.locator("dialog:visible textarea").first().inputValue()
      ).includes("OLD QUEUED ANSWER"),
    );
    await student
      .locator("dialog:visible")
      .getByRole("button", { name: "关闭", exact: true })
      .click();
    assert.equal(await student.evaluate(() => h.getValue()), "NEW TEMPLATE");
    await teacher.evaluate(async () => {
      await update();
      correctionSource = {
        classroom: c.id,
        exercise: c.exercises[0].id,
        student: Object.keys(c.exercises[0].submissions)[0],
      };
    });
    await teacher
      .getByRole("button", { name: "空白模板", exact: true })
      .click();
    assert.equal(await teacher.evaluate(() => correctionSource), undefined);
    await teacher.evaluate(
      () =>
        (correctionSource = {
          classroom: "stale",
          exercise: "stale",
          student: "stale",
        }),
    );
    await teacher
      .getByRole("button", { name: "完整 HTML 模板", exact: true })
      .click();
    assert.equal(await teacher.evaluate(() => correctionSource), undefined);
    await teacher.evaluate(
      () =>
        (correctionSource = {
          classroom: "stale",
          exercise: "stale",
          student: "stale",
        }),
    );
    await teacher
      .getByRole("button", { name: "新建普通练习", exact: true })
      .click();
    assert.equal(await teacher.evaluate(() => correctionSource), undefined);
    await app.close();
    const file = path.join(data, "classroom.json");
    fs.writeFileSync(file, "synthetic-corruption");
    teacher = await launch();
    await teacher.waitForFunction(() =>
      document
        .getElementById("recoveryWarning")
        .textContent.includes("近期记录可能丢失"),
    );
    assert.equal(
      fs.readFileSync(file + ".corrupt", "utf8"),
      "synthetic-corruption",
    );
    console.log(
      JSON.stringify({
        ok: true,
        actualElectron: true,
        unknownResumeAcrossRestart: true,
        reloadSessionBinding: true,
        queuedSubmitDoesNotCrossExercise: true,
        unsyncedDraftRetainedLocally: true,
        correctionSourceReset: true,
        chineseRecoveryWarning: true,
        corruptEvidenceRetained: true,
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
