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

    const actualSource = path.join(data, "actual-source.html");
    const actualImage = path.join(process.cwd(), "evidence/final-product/gui-owner/thumbnail-uploaded-gallery.png");
    fs.writeFileSync(actualSource, "<!doctype html><html><head><meta charset=\"utf-8\"></head><body><h1>actual path</h1></body></html>");
    const actualPath = await student.evaluate(async ([source, image]) => {
      const opened = await classroom.openLocalSource(source);
      const saved = await classroom.saveLocalSource({
        filePath: source,
        html: opened.content.replace("actual path", "actual path saved"),
        css: "",
        cssMode: "internal",
        cssFilename: "",
      });
      const picture = await classroom.readLocalImage(image);
      return {openedPath: opened.path, savedPath: saved.path, picture: Boolean(picture?.dataUrl)};
    }, [actualSource, actualImage]);
    assert.equal(actualPath.openedPath, actualSource);
    assert.equal(actualPath.savedPath, actualSource);
    assert.equal(actualPath.picture, true);
    assert.match(fs.readFileSync(actualSource, "utf8"), /actual path saved/);

    const droppedHtml = "<!doctype html><html><head><meta charset=\"utf-8\"><title>drop</title></head><body><h1>拖放打开</h1></body></html>";
    await student.locator("#localOpen").click();
    await student.waitForSelector(".file-entry-dialog[open] .file-drop-zone");
    const sourceZoneText = await student.locator(".file-entry-dialog[open] .file-drop-zone").innerText();
    assert.match(sourceZoneText, /点击选择文件或将文件拖到这里/, "source drop area is visibly available");
    assert.match(sourceZoneText, /5MB/, "source drop area shows its format/size hint");
    assert.equal(
      await student.locator(".file-entry-dialog[open] .file-drop-zone").evaluate((node) => getComputedStyle(node).borderStyle),
      "dashed",
      "source drop area is visibly dashed",
    );
    await student.evaluate((html) => {
      const dialog = [...document.querySelectorAll(".file-entry-dialog")].find((item) => item.open);
      const file = new File([html], "drop-open.html", { type: "text/html" });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      dialog.querySelector(".file-drop-zone").dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
    }, droppedHtml);
    await student.waitForFunction(() => h.getValue().includes("拖放打开"));
    await student.waitForFunction(() => !document.querySelector(".file-entry-dialog[open]"));

    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";
    await student.locator("#localImage").click();
    await student.waitForSelector(".file-entry-dialog[open] .file-drop-zone");
    const imageZoneText = await student.locator(".file-entry-dialog[open] .file-drop-zone").innerText();
    assert.match(imageZoneText, /点击选择文件或将文件拖到这里/, "image drop area is visibly available");
    assert.match(imageZoneText, /40MB/, "image drop area shows its format/size hint");
    assert.equal(
      await student.locator(".file-entry-dialog[open] .file-drop-zone").evaluate((node) => getComputedStyle(node).borderStyle),
      "dashed",
      "image drop area is visibly dashed",
    );
    await student.evaluate(async (base64) => {
      const blob = await (await fetch("data:image/png;base64," + base64)).blob();
      const file = new File([blob], "drop-image.png", { type: "image/png" });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      const dialog = [...document.querySelectorAll(".file-entry-dialog")].find((item) => item.open);
      dialog.querySelector(".file-drop-zone").dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
    }, png);
    await student.waitForFunction(() => document.getElementById("imageViewer")?.open === true);
    await student.evaluate(() => document.getElementById("imageViewer").close());

    await student.locator("#joinClassButton").click();
    await student.waitForSelector("#studentJoinDialog[open] .file-drop-zone");
    const joinZoneText = await student.locator("#studentJoinDialog .file-drop-zone").innerText();
    assert.match(joinZoneText, /点击选择文件或将文件拖到这里/, "join drop area is visibly available");
    assert.match(joinZoneText, /64KB/, "join drop area shows its format/size hint");
    assert.equal(
      await student.locator("#studentJoinDialog .file-drop-zone").evaluate((node) => getComputedStyle(node).borderStyle),
      "dashed",
      "join drop area is visibly dashed",
    );
    await student.locator("#studentJoinDialog").getByRole("button", { name: "关闭", exact: true }).click();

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
    assert.equal(await student.evaluate(async () => (await classroom.studentMaintenanceStatus()).localUntil), undefined);
    await maintenance.locator('input[type="password"]').fill("owner-local-test");
    await maintenance.getByRole("button", { name: "退出本机维护", exact: true }).click();
    await student.waitForFunction(async () => (await classroom.studentMaintenanceStatus()).localActive === false);
    await student.evaluate(async () => classroom.authenticateStudentMaintenance("owner-local-test"));
    await teacher.evaluate(async () => { await classroom.act("end"); });
    await student.waitForFunction(async () => (await classroom.studentMaintenanceStatus()).localActive === false);

    console.log(JSON.stringify({
      ok: true, actualElectron: true, groupedControls: true, sourceDrop: true,
      imageDrop: true, visibleDropZones: true, localMaintenanceToggleRevoke: true,
      galleryCardStable: true, galleryKeyStable: true, maintenanceClearedOnClassEnd: true,
      nativePathRoute: true,
    }));
  } finally {
    await app?.close().catch(() => {});
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
