# Static classroom image delivery and in-app viewer — evidence

- Branch: `integration/d1-classroom-materials`
- Base: frozen PR12 `6a1a874e602ef7ace64f212eae4fe1e3a01b0a39`
- Teacher: local file selection or clipboard paste, preview, explicit send once.
  Input up to 25 MiB is normalized proportionally with Electron `nativeImage`;
  encoded PNG payload is bounded, unsupported/corrupt input fails clearly.
- Delivery: state exposes metadata only; image bytes are obtained through the
  authenticated `getMaterial` operation. It is treated as a read-only scoped
  request, not a teaching mutation, so it does not consume the draft/uncertain
  queue or claim a false durable commit.
- Student proxy: `getMaterial` returns the complete response without replacing
  classroom state. The shared `material-cache.cjs` helper writes bytes atomically;
  main reports available only after a complete validated file. Remote and local
  student paths use the existing bound identity/role.
- Automatic retrieval: student UI fetches missing materials on announcement,
  join/reconnect and late join; completed files are never downloaded twice.
  Failed attempts are bounded and reset on a genuine `joinStatus` reconnect.
- Viewer: one in-window dialog for received and locally selected images; real
  fit calculation, zoom/scrolling, actual size, rotation and close. Local viewing
  has a separate 40 MiB limit independent of network payload bounds.
- Tests: `node --test classroom-materials.test.cjs` — 3 passed / 0 failed:
  metadata/byte retrieval and persistence; two actual loopback clients; actual
  production `createStudentTransportProxy` clients persisting the same teacher
  image with no duplicate write/late-join fetch. Focused C2 suite — 34 passed.
- Raw logs: `evidence/classroom-materials-test.log`, `evidence/c2-unit.txt`.
- Limitation: Electron GUI execution remains blocked locally before a window;
  file preview, automatic local write and viewer controls are source-level only,
  not GUI-claimed. No VPS, RTC, public listener, real credentials, paid service,
  new CI, merge, tag or release.
