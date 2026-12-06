# Section 307 implementation and delivery

Baseline: `248191bdc88ad7045665d4beed08fbe73698fef3`. Sections 305/306 are preserved. No new source audit was performed.

| Assignment | Implemented behavior |
| --- | --- |
| 1 | AtomGit-only explicit `latest?type=latest`, stable three-part tag validation, exact tag attachment routes, bounded HTTPS/redirect policy. Anonymous observation: latest HTTP 400 `No latest release found`; proposed component attachment HTTP 404. No real release/download-CDN acceptance claimed. |
| 2 | Existing clean role publication and pinned Inno extended with native online bootstraps embedding official Node plus only JSZip's dependency closure. Two actual role versions prepared in one local batch; application/runtime/media groups share archives only after exact inventory equality. Original full private installers preserved. |
| 3 | One Ed25519 component contract binds role/tag/version/x64/bootstrap compatibility, dependency graph, exact archive sizes/SHA-512 and every installed file. Deterministic ZIPs, safe members, no reparse traversal. Build preflights matching signing/public keys. Production key remains empty; delivered private fixtures are explicit test-only identities/channels. |
| 4 | Actual file comparison, verified archive reuse, staged full validation, per-role setup mutex and installation lock, pre-mutation flushed journal/backups, replacement rollback and interrupted recovery. Only signed app-owned obsolete files are removed. Previous version retained independently of user data. Real Windows sharing-lock failure was exercised without UAC. |
| 5 | Shared updater/bootstrap planner and engine; bounded fail-open startup, current/newer-local protection, same-version repair, failed-version retry suppression, authoritative classroom fences, protected executable handoff, distinct refused/unknown UAC outcomes, actual restarted role/version acknowledgement after file verification. Old pre-307 clients are not claimed automatically migrated. |
| 6 | Focused signed two-release fixtures cover first install/repair/reuse, failure/cancellation, tampering/unsafe members, interrupted recovery, classroom refusal, manual retry and real Windows file locking. Compiled helper fixtures exercise refusal/unknown/tamper without launching an installer. Final real private payload and CI outcomes are recorded separately. |
| 7 | Private Desktop delivery contains two test-role online executables, exact two-version archives/manifests, bundled loopback feed and owner acceptance instructions. No public SDK/key upload, release, deployment, tag, merge, purchase or interactive UAC test. |

Relevant local checks: the original combined component/resolver/update-gate batch passed 25/25; the final component batch (including actual Windows file locking) passed 10/10. These overlap and are not summed. The native signed-artifact update fixture passed. WPF compilation passed with existing warnings. Production helper and both bootstrap roles compiled during actual preparation.

The maintenance executable has its own bounded ten-minute window, independent of the native updater's short network/RPC deadline. File hashing uses at most eight concurrent readers; security checks are retained. A superseded build failed when the staging tree was refreshed concurrently; final publication is sequential, with no staging mutation during publish. Superseded verification/build output remains local and is not counted as final delivery.

The legacy Electron GUI job is excluded on this native product branch, whose existing native workflow covers relevant core, WPF, installer and new component tests. It remains available for legacy branches. Its prior unfinished GUI checks are not reported as passing.

Reproduction and production trust/publication prerequisites: `native/installer/ONLINE-RELEASE.md`. Private signing key remains outside Git and delivery. Existing `D:\Teacher` / `D:\Student` are not modified; owner interactive installation/upgrade/repair/uninstall and real authorized AtomGit acceptance remain external gates.

## Delivery status

Final executable source: `f38b09babadfa7b978047da27753140660408a37`.
Final native CI passed: https://github.com/RXY712200/UUUClass/actions/runs/47005193314
The owner requested no further checks or waiting. No additional verification is being started.
The long private-directory end-to-end verification was interrupted across continuation and its resumed complete-tree pass had not produced a final result at reporting time. It is **not counted as passed**. Focused signed-fixture tests, actual Windows lock/rollback tests, safe compiled handoff cases, builds and earlier bootstrap extraction evidence remain valid within their recorded scope. The bootstrap extraction record predates the final small backup/close-policy corrections; it is not represented as a final-byte extraction proof.
Final private Desktop installers and exact hashes: `delivery.json`. Two signed fixture releases and all referenced private component archives are included. This is an isolated local trial feed, not a working published AtomGit channel. Production remains blocked by absent publisher key/latest release and unverified attachment availability. Owner interactive installation, repair, upgrade and uninstall remain deferred. Existing installed clients and the Section 306 offline fallback are preserved.
