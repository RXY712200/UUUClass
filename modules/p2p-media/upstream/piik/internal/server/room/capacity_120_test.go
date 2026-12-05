package room

import (
	"fmt"
	"testing"

	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
)

func TestAdmits120ViewersAndRejectsThe121st(t *testing.T) {
	store := newStore(t, Options{MaxViewersPerRoom: 120})
	created := createRoom(t, store, protocol.CodeEntryOpen, "", "")
	mustConnect(t, store, hostInput(created.RoomID, created.HostToken))
	var first ConnectedParticipant
	for index := 0; index < 120; index++ {
		connected := mustConnect(t, store, viewerInput(
			created.RoomID,
			fmt.Sprintf("viewer-%03d", index),
			created.ViewerGrant,
		))
		if index == 0 {
			first = connected
		}
	}
	_, err := store.ConnectParticipant(viewerInput(created.RoomID, "viewer-120", created.ViewerGrant))
	expectCode(t, err, CodeRoomFull)
	if got := len(store.GetConnectedViewers(created.RoomID)); got != 120 {
		t.Fatalf("connected viewers=%d, want 120", got)
	}

	// A departure must release a slot for a replacement viewer, while the
	// rejected 121st still cannot bypass the current population.
	firstConnected, ok := store.GetConnectedViewer(created.RoomID, first.PeerID)
	if !ok {
		t.Fatal("first viewer is not connected")
	}
	if _, err := store.DisconnectParticipant(created.RoomID, first.PeerID, firstConnected.SessionID); err != nil {
		t.Fatal(err)
	}
	if !store.RemoveDisconnectedViewer(created.RoomID, first.PeerID) {
		t.Fatal("disconnected viewer was not removed")
	}
	mustConnect(t, store, viewerInput(created.RoomID, "viewer-replacement", created.ViewerGrant))
	if got := len(store.GetConnectedViewers(created.RoomID)); got != 120 {
		t.Fatalf("connected viewers after replacement=%d, want 120", got)
	}
}
