# Section 315 — Replace the affected v1.0.0 attachments

Corrected upload set: `D:\UUUClass-Releases\1.0.0\Section315-Corrected\AtomGit-Upload`.
Matching offline recovery installers: sibling `Offline-Backup`.
The original upload/offline sets, private deployment kit and Section 314 download evidence remain at their original paths.

Do not install or use startup updates while attachment replacement is in progress. AtomGit replacement is not assumed atomic; unchecking latest alone is not assumed to hide this release. Do not change the version/tag or mark Stable.

1. Upload these **two new application archives first**:
   - `UUUCLASS-x64-teacher-application-317283cba04e276b.zip`
   - `UUUCLASS-x64-student-application-753136d3af627420.zip`
2. Replace these **five same-name attachments** with the corrected local files:
   - `UUUCLASS-Online-teacher-x64.exe`
   - `UUUCLASS-Online-student-x64.exe`
   - `UUUCLASS-1.0.0-teacher-x64.components.json`
   - `UUUCLASS-1.0.0-student-x64.components.json`
   - `release-inventory.json` (last)
   If the UI requires deletion before uploading the same filename, replace only these specific attachments; keep installation paused throughout the inconsistent window.
3. **Keep these shared attachments unchanged; do not re-upload them**:
   - `UUUCLASS-x64-shared-runtime-86d72e9f9018831c.zip`
   - `UUUCLASS-x64-shared-media-5df3f0f3e8cc8458.zip`
4. Once both corrected manifests and every referenced file are present, perform the planned bounded anonymous verification of the seven changed attachments plus release metadata. Reuse Section 314 verification of the two unchanged shared archives. Exact expected bytes/SHA-256 are in `Evidence\finalization.json`.
5. Only after the corrected set is complete and verified, remove these **two obsolete application archives**:
   - `UUUCLASS-x64-teacher-application-11ef282a4908fb03.zip`
   - `UUUCLASS-x64-student-application-68f4109616e02972.zip`
   Preserve automatically generated source archives and all unrelated release metadata.

The final intended custom attachment set contains nine files. No private deployment/runtime kit, signing key or offline installer belongs in this upload set.

Any previously installed pre-fix 1.0.0 requires a corrected standalone online bootstrap or corrected offline repair: its old host policy cannot fetch the manifest. No existing installation was upgraded or tested here. Ordinary private configuration/runtime persistence remains unchanged; use the retained private kit when provisioning a machine.

This correction adds only `file-cdn.gitcode.com`. HTTPS, default port, credential rejection, Ed25519, hashes/sizes and isolated test-loopback rules remain in force. A real anonymous manifest request through the application's production resolver passed. No CI rerun, dependency rebuild, private-kit regeneration, live RTC/UAC test or remote release change was performed.
