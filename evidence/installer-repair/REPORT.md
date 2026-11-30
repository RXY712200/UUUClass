# Windows interactive installer repair — Sections 231–233

Delivered two self-contained corrected EXEs locally. No mandatory script, environment edit, Harness path, developer tool or global Windows configuration is needed by the user. Scope is installer preparation and the packaged startup handoff only; no shared product functionality, provider/server/profile/runtime configuration or D2 branch was changed.

## Source and concrete causes

Worktree/branch: `fix/round3-interactive-installer`, exact verified unified base `eeb82f62322c125a1fee4662e2256dc322ea7eb1`. Roadmap read at `4af20bbadaa1ce97b70f7010f2aad56cf008c69f`. Original generic payload source is `a3a427d1030e72043ef83e263821e6fa87764bae`. The containing commit identifies this repair's exact source. Original teacher/student artifacts match the §227 SHA256 values and remain unchanged at their original paths.

1. **Pre-script NSIS failure:** GDB attached from launch to the actual original teacher installer, PID 26472, in user session 1. At `KERNELBASE!GetTempFileNameW`, the path argument was `C:\Users\rxy71\AppData\Local\Temp\`. After return, EAX was zero and the thread information block reported `last_error_number = 0x00000005` (**ACCESS_DENIED**). This is direct API evidence from the real installer, not a PowerShell write test. Cache `nsis-3.0.4.1/Bin/makensis.exe` reports `v3.04`. Corresponding [NSIS v304 Main.c](https://github.com/NSIS-Dev/nsis/blob/v304/Source/exehead/Main.c) calls `ValidateTempDir`/temporary file creation before `loadHeaders`; therefore `.onInit` cannot repair it. The underlying policy/ACL origin of that denial was not established or changed. The packaging defect addressed is relying on an unusable shared temporary location before installer code can recover.
2. **Installed launch handoff:** after successful extraction/installation, both uncorrected packaged launchers exited with code 0 after logging startup, without retaining their product window. `entry.cjs` closed the only update BrowserWindow before asynchronously initialized product code created its window. Retaining that window until `browser-window-created`, then closing it on the next turn, made actual installed teacher and student windows stay open. This is a packaging-launch fix, not an application feature change.

Debugger observation excerpt (from the actual tool output):

```text
Thread 1 hit Breakpoint 1, 0x77d66465 in KERNELBASE!GetTempFileNameW ()
path decoded from UTF-16: C:\Users\rxy71\AppData\Local\Temp\
return to 0x00405e1e; $eax = 0x0
Thread Information Block Thread 26472.0x675c at 0x2ce000
last_error_number is 0x00000005
```

## Minimal general repair

`installer-bootstrap.c` is a small native Windows x64 GUI bootstrap around the existing NSIS wizard, not a replacement installation framework. It creates a fresh unpredictable private directory using Windows-known per-user locations, protected ACLs and an actual `GetTempFileNameW` readiness check. Fallback preparation happens inside the EXE. TEMP/TMP change only in its own process and inherited installer child; user/machine settings, ACLs on existing directories, registry environment and security settings are untouched. It embeds and extracts the role NSIS package, waits for it, returns its exit code and cleans only the directory it successfully created. Failed directory creation never makes a pre-existing path a cleanup target; reparse directories are not traversed.

Ordinary launches are asInvoker and use NSIS `/currentuser`, matching the existing per-user default and retaining the directory-choice wizard. This also prevents a medium-integrity payload from elevating out of a user-writable workspace. Explicit `/allusers` requests elevate the **outer** EXE through ordinary Windows consent first; elevated preparation uses an Administrators/SYSTEM-only directory under Windows Temp. That elevated branch was source-reviewed, not interactively exercised. No blanket elevation or security bypass is introduced. Arguments are otherwise preserved, including `/S` and final `/D=...`; NSIS still owns role installation, uninstallation metadata, shortcuts and data preservation.

`wrap-installer.cjs` adds this bootstrap after the normal NSIS build; `build-installer.ps1` invokes it automatically. GCC/windres are build prerequisites only, not user prerequisites. The bootstrap imports Windows inbox libraries, not project/tool DLLs. Its manifest is asInvoker; PE is x64 GUI with ASLR/NX. Original embedded NSIS payload copies are preserved separately. Sign or generate distribution hashes/feeds **after** wrapping; these local candidates remain unsigned and do not bypass SmartScreen. Existing signed-feed/updater functionality was not redesigned or broadly retested.

`entry.cjs` retains the startup window until the first product window exists. Its focused fixture now models asynchronous product-window creation and asserts that no zero-window premature quit occurs. Other changes to entry fixtures only supply the newly used Electron event method.

## Artifacts — use these two files

| Role | Local path | Bytes | SHA256 |
| --- | --- | ---: | --- |
| Teacher | `D:\CLASS-Delivery\UUUCLASS-Installer-Fix-20261130\UUUCLASS-0.1.0-teacher-x64.exe` | 127137275 | `a2297a3ab94d8756926db4a5198d80b355ad91692783e093e203226bcef01fef` |
| Student | `D:\CLASS-Delivery\UUUCLASS-Installer-Fix-20261130\UUUCLASS-0.1.0-student-x64.exe` | 127136727 | `63f0dcc0ffe13179fdc4d8074d575b990d8a7b917401c110ce8aa77f8bac577b` |

The directory also retains original NSIS payloads and clearly separated intermediate diagnostic artifacts. The two root-level EXEs above are the final delivery. No EXE or private operator runtime is committed or publicly published.

The rebuilt NSIS payloads reuse the existing generic installed application bytes, changing only `entry.cjs` in their ASAR. Both ASAR entry files match the repaired source (`payload-diff.json`). Per-role prepackaged copies excluded the old uninstaller; electron-builder 26.0.12 generated each new NSIS payload once with the existing role IDs, version 0.1.0 and pinned Electron 45.5.0. Build logs are committed. Early tool launches failed before payload construction because Electron version discovery and 7-Zip temporary/output writes were unavailable in that build context; the bounded build used a separate local build directory and existing tool cache. This does not impose any workspace dependency on the delivered EXEs. A final bootstrap-only cleanup-safety correction did not change either NSIS payload or installed application bytes.

## Actual interactive results

- Real Windows user desktop/session 1, normal non-elevated environment. Installers were opened with the Windows Shell `open` action, not `/S`.
- Both role wizards reached their Chinese install-location page, accepted installation and displayed `已安装在你的系统` / Finish. New isolated verification destinations under `%LOCALAPPDATA%\UUUCLASS-Installer-Verification-20261130` were used; original teaching/user data was not opened or changed.
- Run-after-finish was unchecked to protect ordinary profiles. The actual installed EXEs were then launched with separate verification user-data directories. Both remained running with real accessible windows: **`UUU课堂 · 教师端`** and **`UUU课堂 · 学生端`**. Correct packaged role markers were written. `installed-windows.json` contains actual UI Automation observations, not Electron doubles. Product feature/media/network tests were not performed.
- After the final bootstrap cleanup-safety correction, **both final root-level EXEs were shell-opened again with no arguments and default TEMP/TMP**; both displayed the normal wizard. Those final rechecks were intentionally cancelled instead of reinstalling the identical payload. `final-shell-wizards.json` records the actual controls and titles. This is the same shell open operation used by ordinary double-click; it was automated observation, not a claim that the owner personally accepted the result.
- Native child probes passed with ordinary, missing and invalid TEMP/TMP inherited environments. They performed the actual temporary-file API inside the internally prepared workspace, returned exit 37 through the outer EXE, preserved `/S` and spaced final `/D`, and confirmed workspace removal. Only child process environments were altered. Probe source and `bootstrap-probes.json` are included.
- Focused packaged launch tests: **6/6 passed**, 470.7701 ms, zero failures. Command: `node --test packaging/windows/entry-window.test.cjs packaging/windows/entry.test.cjs packaging/windows/entry-fallback.test.cjs`. No historical whole-product test campaign was repeated.

No readily available clean second Windows installation was used. Cross-machine validation remains outstanding; this is a general self-contained supported-Windows design with actual local interactive verification, not a claim of universal compatibility. Unsigned-candidate SmartScreen reputation prompts remain possible. No user needs to change environment/security settings, run a wrapper or install developer tools. All provider, server, operator profile, authorized media runtime and wider Round 3 acceptance remain outside this repair. No merge, tag, release, CI dispatch, paid operation or live RTC occurred. Stop for independent review.
