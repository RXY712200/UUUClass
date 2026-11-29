# uuu-class server-media research (S.1)

Finite research module for the server-first RTC route. It does not implement a production media service.

## Contents

- `docs/RESEARCH.md` 鈥?verified SDK versions/hashes, API surface, compatibility matrix, executed vs unexecuted probes.
- `docs/S2.md` 鈥?one-application harness, local config path, offline results, live authorization gate.
- `docs/S3.md` 鈥?Linux encoded relay design, TLS ingest, VPS/live gate.
- `docs/S4.md` 鈥?measured multi-engine capacity, memory-only controller and next gate.
- `docs/S4_TWO_APP_RUN.md` 鈥?bounded two-AppId lifecycle plan and inputs.
- `docs/S4_SCALE_PLAN.md` 鈥?configurable N-worker staged 3/5 AppId plan.
- `docs/INGEST_PROTOCOL.md` 鈥?S.3 framing and handshake.
- `docs/S3_VPS_CHECKLIST.md` 鈥?bounded deployment and resource checklist.
- `docs/INTEGRATION.md` 鈥?S.2 readiness gates and P module mapping.
- `docs/DEPENDENCIES_AND_OWNER_CHECKLIST.md` 鈥?local dependencies, owner decisions, what needs AppId/VPS.
- `docs/RIGHTS.md` 鈥?vendor rights status.
- `probes/encoded_frame_probe.cpp` 鈥?minimal official-SDK header/compile probe.
- `src/s2_rtc_probe.cpp` 鈥?one-room publisher/receiver/`--check` harness.
- `src/s3_wire.*`, `src/s3_queue.*` 鈥?S.3 framing and bounded queue.
- `src/s3_sender.mjs` 鈥?teacher-side TLS 1.3 ingest sender.
- `src/s3_relay.cpp` 鈥?Linux encoded relay (RTC SDK + OpenSSL).
- `src/s4_engine_probe.cpp` 鈥?engine-only capacity probe (no room join).
- `src/s4_controller.mjs` 鈥?memory-only admission, AppId selection/quota and presence state.
- `src/s4_fanout.mjs`, `src/s4_supervisor.mjs` 鈥?immutable fanout and isolated fake worker processes.
- `src/s4_native_supervisor.cpp`, `src/s4_worker.cpp` 鈥?native one-ingress/two-worker executable path.
- `scripts/build-s4-native.sh` 鈥?native supervisor/worker build and loader checks.
- `scripts/s4-external-guard.sh`, `scripts/s4-two-app-preflight.ps1`, `scripts/s4-receiver-guard.ps1` 鈥?bounded live prep, config validation and receiver process-tree deadlines without joining.
- `tests/s3_wire_test.cpp`, `tests/mock-s3-relay.mjs` 鈥?offline S.3 tests.
- `scripts/fetch-sdk.ps1` 鈥?reproducible archive fetch and SHA256 verification.
- `scripts/check-sdk.ps1` 鈥?header/API/DLL layout check.
- `scripts/build-s2-windows.ps1` 鈥?MSVC link/load/config check.
- `scripts/build-s2-linux.sh` 鈥?Ubuntu link/load/config check.
- `scripts/generate-fixture.ps1` 鈥?deterministic H.264 Annex-B fixture.
- `scripts/decode-received.ps1` 鈥?post-run received-stream still extraction.
- `evidence/` 鈥?raw sanitized outputs.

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

S.1 SDK archives, headers and exports were verified. S.2 offline build/link/load and deterministic fixture are verified on Windows MSVC. No live room, AppId, token, real media, Linux link/load or VPS execution was performed. A successful offline build is not media success. Vendor files and local credentials are not committed; see `docs/S2.md` for the ignored config path and live gate.

## S.5 operational continuation (§61.1)

The current executable is src/s5_controller.py. See docs/S5.md for the private host/native contract and scripts/run-s5-offline.sh for the self-contained Linux no-room test. docs/S61_REPORT.md and evidence/s5-61 separate actual final-source Linux proof from historical S1-S4 research. The original status text above is historical; no live S5/SDK/provider or S6 composition acceptance is claimed.

