# D.1 application-owned business relay integration

Status: source integrated on `integration/d1-business-relay`; local Electron GUI
execution remains blocked on this host.

## Main-process integration

- `main.cjs` imports the owned `FrpLifecycle`.
- Teacher local TLS transport starts first.
- If `--relay-config` and `--frpc` are supplied, the teacher process alone starts
  frpc, waits for the actual configured remote route and performs a teacher-TLS
  handshake against the public endpoint using the pinned teacher certificate.
- A join bundle is refused until that route identity verification succeeds.
- Route config `remotePort` must match the endpoint port.
- Relay failure leaves local teaching available; `currentJoinBundle()` reports a
  clear route-not-ready error.
- Classroom `end` stops only the owned frpc child; creating the next classroom
  restarts the route and a new join capability without restarting the apps.
- Application quit waits for owned cleanup before exiting.
- Teacher `transport` IPC now reports relay requested/ready/error/endpoint/route.
- No relay args means the ordinary local teacher app remains unchanged.
- Explicit remote student: `--role=student` or `UUUCLASS_ROLE=student` starts
  only the existing student proxy and import IPC, with no join file required and
  no Classroom/teacher authority initialized. The join-file path remains
  supported.

## Evidence

- Focused C2 suite: 34 passed / 0 failed; raw log `evidence/c2-unit.txt`.
- Actual local frp C2 test through the lifecycle adapter: 1 passed, ~26.0 s; raw
  log `evidence/frp-relay-e2e.log`.
- `desktop-frp-smoke.cjs` now drives the teacher app-owned relay: it does not
  start frpc itself. Actual Electron launch on this host fails before a window
  (`Process failed to launch!`); no desktop join/submit result is claimed.

## Desktop smoke

The staged smoke launches the student with `--role=student` and no join file,
imports join information through the actual file input, fills the join form,
clicks join, submits, then ends and creates a second classroom in the same
processes and repeats import/join/submit. It also asserts the student has no
teacher authority and no local classroom store. Local Electron launch remains
blocked before a window, so this run is not executed here.

## Portable staging\n\n`build-demo.cjs` copies only `deployment/business-relay/frp-lifecycle.cjs` into\nthe portable application; no test fixtures, frp binaries or private keys are\nbundled.\n\n## Remaining

- A normal Windows desktop session or authorized free Windows CI runner is
  required to execute the app-owned two-process smoke.
- No public host, production token, real student data, RTC, installer edit, merge
  or release.
