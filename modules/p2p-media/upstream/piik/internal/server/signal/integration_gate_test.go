package signal

import (
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
	"testing"
)

func TestIntegrationMediaOnlyGate(t *testing.T) {
	for _, message := range []protocol.ClientMessage{protocol.SubscribeRemoteInputMessage{}, protocol.SubscribeRoomVoiceMessage{}, protocol.SubscribeAudioPresenceMessage{}, protocol.SetCoPlayPresenceMessage{}, protocol.SendRoomInteractionMessage{}, protocol.ClientSignalMessage{Payload: protocol.SignalPayload{Kind: "description", Description: &protocol.SessionDescription{Type: "offer", SDP: "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n"}}}} {
		if mediaOnlyMessageAllowed(message) {
			t.Fatalf("nonvideo message allowed: %T", message)
		}
	}
	if !mediaOnlyMessageAllowed(protocol.RouteReadyMessage{}) {
		t.Fatal("video route blocked")
	}
}
