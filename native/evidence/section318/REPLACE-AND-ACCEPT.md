# Section 318 — owner replacement and acceptance

Corrected complete upload set: D:\UUUClass-Releases\1.0.0\Section318-Repair\AtomGit-Upload.
Matching offline recovery set: sibling Offline-Backup. Existing signing identity, prior deliveries, original error logs, private configuration/runtime kit and User Data are preserved. The release version remains 1.0.0.

No AtomGit changes have been made. Only the owner may authorize/manual perform replacement. Keep installations/startup updates paused during the non-atomic replacement window.

1. Upload the new application archives first:
   UUUCLASS-x64-teacher-application-67e3ca73d69b55eb.zip
   UUUCLASS-x64-student-application-45ab0a81ff49df8b.zip
2. Replace the two same-name online EXEs, the two same-name 1.0.0 role component manifests, and release-inventory.json (last), using this corrected upload directory. Exact bytes/SHA-256 are in finalization.json and attachment-hashes.csv.
3. Keep shared runtime 86d72e9f9018831c and shared media 5df3f0f3e8cc8458 ZIPs unchanged. Do not upload any private kit or signing key.
4. Only after corrected manifests and all referenced assets are present and verified, remove obsolete application archives teacher 317283cba04e276b and student 753136d3af627420. Do not retag, change version, mark Stable or delete source archives.

Actual owner acceptance still required (no interactive UAC test was performed remotely):
- After separately authorized publication/verification, run each corrected online installer from the normal Windows Desktop, accept ordinary UAC, and record UAC-acceptance-to-visible-wizard time. Do not disable security protections or change environment variables.
- Choose an isolated ordinary directory, including a direct D:\ child to exercise the repaired case. Confirm the prepare page remains responsive and shows query/download byte counts/verification; unknown totals use an animated progress bar. Cancellation is available during preparation.
- Complete installation, keep the normal launch option checked, and confirm the corresponding teacher/student window opens. Test ordinary interactive progress and shortcuts/registration here; these were not established by the CLI-only transaction proof.
- If a step fails, preserve the error shown and newest log under %LOCALAPPDATA%\UUUCLASS\InstallerLogs\teacher (or student). Logs persist after the Inno temporary directory is deleted. Do not clear User Data. Old pre-fix 1.0.0 needs the corrected standalone bootstrap/offline repair.

Automated evidence deliberately distinguishes the currently published Section315 application from the unpublished repair: the full production test used extracted official bootstrap runtime/dependencies plus the fix, production manifest and real role-application downloads, cached already-verified shared archives, prepare/apply/commit and actual installed-role window launch. Final EXE inspection verified the same Node/scripts/closure and root recovery using each actual repaired bootstrap, plus corrected offline scripts and signed inventory. This is not a claim that the unpublished application archive was downloaded from AtomGit or that Inno/UAC interaction was exercised.

Startup delay before the wizard was not measured through UAC. No avoidable pre-window bottleneck was demonstrated; startup security checks and the deferred taskbar-icon issue were not altered.
