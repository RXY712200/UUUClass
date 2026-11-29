# frp business relay proof

Status: **actual local loopback frp v0.72.0 test PASS.** No public listener,
VPS, production token or real student data.

## Topology

```text
teacher C2 authority + TLS on 127.0.0.1:<local>
        ^ outbound frpc
        |
        v
frps on 127.0.0.1:<control>  -> student route 127.0.0.1:<route>
        ^
student C2 transport (pinned teacher TLS)
```

The teacher transport binds loopback; frpc registers outbound; frps publishes a
reverse TCP route; student TLS still terminates in the teacher process.

## Actual test

Prerequisites: Node dependencies (`npm ci`), frp v0.72.0 Windows binaries from
the official release. Set `FRP_DIR` to the extracted directory.

```powershell
$env:FRP_DIR = "$PWD\.local\frp\frp_0.72.0_windows_amd64"
node --test --test-timeout=60000 deployment\business-relay\frp-relay.e2e.mjs
```

Observed: **1 test passed**, ~30.9 s with full owned-process cleanup (no force-exit). The test starts actual `frps.exe` and
`frpc.exe`, uses token auth and frp control TLS, joins a student through the
reverse route, drafts and submits, starts a wrong-token frpc (route remains
unreachable), stops/restarts frpc on the same route, and retries admission with
the same confidential admission ID; committed submission remains intact. All
listeners are loopback; cleanup stops only owned frps/frpc/teacher processes.

## Production templates

- `frps.toml.example` (Linux relay)
- `frpc.toml.example` (Windows teacher)
- Configure the control port, route range, token, relay host and teacher
  loopback port outside the repository. Stop frpc to revoke a route.

## Remaining deployment gates

- Owner-selected relay host, DNS/TLS identity, firewall/route port authorization,
  real registration secret, service account and monitoring.
- Production resource measurement and long-run/120-client tests.
- No claim of public reachability, provider permission, or production readiness.
