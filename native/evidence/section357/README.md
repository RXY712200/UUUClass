# V1.3.0 candidate delivery

Accepted implementation baseline: `575510d12056c276369b7437055582b3dc531691`. Exact build source: `6b7636954f87845a9ce5a7ed971371f7d40d6067` (version, dependency-lock and CSS association corrections). Branch: `integration/native-windows-client`, Draft PR43.

Delivery: `D:\UUUClass-Releases\1.3.0`. Desktop: `C:\Users\rxy71\Desktop\UUUCLASS-1.3.0-Candidate`.

## Installers

| Directory / file | Bytes | SHA-256 |
|---|---:|---|
| AtomGit-Upload\UUUCLASS-Online-student-x64.exe | 48587019 | `220f4daac94cb71fe99e541eb43162c06ab1e5806166c41ede84ec15d43b56c1` |
| AtomGit-Upload\UUUCLASS-Online-teacher-x64.exe | 48587034 | `40f7625526f53aaabde2c6b17ae657709de5f9d1f174e784cc1e173feba3f1c4` |
| Offline-Backup\UUU课堂-学生端-Setup-x64.exe | 122177205 | `446fb000c4c5a56fbc96b4dbed3918cc5fb279235b758db305b28ce28d34a13c` |
| Offline-Backup\UUU课堂-教师端-Setup-x64.exe | 122173935 | `97624f539fa1dbe325093be561218948622394b90059783155bf33d05dfacd8c` |
| Private-Offline\UUU课堂-学生端-Setup-x64.exe | 176102858 | `c88e3450d5a3f71d9fa1204d20229bebd12ab6f828aac271c1e91b3afb65fa49` |
| Private-Offline\UUU课堂-教师端-Setup-x64.exe | 176099279 | `8f8f2ee67d3bc1d118b43e8baca9408cc8e728eb5ea429e58c5f8402123e2326` |

Desktop copies match both Private-Offline files byte for byte. Those are the complete authorized private installers. Public Offline-Backup packages intentionally exclude the restricted offline runtime and maintenance provisioning. Do not substitute them for the private owner trial installers.

## Public AtomGit attachment set — prepared, not uploaded

- `UUUCLASS-1.3.0-student-x64.components.json`
- `UUUCLASS-1.3.0-teacher-x64.components.json`
- `UUUCLASS-Online-student-x64.exe`
- `UUUCLASS-Online-teacher-x64.exe`
- `UUUCLASS-x64-shared-media-986b1668510f3edb.zip`
- `UUUCLASS-x64-shared-runtime-e985f94725ddce81.zip`
- `UUUCLASS-x64-student-application-b7d1133e9f61033c.zip`
- `UUUCLASS-x64-teacher-application-c681123e2d4617bb.zip`
- `release-inventory.json`

The unchanged shared runtime archive was reused from 1.2.0; the media archive changed only in runtime-manifest.json metadata. Public/private assets remain separate. The authorized signed RTC bundle is embedded unchanged in both private installers; signed maintenance initialization is retained in the private student installer. No deployment configuration, signing key, maintenance initialization or vendor SDK DLL is in the public application archives.

## Essential packaging verification

- Existing production Ed25519 manifest signatures, bootstrap/archive sizes and digests verified for both roles. Current affected core source and role assemblies match packaged content.
- Both actual private EXEs were unpacked; their current native binaries/core, complete authorized runtime bundle, and private student maintenance initialization were verified. File/assembly metadata is 1.3.0.0 and role manifests are 1.3.0.
- Normal packaging pipeline published both self-contained roles, checked dependency closure, and started each published core through core.ready and role hello.
- No GUI launch, interactive installation, upgrade, feature-suite rerun, source audit, CI or real RTC test was performed. Original D:\Teacher and D:\Student are preserved.
- Signing is the existing Ed25519 component/manifest trust pipeline. The installer EXEs remain Windows Authenticode **NotSigned**, as before; this delivery does not claim a trusted Windows publisher certificate.

## Authorized server activation and supplementary corrections

The two-file server archive was applied while no media controller/worker was active. Only uuuclass-media.service was restarted and returned active. Remote hashes match local source; backup: /opt/uuuclass/private/v130-source-backup-20261204T104340Z.tar. Configuration, certificates, provider settings and accounting data were preserved. See vps-deployment.log. The existing private owner.uuuconfig is unchanged.

All third-party lockfile entries exactly match the pre-version-bump baseline; only root application versions remain 1.3.0. A focused real-file test verifies Chinese/space-containing sibling CSS names, existing reference rewriting, Save As rename, subsequent saves, blank external mode and internal mode. Existing CSS overwrite confirmation remains in both role Save As handlers. No full test suite or CI rerun was performed.

Full local inventory: `delivery.json`. Signature/content evidence: `package-integrity.json`, version metadata: `versions.json`. Reproducible content checker: `node native/evidence/section357/verify-packages.cjs` from D:\UUUClass after the documented local extraction.

Owner interactive installation, ordinary usage, upgrade and live classroom acceptance remain pending. Candidate only: no publication, release/tag creation, live update-pointer change or merge.
