const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { Thumbnails } = require("./thumbnails.cjs");
function fixture(options = {}) {
  const windows = [];
  let renders = 0;
  class Window {
    constructor() {
      this.destroyed = false;
      this.webContents = {
        executeJavaScript: async () => {},
        setWindowOpenHandler() {},
        on() {},
        capturePage: async () => ({
          resize: () => ({ toDataURL: () => "data:image/png;base64,fixture" }),
        }),
      };
      windows.push(this);
    }
    async loadURL(url) {
      if (url === "about:blank") return;
      renders++;
      if (options.hang) await new Promise(() => {});
    }
    destroy() {
      this.destroyed = true;
    }
    isDestroyed() {
      return this.destroyed;
    }
  }
  const domain = {
    s: {
      classes: [
        {
          id: "c",
          exercises: [
            {
              id: "e",
              submissions: {
                a: { html: "<h1>one</h1>", css: "" },
                b: { html: "two", css: "" },
                c: { html: "three", css: "" },
              },
            },
          ],
        },
      ],
    },
  };
  return {
    engine: new Thumbnails(domain, {
      electron: {
        BrowserWindow: Window,
        session: {
          fromPartition: () => ({ webRequest: { onBeforeRequest() {} } }),
        },
      },
      timeoutMs: options.timeoutMs ?? 500,
      maxPending: options.maxPending ?? 240,
    }),
    windows,
    renders: () => renders,
    domain,
  };
}
test("thumbnail duplicates share exact pending promise and a single render", async () => {
  const f = fixture();
  const first = f.engine.get("c", "e", "a");
  for (let i = 0; i < 200; i++)
    assert.equal(f.engine.get("c", "e", "a"), first);
  await first;
  assert.equal(f.renders(), 1);
  assert.equal(f.engine.pending.size, 0);
  assert.equal(f.engine.peak, 1);
  await f.engine.get("c", "e", "b");
  assert.equal(f.windows.length, 1);
  assert.ok(f.domain.s.classes[0].exercises[0].submissions.a);
  f.engine.close();
  assert.ok(f.windows.every((w) => w.destroyed));
});
test("thumbnail timeout and bounded queue release windows and failed promises", async () => {
  const f = fixture({ hang: true, timeoutMs: 30, maxPending: 1 });
  const p = f.engine.get("c", "e", "a");
  await assert.rejects(f.engine.get("c", "e", "b"), /queue full/);
  await assert.rejects(p, /timed out/);
  assert.equal(f.engine.pending.size, 0);
  assert.ok(f.windows.every((w) => w.destroyed));
  await assert.rejects(f.engine.get("c", "e", "a"), /timed out/);
  f.engine.close();
  await assert.rejects(f.engine.get("c", "e", "c"), /closed/);
});
