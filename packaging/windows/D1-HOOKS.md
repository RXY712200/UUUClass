# D1 integration hooks required by packaging

The packaged layer cannot edit shared product source. These are the exact,
minimal hooks D1 (or the coordinator at final composition) must provide. Until
then the packaged app still works: role is fixed, data is role-scoped, the
startup update gate runs, and the manual check is available on the packaging
accelerator `Ctrl+Alt+U`.

## 1. Single-instance ownership

`entry.cjs` already acquires `app.requestSingleInstanceLock()` before the update
gate and sets `UUUCLASS_PACKAGED_ENTRY=1`. Shared `main.cjs` currently calls
`requestSingleInstanceLock()` again; in the same process this returns true and is
inert, but ownership should be explicit:

```js
// main.cjs (D1)
if (!process.env.UUUCLASS_PACKAGED_ENTRY && !app.requestSingleInstanceLock())
  app.quit();
```

The un-packaged development path keeps the current behaviour.

## 2. Manual update menu item

`update-lifecycle.cjs` is staged and exports `createUpdateLifecycle`:

```js
// main.cjs (D1), once per process
const { createUpdateLifecycle } = require("./update-lifecycle.cjs");
const updates = createUpdateLifecycle({
  app,
  dialog,
  role,                       // "teacher" | "student"
  dir: __dirname,
  canUpdate: () => !service.s.classes.some((item) => !item.ended), // no active class
});

// In each role's window menu template (teacher and student):
submenu: [ ...existingItems, updates.menuItem() ]
```

`menuItem()` returns `{ label: "检查更新…", click }`; `checkManual()` is
single-flight, shows a truthful current/failure/update notice, and refuses while
`canUpdate()` is false. It never bypasses the normal quit/close handlers: the
installer path calls `app.quit()`, so relay stop, media cleanup, statistics and
student save prompts still run.

The packaged accelerator `Ctrl+Alt+U` calls the same controller; once D1 adds the
menu item, both entries share the in-flight state.

## 3. Classroom profile selection (D1-owned)

The public classroom profile import/selection is D1/business scope. Packaging
only preserves whatever the app stores under the role-scoped user data
(`%APPDATA%\uuuclass-teacher`) across in-place updates; the updater relaunches
with the same `--user-data-dir`. When D1 commits the profile schema, packaging
needs only the exact user-data-relative path (documented in
`DEPLOYMENT.md`) to include it in the persistence verification; no schema is
invented here.

## 4. Update lifecycle vs media/close

Do not start an update while a classroom is active (`canUpdate`), do not bypass
close/save/media cleanup, and do not open a second update attempt: the
controller is single-flight and the packaged entry owns the startup check.
