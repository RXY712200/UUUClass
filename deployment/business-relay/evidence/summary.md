# frp relay test evidence 鈥?2026-11-29

- Target branch: `prep/d2-business-relay`
- Donor: `8730e323c228c4c0cea15b4108f4422da44e863f`
- Upstream: frp v0.72.0 Windows amd64, Apache-2.0
- Environment: Windows, Node v24.21.0, loopback only
- Command:
  `node --test --test-timeout=60000 deployment\business-relay\frp-relay.e2e.mjs`
- Result: **1 test passed / 0 failed**, duration ~30.3 s with full cleanup.
- Actual components: `frps.exe`, `frpc.exe`, real C2 authority, teacher TLS
  transport, real Socket.IO student.
- Verified: join/draft/submit through frp; wrong teacher cert refused;
  wrong registration token did not publish a route within an allowed route port; frpc stop/restart on the
  same route; admission retry after reconnect; committed submission retained.
- No public listener, VPS, production token, real student record, RTC or
  external network.
- Cleanup: only test-owned frps/frpc/teacher processes were stopped; temp
  synthetic data removed.
- frps/frpc process logs are captured by the test only on assertion failure;
  the successful raw node test log is in `frp-relay-e2e.log`; the test uses a separate disposable control CA/server identity and restricted `allowPorts`.

## Hashes

```text
archive 5197C1B69564089CDC229FC1260A0E25DB1E722B1B7DB45FE1542C3C43EDF9AE
frps    CCEE79FF6DA822E2577FFB668815793A358FECAD2FD9B6DB26641B2D749516F6
frpc    B8580B916ECB2E27ECC348BC67BC8B93B0E65266F85FD5D703E2F2F69862B089
```

## Remaining

- Production frps/frpc lifecycle, firewall/port authorization, service account,
  monitoring and real registration secret are deployment-owner decisions.
- No public exposure or live network test was performed.
