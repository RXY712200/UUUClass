# Dependencies and owner checklist

## Local dependencies (no secrets)

- Windows or Ubuntu x86-64 host.
- C++17 compiler: MSVC or GCC.
- Official SDK archive from the table in `docs/RESEARCH.md`.
- SHA256 verification via `scripts/fetch-sdk.ps1`.
- Linux runtime libraries observed as `NEEDED`: `libatomic`, `libdl`, `libbytenn`, `libpthread`, `libm`, `libc`.
- Windows runtime: `VolcEngineRTC.dll`, OpenH264 and RTCFFmpeg DLLs from the same archive.

## Owner decisions still required

| Item | Why it is needed | When |
|---|---|---|
| Redistribution/legal review of vendor SDK | No license or redistribution file was found in the archive | Before any vendor file is shipped |
| One real AppId + server token | Engine/room/media cannot be validated without it | S.2 authorized runtime gate |
| Token generation ownership | AppId/token are security-sensitive; the teaching authority must issue/scope them | S.2 design |
| Whether the VPS may be used | It is a one-month trial; no login/deploy was performed | After explicit authorization |
| Multi-AppId strategy | One process vs isolated helper process is unverified | S.2 architecture |
| Codec profile | H.264 vs ByteVC1, resolution/FPS/bitrate | S.2 media gate |
| Project-wide license | Still undecided; do not add one | Before distribution |

## What does not require an AppId/VPS

- Archive download and SHA verification.
- Header inspection, symbol/export/dependency inspection.
- C++ syntax and object compilation.
- Linux link/load probe (requires a Linux host, not an AppId).
- UI/research documentation.

## What does require a real AppId and authorized runtime

- Engine initialization that contacts RTC services.
- Room join, token validation, publish/subscribe.
- Actual H.264 frame delivery, decode and presentation.
- Multi-AppId coexistence.
- Capacity, CPU, memory and network measurements.
