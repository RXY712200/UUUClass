const { BrowserWindow, session } = require("electron");
// A single renderer serializes gallery rasterization; only immutable submissions are accepted.
class Thumbnails {
  constructor(domain) {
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
    const work = this.queue.then(async () => {
      if (this.cache.has(key)) return this.cache.get(key);
      this.active++;
      this.peak = Math.max(this.peak, this.active);
      const w = new BrowserWindow({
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
      w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      w.webContents.on("will-navigate", (event) => event.preventDefault());
      try {
        const policy =
          "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'";
        const html = `<meta http-equiv="Content-Security-Policy" content="${policy}"><style>${answer.css.replace(/<\/style/gi, "")}</style>${answer.html}`;
        const escape = (s) =>
          s
            .replaceAll("&", "&amp;")
            .replaceAll('"', "&quot;")
            .replaceAll("<", "&lt;");
        await w.loadURL(
          "data:text/html;charset=utf-8," +
            encodeURIComponent(
              `<iframe sandbox="" style="border:0;width:100vw;height:100vh;position:fixed;inset:0" srcdoc="${escape(html)}"></iframe>`,
            ),
        );
        await new Promise((r) => setTimeout(r, 60));
        const bitmap = await w.webContents.capturePage();
        const result = {
          image: bitmap.resize({ width: 320, height: 180 }).toDataURL(),
          status: "rendered",
        };
        this.cache.set(key, result);
        if (this.cache.size > 106)
          this.cache.delete(this.cache.keys().next().value);
        return result;
      } finally {
        w.destroy();
        this.active--;
      }
    });
    this.queue = work.catch(() => {});
    return work;
  }
}
module.exports = { Thumbnails };
