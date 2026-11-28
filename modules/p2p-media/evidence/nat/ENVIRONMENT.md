# NAT Evidence Environment

The NAT preparation evidence comes from the pinned upstream Pion `vnet`
fixtures, not from physical campus devices.

- Test binary: `internal/app/mediaedge`, pinned Piik revision.
- Fixtures: `vnet` endpoints with endpoint-dependent mapping/filtering
  (`sequentialPunchNAT`) and endpoint-independent mapping with
  endpoint-dependent filtering (`stable`), plus delayed/lost traffic and
  mapping drift.
- STUN destinations: the fixture's three local survey authorities, not an
  external STUN provider.
- Command: `go test -count=1 -v -run TestPunch ./internal/app/mediaedge`.
- Raw output: `punch-matrix.txt`.

Observed passing scenarios include sequential/sequential, stable/sequential,
sequential/stable, both-stable, delayed and late start, one dropped
authentication reply, and sender/receiver mapping drift. The matrix also covers
retirement, cancellation, bounded socket failure and unsafe predictions.

This proves the pinned mechanism's behavior inside the virtual network. It does
not prove:

- that a real campus NAT permits the path;
- a real symmetric-NAT success rate;
- that three public STUN destinations are available;
- that the teacher-local STUN listener observes a mapping beyond the campus NAT.

The local direct-media smoke test selected `localType=host` and path `ordinary`
through 127.0.0.1. That is a loopback proof, not a campus-NAT proof.
