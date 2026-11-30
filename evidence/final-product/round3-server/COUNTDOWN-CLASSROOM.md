# Teacher-configurable classroom countdown (attendance / manual check / automatic check)

Stage: A.5 / D.1 / D.3 continuation inside PR #33 (roadmap §252).
Base HEAD: `a1b3a61c83028f49c26862897f9ab1fec222535b`.

## Implemented

- `domain.cjs`
  - classroom state gets `checkDurationSeconds` (default 10; legacy saves normalized to 10 on load).
  - teacher-only `setCheckDuration` operation (positive integer seconds, 1..86400, and
    `clock()+seconds*1000` must be a safe integer); persisted with the classroom.
  - `attendance` rounds now record `until = started + checkDurationSeconds*1000`;
    `tick()` auto-closes an open round at `until` (confirmations preserved); `confirm`
    rejects after `until` with `Attendance check expired`; manual `closeAttendance`
    keeps working.
  - `check` (manual and automatic) uses the same configured duration instead of the
    hardcoded 10000 ms; delivered/confirmed/declined/missed/unknown evidence unchanged.
- `gateway.cjs`: student view forwards each attendance round's `until`.
- `ui.js`
  - teacher controls: numeric `#checkDurationSeconds` input (free positive integer,
    default from classroom state) plus a live `#countdowns` line showing remaining
    seconds / ended for the latest attendance round and the active check.
  - student attendance dialog: countdown element `#attendanceCountdown`, expiry
    disables confirm and closes the dialog; the confirm handler now re-reads the
    current round at click time instead of submitting the ID captured when the
    dialog was first built (stale-round defect).
  - student check countdown (absolute `until` based) unchanged and reused.

Display is computed only from the authoritative per-round `until` and local
`Date.now()`; the server remains the final judge. No new timer service, no S5
payment/retirement/resource-safety change.

## Tests

- `classroom-check.test.cjs`: new test `teacher countdown duration applies to
  attendance and both check triggers` (default 10; rejects 0/-5/1.5/"10"/86401;
  set 25 -> attendance `until=started+25000`, manual check 25000, automatic check
  25000, student view `until` matches, auto-close at `until`, late confirm rejected,
  later set 5 -> next attendance `until=started+5000`). File result: 5/5 pass.
- `domain.test.cjs` + `classroom-check.test.cjs` + `classroom-materials.test.cjs`:
  9/9 pass.
- `desktop-transport-smoke.cjs` (two real Electron processes, TLS relay):
  PASS after the UI changes (join, publish, submission, thumbnail, revocation).

## Real classroom session attempt (two-process TLS relay, diagnostic `--no-sandbox`)

`e2e-class-session.cjs` (copied next to this file) drives the real product UI:

- teacher create class, roster, `setCheckDuration(5)` (verified input value 5),
  publish exercise; separate student process joins through the relay — PASS.
- ordinary attendance: student dialog opened with `#attendanceCountdown`, confirm
  clicked, teacher received `confirmations["001"]`; round auto-closed at `until`
  after 5 s (teacher state `closed == until`) — PASS.
- manual check: student dialog with `#checkCountdown`, confirm -> teacher recorded
  `confirmed["001"]` with `until-started = 5000` — PASS.
- automatic check with explicit target: created with `until-started = 5000` — PASS.
- classroom image: teacher sent a real canvas PNG; the student received material
  metadata, but retrieval failed reproducibly at the student side:
  `IPv4 retrieve-material -> Error: Invalid material`, and the student's own
  background material sync also failed; a subsequent state read could no longer
  find the material by id (`full` undefined). Image download/open is therefore
  NOT working and remains the next focused blocker.
- exercise submission and `end` were not reached in this run because the driver
  stopped at the image blocker.

## RTC dependency correction

`integration/media/provider-volcengine.mjs` implements the
`verified-volcengine-server` provider and `integration/media/formal-runtime.mjs`
wires it via `createFormalRuntime`; the adapter is not missing. What is still
missing is the operational RTC runtime/authorization/deployment: a reachable
Volcengine RTC deployment with valid operator credentials/rights, the Windows
publisher runtime and the authorized VPS path. No paid RTC activity was started.

## Environment

All two-process runs used the host's diagnostic `--no-sandbox` mode because
sandboxed Electron aborts pre-JS on this machine; this is not a product change
and not a release claim. Same-host loopback relay only; no cross-device claim.
