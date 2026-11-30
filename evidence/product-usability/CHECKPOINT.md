# Sections 238–239: partial repair and verified native execution blocker

**Not complete. No usable consolidated product or replacement installers are claimed.**

Same isolated `fix/round3-product-usability` branch, from frozen PR40 `423d4bdc25227370ed6da806d0e330e1e544b8cb`. Latest assignment read at remote main `8ebb3ade8a8005f3146fa0d22111388647f735e9`. PR40, main, D2 server/provider/ledger/deployment and owner teaching data remain unchanged.

## Native startup: actual operation and owner desktop evidence

- The review shortcut targets `D:\Ddoc\deepseek-harness\default-workspace\Codex-product-usability\teacher-runtime\UUUCLASS-Teacher.exe`, with a separate `%LOCALAPPDATA%\UUUCLASS-Usability-Review-20261130\teacher` profile. Its executable hash is in `signature-inventory.json`; local diagnostic JS was added only to an isolated application copy, not to shipped source. No renderer-load/console/capture hook ran before native exit.
- Debugger API return tracing records **two `CreateWindowStationW` calls returning NULL, Windows last error 5 (ACCESS_DENIED)** immediately before the native breakpoint. The disassembly references `no-sandbox`; the application exits `0x80000003` before JS/renderer startup. The nearest exported fuse symbol in a stripped stack is not proof that fuse configuration is the failure.
- A minimal independent Win32 program also fails to create a uniquely named window station with error 5. Current automated context is `WinSta0/Default`, in a job with UI restrictions mask zero. These probes do not alter policies or existing desktops.
- Crucially, the owner ran a separate native desktop probe from Explorer. `native-desktop-result.txt` records **`restrictedToken=0`, `CreateWindowStationW=0 lastError=5`, `applicationExit=0x80000003`**. This is a new measured desktop result, not another subjective request to observe a blank window. It corroborates the denied operation outside the original automated launch context.
- Available Application/WER records did not establish a usable additional product-specific crash diagnosis. Defender history did not establish a product detection. A loaded Kaspersky module and its one available configuration event are not proof of quarantine or a malicious/false-positive verdict; no such conclusion is made.
- Missing/invalid temp and unpackaged diagnostic recovery were considered locally; they did not resolve the native failure. No speculative loadFile/preload/UI change is being shipped on that basis. A rejected local remote-debugging launch was not bypassed; subsequent diagnostics used local native API observation and test-copy instrumentation without exposing a debugging listener.

The immediate mechanism is established; **the Windows/security authority that denies window-station creation is not established or repaired**. No verified supported application-level correction has been demonstrated that preserves the required sandbox and security protections. `--no-sandbox`, policy changes, exclusions, elevation as a blanket workaround and trust-metadata removal were not used. Further real visual work needs an authorized resolution of this native denial or an already available supported Windows execution context that permits the normal sandbox API. Repeating the same launch will not add evidence. Signing has not been proved to cure the denial.

## Concrete independent repair completed

The original bootstrap's physical-EOF footer lookup would fail after Authenticode appended certificate data. `installer-bootstrap.c` now reads the PE security directory's file offset, validates its range/alignment and locates the payload footer immediately before it, accounting for signing alignment. Unsigned EXEs retain strict EOF lookup. This parses a layout; it does not approve a signature or create publisher trust.

`node --test packaging/windows/bootstrap-footer.test.cjs` passed **1 focused test containing 10 format checks**: unsigned, eight certificate alignment cases and an invalid certificate range. Native C code is compiled and exercised by that test. Certificates are synthetic structural bytes only; no certificate/key was generated or installed, no trust store changed, and no real signed-artifact validation is claimed. Raw output: `footer-tests.log`.

`SIGNING-READINESS.md` documents the actual inner/outer/app signing order and final hash/feed order, retaining AtomGit and Quiveld. The six enumerated current role/inner/outer binaries are `NotSigned`. No supplied approved identity exists, and the two inspected local certificate stores enumerated no code-signing certificate. No paid signing, identity validation, self-signing as public trust, external sample submission or public release occurred. The actual trusted signing and default-security acceptance gates remain outstanding. Microsoft explicitly states that a valid new signature can still initially receive reputation warnings; no zero-warning promise is made.

## Coverage and deliverables still pending

The full actual teacher/student visual review has **not** started successfully: no actual DOM, rendered screenshot or working role flow was obtained. Blank renderer recovery, all ordinary teacher/student workflows, smaller-window layouts, button/IPC outcomes, Finish/run-after-install, update/uninstall cleanup and consolidated final role installers remain pending. No tests, titles, alive processes or synthetic fixtures are being substituted for that coverage.

This source checkpoint contains one real signing-format fix and concrete blocking evidence. Existing PR40 local installers are preserved but are not relabeled as corrected current products. No rebuild of known unusable product packages was performed, conserving the requested allowance. Continue the same task after the native execution gate is resolved; do not treat this checkpoint as Round 3 or whole-product acceptance.
