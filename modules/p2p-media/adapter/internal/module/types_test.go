package module

import (
	"testing"

	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
)

func TestRoomPopulationAndEndpointFanoutAreSeparate(t *testing.T) {
	if protocol.MaxViewersPerRoomLimit != 106 {
		t.Fatalf("room viewer limit=%d, want 106", protocol.MaxViewersPerRoomLimit)
	}
	if protocol.MaxParticipantsPerRoomLimit != 107 {
		t.Fatalf("participant limit=%d, want 107", protocol.MaxParticipantsPerRoomLimit)
	}
	if protocol.MaxRelayCapacity == protocol.MaxViewersPerRoomLimit {
		t.Fatal("endpoint fanout was increased with room population")
	}
}

func TestSTUNSurveyCompositionKeepsThreeDestinations(t *testing.T) {
	nat := NATParams{
		LocalSTUN:      boolPointer(false),
		STUNSurveyURLs: []string{"stun:stun.example.test:3478", "stun:stun.example.test:3479", "stun:stun.example.test:3480"},
	}
	urls, listeners, prediction, survey, err := stunComposition(nat, "192.0.2.10")
	if err != nil {
		t.Fatal(err)
	}
	if !prediction || len(survey) != 2 || len(listeners) != 0 {
		t.Fatalf("prediction=%v survey=%v listeners=%v", prediction, survey, listeners)
	}
	if len(urls) != 1 || urls[0] != nat.STUNSurveyURLs[0] {
		t.Fatalf("ordinary base=%v", urls)
	}
}

func TestPunchSurveyUsesBasePlusTwoAuxiliary(t *testing.T) {
	servers := []protocol.IceServer{{
		URLs: protocol.IceServerURLList("stun:stun.example.test:3478"),
	}}
	aux := []string{"stun:stun.example.test:3479", "stun:stun.example.test:3480"}
	values := punchServerURLs(servers, aux)
	if len(values) != 3 || values[0] != "stun:stun.example.test:3478" {
		t.Fatalf("survey=%v", values)
	}
}

func TestSTUNSurveyRejectsMissingPrerequisites(t *testing.T) {
	for _, values := range [][]string{
		{"stun:stun.example.test:3478"},
		{"stun:stun.example.test:3478", "stun:stun.example.test:3479"},
		{"https://stun.example.test:3478"},
	} {
		if err := (NATParams{STUNSurveyURLs: values}).validate(); err == nil {
			t.Fatalf("invalid survey was accepted: %v", values)
		}
	}
}

func boolPointer(value bool) *bool { return &value }
