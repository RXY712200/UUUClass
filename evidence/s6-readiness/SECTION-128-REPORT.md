# Section 128.1 — finite PR23 grant correctness correction

Implemented only the correction assigned by `PROJECT_ROADMAP.md` at `a6301209edcb4048af6f9c6e86439d488bb8431d`. Continued the existing `integration/s6-live-readiness` worktree and draft PR23 from exact local and remote head `e23052aa4fb9bae009afddc574039f72cfce3c57`; the starting worktree was clean. This report and its raw evidence are committed together with the correction; the containing commit is the exact delivered source revision.

## Three corrections

1. **Reservation validation:** coverage, start timestamp and reserved participant-seconds must be finite safe integers. Coverage must span the original expiry plus 40 seconds; participant-seconds must cover the full original interval plus that margin. The reservation must explicitly approve a non-uncertain operation and match operation, role, worker, binding and start time, with bounded reservation/app identifiers. Missing, NaN, infinite, coercible, fractional, unsafe and insufficient coverage is rejected before any issuer invocation. Initial clock and arithmetic bounds are also checked.
2. **Post-reservation authorization fence:** immediately after reservation validation and synchronously before invoking the issuer, recheck current authenticated scope, unchanged binding/role/worker, active classroom/broadcast, teacher approval, approval readiness, retirement state and stop/authority deadlines. Repeat the fence after the issuer returns. The original scope and deadline cannot be extended through the asynchronous boundary.
3. **In-flight retirement:** requesting retirement immediately fences delivery and replay. While reservation or issuance remains outstanding, retirement promptly returns `confirmed:false` without calling the retirement adapter or settling the reservation. It does not wait indefinitely, pretend to cancel the remote operation or infer cancellation from time. When issuance eventually returns, the grant remains undeliverable; usable app/room/user identity is retained even if other grant fields are malformed. An explicit later retirement attempt can use that identity and must obtain the existing final retirement receipt plus certain local stop before settlement. Issuer rejection/unknown outcome or missing usable identity remains unconfirmed and charged. Concurrent duplicate final retirement still shares one operation and confirmed duplicate retirement remains idempotent.

There is no automatic retry or new provider cancellation protocol. If an issuer never completes, authorization stays fenced and retirement remains unconfirmed; its outstanding reservation is not released. If the issuer throws with an unknown remote outcome, this in-memory contract cannot establish final issuance state and refuses settlement. Durable provider reconciliation remains a prerequisite, not a fabricated success path. Settlement retains the existing meaning of committing/reconciling conservative liability, never refunding on local exit.

## Exact changed paths

- `integration/media/live-grants.mjs`
- `integration/media/readiness-tests/grants.test.mjs`
- `evidence/s6-readiness/SECTION-128-REPORT.md`
- `evidence/s6-readiness/section-128-focused-tests.log`
- `evidence/s6-readiness/section-128-manifest.json`

No receiver code changes were needed. Main, preload, renderer, build/packaging, native B/S, classroom transport, D1 and D2 source are unchanged from the starting revision. Original reports, manifests, SDK inspection evidence and both prior raw test logs remain byte-for-byte unchanged in Git.

## Single focused verification pass

Environment: Windows, existing Node `v24.22.3` and existing dependencies. No dependency installation or additions.

```powershell
node --test integration/media/readiness-tests/grants.test.mjs
```

Result: **21 tests passed, zero failures/skips/cancellations**, duration **159.1501 ms**, recorded verbatim in `section-128-focused-tests.log`. This is the 16 existing private-readiness tests plus five targeted Section 128.1 test groups; it is not a rerun of the earlier 21-test composition/staging suite. No full suite, staging execution or native playback was repeated. No post-test correction or second pass was needed.

New regressions exercise malformed/missing coverage and reservation metadata; deferred reservation followed by lost authority, inactive classroom/broadcast/teacher approval, changed generation, shortened authority or expired stop deadline; retirement during reservation with no issuer invocation; deferred issuance with `localStopped=true` and the fixture's affirmative retirement adapter, proving no early adapter call/settlement, no replacement admission and no reopened delivery; retained late provider identity followed by successful, idempotent final retirement; and unknown issuer outcome/uncertain local stop remaining unsettled. Existing normal receiver start/stop and successful retirement assertions also pass. All issuers, receipts and bridges are explicitly synthetic; no valid RTC credentials were generated.

`section-128-manifest.json` records source hashes, the exact starting/roadmap revisions, result and bounded scope. `git diff --check` passed. Publication is an ordinary push to existing PR23; no manual CI dispatch or polling is part of this task.

## Preserved protections and remaining gates

Production RTC remains disabled, with no registered provider adapter. Binding, roles, single use, replay rejection, expiry, 60-second cap, 40-second margin, break-before-make, uncertain-liability retention and synthetic/native separation are preserved. Existing native and server protections are untouched.

The earlier provider/owner gates remain: approved account/allocation/category conversion/expiry/overage and class duration; reviewed actual issuer and authenticated remote delivery; durable provider retirement/re-entry evidence and allowance-ledger integration; native renewal or approved bounded fresh sessions and S publisher provisioning; asset rights and separate authorization before any live operation. This correction does not resolve those gates or claim live readiness.

No provider research, account API, real credentials, actual room join, VPS access, native rebuild, SDK redistribution, deployment, payment, new workflow, merge, tag or release was performed. The correction is submitted for independent review; work stops here.
