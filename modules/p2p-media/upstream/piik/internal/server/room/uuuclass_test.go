package room

import (
	"fmt"
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
	"testing"
)

func TestModuleCapacitySequenceAndRenewedAuthority(t *testing.T) {
	for _, count := range []int{1, 10, 30, 60, 100, 120} {
		t.Run(fmt.Sprint(count), func(t *testing.T) {
			store := newStore(t, Options{MaxViewersPerRoom: protocol.MaxViewersPerRoomLimit})
			created, err := store.CreateModuleRoom()
			if err != nil {
				t.Fatal(err)
			}
			grants := make([]ModuleViewerGrant, count)
			for i := range count {
				grant, err := store.AuthorizeModuleViewer(created.RoomID, created.HostToken, "")
				if err != nil {
					t.Fatal(err)
				}
				grants[i] = grant
				_, err = store.ConnectParticipant(ConnectParticipantInput{RoomID: created.RoomID, Role: protocol.RoleViewer, ClientID: grant.ParticipantID, SessionID: fmt.Sprintf("session_%08d", i), ViewerGrant: grant.Authorization})
				if err != nil {
					t.Fatal(err)
				}
			}
			if store.ModuleViewerCount(created.RoomID) != count {
				t.Fatal("admission count mismatch")
			}
			if count == 120 {
				extra, _ := store.AuthorizeModuleViewer(created.RoomID, created.HostToken, "")
				_, err = store.ConnectParticipant(ConnectParticipantInput{RoomID: created.RoomID, Role: protocol.RoleViewer, ClientID: extra.ParticipantID, SessionID: "excess_session_1234", ViewerGrant: extra.Authorization})
				if !hasCode(err, CodeRoomFull) {
					t.Fatal("excess viewer accepted")
				}
			}
			original := grants[0]
			if _, err = store.RemoveModuleViewer(created.RoomID, "wrong-host", original.ParticipantID); !hasCode(err, CodeInvalidToken) {
				t.Fatal("unauthorized removal accepted")
			}
			removed, err := store.RemoveModuleViewer(created.RoomID, created.HostToken, original.ParticipantID)
			if err != nil || removed == nil {
				t.Fatal("remove failed")
			}
			if store.ModuleViewerCount(created.RoomID) != count-1 {
				t.Fatal("capacity not reclaimed")
			}
			if again, err := store.RemoveModuleViewer(created.RoomID, created.HostToken, original.ParticipantID); err != nil || again != nil {
				t.Fatal("duplicate removal not idempotent")
			}
			old := ConnectParticipantInput{RoomID: created.RoomID, Role: protocol.RoleViewer, ClientID: original.ParticipantID, SessionID: "reconnect_session_1234", ViewerGrant: original.Authorization}
			if _, err = store.ConnectParticipant(old); !hasCode(err, CodeInvalidToken) {
				t.Fatal("revoked authorization reconnected")
			}
			renewed, err := store.AuthorizeModuleViewer(created.RoomID, created.HostToken, original.ParticipantID)
			if err != nil {
				t.Fatal(err)
			}
			if renewed.Authorization == original.Authorization {
				t.Fatal("renewal reused authorization")
			}
			old.ViewerGrant = renewed.Authorization
			if _, err = store.ConnectParticipant(old); err != nil {
				t.Fatal("renewed authorization rejected")
			}
			if _, err = store.ConnectParticipant(ConnectParticipantInput{RoomID: created.RoomID, Role: protocol.RoleViewer, ClientID: "bypass_client_1234", SessionID: "bypass_session_1234", ViewerGrant: created.ViewerGrant}); !hasCode(err, CodeInvalidToken) {
				t.Fatal("shared grant bypassed classroom admission")
			}
		})
	}
}
