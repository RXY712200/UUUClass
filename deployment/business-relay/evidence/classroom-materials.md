# Static classroom image delivery and in-app viewer — evidence

- Branch: `integration/d1-classroom-materials`
- Base: frozen PR12 `6a1a874e602ef7ace64f212eae4fe1e3a01b0a39`
- Teacher: local file selection or clipboard paste, preview, explicit send once.
  Input up to 25 MB is normalized proportionally with Electron `nativeImage`;
  encoded PNG payload is bounded, unsupported/corrupt input fails clearly.
- Delivery: state exposes metadata only; image bytes are obtained through the
  authenticated `getMaterial` operation. This operation is treated as a
  read-only scoped request, not a teaching mutation, so it does not consume the
  draft/uncertain queue or claim a false durable commit.
- Student proxy: `send(getMaterial)` now returns the full response without
  replacing the classroom view; the main process persists the completed file
  atomically before reporting available. Automatic UI sync retrieves missing
  materials on announcement/join/reconnect, caches completed files, and bounds
  failed retries; local student windows use the same role-checked handler.
- Viewer: one in-window dialog for received and locally selected images; real
  fit calculation, zoom, scrolling, actual size, rotation and close. Local
  viewing has a separate larger file limit and is not restricted by the network
  payload bound.
- Tests: `node --test classroom-materials.test.cjs` — 2 passed / 0 failed:
  metadata/byte retrieval, persistence across reload, unsupported type, and two
  actual loopback clients retrieving identical bytes. Focused C2 suite — 34
  passed / 0 failed.
- Raw logs: `evidence/classroom-materials-test.log`, `evidence/c2-unit.txt`.
- Limitation: Electron GUI execution remains blocked locally before a window.
  The committed two-client test uses the transport client directly; the
  production student-proxy automatic download call chain and viewer UI are
  source-fixed but not independently GUI-verified. No VPS, RTC, public listener,
  real credentials, paid service, new CI, merge, tag or release.
