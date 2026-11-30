const { _electron: electron } = require("playwright");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const { configPath } = require("./maintenance.cjs");

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-r3-client-"));
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync("owner-local-test", salt, 32, { N: 16384, r: 8, p: 1 });
  fs.writeFileSync(configPath(data), JSON.stringify({
    enabled: true, salt: salt.toString("base64"), hash: hash.toString("base64"), N: 16384, r: 8, p: 1,
  }), { mode: 0o600 });
  let app;
  try {
    app = await electron.launch({
      args: [".", `--user-data-dir=${data}`, "--no-sandbox", "--disable-gpu"],
      env: { ...process.env, UUUCLASS_TEST_USER_DATA: data, UUUCLASS_NO_SANDBOX: "1" },
    });
    const teacher = await app.firstWindow();
    await teacher.waitForFunction(() => typeof classroom !== "undefined" && typeof h !== "undefined");
    await teacher.locator("#title").fill("客户端闭环课堂");
    await teacher.getByRole("button", { name: "创建课堂", exact: true }).click();
    await teacher.evaluate(async () => {
      await classroom.act("roster", { text: "001" });
      await classroom.act("publish", { title: "拖放练习", minutes: 10, html: "<!doctype html><html><head><meta charset=\"utf-8\"></head><body><h1>初始</h1></body></html>", css: "" });
      await update();
    });
    assert.equal(
      await teacher.evaluate(() => document.querySelectorAll("#controls > details.control-group").length),
      4,
      "teacher controls are grouped into four practical sections",
    );
    assert.equal(
      await teacher.evaluate(() => document.querySelector('#controls > details[data-group="other"] #records') !== null),
      true,
      "history/records are in the other group",
    );

    const pending = app.waitForEvent("window");
    await teacher.getByRole("button", { name: "打开学生端", exact: true }).click();
    const student = await pending;
    await student.waitForFunction(() => typeof classroom !== "undefined" && typeof h !== "undefined");

    const droppedHtml = "<!doctype html><html><head><meta charset=\"utf-8\"><title>drop</title></head><body><h1>拖放打开</h1></body></html>";
    await student.evaluate((html) => {
      const file = new File([html], "drop-open.html", { type: "text/html" });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      document.getElementById("answer").dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
    }, droppedHtml);
    await student.waitForFunction(() => h.getValue().includes("拖放打开"));

    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";
    await student.evaluate(async (base64) => {
      const blob = await (await fetch("data:image/png;base64," + base64)).blob();
      const file = new File([blob], "drop-image.png", { type: "image/png" });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      document.getElementById("localImage").dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
    }, png);
    await student.waitForFunction(() => document.getElementById("imageViewer")?.open === true);

    await teacher.evaluate(async () => {
      await classroom.act("join", { id: "001", token: "t" });
      const current = e;
      await classroom.act("submit", {
        id: "001",
        token: "t",
        exercise: current.id,
        html: "<!doctype html><html><head><meta charset=\"utf-8\"></head><body><h1>画廊稳定</h1></body></html>",
        css: "",
      });
      await update();
    });
    await teacher.waitForFunction(() => {
      const card = document.querySelector("#gallery article");
      return card?.dataset.thumbnailSource === "rendered";
    }, null, {timeout: 10000});
    await teacher.evaluate(() => {
      window.__galleryCard = document.querySelector("#gallery article");
      window.__galleryKey = document.getElementById("gallery").dataset.key;
    });
    await teacher.waitForTimeout(2200);
    assert.equal(
      await teacher.evaluate(() => document.querySelector("#gallery article") === window.__galleryCard),
      true,
      "ordinary polling does not rebuild an unchanged gallery card",
    );
    assert.equal(
      await teacher.evaluate(() => document.getElementById("gallery").dataset.key === window.__galleryKey),
      true,
      "ordinary polling keeps the gallery key stable",
    );

    await student.evaluate(() => showStudentMaintenanceDialog());
    const maintenance = student.locator('dialog:has-text("本机维护")');
    await maintenance.locator('input[type="password"]').fill("owner-local-test");
    await maintenance.getByRole("button", { name: "启用本机维护", exact: true }).click();
    await student.waitForFunction(async () => (await classroom.studentMaintenanceStatus()).localActive === true);
    await maintenance.locator('input[type="password"]').fill("owner-local-test");
    await maintenance.getByRole("button", { name: "退出本机维护", exact: true }).click();
    await student.waitForFunction(async () => (await classroom.studentMaintenanceStatus()).localActive === false);

    console.log(JSON.stringify({
      ok: true, actualElectron: true, groupedControls: true, sourceDrop: true,
      imageDrop: true, localMaintenanceToggleRevoke: true,
      galleryCardStable: true, galleryKeyStable: true,
    }));
  } finally {
    await app?.close().catch(() => {});
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
