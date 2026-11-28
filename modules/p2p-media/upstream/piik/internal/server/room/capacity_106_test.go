package room

import (
	"fmt"
	"testing"

	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
)

func TestAdmits106ViewersAndRejectsThe107th(t *testing.T) {
	store := newStore(t, Options{MaxViewersPerRoom: 106})
	created := createRoom(t, store, protocol.CodeEntryOpen, "", "")
	mustConnect(t, store, hostInput(created.RoomID, created.HostToken))
	for index := 0; index < 106; index++ {
		mustConnect(t, store, viewerInput(
			created.RoomID,
			fmt.Sprintf("viewer-%03d", index),
			created.ViewerGrant,
		))
	}
	_, err := store.ConnectParticipant(viewerInput(created.RoomID, "viewer-106", created.ViewerGrant))
	expectCode(t, err, CodeRoomFull)
	if got := len(store.GetConnectedViewers(created.RoomID)); got != 106 {
		t.Fatalf("connected viewers=%d, want 106", got)
	}
}
