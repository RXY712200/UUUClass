# Consolidated 1.1.1 candidate — §§335.1–335.3

Packaged source: `019cb59c19f09c1130a4e33be2941ac89026d2f6`.
Original base: `6ae5bee8add5d834c4de5fd2916430da33f8e153`.
Branch: `integration/native-windows-client`, Draft PR43. Candidate only; no release, tag or merge.

| Item | Implementation and evidence |
|---|---|
| 001 | Future clients download and verify missing archives without building a second staged tree. The installer retains complete staging, integrity checks and transactional apply. Signed cache/update-policy tests pass. |
| 002 | Native update labels distinguish detection, download and verification, with byte totals only when known. Visible `/SILENT` installer progress is enabled; `/VERYSILENT` remains hidden. Existing progress-page message processing and transaction guards are retained. Interactive UAC/automatic upgrade remains owner acceptance. |
| 003 | Existing owner-only Scrypt maintenance and release/revoke semantics are preserved. The private delivery includes the secure local provisioning helper. Actual installed data directories are `%APPDATA%\UUUCLASS\teacher` and `student`; the owner must choose a password locally. Temporary-instance enable/release/revoke tests pass. No password or owner verifier was invented or placed in public packages. |
| 004 | Preserve original receiver faults and actual process-exit proof, retain the opaque grant during retirement retries, and allow a bounded eight-second initial decoder startup. The actual provider response uses `UserID`/integer `Status`; its parser is corrected. A successful ban receipt is retained while waiting for departure, avoiding rejection of the later “already banned” response. Both real capture/RTC/decoder start-stop runs delivered new frames, including restart. Both stopped normally; final controller receipt reports exit 0 and zero workers. |
| 005 | Shared authored-source checks and native parse5 diagnostics identify missing delimiters and ordinary mismatched/unclosed tags, while allowing void/optional end tags. Failed previews hide stale output; valid corrections clear only their associated validation banner. Authored bytes remain unchanged. |
| 006 | Initial XAML opacity/taskbar settings and pre-initialization native shell transparency suppress the main shell during startup. A responsive initialization window precedes the mandatory update gate. Both roles' gates and responsive main windows were exercised. Native HWND creation order is not a measurement of visible pixels; final perceptual flash acceptance remains with the owner. |
| 007 | Join fields and focus order are name, then student ID. Actual student dialog labels were inspected. Identity bindings, leading zeros and roster column order are unchanged. |
| 008 | Versioned document image maps, SHA-256 content reuse, scoped missing checks/retrieval and 128 KiB upload chunks reuse classroom authority/transport. Relative HTML/srcset/CSS references, explicit imports, drafts/submissions, review/thumbnail, correction/library and checked ZIP history preserve resource identity without rewriting stored source. Real loopback transport, native preview construction/Save As, library and archive recovery pass. |
| 009 | A non-activating, click-through red outline follows the actual selected display capture, including continuation, and closes on stop/failure/exit. It requests supported Windows capture exclusion. Actual WPF overlay appearance and exclusion from a received screen image remain owner checks; the live evidence here used the production core/decoder/frame bridge rather than an interactive teacher overlay. |

## Verification

Fifteen focused checks pass: 11 in `focused-tests.log`, two in `provider-tests.log`, and two in `update-tests.log`. No broad audit, stress campaign or manually dispatched CI was performed. The actual media run is recorded in `live-start-stop-restart.json`; cleanup is recorded separately. Decoded frames reached the native frame bridge; this is not a claim of independently observed installed WPF screen painting.

Observed old production installer logs separated approximately 75.8 seconds in apply and 11.0 seconds in commit. These are existing observations, not measured post-fix speed claims. The small signed-cache fixture timing in the update log is not production performance.

Both production component signatures, bootstrap hashes and application contents were checked. All 6,930 previous shared-runtime files retain their hashes; 245 files support the new image/CSS parsers. The media archive is reused byte-for-byte from 1.1.0. Four offline EXEs were unpacked to verify the actual assembly, corrected core source, signed inventory and media manifest. Both complete private EXEs contain the unchanged authorized receiver/SDK bundle. Restricted SDK bytes and private deployment configuration are absent from the nine public upload assets.

Reproduce focused source checks from the repository root:

```powershell
node --test image-resources.test.cjs native/core/tests/resource-ops.test.cjs preview.test.cjs student-maintenance-release.test.cjs integration/media/tests/receiver-retirement.test.mjs
node --test --test-name-pattern='actual provider UserID|reuses its actual ban' integration/media/tests/provider.test.mjs
node --test --test-name-pattern='client cache download|actual core update policy' packaging/windows/components.test.cjs
```

The native core staging/dependencies must be available (`node native/stage-core.mjs`). Build with the existing production script, version `1.1.1`, existing production signing key, and existing authorized private runtime bundle. Local raw build and verification scripts/logs remain under `D:\UUUClass\.local\section335`.

## Narrow VPS correction

Only `provider-volcengine.mjs` and the retirement diagnostic function in the deployed `live-grants.mjs` changed. Deployed hashes:

- Provider: `81d3bd995009f4f9377bc5453d80de5b3b25cc957d01891e4cf9a5504b8b6f26`.
- Grant module with the narrow overlay: `d7772c2231e7e3e7670e4eec3516a599e63619f21448832ea029726626d23a50`.

The deployed grant module had an older baseline; its other functions were preserved rather than replaced from the repository. `vps-retirement.patch` records that overlay. Backups are retained in the existing private deployment directory. Only the media service was restarted, after confirming no active native media processes. Scheduler, ledger, AppIds, allowance policy, certificates, STCP routing and public ports were not changed. Existing uncertain liabilities were not cleared or falsely settled.

The observed `UserList/UserID/Status` schema and 0/1 meanings match the [provider's GetRoomUsersProperty contract](https://docs.volcengine.com/docs/real-time-communication/get-room-users-property?lang=zh). The successful-ban/departure distinction retains the [BanRoomUser contract](https://docs.volcengine.com/docs/real-time-communication/ban-room-user-2020-12-01?lang=zh).

## Delivery and remaining owner acceptance

`D:\UUUClass-Releases\1.1.1` contains `AtomGit-Upload` (nine assets), `Offline-Backup`, `Private-Offline`, `Private-Deployment` and `Evidence`. Desktop copies are in `UUUCLASS-1.1.1-Candidate`; its `Offline` folder contains the complete private trial installers. Deployment configuration and licensed runtime are reused unchanged.

The online EXEs retain the real production channel. Until the owner publishes a new release, that channel still resolves the existing published version; use the complete private offline candidates to try 1.1.1 now. No AtomGit release was modified.

Image limits are explicit: 700 KB per image, 30 linked references per document, and approximately 1.8 MB of generated preview HTML/data URLs. Missing/oversized assets are reported. No arbitrary filesystem or network resource access is added.

The owner still performs interactive installation, UAC, upgrade/uninstall and ordinary classroom/visual acceptance, including capture-border exclusion. To enable local maintenance, run the private `provision-maintenance.ps1` helper with `-Role student -NodePath 'D:\Student\core\node.exe'` and choose the password through its secure prompt. Existing credentials are preserved. Component manifests use the existing production Ed25519 key; Windows Authenticode signing was not performed. This candidate is not announced as Stable.
