# Section 359 — V1.3.1 consolidated candidate

The owner changed the delivery version to 1.3.1 during this assignment; previous 1.3.0 source fixes and files are preserved. Build source: `041fda24bd3277f888e7de6ad4ce98c113e4d096`. Draft PR43, integration/native-windows-client. No publication or merge.

## Implemented ordinary workflows

- Hidden administrator entry verifies local signed private credentials and releases the student's actual window policy without network authorization. A fresh password from Student Information uses the existing authenticated student-to-teacher TLS command path. The private teacher verifies the owner credential centrally and binds permission to the live classroom session. Removed per-identity policy and authorization buttons. Both private installers automatically initialize the existing owner verifier plus private-scope authorization; existing matching provisioned installations inherit that authorization. Public artifacts contain no owner initializer/verifier.
- Classroom first-join order is recorded in the existing classroom state, retained on resume and used for media pending admission and reclaim candidates. Existing presence prompts protect confirmed-present viewers; genuinely pending recovery is not discarded by the old 180-second timeout. Confirmed-offline media occupancy is cleaned through existing departure/revocation paths without deleting classroom records.
- Provider revocation, local receiver stop and controller/accounting confirmation are separated. Partial retirement is not a permanently cached terminal result. Proven revoke/stop permits a new funded grant after the existing controller reconciliation; old financial liability remains charged. Explicit completed attempts get new operation IDs; outstanding uncertain commands retain retry IDs.
- One-second natural encoder IDRs satisfy remote requests without repeated encoder destruction. Real source resize can still restart capture; normal stop directly terminates the owned live capture process without waiting for interactive FFmpeg input. Student Chinese status follows actual receiver frames/failure, never teacher broadcast state plus raw English status. Retry uses the receiver/grant path.

## Independent review follow-up

The two reported cleanup defects are corrected in this candidate. S5 remembers completed departures by exact classroom/session/generation/worker binding; duplicate cancellation/release succeeds without another financial commit, while a stale release cannot remove a newer connection. Teacher sends the new demand before starting other offline cleanup and never waits for that unrelated work. Failed cleanup retains its retry handle and diagnostic, and does not reach the whole-broadcast failure handler. New focused JS admission/failure and real-S5 duplicate/replacement tests passed; previous unchanged checks below are retained evidence, not rerun suites.

Only the updated scheduler was deployed during idle classroom. Service active, remote hash matches source. Additional backup: /opt/uuuclass/private/v131-release-fix-backup-20261204T124751Z.tar. The current server-update.tar is this one-file incremental correction; the four-file initial deployment remains recorded below.

## Targeted evidence and limits

- Three focused tests passed: fresh signed private student/core authentication and actual TLS view/correction with no identity allowlist; actual S5 scheduler/SQLite old-liability retention and independently funded receiver restart after a simulated lost revocation ACK; authoritative classroom-order admission and explicit retry. The added reconnect/order assertion also passed separately.
- Two targeted scheduler tests passed for candidate ordering, pending recovery and pending admission. A helper import initially caused old tests to be collected too; one existing migration fixture failed with KeyError('v'). Collection was corrected to the two intended checks; that unrelated fixture was not repaired or rerun.
- Real Windows FFmpeg H.264 synthetic encoding produced 46 frames / 4 IDRs while repeated remote keyframe requests caused zero encoder restarts. This is actual encoded-media verification, not live teacher-to-student RTC playback.
- WPF targeted compilation passed (0 errors, existing unused-field warnings). Final packaging performed its ordinary dependency-closure, privacy and role core-start checks. Final content/signature evidence is package-integrity.json.
- Actual logs were preserved privately. Teacher diagnostics show encoder graceful-stop deadline fault at 2026-12-04T12:04:04.573Z, then the student receives stopping and the provider/controller retirement error. The code path causing capture failure during requested restart is corrected. The precise remote request/source event preceding that fault was not logged; do not claim the complete original live sequence was independently reproduced. Historical VPS traces also contain resource/allowance fences; they were not erased.
- No full CLI, full suite, manual CI, whole-product audit, stress test, interactive UAC installation or paid RTC test was requested/performed. Only one Windows PC is available here; three-device live playback, installed GUI/window release and owner classroom acceptance remain unverified. No Stable claim.

## Server activation

Four affected files were applied during idle classroom and source hashes match the VPS. Only uuuclass-media.service restarted, state active. Backup: `/opt/uuuclass/private/v131-source-backup-20261204T123114Z.tar`. Configurations, certificates, AppIds, ports and ledger/accounting data preserved. See deployment.log. No ledger reset or new paid capacity.

## Candidate files

Delivery: `D:\UUUClass-Releases\1.3.1`. Both complete private installers are on Desktop/UUUCLASS-1.3.1-Candidate. AtomGit-Upload holds matching public online installers, signed component manifests and archives. Private-Offline and Private-Deployment must remain private. Unchanged shared runtime and authorized private RTC bundle are reused. Ed25519 component signing uses the existing production key; EXEs remain Authenticode NotSigned.

| Installer | Bytes | SHA-256 |
|---|---:|---|
| AtomGit-Upload\UUUCLASS-Online-student-x64.exe | 48587019 | `816f635800d2ca3df75b07dcac251bd95a436e97ddaf22ae0f13ceb220d835f2` |
| AtomGit-Upload\UUUCLASS-Online-teacher-x64.exe | 48587035 | `c65ae3b1139d6c23777c9294888dab382cf4617ebd7fbecd9cbb21b267cc6f74` |
| Offline-Backup\UUU课堂-学生端-Setup-x64.exe | 122172851 | `87be7cecb6aa2dc4c43df2306c68ada17c2ab30e44c98fe4b0d2f9c48afe9392` |
| Offline-Backup\UUU课堂-教师端-Setup-x64.exe | 122170631 | `d8f520c0d26159a8973cd916436602dcf269890458917206e69803719139f463` |
| Private-Offline\UUU课堂-学生端-Setup-x64.exe | 176097549 | `686c29854373ffeb9ad0f7fd2bb1168f2adc0873bc6597e91010df001632eeb8` |
| Private-Offline\UUU课堂-教师端-Setup-x64.exe | 176095916 | `937f02d4e1df9407f3cb9e512ecd59e3cd56afde3fa0fe1a1c2835e6ae37fd67` |
