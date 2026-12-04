# V1.3.0 candidate delivery

Accepted implementation baseline: `575510d12056c276369b7437055582b3dc531691`. Exact build source: `6dd793c7338130af871ac5bff064427ea75aaa39` (version-only commit). Branch: `integration/native-windows-client`, Draft PR43.

Delivery: `D:\UUUClass-Releases\1.3.0`. Desktop: `C:\Users\rxy71\Desktop\UUUCLASS-1.3.0-Candidate`.

## Installers

| Directory / file | Bytes | SHA-256 |
|---|---:|---|
| AtomGit-Upload\UUUCLASS-Online-student-x64.exe | 48587019 | `3c683ab67d5cf6eb532e262f41a5ea43e34933a4df0a74acc5924fe5114930fb` |
| AtomGit-Upload\UUUCLASS-Online-teacher-x64.exe | 48587034 | `becbe97cd2e2388112c5e7604b358ad76836737fc3d2fa91f1301c9c923bc3d6` |
| Offline-Backup\UUU课堂-教师端-Setup-x64.exe | 122159620 | `4da3b0fc6fed43e9c861f50c0c09a989997415fce23307cba55d38d41328d887` |
| Offline-Backup\UUU课堂-学生端-Setup-x64.exe | 122174340 | `52a731ac93d649a2db9802df777317632e3236f8666159194526601de4d7b2c2` |
| Private-Offline\UUU课堂-教师端-Setup-x64.exe | 176086111 | `6b0e1dba53a9c363a169981562c9fb908ceb65a0f8502ec6aa627e283120cb8a` |
| Private-Offline\UUU课堂-学生端-Setup-x64.exe | 176100350 | `4048c86d783487ea917b132030b66de770f121089eabf8fd790ff2ccc62039c2` |

Desktop copies match both Private-Offline files byte for byte. Those are the complete authorized private installers. Public Offline-Backup packages intentionally exclude the restricted offline runtime and maintenance provisioning. Do not substitute them for the private owner trial installers.

## Public AtomGit attachment set — prepared, not uploaded

- `UUUCLASS-1.3.0-student-x64.components.json`
- `UUUCLASS-1.3.0-teacher-x64.components.json`
- `UUUCLASS-Online-student-x64.exe`
- `UUUCLASS-Online-teacher-x64.exe`
- `UUUCLASS-x64-shared-media-b711072c7efabaea.zip`
- `UUUCLASS-x64-shared-runtime-e985f94725ddce81.zip`
- `UUUCLASS-x64-student-application-476e43847920a190.zip`
- `UUUCLASS-x64-teacher-application-54b8a5222cef4a55.zip`
- `release-inventory.json`

The two unchanged shared archives were byte-verified and reused from 1.2.0. Public/private assets remain separate. The authorized signed RTC bundle is embedded unchanged in both private installers; signed maintenance initialization is retained in the private student installer. No deployment configuration, signing key, maintenance initialization or vendor SDK DLL is in the public application archives.

## Essential packaging verification

- Existing production Ed25519 manifest signatures, bootstrap/archive sizes and digests verified for both roles. Current affected core source and role assemblies match packaged content.
- Both actual private EXEs were unpacked; their current native binaries/core, complete authorized runtime bundle, and private student maintenance initialization were verified. File/assembly metadata is 1.3.0.0 and role manifests are 1.3.0.
- Normal packaging pipeline published both self-contained roles, checked dependency closure, and started each published core through core.ready and role hello.
- No GUI launch, interactive installation, upgrade, feature-suite rerun, source audit, CI or real RTC test was performed. Original D:\Teacher and D:\Student are preserved.
- Signing is the existing Ed25519 component/manifest trust pipeline. The installer EXEs remain Windows Authenticode **NotSigned**, as before; this delivery does not claim a trusted Windows publisher certificate.

## Pending server activation

`Private-Deployment/server-update.tar` contains only `integration/media/formal-runtime.mjs` and `modules/server-media/src/s5_scheduler.py`, the server-side runtime differences since the deployed 1.2.0 source baseline (request expiry and UNKNOWN presence interval). Activation is pending: clients do not activate these server fixes. The existing complete private owner.uuuconfig is copied unchanged from 1.1.1. Private instructions describe idle-only backup, applying these two files and restarting only uuuclass-media.service; no provider/route/certificate/accounting changes. No VPS access or deployment occurred.

Full local inventory: `delivery.json`. Signature/content evidence: `package-integrity.json`, version metadata: `versions.json`. Reproducible content checker: `node native/evidence/section357/verify-packages.cjs` from D:\UUUClass after the documented local extraction.

Owner interactive installation, ordinary usage, upgrade and live classroom acceptance remain pending. Candidate only: no publication, release/tag creation, live update-pointer change or merge.
