# Section 306 consolidated implementation evidence

Starting revision: `3e8f0b04aa460c6945a17ce7280cbd399c4b3a80`.
Branch: `integration/native-windows-client`, Draft PR43. Existing dirty changes were preserved.
Section 306 supersedes the unfinished exhaustive source audit; no new independent audit was performed.
Section 305 highlighting is preserved. Section 304, deployment, paid RTC, merge and release remain excluded.

| Entry | Disposition: fixed (including preserved correct contracts) |
| --- | --- |
| 1 | Draft edits arriving during an RPC remain pending; bounded failure retry follows completion. |
| 2 | Opening eligible local HTML/CSS schedules a network draft independently of disk clean state. |
| 3 | Retained documents use their loaded CSS policy; existing exercise-ID submission fence remains. |
| 4 | Paired saves stage both files, retain backups and restore originals on ordinary replacement failure. |
| 5 | Both native roles and legacy Save As explicitly confirm existing sibling CSS overwrite. |
| 6 | Shared 2 MiB pre-read bound includes automatically linked CSS. |
| 7 | Material scheduling is deferred; rendering no longer recursively invokes itself on download start. |
| 8 | At most four material data URLs remain in memory; stale classroom cache/state entries are pruned. |
| 9 | A real disconnected-to-ready transition permits delayed retries, at most three automatic attempts per material; manual retry remains. |
| 10 | One RPC deadline covers lock/write/flush/response; a partial-write timeout closes the owned core, never replays mutations. |
| 11 | Transient renewal preserves explicit approval; actual helper stop and retirement/expiry still fence reacquisition. |
| 12 | Expiring authenticated frames prune only completed receipts; active fences remain; exact-scope idempotent cleanup cannot be starved at the unchanged 4096 bound. |
| 13 | Per-scope/AppID cleanup records survive negative reuse results; ordinary renew retries at a bounded rate; ACK alone is insufficient. |
| 14 | An independent bounded startup guard maintains host renewals after ingress readiness while enforcing teacher authority and the startup deadline. |
| 15 | Readiness and broadcast start compare effective running and selected profiles, including edits under the same ID. |
| 16 | Helper acknowledgement has a 120-second wait; unresolved handoff remains pending and cannot start a duplicate installer or close the working app. |
| 17 | WebView2 preflight accepts nonzero four-component decimal versions and preserves missing-runtime behavior. |
| 18 | Durable block causes use a composite key; legacy migration preserves unknown overwritten causes. Resource proof cannot clear financial/credential blocks. |
| 19 | Expired settled grant records and used IDs are pruned; uncertain S5 liabilities remain durable. Offline 1030-grant regression passes. |
| 20 | Disconnected cached snapshots are explicitly unauthenticated and do not refresh the receiver lease. |
| 21 | The actual Loaded dialog event sends classroom checkAck, awaited before response; the existing coordinator maps the classroom check to its distinct media challenge. |
| 22 | All actual session release/replacement paths cancel exact pending demands; assigned sessions retain unknown responsibility until verified retirement/expiry; ungranted assignments release immediately. |
| 23 | Valid usage below conservative reservations is accepted without claiming coverage; uncovered liability remains additive; malformed/regressing observations fail. |
| 24 | A positively retired assignment obtains a fresh reservation on ordinary reacquisition; no committed charge reuse or overlapping grant. |
| 25 | The private controller distinguishes definitive reservation refusal from unknown delivery; proven no-token refusal is immediately retryable. |
| 26 | Python independently expires bounded request receipts, rejects expired replay and preserves state-fenced cleanup even at full capacity. |
| 27 | The generator already preserved explicit false; runtime materialization now preserves the same approval AND enable condition and refuses disabled startup before issuance. |
| 28 | Stop verifies the owned server command and waits for controller/worker cleanup; a matching positive cleanup receipt is required before reporting STOPPED. |
| 29 | Decimal-only BigInteger ranges preserve leading zeroes, bounded input length and at most 120 generated IDs. |
| 30 | Gallery refresh keys include real participant IDs and displayed identity labels. |
| 31 | Immutable-source thumbnail work is coalesced and bounded; obsolete gallery work is skipped after queueing; uploaded thumbnails retain preference. |
| 32 | WPF and native/domain upload boundaries use the complete 180 KiB encoded URL bound, within the existing 256 KiB transport envelope. |
| 33 | A single 150-second abortable network attempt fits the 180-second UI deadline, bypasses the classroom mutation queue and checks cancellation before offering installation. |
| 34 | Signed role/version/hash metadata is rechecked by the core and helper; the helper hashes the exact held file under a write/delete-denying share mode before elevation. |
| 35 | An omitted legacy subscriber reference serializes as the valid empty placeholder; per-session subscriber identities remain unchanged. |

## Verification

- Focused offline JavaScript batch: 71/71 passed; subsequent changed-contract batch 18/18 passed; final changed grant/runtime/receipt regressions passed. These batches overlap and are not summed.
- S5 Python batch: 48 tests, 46 passed and 2 Linux-only skips on Windows. Changed closure checks and the saturated-controller regression passed after final corrections.
- Actual native headless teacher/student TLS: 16/16; media control: 23/23.
- Signed fixture update download, manifest-bound handoff and post-download tamper rejection passed. No actual installer or UAC was invoked.
- WPF compilation passed; final self-contained role publish and private payload evidence are recorded in delivery.json after packaging.

Reproduce the focused checks:

```powershell
node --test local-source.test.cjs integration/media/tests/*.test.mjs integration/media/readiness-tests/*.test.mjs
python -m unittest discover -s modules/server-media/tests -p "test_s5*.py"
node native/stage-core.mjs
node native/core/tests/core-e2e.mjs
node native/core/tests/media-control.mjs
node native/core/tests/update-check.mjs
```

The receipt compatibility fallback is restricted to already idempotent stop/release/retirement operations under existing exact-scope and durable ledger fences. Ordinary/authorization-issuing operations cannot use it. Expired authenticated frames are rejected before pruning. Unknown grants/charges are retained, never refunded by resource recovery.

Owner interactive installation, upgrade, uninstall, UAC and ordinary installed-product acceptance remain deferred by explicit owner instruction. Existing `D:\Teacher` and `D:\Student` are preserved. Private receiver/SDK payloads stay on this computer and are never committed or uploaded.

The first full Windows CI run passed 350 tests but failed two claimed-retirement/renewal seams. Internal controller requests now leave a 5-second sampling margin below their 60-second frame envelope (without extending any RPC, media, quota or authority deadline). The two seams now assert the actual retirement receipt before attempting renewal; the final CI result is recorded with delivery evidence.

## Final delivery

Executable source revision: `cd89202b65b55691d72bba87e02de97eebef8db3`.
Both complete private 1.0.0 installers are on the Desktop in `UUUClass-1.0.0-PR43-cd89202-private`; exact paths and SHA-256 values are in `delivery.json`.
Each extracted payload contains 7,080 files, all byte-identical to its published tree, including the matching RTC receiver and all 45 existing SDK files. Installer assertions and privacy exclusions passed. The earlier candidate was moved into `.local/section306-superseded-desktop-1341816` to avoid confusing it with this delivery.

Final native CI: **passed**, including headless core, both WPF roles, EXE setup and MSI packaging:
https://github.com/RXY712200/UUUClass/actions/runs/46914922298

Final general Windows CI: **354 unit tests, 352 passed, 2 skipped, 0 failed**. Its subsequent legacy Electron desktop step did not finish and was cancelled at the job time limit (step 15:30:48–15:43:16 UTC). Later desktop/portable steps are unverified, not counted as passed:
https://github.com/RXY712200/UUUClass/actions/runs/46914922371

The first CI's two renewal failures did not recur after the internal request sampling-margin correction. No further full run or packaging cycle was initiated after final artifact verification. Duplicate push-triggered CI runs were cancelled; the PR-triggered native run completed successfully.

Existing installed executable hashes remain unchanged:
- Teacher: `9668b8313d358afdcf58a259b6ade8a6029046224c0f227c49314e03196afc94`.
- Student: `f1379844c47fd66f012c9469d872de38685b58954e57f0cc1b8a555636001be6`.

Remaining external gates: owner interactive installation/upgrade/uninstall and ordinary installed use; the unfinished legacy desktop CI; authorized code signing if trusted-publisher distribution is required; real provider/room acceptance was not performed or charged. No restricted binaries were uploaded. No Section 304 implementation, deployment, merge, release or update-pointer change.
