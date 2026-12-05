const { buildPreviewDocument } = require("./preview.js");
// A single renderer serializes gallery rasterization; only immutable submissions are accepted.
class Thumbnails {
  constructor(domain, options = {}) {
    const { BrowserWindow, session } = options.electron || require("electron");
    this.BrowserWindow = BrowserWindow;
    this.timeoutMs = options.timeoutMs ?? 10000;
    this.maxPending = options.maxPending ?? 240;
    this.windows = new Set();
    this.pending = new Map();
    this.closed = false;
    session
      .fromPartition("thumbnail-isolation")
      .webRequest.onBeforeRequest((details, callback) =>
        callback({
          cancel:
            !details.url.startsWith("data:") &&
            !details.url.startsWith("about:"),
        }),
      );
    this.domain = domain;
    this.queue = Promise.resolve();
    this.cache = new Map();
    this.active = 0;
    this.peak = 0;
  }
  get(classroom, exercise, student) {
    const c = this.domain.s.classes.find((c) => c.id === classroom),
      e = c?.exercises.find((e) => e.id === exercise),
      answer = e?.submissions[student];
    if (!answer) return Promise.reject(Error("Submission unavailable"));
    const key = [classroom, exercise, student].join(":");
    if (this.cache.has(key)) return Promise.resolve(this.cache.get(key));
    if (this.closed) return Promise.reject(Error("Thumbnail service closed"));
    if (this.pending.has(key)) return this.pending.get(key);
    if (this.pending.size >= this.maxPending)
      return Promise.reject(Error("Thumbnail queue full"));
    const work = this.queue.then(async () => {
      if (this.closed) throw Error("Thumbnail service closed");
      if (this.cache.has(key)) return this.cache.get(key);
      let w = this.renderer;
      if (!w || w.isDestroyed()) {
        w = new this.BrowserWindow({
          show: false,
          useContentSize: true,
          width: 1280,
          height: 720,
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            partition: "thumbnail-isolation",
          },
        });
        this.renderer = w;
        this.windows.add(w);
        w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        w.webContents.on("will-navigate", (event) => event.preventDefault());
      }
      this.active++;
      this.peak = Math.max(this.peak, this.active);
      let timer,
        completed = false;
      try {
        const rendering = (async () => {
          await w.loadURL(
            "data:text/html;charset=utf-8," +
              encodeURIComponent("<!doctype html><meta charset=utf-8>"),
          );
          const script = `new Promise(resolve=>{const frame=document.createElement("iframe");frame.setAttribute("sandbox","");frame.style.cssText="border:0;width:100vw;height:100vh;position:fixed;inset:0";frame.onload=()=>resolve();frame.srcdoc=(${buildPreviewDocument.toString()})(${JSON.stringify(answer.html)},${JSON.stringify(answer.css)},${JSON.stringify(answer.cssMode || "legacy")},${JSON.stringify(answer.cssFilename || "")});document.body.replaceChildren(frame);})`;
          await w.webContents.executeJavaScript(script);
          await new Promise((r) => setTimeout(r, 60));
          const bitmap = await w.webContents.capturePage();
          const result = {
            image: bitmap.resize({ width: 320, height: 180 }).toDataURL(),
            status: "rendered",
          };
          if (this.closed || w.isDestroyed())
            throw Error("Thumbnail render cancelled");
          // Clear the submitted document after capture, while keeping the isolated
          // renderer available for the next queued immutable submission.
          await w.loadURL("about:blank");
          this.cache.set(key, result);
          if (this.cache.size > 120)
            this.cache.delete(this.cache.keys().next().value);
          return result;
        })();
        const result = await Promise.race([
          rendering,
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(Error("Thumbnail render timed out")),
              this.timeoutMs,
            );
          }),
        ]);
        completed = true;
        return result;
      } finally {
        clearTimeout(timer);
        if (!completed || this.closed) {
          if (!w.isDestroyed()) w.destroy();
          this.windows.delete(w);
          if (this.renderer === w) this.renderer = null;
        }
        this.active--;
      }
    });
    const pending = work.finally(() => {
      if (this.pending.get(key) === pending) this.pending.delete(key);
    });
    this.pending.set(key, pending);
    this.queue = pending.catch(() => {});
    return pending;
  }
  close() {
    this.closed = true;
    for (const w of this.windows) if (!w.isDestroyed()) w.destroy();
    this.cache.clear();
  }
}
module.exports = { Thumbnails };
