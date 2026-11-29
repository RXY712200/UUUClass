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
    removeListener(event, handler) {
      if (handlers[event] === handler) delete handlers[event];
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
        commitShutdown: () => {
          calls.push("commit");
          return true;
        },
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


test("prevented quit, watchdog and failed commit return a cancelled outcome", async () => {
  async function scenario(handlerOverride, timeout = 8000) {
    const app = fakeApp();
    const calls = [];
    globalThis.__uuuclassReserveUpdate = () => ({
      valid: async () => true,
      prepareQuit: async () => true,
      release: () => calls.push("release"),
    });
    const lifecycle = createUpdateLifecycle({
      app,
      dialog: fakeDialog(),
      role: "teacher",
      dir: ".",
      canUpdate: () => true,
      shutdownTimeoutMs: timeout,
      actions: {
        check: async () => {
          const result = {
            action: "restart",
            commitShutdown: () => {
              calls.push("commit");
              return handlerOverride === "commit-false" ? false : true;
            },
            cancelShutdown: () => calls.push("cancel"),
          };
          if (handlerOverride === "missing") delete result.commitShutdown;
          return result;
        },
      },
    });
    const pending = lifecycle.checkManual();
    await new Promise((resolve) => setTimeout(resolve, 30));
    if (handlerOverride === "prevented") app.handlers["will-quit"]({ defaultPrevented: true });
    if (handlerOverride === "commit-false") app.handlers["will-quit"]({ defaultPrevented: false });
    if (handlerOverride === "missing") {
      const result = await pending;
      delete globalThis.__uuuclassReserveUpdate;
      return { result, calls, app };
    }
    const result = await pending;
    delete globalThis.__uuuclassReserveUpdate;
    return { result, calls, app };
  }

  const prevented = await scenario("prevented");
  assert.equal(prevented.result.action, "enter");
  assert.equal(prevented.result.reason, "shutdown-cancelled");
  assert.ok(prevented.calls.includes("cancel"));
  assert.ok(!prevented.calls.includes("commit"));

  const timeout = await scenario(null, 40);
  assert.equal(timeout.result.reason, "shutdown-timeout");
  assert.ok(timeout.calls.includes("cancel"));
  assert.equal(timeout.app.handlers["will-quit"], undefined, "stale listener removed");
  assert.ok(timeout.calls.includes("release"));

  const failed = await scenario("commit-false");
  assert.equal(failed.result.reason, "shutdown-commit-failed");
  assert.ok(failed.calls.includes("cancel"));

  const missing = await scenario("missing");
  assert.equal(missing.result.reason, "missing-handoff");
  assert.equal(missing.app.quitCalled, false);
  assert.ok(missing.calls.includes("cancel"));
});


test("early manual refusals display one notice and missing callbacks release", async () => {
  const previous = process.env.UUUCLASS_TEST_NO_DIALOG;
  delete process.env.UUUCLASS_TEST_NO_DIALOG;
  const dialog = fakeDialog();
  const busy = createUpdateLifecycle({
    app: fakeApp(), dialog, role: "teacher", dir: ".", canUpdate: () => false,
  });
  const busyResult = await busy.checkManual();
  assert.equal(busyResult.reason, "busy");
  assert.equal(dialog.calls.length, 1);
  const unknown = createUpdateLifecycle({ app: fakeApp(), dialog, role: "teacher", dir: "." });
  const unknownResult = await unknown.checkManual();
  assert.equal(unknownResult.reason, "unknown-state");
  assert.equal(dialog.calls.length, 2);

  const released = [];
  globalThis.__uuuclassReserveUpdate = () => ({
    valid: async () => true, prepareQuit: async () => true, release: () => released.push("release"),
  });
  const app = fakeApp();
  const missing = createUpdateLifecycle({
    app, dialog, role: "teacher", dir: ".", canUpdate: () => true,
    actions: { check: async () => ({ action: "restart", commitShutdown: () => true }) },
  });
  const result = await missing.checkManual();
  assert.equal(result.reason, "missing-handoff");
  assert.equal(app.quitCalled, false);
  assert.ok(released.includes("release"));
  delete globalThis.__uuuclassReserveUpdate;
  if (previous === undefined) delete process.env.UUUCLASS_TEST_NO_DIALOG;
  else process.env.UUUCLASS_TEST_NO_DIALOG = previous;
});
