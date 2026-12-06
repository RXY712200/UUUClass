# Section 353 — scoped corrections

Base: dcaeed9a50b35089798abd89f6a63ce4a0e542c2. Branch: integration/native-windows-client. PR: https://github.com/RXY712200/UUUClass/pull/43.

Implemented owner issue numbers 1–8 and 10–13, plus directly related retirement/default-policy test expectations from 14:

- 1: exact administrator network allowlist; authenticate/view non-mutation responses; corrections use the existing durable domain receipt/digest mechanism and truthful commit acknowledgement. Every call retains current classroom/session/identity/password authorization. Correction responses expose the audit outcome, not raw teacher state. TLS network test covers unauthorized/wrong-password rejection, successful proxy authentication/view/correction, operation replay/conflict and revocation.
- 2–3: ignore authentication replies after the dialog closes, prevent duplicate submits; close student member management normally when refresh loses authorization.
- 4: authoritative non-warning state dismisses the native idle warning and cancels its obsolete stop action.
- 5: same-binding polls wait for the existing renewal; changed bindings retain the existing stop fence.
- 6: settings report actual receiver playback/connection/failure rather than equating ingress readiness with playback.
- 7: checkRespond no longer waits for checkAck; acknowledgement bypasses the ordered native core queue so it cannot block the real response. Existing authority response establishes delivery.
- 8: cursor halo has no main-window Owner; existing broadcast/application cleanup remains.
- 10: preserve expiresAt through formal start/forward/demand/retire and recursive grant dispatch; apply the existing bounded expiry rule before handling.
- 11: UNKNOWN next presence checks use 60–300 seconds; assigned viewers retain 1200–2400 seconds.
- 12: in-process renewal reuses authenticated context, retirement confirmation, allowance-backed issue and claim; no nonexistent authority.renew call.
- 13–14: update only new-classroom default and current retirement-envelope assertions. Unrelated historical migration/decoder tests remain unchanged.

## Necessary verification

- `native/core/node.exe --test section353.test.mjs classroom-window-policy.test.cjs d3-business-lifecycle.test.mjs integration/media/readiness-tests/grants.test.mjs integration/media/readiness-tests/s5-allowance.test.mjs`: **36 passed, 0 failed** (`focused-tests.log`). Includes controlled concurrent renewal/poll and real Python scheduler/SQLite allowance seams, synthetic provider only.
- Expanded formal forwarding check and TLS test: **2 passed** (`network-expiry-tests.log`). Final restricted administrator result check: **1 passed** (`admin-final.log`). These targeted reruns cover subsequent test/detail changes, not repeated full suites.
- Python direct current Scheduler._prompt check: UNKNOWN 60–300 seconds, assigned 1200–2400 seconds (`presence-interval.log`). No long timer test.
- `D:/dotnet10/dotnet.exe build native/UUUClass.Native/UUUClass.Native.csproj -c Release --no-restore -p:Role=student`: **0 errors, 24 existing warnings** (`native-build.log`). Shared WPF source compiled; no separate teacher package build.

No interactive GUI acceptance, real RTC session, VPS change, CI run, installer packaging, publication or merge. UI changes are compile/source verified, not represented as desktop-tested. Issues 9, 15, 16 and unrelated historical failures are untouched. Section 352 audit remains stopped; its pre-existing untracked records are preserved separately.
