"use strict";
// Focused tests for the packaging-owned manual update lifecycle. Simulated
// dialogs/actions only; no installer or network.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createUpdateLifecycle } = require("./update-lifecycle.cjs");

function fakeDialog() {
  const calls = [];
  return {
    calls,
    showMessageBox: async (options) => {
      calls.push(options);
      return { response: 0 };
    },
  };
}

test("manual checks are single-flight and honest about busy/current/failure", async () => {
  let calls = 0;
  let release;
  const actions = {
    check: () =>
      new Promise((resolve) => {
        calls += 1;
        release = () =>
          resolve({ action: "enter", current: true, notice: "当前已是最新版本。" });
      }),
  };
  const dialog = fakeDialog();
  const lifecycle = createUpdateLifecycle({
    app: {},
    dialog,
    role: "teacher",
    dir: ".",
    actions,
    canUpdate: () => true,
  });
  const first = lifecycle.checkManual();
  const second = lifecycle.checkManual();
  assert.equal(first, second, "overlapping checks share one in-flight promise");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(typeof release, "function");
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(calls, 1);
  assert.equal(a.current, true);
  assert.equal(b.notice, "当前已是最新版本。");
  assert.equal(dialog.calls.length, 1);

  const busyDialog = fakeDialog();
  const busy = createUpdateLifecycle({
    app: {},
    dialog: busyDialog,
    role: "teacher",
    dir: ".",
    actions,
    canUpdate: () => false,
  });
  const busyResult = await busy.checkManual();
  assert.equal(busyResult.reason, "busy");
  assert.match(busyResult.notice, /课堂进行中/);
  assert.equal(calls, 1, "busy refusal never calls the updater");
});

test("a failing check reports an error notice instead of throwing", async () => {
  const dialog = fakeDialog();
  const lifecycle = createUpdateLifecycle({
    app: {},
    dialog,
    role: "student",
    dir: ".",
    canUpdate: () => true,
    actions: {
      check: async () => {
        throw new Error("feed unreachable");
      },
    },
  });
  const result = await lifecycle.checkManual();
  assert.equal(result.reason, "error");
  assert.match(result.notice, /检查更新失败：feed unreachable/);
  assert.equal(dialog.calls.length, 1);
  assert.equal(lifecycle.inFlight(), false);
});

test("the menu item delegates to the same single-flight check", async () => {
  let checks = 0;
  const lifecycle = createUpdateLifecycle({
    app: {},
    dialog: fakeDialog(),
    role: "teacher",
    dir: ".",
    canUpdate: () => true,
    actions: {
      check: async () => {
        checks += 1;
        return { action: "enter", current: true };
      },
    },
  });
  const item = lifecycle.menuItem();
  assert.equal(item.label, "检查更新…");
  item.click();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(checks, 1);
});
