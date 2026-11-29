# D5 release dependency / redistribution inventory

Status: read-only preparation. This is not D5 acceptance, legal clearance or
publication authorization.

## Inspected frozen sources

| Source | SHA | Relevant paths |
|---|---|---|
| PR16 app/version | `c3be178b3af930d3b55286bbe5e43a8123ffc47d` | `package.json`, `package-lock.json`, `notices/*` |
| PR7 local media | `5bd09ce8ab01b2d6c6edb79f5ace1aca924af6f2` | `modules/local-screen-media/docs/SHIPPING_RUNTIME.md`, `docs/PACKAGING.md`, `evidence/b47/runtime-manifest.json`, `evidence/b47/sdk-provenance.json`, `evidence/b47/runtime-license.log` |
| PR5 server media | `e3442a5ba0334dd89ce8189ec4353f14d621dba0` | `modules/server-media/THIRD_PARTY_NOTICES.md`, `docs/RIGHTS.md`, `docs/DEPENDENCIES_AND_OWNER_CHECKLIST.md`, `docs/RESEARCH.md` |
| PR9 Windows packaging | `1a651c7c787ed425b28948d7239418667cc0df68` | `notices/DEPENDENCIES.json`, `notices/Electron-LICENSE.txt`, `packaging/windows/*`, `evidence/packaging-windows/artifacts.md` |
| PR10 frp | `793a7b1a5ff5ea64554b73ce236be5df1babd75b` | `deployment/business-relay/THIRD_PARTY_NOTICES.md`, `README.md`, `docs/C2-JOIN.md` |

## Windows teacher/student runtime

| Component | Required artifact | Version/provenance | License/notice evidence | Distribution status |
|---|---|---|---|---|
| Electron | `electron.exe`, Chromium resources/DLLs, `LICENSES.chromium.html` | Electron 45.5.0; PR9 installer candidate; package `electron@45.5.0` | Electron MIT + Chromium third-party notices; `notices/Electron-LICENSE.txt`, `notices/dependencies/electron-45.5.0-*` | Intended runtime; provisional installer built, not installed or launch-verified |
| App JavaScript deps | staged production dependency closure | codemirror 5.65.21, exceljs 4.4.0, parse5 8.1.1, socket.io 4.8.4, socket.io-client 4.8.4, uuid 11.1.1 override | 214 notice entries / 189 package names; mostly MIT/ISC/Apache-2.0/BSD; `notices/DEPENDENCIES.json` | Intended runtime |
| NSIS installer stub | NSIS-generated installer/uninstaller | electron-builder 26.0.12 / NSIS 3.0.4.1 | No separate NSIS/electron-builder notice record in PR9; build tool, not app runtime | Included in installer executable; notice obligation unresolved |
| FFmpeg minimal media runtime | `ffmpeg.exe`, 7 FFmpeg DLLs, `libwinpthread-1.dll`, owned `surface.exe`, corresponding source | FFmpeg n9.0.2 commit `946fcce07b6dcd0331c8cc609192aeff5e1924f8`; source archive SHA256 `0aa2b1de2a5698b20a23e93d539a9a8e82ca0117496c5bdf05d198805f42bb3b`; MSYS2 UCRT64 GCC 16.2.0 | FFmpeg LGPL-2.1-or-later + license/source archive + GCC GPL/runtime exception + libwinpthread MIT/BSD notices in candidate archive; `runtime-manifest.json` hashes | Runtime candidate only, local ignored ZIP; not in current PR9 installer; Windows 11 x64 tested only |
| Volcengine RTC SDK (Windows) | `VolcEngineRTC.dll`, `VolcEngineRTC.lib`, OpenH264/RTCFFmpeg/audio models | Windows x64 3.60.107.2100; archive SHA256 `3c90a7cb0e57a4e6b1f5eda3fa8dbfdb190635360a149cb739098713623463d7` | No LICENSE/COPYING/NOTICE in archive; vendor redistribution unresolved; third-party component notices not separately extracted | **Blocked for redistribution**; external SDK only, not in shipping candidate |
| frp client | `frpc.exe` | frp v0.72.0; SHA256 `B8580B916ECB2E27ECC348BC67BC8B93B0E65266F85FD5D703E2F2F69862B089`; archive `5197C1B69564089CDC229FC1260A0E25DB1E722B1B7DB45FE1542C3C43EDF9AE` | Apache-2.0; `deployment/business-relay/THIRD_PARTY_NOTICES.md` | Not bundled by PR10; local test tool; intended installer inclusion still owner decision |
| Project-owned native presenter/code | `surface.exe`, source | PR7 source | Project-wide license undecided; own code | Source/candidate only |

## Ubuntu 24.04 x86-64 server runtime

| Component | Required artifact | Version/provenance | License/notice evidence | Distribution status |
|---|---|---|---|---|
| frp server | `frps` Linux binary/config | frp v0.72.0 intended | Apache-2.0 upstream | Linux binary archive/hash not verified in PR10; no server artifact bundled or deployed |
| Volcengine RTC Linux Server SDK | `libVolcEngineRTC.so`, headers, model/OpenH264/FFmpeg assets | Linux Server 3.60.107.700; archive SHA256 `5e0a7ada27b517b84fd93a3b096972a3c31853ee4e547115908df7371227f50d` | No LICENSE/COPYING/NOTICE in archive | **Blocked for redistribution**; external-only |
| Volcengine Linux Desktop SDK (research comparison) | Linux Desktop libs | 3.60.107.800; SHA256 `5ec59c5e1899a8bc4d69a0141646c5659ce571d3071bdb3a63bbe2d41a51c7b5` | Same unresolved terms | Not intended for server runtime |
| Server supervisor/helper | compiled native supervisor | PR5 source; Ubuntu x86-64 | Own source; needs runtime dependency disclosure: `libatomic`, `libdl`, `libbytenn`, `libpthread`, `libm`, `libc` | Not deployed; no final server package |
| OS/runtime | Ubuntu 24.04 x86-64 | Owner-selected server target | Distribution supplied by OS image | No image/package manifest yet |
| RTC provider/AppId/token | credentials and provider resources | Not available | Not a redistributable artifact | Owner/provider authorization missing |

## Build/test-only, not intended runtime

- electron-builder 26.0.12, NSIS 3.0.4.1 cache, Playwright 1.65.1, Prettier,
  test scripts and synthetic fixtures.
- External Gyan FFmpeg 9.0.2 GPLv3+ development binary; explicitly **not** the
  shipping runtime.
- PR7/PR5 local evidence, test certificates and synthetic media; not production
  credentials or notices.
- frp local test binaries/configs and test-only control CA/private keys; no
  production key or public listener.

## Notice/provenance gaps and owner decisions

1. **Volcengine SDK redistribution is unresolved.** Official archives contain
   no license/redistribution statement. Need written vendor permission/license
   covering SDK DLLs/SOs, OpenH264/RTCFFmpeg/audio models, or an owner decision
   to replace/avoid the SDK. Availability/download is not permission.
2. **H.264 codec and patent obligations** are not resolved by LGPL build flags or
   OS codec use. Owner/legal review required for distribution and jurisdictions.
3. **Project-wide license/EULA** remains undecided; own native presenter and
   server supervisor are not independently licensed.
4. **FFmpeg LGPL compliance**: candidate includes source archive and notices, but
   final installer must include corresponding source/relink information and a
   verified shipping build; current PR9 installer does not include the media
   candidate.
5. **Linux frps artifact provenance** is missing: no verified Linux release
   archive/hash and no server package/manifest.
6. **Installer/NSIS and Electron/Chromium notices** must be confirmed in the
   final composed installer; PR9 provisional artifacts were never installed or
   launch-verified.
7. **Mirror/update configuration, signing key, production host/DNS and
   credentials** are not provisioned; update gate currently refuses unsigned
   installers.
8. Final runtime dependency manifest must supersede this inventory. The current
   PR9 candidate does not include PR7 media runtime, PR5 server media, PR10 frp
   or the latest D1 application integration; those remain separate frozen
   branches/components.

## Authoritative references

- Electron license: <https://github.com/electron/electron/blob/main/LICENSE>
- Electron/Chromium notices: `node_modules/electron/dist/LICENSES.chromium.html`
  in the build environment; final installer must carry it.
- FFmpeg legal/compliance: <https://ffmpeg.org/legal.html>
- FFmpeg pinned source: commit `946fcce07b6dcd0331c8cc609192aeff5e1924f8`
- frp: <https://github.com/fatedier/frp> (Apache-2.0)
- Volcengine SDK table:
  <https://docs.volcengine.com/docs/zh/real-time-communication/rtc-get-sdk.md>
- Repo evidence: PR9 `notices/DEPENDENCIES.json`,
  `evidence/packaging-windows/artifacts.md`; PR7 `runtime-manifest.json`,
  `sdk-provenance.json`, `SHIPPING_RUNTIME.md`; PR5 `THIRD_PARTY_NOTICES.md`,
  `docs/RIGHTS.md`; PR10 `THIRD_PARTY_NOTICES.md`.

No SDK download, account creation, provider contact, installer rebuild, runtime
test, CI run or deployment was performed.
