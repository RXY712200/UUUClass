package route

import (
	"testing"

	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
)

func TestCapabilityOrderingPutsPreferredRelayBeforeHost(t *testing.T) {
	routes := newController(2, Options{})
	addViewer(routes, A, 2, nil)
	addViewer(routes, B, 2, nil)
	routes.hydrateEdge(A, peerEdge(HOST, "host_a"))
	routes.SetRelayCapability(A, sessionOf(A), protocol.RelayCapabilityPreferred, nil, ms(1))
	routes.SetRelayCapability(B, sessionOf(B), protocol.RelayCapabilityFallback, nil, ms(1))
	op := must(t, routes.Reconcile(2).Operation)
	eq(t, op.ChildPeerID, B)
	eq(t, op.Candidates[0].Tuple, peerTuple(A))
	eq(t, op.Candidates[len(op.Candidates)-1].Tuple, peerTuple(HOST))
}

func TestCapabilityUnavailableRepairsChildrenWithoutMovingHealthySibling(t *testing.T) {
	routes := newController(2, Options{})
	addViewer(routes, A, 2, nil)
	addViewer(routes, B, 2, nil)
	addViewer(routes, C, 0, nil)
	routes.hydrateEdge(A, peerEdge(HOST, "host_a"))
	routes.hydrateEdge(B, peerEdge(HOST, "host_b"))
	routes.hydrateEdge(C, peerEdge(A, "a_c"))
	routes.SetRelayCapability(A, sessionOf(A), protocol.RelayCapabilityFallback, nil, ms(1))
	routes.SetRelayCapability(A, sessionOf(A), protocol.RelayCapabilityUnavailable, nil, ms(2))
	op := must(t, routes.Reconcile(3).Operation)
	eq(t, op.ChildPeerID, C)
	for _, candidate := range op.Candidates {
		if candidate.Tuple.ParentPeerID == A {
			t.Fatal("unavailable endpoint remained a candidate")
		}
	}
	eq(t, edgeOf(t, routes, B).ConnectionID, "host_b")
}

func TestCapabilitySessionFence(t *testing.T) {
	routes := newController(2, Options{})
	addViewer(routes, A, 2, nil)
	if routes.SetRelayCapability(A, "wrong_session", protocol.RelayCapabilityPreferred, nil, nil) {
		t.Fatal("capability accepted for a stale session")
	}
	if !routes.SetRelayCapability(A, sessionOf(A), protocol.RelayCapabilityPreferred, nil, nil) {
		t.Fatal("capability rejected for the current session")
	}
}

func TestStalePreferredParentDoesNotBypassEligibility(t *testing.T) {
	routes := newController(2, Options{})
	addViewer(routes, A, 2, nil)
	addViewer(routes, B, 2, nil)
	routes.hydrateEdge(A, peerEdge(HOST, "host_a"))
	routes.SetRelayCapability(B, sessionOf(B), protocol.RelayCapabilityFallback,
		[]string{"missing_peer_12345678"}, ms(1))
	op := must(t, routes.Reconcile(2).Operation)
	eq(t, op.ChildPeerID, B)
	for _, candidate := range op.Candidates {
		if candidate.Tuple.ParentPeerID == "missing_peer_12345678" {
			t.Fatal("stale preference created an edge")
		}
	}
}

func TestCapabilityOrderingIsOffForLegacyClients(t *testing.T) {
	routes := newController(2, Options{})
	addViewer(routes, A, 2, nil)
	addViewer(routes, B, 2, nil)
	routes.hydrateEdge(A, peerEdge(HOST, "host_a"))
	op := must(t, routes.Reconcile(2).Operation)
	eq(t, op.ChildPeerID, B)
	eq(t, op.Candidates[0].Tuple, peerTuple(HOST))
}
