package signal

import (
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
	"testing"
)

func TestModuleRemovalRevokesSocketAndEmitsEvents(t *testing.T) {
	h := startHarness(t, harnessOptions{})
	created, err := h.server.CreateModuleRoom()
	if err != nil {
		t.Fatal(err)
	}
	host := openClient(t, h)
	authenticate(t, host, created, protocol.RoleHost, "module_host_12345678", -1, "", presenceOptions{})
	grant, err := h.server.AuthorizeModuleViewer(created.RoomID, created.HostToken, "")
	if err != nil {
		t.Fatal(err)
	}
	viewer := openClient(t, h)
	viewerRoom := created
	viewerRoom.ViewerGrant = grant.Authorization
	authenticate(t, viewer, viewerRoom, protocol.RoleViewer, grant.ParticipantID, -1, "", presenceOptions{})
	result, err := h.server.RemoveModuleViewer(created.RoomID, created.HostToken, grant.ParticipantID, RemovalReason{Code: "inactive-unknown"})
	if err != nil || !result.Removed || result.ViewerCount != 0 {
		t.Fatal("removal failed")
	}
	expectCloseCode(t, viewer, 4004)
	again, err := h.server.RemoveModuleViewer(created.RoomID, created.HostToken, grant.ParticipantID, RemovalReason{Code: "host-request"})
	if err != nil || again.Removed {
		t.Fatal("duplicate removal failed")
	}
	events := h.server.DrainModuleEvents()
	removed, capacity := false, false
	for _, event := range events {
		if event.Name == "participant.removed" {
			removed = true
		}
		if event.Name == "capacity.changed" {
			capacity = true
		}
	}
	if !removed || !capacity {
		t.Fatal("missing removal/capacity events")
	}
}
