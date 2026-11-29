# Windows packaging evidence

- Branch: prep/d2-windows-packaging (draft PR #9)
- Donor: 36b15c86f47c67a2c767e802c3403141f9eb4750
- Toolchain: root npm ci, electron-builder 26.0.12, Electron 45.5.0, local NSIS
  3.0.4.1 cache; no system-wide install.
- Actual teacher/student NSIS artifacts built: 107,690,292 / 107,690,213 bytes.
  See artifacts.md for hashes.
- Update gate tests: 7 passed / 0 failed.
- Blockmaps deleted; full packages only.
- Actual install/upgrade/restart/data preservation and mirror-fallback install:
  NOT EXECUTED; no authorized isolated installed-app environment was available.
- Packaged role launch was attempted; the unpacked app exited before opening a
  window and produced no diagnostic log. This remains unverified, not a pass.
- No owner environment, registry, shortcuts or data were changed.
- No production feed/key/URL, Cloudflare/GitHub publication, purchase or release.
