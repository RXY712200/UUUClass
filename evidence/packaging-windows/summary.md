# Windows packaging evidence

- Packaging worktree branch: prep/d2-windows-packaging
- Donor: 36b15c86f47c67a2c767e802c3403141f9eb4750
- Node used for tests/staging: v24.21.0
- Local tools installed without system-wide changes: electron-builder 26.0.12,
  electron 45.5.0.
- Stage output: packaging/windows/app (provisional; dependency copy skipped for
  build attempt).
- Update gate tests: 6 passed / 0 failed.
- Actual NSIS build: FAILED before packaging because the isolated checkout has
  no installed root production dependency closure; electron-builder could not
  resolve the staged app's npm CLI. See build-attempt.txt. No installer artifact
  was produced.
- Actual install/update/restart/data-preservation: NOT EXECUTED. No owner
  environment, registry, shortcuts or data were changed.
- Update gate tests use a disposable Ed25519 key and injected transport; no
  production key, domain or Cloudflare/GitHub publication.
- Role installers and update feed are source/config only; no production URL.
