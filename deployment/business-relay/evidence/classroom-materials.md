# Static classroom image delivery and in-app viewer — evidence

- Branch: `integration/d1-classroom-materials`
- Base: frozen PR12 `6a1a874e602ef7ace64f212eae4fe1e3a01b0a39`
- Teacher: local file selection or clipboard paste, preview, explicit send once.
  Images are normalized with Electron `nativeImage` to bounded PNG; unsupported,
  corrupt and oversized inputs are rejected clearly.
- Delivery: image bytes live in the existing classroom record with bounded
  metadata and bytes; state views expose metadata only, never image payloads.
  Students retrieve bytes through the existing authenticated transport operation
  `getMaterial`; retrieval is explicit per material ID and not embedded in polls.
- Student: automatic retrieval on material announcement/join/reconnect, saved in
  the app's per-user `materials` directory before being shown as available;
  cached material is not downloaded again. Failed retrieval shows a retry.
- Viewer: one in-window dialog reused for received materials and locally selected
  images; supports zoom, fit, actual size, rotation and close. It does not launch
  an external application or a second BrowserWindow.
- Tests: `node --test classroom-materials.test.cjs` — 2 passed / 0 failed:
  metadata-only state, explicit byte retrieval, persistence across classroom
  reload, unsupported-type rejection, and two actual loopback students retrieving
  the same material bytes.
- Focused C2 suite — 34 passed / 0 failed.
- Raw logs: `evidence/classroom-materials-test.log`, `evidence/c2-unit.txt`.
- Electron GUI execution remains blocked locally before a window; file/clipboard
  preview, automatic local write, viewer controls and fullscreen/topmost behavior
  are source-level only and not claimed as GUI-tested.
- No VPS, RTC, public listener, real credentials, paid service, new CI, merge,
  tag or release.
