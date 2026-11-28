package module

import (
	"context"
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
	"github.com/pion/webrtc/v4"
	"testing"
	"time"
)

func TestIntegrationRejectsWrongConnectionSender(t *testing.T) {
	host := &Host{edges: map[string]*hostEdge{"route_1": {connectionID: "route_1", childPeerID: "child_correct"}}}
	viewer := &Viewer{upstreamOwners: map[string]string{"route_2": "parent_correct"}, edges: map[string]*viewerEdge{"route_1": {connectionID: "route_1", childPeerID: "child_correct"}}}
	// No native engine is installed: crossing the ownership guard would panic.
	for _, id := range []string{"route_1", "route_2", "retired_route"} {
		message := protocol.ServerSignalMessage{FromPeerID: "wrong_peer", Payload: protocol.SignalPayload{Kind: "description", ConnectionID: id, Description: &protocol.SessionDescription{Type: "answer", SDP: "v=0"}}}
		host.handlePeerSignal(message)
		viewer.handlePeerSignal(message)
	}
	viewer.upstreamID = "planned"
	viewer.upstreamConn = "active"
	viewer.acceptUpstream("retired", protocol.SessionDescription{SDP: "v=0"}, false)
	viewer.acceptUpstream("active", protocol.SessionDescription{SDP: "v=0"}, false)
	viewer.handleFirstPacket("retired")
	if viewer.upstreamReady {
		t.Fatal("late first packet activated retired receiver")
	}
}
func TestIntegrationEarlyOfferAndCandidateBounds(t *testing.T) {
	viewer := &Viewer{offers: map[string]protocol.SessionDescription{}, offerPunched: map[string]bool{}, offerOwners: map[string]string{}}
	for i := 0; i < 20; i++ {
		id := string(rune('a' + i))
		viewer.handlePeerSignal(protocol.ServerSignalMessage{FromPeerID: "early_parent", Payload: protocol.SignalPayload{Kind: "description", ConnectionID: id, Description: &protocol.SessionDescription{Type: "offer", SDP: "v=0"}}})
	}
	if _, ok := viewer.offers["t"]; !ok {
		t.Fatal("retired early offers blocked a new recovery offer")
	}
	if len(viewer.offers) != 8 || len(viewer.offerOwners) != 8 {
		t.Fatal("unbounded early offers")
	}
	var queue []*webrtc.ICECandidateInit
	for i := 0; i < 400; i++ {
		queue = boundedCandidates(queue, &webrtc.ICECandidateInit{})
	}
	if len(queue) != 256 {
		t.Fatal("candidate queue is unbounded")
	}
}
func TestIntegrationSignalingDispatchIsOrdered(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan struct{})
	count := 0
	client := &signalClient{ctx: ctx, work: make(chan protocol.ServerMessage, 256), handler: func(message protocol.ServerMessage) {
		value := message.(protocol.RouteStatusMessage)
		if int(value.Revision) != count {
			t.Errorf("out of order: %d after %d", value.Revision, count)
		}
		count++
		if count == 100 {
			close(done)
		}
	}}
	go client.dispatchLoop()
	for i := 0; i < 100; i++ {
		client.work <- protocol.RouteStatusMessage{Revision: protocol.Int(i)}
	}
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("dispatch did not finish")
	}
}
