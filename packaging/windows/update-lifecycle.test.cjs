"use strict";
// Single update controller: startup, manual, fail-closed classroom state,
// single-flight across every entry point.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createUpdateLifecycle } = require("./update-lifecycle.cjs");

process.env.UUUCLASS_TEST_NO_DIALOG = "1";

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

function lifecycleWith(actions, canUpdate) {
  return createUpdateLifecycle({
    app: {},
    dialog: fakeDialog(),
    role: "teacher",
    dir: ".",
    actions,
    canUpdate,
  });
}

test("startup uses the controller without requiring classroom state", async () => {
  let calls = 0;
  const lifecycle = lifecycleWith({
    check: async (options) => {
      calls += 1;
      assert.equal(options.manual, false);
      return { action: "enter", current: true };
    },
  });
  const result = await lifecycle.checkStartup();
  assert.equal(result.current, true);
  assert.equal(calls, 1);
});

test("manual checks fail closed when classroom state is unknown or active", async () => {
  let calls = 0;
  const actions = {
    check: async () => {
      calls += 1;
      return { action: "enter" };
    },
  };
  const unknown = await lifecycleWith(actions, undefined).checkManual();
  assert.equal(unknown.reason, "unknown-state");
  const busy = await lifecycleWith(actions, () => false).checkManual();
  assert.equal(busy.reason, "busy");
  assert.match(busy.notice, /课堂进行中/);
  assert.equal(calls, 0, "no updater call while unknown or busy");
});

test("manual checks run once when the product reports an idle classroom", async () => {
  globalThis.__uuuclassReserveUpdate = () => ({ prepareQuit: async () => true, release() {} });
  let calls = 0;
  let allowed = 0;
  const lifecycle = lifecycleWith(
    {
      check: async (options) => {
        calls += 1;
        assert.equal(options.manual, true);
        return { action: "enter", current: true, notice: "当前已是最新版本。" };
      },
    },
    () => {
      allowed += 1;
      return true;
    },
  );
  const result = await lifecycle.checkManual();
  assert.equal(result.current, true);
  assert.equal(calls, 1);
  assert.ok(allowed >= 1);
  delete globalThis.__uuuclassReserveUpdate;
});

test("startup and manual share one in-flight attempt", async () => {
  let release;
  let calls = 0;
  const lifecycle = lifecycleWith({
    check: () =>
      new Promise((resolve) => {
        calls += 1;
        release = () => resolve({ action: "enter", current: true });
      }),
  });
  const startup = lifecycle.checkStartup();
  const manual = lifecycle.checkManual();
  assert.equal(startup, manual);
  await new Promise((resolve) => setTimeout(resolve, 0));
  release();
  await startup;
  assert.equal(calls, 1);
});

test("the menu item delegates to the same manual controller", async () => {
  globalThis.__uuuclassReserveUpdate = () => ({ prepareQuit: async () => true, release() {} });
  let calls = 0;
  const lifecycle = lifecycleWith(
    {
      check: async () => {
        calls += 1;
        return { action: "enter", current: true };
      },
    },
    () => true,
  );
  const item = lifecycle.menuItem();
  assert.equal(item.label, "检查更新…");
  item.click();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls, 1);
  delete globalThis.__uuuclassReserveUpdate;
});

test("a failing check returns an honest error result", async () => {
  globalThis.__uuuclassReserveUpdate = () => ({ prepareQuit: async () => true, release() {} });
  const lifecycle = lifecycleWith(
    {
      check: async () => {
        throw new Error("feed down");
      },
    },
    () => true,
  );
  const result = await lifecycle.checkManual();
  assert.equal(result.reason, "error");
  assert.match(result.notice, /检查更新失败：feed down/);
  assert.equal(lifecycle.inFlight(), false);
  delete globalThis.__uuuclassReserveUpdate;
});


function fakeApp() {
  const handlers = {};
  return {
    handlers,
    quitCalled: false,
    once(event, handler) {
      handlers[event] = handler;
    },
    quit() {
      this.quitCalled = true;
    },
  };
}

test("manual restart fails closed before any update work without a reservation", async () => {
  const app = fakeApp();
  let checks = 0;
  const lifecycle = createUpdateLifecycle({
    app,
    dialog: fakeDialog(),
    role: "teacher",
    dir: ".",
    canUpdate: () => true,
    actions: {
      check: async () => {
        checks += 1;
        return { action: "restart" };
      },
    },
  });
  delete globalThis.__uuuclassReserveUpdate;
  const result = await lifecycle.checkManual();
  assert.equal(result.reason, "no-reservation");
  assert.equal(checks, 0, "no download starts without a reservation");
  assert.equal(app.quitCalled, false);
});

test("a reservation prepares shutdown, commits only on will-quit, and refuses otherwise", async () => {
  const app = fakeApp();
  const calls = [];
  const reservation = {
    prepareQuit: async () => true,
    release: () => calls.push("release"),
  };
  globalThis.__uuuclassReserveUpdate = () => reservation;
  const lifecycle = createUpdateLifecycle({
    app,
    dialog: fakeDialog(),
    role: "teacher",
    dir: ".",
    canUpdate: () => true,
    actions: {
      check: async () => ({
        action: "restart",
        commitShutdown: () => calls.push("commit"),
        cancelShutdown: () => calls.push("cancel"),
      }),
    },
  });
  const pending = lifecycle.checkManual();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(app.quitCalled, true);
  assert.ok(!calls.includes("commit"), "commit waits for the actual shutdown");
  app.handlers["will-quit"]();
  await pending;
  assert.ok(calls.includes("commit"));
  assert.ok(!calls.includes("cancel"));
  delete globalThis.__uuuclassReserveUpdate;

  const refusedApp = fakeApp();
  globalThis.__uuuclassReserveUpdate = () => ({
    prepareQuit: async () => false,
    release: () => calls.push("refused-release"),
  });
  const refused = createUpdateLifecycle({
    app: refusedApp,
    dialog: fakeDialog(),
    role: "teacher",
    dir: ".",
    canUpdate: () => true,
    actions: {
      check: async () => ({
        action: "restart",
        commitShutdown: () => calls.push("refused-commit"),
        cancelShutdown: () => calls.push("refused-cancel"),
      }),
    },
  });
  const outcome = await refused.checkManual();
  assert.equal(outcome.reason, "shutdown-refused");
  assert.ok(calls.includes("refused-cancel"));
  assert.ok(!calls.includes("refused-commit"));
  assert.equal(refusedApp.quitCalled, false);
  delete globalThis.__uuuclassReserveUpdate;
});
