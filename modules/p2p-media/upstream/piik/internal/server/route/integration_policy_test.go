package route

import (
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
	"testing"
)

func TestIntegrationUnavailableSurvivesCapacityAndVolunteerReports(t *testing.T) {
	routes := newController(2, Options{})
	addViewer(routes, A, 3, nil)
	if !routes.SetRelayCapability(A, sessionOf(A), protocol.RelayCapabilityUnavailable, nil, nil) {
		t.Fatal("policy rejected")
	}
	routes.SetEffectiveCapacity(A, sessionOf(A), 3, nil)
	routes.SetRelayVolunteer(A, sessionOf(A), true, nil)
	routes.SetDefaultCapacity(3, nil)
	peer, _ := routes.participants.Get(A)
	eq(t, peer.capabilityClass, protocol.RelayCapabilityUnavailable)
	eq(t, routes.SetRelayCapability(A, "stale", protocol.RelayCapabilityPreferred, nil, nil), false)
	eq(t, peer.capabilityClass, protocol.RelayCapabilityUnavailable)
	// Explicit current-session recovery, unlike a capacity-only report, may restore eligibility.
	eq(t, routes.SetRelayCapability(A, sessionOf(A), protocol.RelayCapabilityFallback, nil, nil), true)
	eq(t, peer.capabilityClass, protocol.RelayCapabilityFallback)
	routes.UpsertParticipant(viewerInput(A, "renewed-session", 3), nil)
	eq(t, routes.SetRelayCapability(A, sessionOf(A), protocol.RelayCapabilityUnavailable, nil, nil), false)
}
