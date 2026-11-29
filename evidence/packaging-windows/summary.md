# Windows packaging evidence

- Packaging worktree branch: prep/d2-windows-packaging
- Donor: 36b15c86f47c67a2c767e802c3403141f9eb4750
- Node used for tests/staging: v24.21.0
- Stage output: packaging/windows/app (provisional, no node_modules copied)
- Update gate tests: 6 passed / 0 failed
- Actual NSIS build: BLOCKED: node_modules/electron-builder is absent on this
  host; installing system-wide or downloading packages was not authorized.
- Actual install/update/restart/data-preservation: NOT EXECUTED. No installed
  application or owner environment was changed.
- Update gate tests use a disposable Ed25519 key and injected transport; no
  production key, domain or Cloudflare/GitHub publication.
- Role installers and update feed are source/config only; no production URL.
