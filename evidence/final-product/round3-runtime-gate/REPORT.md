# Round 3 — Windows packaging corrections: generic software vs operational runtime (D3, §215/§216)

| Item | Value |
|---|---|
| Branch | `round3/windows-final-runtime-gate` (PR #39, same branch, no new branch) |
| Base | frozen PR37 `3d1b7c6ffde574c9eccbdc5f5b7e07da5c2f5bd8`; PR35 `1d3e8c0…` |
| Previous head | `85bcfd7` (accepted in scope by §215) |
| Report commit | this commit (corrected head; `git log -1` / PR #39) |

This pass applies the §215 corrections and the binding owner decision §216:
**public generic software and the operator-specific operational runtime are
separate scopes**. Public SDK bundling is not mandatory and public redistribution
approval is not a generic-release gate.

## 1. Corrected gate semantics

| Build | Scope | Payload | Record | Result |
|---|---|---|---|---|
| `candidate` | generic dev | LGPL only (vendor assets rejected) | none | `local-encode-decode` |
| `public` + `UUUCLASS_FINAL_BUILD=1` | **generic product** | lawful LGPL payload required | **none** | `local-encode-decode` — passes without vendor RTC/approval |
| `public` final, vendor assets present | generic + optional bundle | LGPL + RTC pack | `public-approved` **matching the pack** | `complete-rtc` |
| `operator` | **operational runtime** | LGPL + RTC pack | `operator-private` matching the pack | `complete-rtc-operator` |
| operator final without the pack | — | — | — | refused |
| candidate marked final | — | — | — | refused |

The final gate now reports `generic.ready` and `operational.ready` separately. A
public final build is checked for application/donor closure, private exclusions,
the lawful local media payload, and the documented operator-provision/discovery
contract (`MEDIA-RUNTIME.txt` + the staged product adapter) — **not** for vendor
DLLs or vendor approval.

## 2. Concrete defects corrected

1. **Staging (README-only development payload).** `stage-app.cjs` intentionally
   writes a README-only `runtime/media-runtime` when no source is supplied, but
   `staging-check.cjs` ran the full payload check and reported 23 missing
   local-media files. `checkPayload()` now recognises the README-only placeholder
   (`present:false, placeholder:true, ok:true`), so ordinary candidate staging
   succeeds again. Real payloads and final builds are not relaxed.
2. **Approval record.** `vendor-approval.json` is now git-ignored, and
   `readApproval()` refuses the obsolete v1 flag-only shape: a record must carry
   `approvedBy`, `agreementReference` and `scope` (plus `operator` for
   `operator-private`).
3. **Record/pack identity.** `runtime-rtc-manifest.json` records distribution,
   operator and agreement reference; the preflight cross-checks them against the
   active record, so a private pack cannot be presented as public by attaching an
   unrelated record (tested: mode, distribution and agreement mismatch each
   rejected).
4. **Claim separation.** `checkPayload()` now returns `complete-rtc-operator` for
   a private pack and `complete-rtc` only for a matching public record; the staged
   `MEDIA-RUNTIME.txt` describes "an operator-provisioned runtime" without
   embedding private agreement identifiers.
5. **Rights/notice wording.** `RIGHTS-RTC.md`/`EXCLUDED-VENDOR.md` now state the
   honest status: private deployment is **conditional on the operator's own
   agreement**, public bundling is **unconfirmed and optional**, neither is legal
   clearance, and the vendor inquiry is withdrawn as an owner action (optional
   draft only, never sent).
6. **Docs corrected**: `RUNTIME.md` (rewritten, also fixing mojibake),
   `RUNTIME-MANIFEST.md` readiness section, `README.md` build modes — generic
   final no longer claims to require RTC.

## 3. Verification (raw in `raw/`)

`node --check` clean on all modules. Harness
(`verify-runtime-gate.cjs`, 13/13 PASS, real SDK DLLs + real receiver build, all
vendor copies confined to an OS temp directory, nothing executed):

1. receiver/SDK x64 + delay-load `volcenginertc.dll`;
2. generic payload → `local-encode-decode`, 23 files;
3. README-only placeholder → ok, `present:false`, no errors (defect 1);
4. operator pack build from the real SDK + helper over the LGPL base (13 RTC files);
5. pack passes under its own record; unrelated public record, distribution
   mismatch and agreement mismatch rejected (defect 3);
6. vendor pack refused in candidate and unapproved public modes;
7. missing vendor DLL and tampered hash rejected;
8. wrong helper refused, missing record refused, flag-only v1 record refused (defect 2);
9. **generic public final build passes without vendor RTC** (§216 correction);
10. operator final refuses a missing pack;
11. generic final refuses a missing media payload and a missing staged module;
12. operator final passes with the pack and a matching record
    (`complete-rtc-operator`, operational ready);
13. frp x64 + Apache-2.0 licence recorded; missing licence rejected.

Not executed: full `stage-app`/electron-builder staging (needs `npm ci` +
Electron), installer build/run, real SDK activation, room join, playback. No
vendor binary is committed; no `.uuuconfig`, AppKey or credential is read or
written.

## 4. Remaining genuine blockers

1. **Operational runtime only:** the operator's own Volcengine agreement and
   sdkDirectory provisioning for the private pack; provider privacy
   disclosure/consent before SDK initialisation (product/owner integration).
2. Project-wide licence/EULA, codec patent review, code signing.
3. The unified fixed head and authorization for the final generic installer build
   and installed-runtime verification. The generic release itself is no longer
   blocked by vendor RTC approval.

## 5. Handoff unchanged (no D1/D2 edits)

- `UUUB_RUNTIME_MODE=shipping` in packaged runs; `media-runtime` root from
  `process.resourcesPath` for the D2 adapter.
- D2-owned `runtime.mjs` still needs the receiver existence check and must report
  `media: unavailable` instead of returning a missing helper path.
- `sdkDirectory` (`UUUB_RTC_SDK_DIR`) stays an operator runtime input; frp stays
  operator-supplied.
- Teacher `.uuuconfig` carries server/join configuration only; it never supplies
  client DLLs and is never bundled.
