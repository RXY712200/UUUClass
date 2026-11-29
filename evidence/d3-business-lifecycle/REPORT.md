# D3 business lifecycle verification preparation

- Branch: `verify/d3-business-lifecycle`
- Base: frozen PR22 `f90f7a888b96eabae1b10c58d34c3b35e3f354e0`
- Evidence-only branch; no production source changed.

## Scenario executed

One focused actual loopback authority/transport test with TLS:
- teacher and two authenticated student clients join the same classroom;
- both identities (001, 002) are accepted;
- teacher publishes an exercise;
- student 001 saves a draft and submits successfully;
- teacher ends the classroom through the ordinary Gateway boundary;
- maintenance grant active before end is cleared immediately by the domain
  change subscription;
- a later submit from the revoked old client is rejected and the committed
  content remains unchanged;
- a second classroom is created and seeded; window policy is default/off, no
  stale overrides, no sessions or maintenance audit carry over;
- student 001 joins the second classroom with a fresh teacher capability and is
  recognized as roster identity 001, not a stale/unmatched identity.

## Test

`node --test --test-timeout=30000 d3-business-lifecycle.test.mjs`
— **1 passed / 0 failed**, ~0.49 s. Raw log: `d3-business-lifecycle.log`.

## Observed vs unverified

Observed: authenticated joins, two identities, draft/submit, end/revocation,
rejected post-end submission, preserved committed work, fresh second classroom,
no stale policy/maintenance/session state, fresh join identity.

Unverified/final gates: actual Electron GUI/editor preservation, native media,
real ownership/window behavior, full D3 system endurance/capacity, and actual
classroom deployment. No actual student records, VPS, RTC or installer.
