package route

import "testing"

func TestModuleRelayPolicyPreservesHardEligibilityAndSessionScope(t *testing.T) {
	c := newController(2, Options{})
	addViewer(c, A, 2, nil)
	addViewer(c, B, 2, nil)
	addViewer(c, C, 0, nil)
	c.hydrateEdge(A, peerEdge(HOST, "a_from_host"))
	c.hydrateEdge(B, peerEdge(HOST, "b_from_host"))
	a, _ := c.participants.Get(A)
	b, _ := c.participants.Get(B)
	child, _ := c.participants.Get(C)
	if !c.SetRelayPolicy(A, a.sessionID, "PREFERRED", nil, ms(0)) || !c.SetRelayPolicy(C, child.sessionID, "FALLBACK", []string{B}, ms(0)) {
		t.Fatal("policy rejected")
	}
	plans := c.buildCandidatePlans(C, false, false)
	if len(plans) == 0 || plans[0].Tuple.ParentPeerID != A {
		t.Fatal("preference overrode relay classification")
	}
	if !c.SetRelayPolicy(A, a.sessionID, "UNAVAILABLE", nil, ms(1)) {
		t.Fatal("unavailable policy rejected")
	}
	c.SetEffectiveCapacity(A, a.sessionID, 3, ms(2))
	c.SetRelayVolunteer(A, a.sessionID, true, ms(3))
	c.SetDefaultCapacity(3, ms(4))
	if a.effectiveDownstreamCapacity != 0 {
		t.Fatal("capacity update reenabled unavailable relay")
	}
	for _, plan := range c.buildCandidatePlans(C, false, false) {
		if plan.Tuple.ParentPeerID == A {
			t.Fatal("unavailable parent remained eligible")
		}
	}
	if c.SetRelayPolicy(B, "stale_session", "UNAVAILABLE", nil, ms(5)) {
		t.Fatal("stale session changed policy")
	}
	if b.relayClassification != "" {
		t.Fatal("stale session mutated participant")
	}
	c.UpsertParticipant(viewerInput(A, "renewed_session", 2), ms(6))
	if a.relayClassification != "" || len(a.preferredParents) != 0 {
		t.Fatal("renewed session inherited policy")
	}
}
