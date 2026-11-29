const test = require("node:test");
const assert = require("node:assert/strict");
const { createUpdateHooks } = require("./update-hooks.cjs");

test("update hooks require idle state and release/cancel truthfully", async () => {
  let idle = false, prepared = 0, allow = true, cancelled = 0;
  const hooks = createUpdateHooks({
    canUpdate: () => idle,
    prepareQuit: async () => { prepared += 1; return allow; },
    onCancel: () => { cancelled += 1; },
  });
  assert.equal(hooks.canUpdate(), false);
  assert.equal(hooks.reserveUpdate(), null);
  idle = true;
  const reservation = hooks.reserveUpdate();
  assert.ok(reservation);
  assert.equal(hooks.canUpdate(), false);
  assert.equal(hooks.reserveUpdate(), null);
  allow = false;
  assert.equal(await reservation.prepareQuit(), false);
  assert.equal(prepared, 1);
  assert.equal(hooks.canUpdate(), true, "failed shutdown releases reservation");
  const second = hooks.reserveUpdate();
  allow = true;
  assert.equal(await second.prepareQuit(), true);
  assert.equal(await second.prepareQuit(), false, "one-shot reservation");
  assert.equal(hooks.canUpdate(), false, "reservation retained until terminal release");
  second.release();
  assert.equal(hooks.canUpdate(), true);
  assert.equal(cancelled, 2, "terminal release cancels the pending updater handoff");
  const third = hooks.reserveUpdate();
  third.release();
  assert.equal(hooks.canUpdate(), true);
});
