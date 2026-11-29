# Windows packaging artifacts — 2026-11-29

- Branch: prep/d2-windows-packaging (draft PR #9)
- Toolchain: root npm ci from existing lock; electron-builder 26.0.12; Electron
  45.5.0; local NSIS 3.0.4.1 cache; no system-wide installation.
- Teacher installer: `dist/windows/UUUCLASS-0.1.0-teacher-x64.exe`,
  107,690,292 bytes, SHA256 B1A019EF27E5A60A7A68886BCF4072C84B93563CDE480BCCD6F94442520F5B58.
- Student installer: `dist/windows/UUUCLASS-0.1.0-student-x64.exe`,
  107,690,213 bytes, SHA256 EC46C335DD8FA55A5932A41493F67A337AB86D509ED2F2C4876A7751A3C2914F.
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
