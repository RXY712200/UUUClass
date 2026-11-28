# Evidence Index

This directory contains raw results from the automated local session. It is not
a substitute for a physical classroom trial.

## Build

- `build/toolchain.json` — Go/Node/npm/upstream revision and build time.
- `build/artifacts.json` — packaged artifact sizes.
- `dist/SHA256SUMS.txt` (when `scripts/build.ps1` has run) — package hashes.

## Contract

- `contract/cli-contract.txt` — stdout is JSON-only, diagnostics are separate,
  method/error envelope checks.

## Capacity

- `capacity/route-sim.txt` — real upstream route controller: 10, 30, 60, 100 and
  120 logical viewers at fanout 2/3, preference ordering, stale preferences,
  unavailable withdrawal, duplicate begin rejection, relay departure repair.
- `capacity/room-120.txt` — room store admits 120 viewers, rejects the 121st,
  and admits a replacement after a viewer leaves.

## Media

- `media/loopback.json` — one teacher + one viewer, real encoded media.
- `media/multi-viewer.json` — one teacher + three viewers with a student relay;
  join and first-media timings.
- `media/relay-failure.json` — actual relay process killed; subtree recovered in
  about 3.0 s with all remaining viewers receiving encoded media.
- `media/lifecycle.json` — repeated viewer join/leave and teacher stop/restart.
- `media/authorization.json` — per-participant authorization, leaf/duplicate
  removal, capacity reuse, revocation and renewal.
- `media/presentation-640x360.png` — actual isolated-view screenshot.
- `media/physical-capture-probe.json` — same-session capability probe success.
- `media/physical-capture-attempt.json` — exact WGC permission failure on this
  automated session.
- `media/MEASUREMENTS.md` — CPU, memory and timing sample.
- `media/logs/` — raw module diagnostic logs (no SDP, candidates or grants).

## NAT

- `nat/punch-matrix.txt` — pinned Pion vnet NAT preparation matrix.
- `nat/ENVIRONMENT.md` — what the matrix does and does not prove.

## Acceptance statement

The latest consolidated run failed only `relay failure subtree repair`; all
other listed automated tests passed. The full physical classroom capacity and
campus-NAT success rate are **not** established by these files, and no such
claim is made.
