# Section 318 implementation report

Product/package source: 8055ee3cbc981680a5b3c85343b79e8a45f56b05. Existing compiled role/runtime assets reused; no application-feature or 1.1.0 change.

Root cause: the actual saved owner error is EPERM mkdir D:\. Reproduced with the byte-identical Section315 teacher bootstrap's embedded Node and CLI before any network download: recovery took the parent of a drive-child target and recursively attempted to create the existing drive root. Node returns EPERM for that operation. The fix skips mkdir when the parent exists, preserving path checks and normal lock/rollback behavior. Exact original selected child path was not retained in the one-line owner log; no path was invented.

Progress: prepare now emits real component download received/total and query/detection/extraction/verification phases. A nonblocking Inno monitor refreshes a native marquee/determinate progress page every 100 ms; preparation cancellation signals the child, and timeout/crash checks are bounded. Apply/commit stay noncancellable with responsive indeterminate status and normal Inno file-copy progress. Apply failure also invokes existing recovery. UTF-16 status/plan handoff is retained. Sanitized diagnostics survive under LocalAppData/UUUCLASS/InstallerLogs/{role}; no TLS, host, signature/hash, transactional or security setting was relaxed.

Verification:
- 12 focused component regressions passed, including real Windows volume-child recovery and byte/phase progress.
- Real archive download cancellation passed in 1.67 s: nonzero exit, zero partial files, zero prepared directories and no target created.
- Full production CLI path using actual embedded runtime/dependency closure and the corrected scripts: teacher prepare/apply/commit 85.81/130.41/26.74 s; student 86.80/140.55/32.42 s. Production signed manifests and actual role archive downloads were used; shared archives reused existing verified content. Both targets are isolated D:\ children, with no existing User Data modified.
- Actual role EXEs launched using isolated data; teacher and student main windows observed after 64.98 and 57.75 s, respectively, then closed. These are application-launch/update-check times, not UAC-to-installer-window times.
- Both repaired online EXEs were extracted and their actual embedded Node/scripts verified against the full-path test; each actual embedded CLI successfully recovered a drive-child target. Both offline EXEs contain the corrected scripts and matching signed installed inventories. Both role manifests verify; bootstrap hashes bind; only two portable scripts and staging metadata changed in application payloads. Shared runtime/media identities remain unchanged.

Delivery and exact asset/obsolete/offline hashes: D:\UUUClass-Releases\1.0.0\Section318-Repair\Evidence\finalization.json. Replacement and short remaining owner acceptance steps: REPLACE-AND-ACCEPT.md. Seven remote attachments change; shared ZIPs remain unchanged. No release mutation was performed.

Limits: production Inno/UAC interaction and visually observed installer progress were not exercised; the full tested component transaction is not a claim of elevated interactive installer acceptance. The pre-wizard UAC delay has no measured diagnosis, so no speculative startup/security change was made. Corrected application archives are not yet published; installed-window tests used the currently published, signed Section315 payload with the repaired bootstrap transaction engine. No CI rerun, unrelated full audit, private-kit regeneration, actual update, RTC room, Stable claim or merge.
