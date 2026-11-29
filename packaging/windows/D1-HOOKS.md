# D1 integration hooks required by packaging

The packaged layer cannot edit shared product source. One controller is created
by `entry.cjs` and exposed as `globalThis.__uuuclassUpdates`; D1 must use that
same instance (no second controller, no own update gate). Until D1 integrates the
menu item, no manual entry point exists in the packaged app (the previous
timer-based menu mutation and global accelerator were removed).

## 1. Single-instance ownership

`entry.cjs` owns `app.requestSingleInstanceLock()` before the update gate and sets
`UUUCLASS_PACKAGED_ENTRY=1`. Shared `main.cjs` currently calls the lock again; in
the same process it is inert, but make ownership explicit:

```js
// main.cjs (D1)
if (!process.env.UUUCLASS_PACKAGED_ENTRY && !app.requestSingleInstanceLock())
  app.quit();
```

## 2. Manual update menu item (same controller)

```js
// main.cjs (D1), once per process
const updates = globalThis.__uuuclassUpdates; // created by entry.cjs
// ... when building each role window's menu template:
submenu: [ ...existingItems, updates.menuItem() ]
```

The controller is single-flight across startup and all manual entries. It fails
closed when `canUpdate` is absent or false, shows truthful current/busy/error/
update notices, and re-checks `canUpdate` immediately before the executable
handoff. Packaging must receive the product's classroom state:

```js
// Passed to the controller only if D1 constructs it early; the packaged entry
// creates it first, so D1 exposes state instead:
globalThis.__uuuclassCanUpdate = () =>
  !service.s.classes.some((item) => !item.ended); // no active/unknown classroom
```

`entry.cjs` reads `globalThis.__uuuclassCanUpdate` when the menu is first used;
until D1 defines it, manual checks refuse with an honest "cannot confirm
classroom state" notice. Startup checks run before the product loads and are
allowed.

## 3. Classroom profile selection (D1-owned)

The public classroom profile import/selection and its schema are D1/business
scope. Packaging only preserves the role-scoped user-data directory across
in-place updates (`%APPDATA%\uuuclass-teacher\server-profiles.json` currently
mirrored by the verification fixture). When D1 commits the schema, document the
exact user-data-relative path; packaging needs no schema change.

## 4. Update lifecycle vs media/close

Do not start an update while a classroom is active or its state is unknown
(`globalThis.__uuuclassCanUpdate`), do not bypass normal close/save/media cleanup,
and do not open a second update attempt: the packaged controller is single-flight
and owns the startup attempt. The installer path calls `app.quit()`, so existing
`before-quit`/window close handlers still run.


## 5. Update reservation and shutdown handshake (final composition)

The packaged controller exposes the same instance as `globalThis.__uuuclassUpdates`.
D1 owns the last safe pre-handoff decision:

1. `globalThis.__uuuclassCanUpdate` returns true only when no classroom is active,
   no media/broadcast is running, and no unknown/transitional state exists.
2. Immediately before the executable handoff the controller re-invokes that
   function; false or an exception cancels the attempt and deletes the verified
   package without installing.
3. On acceptance the installer path calls `app.quit()`, so D1's ordinary
   `before-quit`/window close handlers stop relay/media, flush statistics and
   prompt for unsaved work. Do not bypass or replace those handlers.
4. A reservation (for example a short-lived "update pending" flag that blocks a
   new classroom from starting) should be set by D1 in the same handler chain and
   cleared on cancellation; packaging never edits shared source for this.
5. If shutdown is not confirmed (quit cancelled by a dialog), the helper never
   receives the committed go signal and no install occurs; the app keeps running.

Exact interface: one controller (`globalThis.__uuuclassUpdates`), one state probe
(`globalThis.__uuuclassCanUpdate`), no second controller and no global accelerator.

Implementation status: the packaged lifecycle acquires `__uuuclassReserveUpdate` before any manual download, calls `prepareQuit()`, writes the helper `go` only inside `will-quit` when not prevented, cancels on refusal/timeout, and manual checks fail closed without the hook. Startup uses the safe pre-product path. D1 must implement the hook exactly as above; no shared source is edited by packaging.
