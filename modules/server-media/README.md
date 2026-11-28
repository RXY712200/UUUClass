# uuu-class server-media research (S.1)

Finite research module for the server-first RTC route. It does not implement a production media service.

## Contents

- `docs/RESEARCH.md` — verified SDK versions/hashes, API surface, compatibility matrix, executed vs unexecuted probes.
- `docs/INTEGRATION.md` — S.2 readiness gates and P module mapping.
- `docs/DEPENDENCIES_AND_OWNER_CHECKLIST.md` — local dependencies, owner decisions, what needs AppId/VPS.
- `docs/RIGHTS.md` — vendor rights status.
- `probes/encoded_frame_probe.cpp` — minimal official-SDK header/compile probe.
- `scripts/fetch-sdk.ps1` — reproducible archive fetch and SHA256 verification.
- `scripts/check-sdk.ps1` — header/API/DLL layout check.
- `scripts/build-linux-probe.sh` — Ubuntu link/load probe.
- `evidence/` — raw sanitized outputs.

## Run

```powershell
pwsh -File scripts/fetch-sdk.ps1 -OutDir D:\sdk-cache\volcengine-rtc
pwsh -File scripts/check-sdk.ps1 -LinuxServerSdk <extracted-server> -WindowsSdk <extracted-windows>
g++ -std=c++17 -fsyntax-only -I "<extracted-server>\include" probes/encoded_frame_probe.cpp
```

On Ubuntu 24.04:

```bash
SDK=/opt/volcengine-rtc/VolcEngineRTC_Linux_3.60.107.700_x86_64_Release \
  ./scripts/build-linux-probe.sh
```

## Status

SDK archives, headers and exports were verified. No room, AppId, real media, Linux link/load or MSVC build was executed. A syntax compile is not media success. Vendor files are not committed.
