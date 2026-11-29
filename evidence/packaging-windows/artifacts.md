# Windows packaging artifacts — 2026-11-29

- Branch: prep/d2-windows-packaging (draft PR #9)
- Toolchain: root npm ci from existing lock; electron-builder 26.0.12; Electron
  45.5.0; local NSIS 3.0.4.1 cache; no system-wide installation.
- Teacher installer: `dist/windows/UUUCLASS-0.1.0-teacher-x64.exe`,
  107,690,640 bytes, SHA256 0A85EF052E1C3E36C130A66CFB2CD068D32730F0EBC01BA1C4043905B50973D5.
- Student installer: `dist/windows/UUUCLASS-0.1.0-student-x64.exe`,
  107,691,382 bytes, SHA256 3CA50412A00903F34939759D4A834AD53C0279ECCCE7864CBAD695FDA529B0E1.
- Blockmaps were deleted; full packages only, no differential/blockmap assets.
- Role identity: com.uuuclass.teacher / com.uuuclass.student; product names
  UUUCLASS-Teacher/Student; staged package role drives the student argv hook.
- Update gate tests: 7 passed / 0 failed: numeric semver, equal/local-newer,
  signed full package, mirror fallback, offline/malformed, tamper/wrong role/
  origin/hash, failed install fail-open.
- Actual install/upgrade/restart/data preservation and fallback install: NOT
  EXECUTED. No authorized isolated installed-app environment was available; the
  owner's normal environment was untouched.
- Shipping `applyUpdate` still refuses unsigned installer execution; no
  Authenticode key, production feed or host is provisioned.
- No QUIVELD/Cloudflare/GitHub publication, purchase, merge or release.

- Packaged launch: attempted with clean user-data and no run-as-node; process exited before opening a window, no diagnostic log. Not a launch pass.
