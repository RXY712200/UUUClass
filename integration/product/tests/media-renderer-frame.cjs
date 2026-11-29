const { _electron: electron } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  const root = path.resolve(__dirname, "../../..");
  const data = fs.mkdtempSync(path.join(root, ".media-renderer-data-"));
  const evidence = path.join(root, "evidence/final-product/gui-owner");
  fs.mkdirSync(evidence, { recursive: true });
  const app = await electron.launch({
    args: [path.join(__dirname, "media-renderer-main.cjs"), "--no-sandbox", "--disable-gpu"],
    cwd: root,
    env: {...process.env, MEDIA_TEST_DATA: data},
  });
  try {
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.waitForFunction(() => document.getElementById("media-panel"));
    const view = {
      state: "assigned", mode: "formal", broadcast: "broadcast-test", broadcastGeneration: 1,
      mustStop: false, assignment: {worker: "worker-test", generation: 1, appId: "app-test"},
      privateBinding: {
        classroomId: "class", sessionId: "session", participantId: "participant",
        broadcastId: "broadcast-test", broadcastGeneration: 1,
        subscriptionGeneration: 1, workerGeneration: 1,
      },
    };
    await app.evaluate(({ BrowserWindow }, payload) => {
      const win = globalThis.__win || BrowserWindow.getAllWindows()[0];
      win.webContents.send("uuu-media-state-v1", payload);
    }, view);
    const frame = {
      key: "frame-test", generation: 1, decodedOrdinal: 1,
      width: 1920, height: 1080, bgra: new Uint8Array(1920 * 1080 * 4).fill(20),
    };
    await app.evaluate(({ BrowserWindow }, payload) => {
      const win = globalThis.__win || BrowserWindow.getAllWindows()[0];
      win.webContents.send("uuu-media-frame-v1", payload);
    }, frame);
    await page.waitForFunction(() => {
      const canvas = document.getElementById("teacher-screen-canvas");
      return canvas && canvas.hidden === false;
    }, null, { timeout: 5000 });
    const ack = await app.evaluate(() => ({ count: globalThis.__mediaAck, key: globalThis.__mediaAckKey }));
    assert.equal(ack.count, 1, "the first valid frame must be acknowledged");
    assert.equal(ack.key, "frame-test");
    assert.equal(await page.locator("#mediaStatus").innerText(), "正在观看教师屏幕");
    assert.equal(await page.locator("#media-panel").getAttribute("data-state"), "playing");
    await page.screenshot({ path: path.join(evidence, "remote-renderer-first-frame.png") });

    await app.evaluate(({ BrowserWindow }, payload) => {
      const win = globalThis.__win || BrowserWindow.getAllWindows()[0];
      win.webContents.send("uuu-media-state-v1", payload);
    }, {...view, mustStop: true, assignment: null, state: "stopped", receiverStatus: "stopped"});
    await page.waitForFunction(() => document.getElementById("teacher-screen-canvas").hidden === true);
    await app.evaluate(({ BrowserWindow }, payload) => {
      const win = globalThis.__win || BrowserWindow.getAllWindows()[0];
      win.webContents.send("uuu-media-frame-v1", payload);
    }, {...frame, key: "frame-late", generation: 2});
    await page.waitForTimeout(400);
    const lateAck = await app.evaluate(() => ({count: globalThis.__mediaAck, key: globalThis.__mediaAckKey}));
    assert.equal(lateAck.count, 2, "late frames must be acknowledged even when rejected");
    assert.equal(lateAck.key, "frame-late");
    assert.equal(await page.evaluate(() => document.getElementById("teacher-screen-canvas").hidden), true);
    console.log("remote renderer first-frame check passed", { data, ack });
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
