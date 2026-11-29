# D.1 application-owned business relay preparation — 2026-11-29

## Adapter

`frp-lifecycle.cjs` is a small main-process-safe lifecycle class:

- validates explicit local `frpc` binary and config;
- starts `frpc` only after the teacher loopback TLS transport exists;
- considers readiness reached only when the actual remote route port accepts;
- returns status/log tail and stops only its owned child with TERM→KILL wait.

`desktop-frp-smoke.cjs` is the staged two-process Electron smoke: teacher app
with local TLS authority, real frps/frpc route, real student app via join file,
submit through the route, then frpc stop/restart and student recovery.

## Actual status

- Actual native frp C2 relay test: PASS (see `evidence/frp-relay-e2e.log`).
- Actual Electron teacher/student launch through frp: **BLOCKED locally**.
  Playwright's Electron launch exits before DevTools with `Process failed to
  launch!`; no app window or media/business result is claimed. This is an
  environment/runtime blocker, not evidence that the relay route fails.
- The adapter source is ready for final D.1 app wiring, but teacher app entry
  does not yet own adapter start/stop; final integration must call it after
  `startTeacherTransport` and before exporting a join bundle.

## Integration contract

```js
const lifecycle = new FrpLifecycle({ frpc, config, remotePort, localPort });
await lifecycle.start();          // resolve only after route is actually reachable
const bundle = createJoinBundle({ endpoint: `https://relay:${remotePort}`, ... });
// on classroom end / application exit:
await lifecycle.stop();
```

The teacher app must start `frpc` after its local TLS transport and before
publishing/exporting a join bundle. Route failure must be surfaced while local
teaching data remains intact. Only the owned `frpc` child may be stopped.
