# Sections 238–240: corrected native evidence and independent cleanup repairs

**PARTIAL / native GUI execution remains blocked. No working replacement installers or visual product acceptance are claimed.**

Same isolated `fix/round3-product-usability` branch, based on frozen PR40 `423d4bdc25227370ed6da806d0e330e1e544b8cb`; continuation of PR41, not a replacement task. Section 240 read at remote main `45dbf2c2527b224492998f48cbe5c8ae7abd0622`. PR40, main, D2 and owner classroom files are unchanged.

## Correction of the previous checkpoint

The previous `winsta-probe.c` uses an explicitly named window station. Microsoft restricts that operation to Administrators. Its denial and the historical `native-desktop-result.txt` do **not** establish Chromium-equivalent failure, general ordinary-user permission failure, or that a Windows/security authority is necessarily responsible. Those raw records remain historical evidence only. This paragraph supersedes the previous checkpoint's inference.

The corrected `unnamed-station-probe.c` follows actual Electron **45.5.0**, Chromium **156.0.8078.109**, `sandbox/win/src/window.cc`: copy the current station security descriptor, NULL station name, non-inheritable matching security attributes, first `GENERIC_READ|WINSTA_CREATEDESKTOP`, then `WINSTA_READATTRIBUTES|WINSTA_CREATEDESKTOP` on access denied. It only creates/closes its own station; no existing ACL, token, station, policy or security protection is modified. Both the agent console execution and owner Explorer execution succeed: `success=1 error=0 mask=0x80000008` (`unnamed-desktop-result.txt`).

Actual Electron API tracing (`actual-args.txt`) records NULL name, matching masks `2147483656` and `10`, and non-NULL attributes; both actual calls return NULL/error 5 before native exit `0x80000003`. Stripped exported stack names do not identify a responsible component. The exact underlying reason for the difference between standalone Win32 success and Electron failure is **not established or repaired**.

The public [Codex MXC report 57505](https://github.com/openai/codex/issues/57505) describes a similar API denial and is a differential hypothesis, not proof here. Our owner ordinary-desktop result below also fails, and our standalone agent probe succeeds. No agent-policy bypass was attempted.

Primary implementation: [pinned Chromium window.cc](https://chromium.googlesource.com/chromium/src/+/156.0.8078.109/sandbox/win/src/window.cc). API restriction: [Microsoft CreateWindowStationW](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-createwindowstationw).

## Ordinary desktop/runtime comparison

The existing official Electron ZIP SHA-256 is `20155c8b8aa5b1f575f3757bdf21490e0bac2f19a65a26ce9ba99bcf9f2c69bd`, matching the official v45.5.0 SHASUMS256 release asset. No additional Electron download or downgrade was needed. All runtime files outside application resources in the existing official tooling installation match that ZIP. The packaged review runtime differs only in the renamed/resource-edited executable and omitted LICENSE/version metadata files (`runtime-comparison.json`); this comparison does not establish a complete product payload audit.

The owner ran `electron-desktop-compare.exe` from Explorer. Its source `desktop-compare.c` launches the existing official runtime with the minimal secure BrowserWindow app (`minimal-electron.cjs`) and then the teacher test copy, both with isolated profiles. `electron-desktop-compare.txt` records **both exiting `0x80000003`**. The minimal app never reaches its first JS marker in agent execution. No actual renderer DOM/screenshot was obtained. No same-generation minimal runtime success exists to support a product-only startup patch or justify an arbitrary Electron version change.

The owner previously removed the installed copies, so a new executable/hash comparison against those earlier blank-window binaries was not possible; preserved installer artifacts and existing inventory are not substituted for that observation. No additional clean Windows VM/computer was available. Available event records did not establish a product malware detection. Neither SmartScreen, Kaspersky injection, Codex MXC nor unsigned status is proved to cause this native failure. No security settings were changed, no sandbox was disabled, and no identical owner launch was requested again.

## Independently feasible source fixes

- Packaged entry selects role-owned runtime TEMP/TMP before application children/updater start. Finish-launched children no longer inherit a bootstrap temporary directory that the outer installer deletes. This is process-only preparation after native JS entry; it does **not** fix the earlier native exit.
- The update helper backs up only separately provisioned RTC profile files (sdk, receiver, manifest, notice), restoring missing files without overwriting newly installed files. Generic package files remain under installer replacement/retirement; obsolete files are not resurrected. No SDK credentials or RTC sessions are used.
- A completed update cleans its own download and exact handoff files/directory. An uncertain timed-out installer retains recovery files and records failure instead of relaunching into an ongoing replacement. Update diagnostics move into role-owned logs; helper and check logs rotate at 512 KiB with three archives. Diagnostic write failure does not block normal updates.
- Explicit uninstall clears only normal role-owned temp/log folders, defaults to retaining settings/history/drafts and offers an explicit optional role-data removal confirmation. Upgrade skips that deletion, protecting the active helper. External documents and other role folders are untouched. Non-default explicitly supplied test profile paths are not automatically discovered/deleted.

The earlier Authenticode-footer source correction remains intact: strict unsigned EOF, certificate-table-aware signed layout. Synthetic certificate bytes test format only. `SIGNING-READINESS.md` retains signing sequence and AtomGit/Quiveld requirements. No approved signing identity is available, no actual trusted signing or reputation validation occurred, and no zero-warning claim is made.

## Focused verification and reproduction

Windows x64, Node 24.22.3, GCC 16.2 and existing NSIS 3.0.4.1. Set `UUU_NSIS_MAKENSIS` to the existing compiler and optionally `UUU_NATIVE_TEST_ROOT` to a disposable build directory; then run:

```powershell
node --test packaging/windows/cleanup.test.cjs packaging/windows/update-handoff.test.cjs packaging/windows/entry.test.cjs packaging/windows/entry-window.test.cjs packaging/windows/update-actions.test.cjs packaging/windows/bootstrap-footer.test.cjs
```

**20 passed, zero failures/skips**, 2.8 seconds (`final-focused-tests.log`). Included: actual Windows production PowerShell helper running a compiled synthetic installer/application, preservation of private SDK fixture/saved work, replacement of generic files, retirement of obsolete files, removal of own download/attempt; actual compiled NSIS cleanup macro with isolated redirected APPDATA fixtures proving upgrade preservation and default explicit-uninstall cleanup/retention; existing focused startup/handoff/update checks; native footer format checks. These are meaningful component checks, **not actual final installed product/UI/update or interactive prompt acceptance**. No broad repeated suites or paid/cloud execution were used.

## Outstanding delivery gates

Native launch is still unresolved in both a same-version minimal runtime and product copy. The earlier installed blank-renderer root cause remains unverified. Whole teacher/student visual and operational coverage, small-window layouts, actual controls/workflows, Finish and independent startup, real full-package update/uninstall, final consolidated installers and trusted signed/default-security validation remain outstanding. The two prior PR40 installers are preserved and not relabeled as repaired products. Building large replacement packages with the same failing runtime would not supply working installers, so none are claimed or rebuilt here.

This checkpoint publishes concrete cleanup fixes and corrected evidence; it is not Section 238 completion or owner acceptance. Continue on this same branch when supported native execution can be obtained. No release, merge, provider/VPS access, RTC join, purchase, trust-store/policy change or D2 modification occurred.
