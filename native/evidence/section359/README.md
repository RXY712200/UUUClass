# Section 359 — V1.3.1 consolidated candidate

The owner changed the delivery version to 1.3.1 during this assignment; previous 1.3.0 source fixes and files are preserved. Build source: `12cb3de3222de3bf2073bb968204b57e4261c7b8`. Draft PR43, integration/native-windows-client. No publication or merge.

## Implemented ordinary workflows

- Hidden administrator entry verifies local signed private credentials and releases the student's actual window policy without network authorization. A fresh password from Student Information uses the existing authenticated student-to-teacher TLS command path. The private teacher verifies the owner credential centrally and binds permission to the live classroom session. Removed per-identity policy and authorization buttons. Both private installers automatically initialize the existing owner verifier plus private-scope authorization; existing matching provisioned installations inherit that authorization. Public artifacts contain no owner initializer/verifier.
- Classroom first-join order is recorded in the existing classroom state, retained on resume and used for media pending admission and reclaim candidates. Existing presence prompts protect confirmed-present viewers; genuinely pending recovery is not discarded by the old 180-second timeout. Confirmed-offline media occupancy is cleaned through existing departure/revocation paths without deleting classroom records.
- Provider revocation, local receiver stop and controller/accounting confirmation are separated. Partial retirement is not a permanently cached terminal result. Proven revoke/stop permits a new funded grant after the existing controller reconciliation; old financial liability remains charged. Explicit completed attempts get new operation IDs; outstanding uncertain commands retain retry IDs.
- One-second natural encoder IDRs satisfy remote requests without repeated encoder destruction. Real source resize can still restart capture; normal stop directly terminates the owned live capture process without waiting for interactive FFmpeg input. Student Chinese status follows actual receiver frames/failure, never teacher broadcast state plus raw English status. Retry uses the receiver/grant path.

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
| AtomGit-Upload\UUUCLASS-Online-student-x64.exe | 48587019 | `cfdf6fee4b2adca329e5265eae9ee4d2c16fca098d99651d1f16609e6bc1bab3` |
| AtomGit-Upload\UUUCLASS-Online-teacher-x64.exe | 48587035 | `f2b017f7f73787c830292a219cb50140699e6b646cc27c0efed529ea004d8971` |
| Offline-Backup\UUU课堂-学生端-Setup-x64.exe | 122194693 | `27287e837d5ec3b0a6610864ee9f10ad29f7229450e84ec42b28031a10a16b48` |
| Offline-Backup\UUU课堂-教师端-Setup-x64.exe | 122190586 | `1d3c78520b75c7d8d1fee61a9b0bc8f3c9fe0786b25b3970268794ba157a637c` |
| Private-Offline\UUU课堂-学生端-Setup-x64.exe | 176119233 | `9d38bad3507f1e7fb7d28963f749a35f198bd738f7af0e1186aa1623ee4e2d45` |
| Private-Offline\UUU课堂-教师端-Setup-x64.exe | 176116991 | `fdeb98da333699665fe131b01d3753ea0f9f8c4cd362e672064b7fa937a022ac` |
