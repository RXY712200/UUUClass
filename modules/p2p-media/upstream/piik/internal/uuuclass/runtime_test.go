package uuuclass

import (
	"context"
	"encoding/json"
	"github.com/TNTcraftHIM/Piik/internal/server/room"
	"github.com/TNTcraftHIM/Piik/internal/server/signal"
	"testing"
	"time"
)

func TestManagedRuntimeAuthorizationAndLifecycle(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	host := New("", nil)
	defer host.Close()
	call := func(r *Runtime, method string, params any) Response {
		t.Helper()
		data, _ := json.Marshal(params)
		return r.Call(ctx, Request{Version: 1, ID: "test-request", Method: method, Params: data})
	}
	result := call(host, "host.start", HostStart{ClassroomID: "opaque-classroom"})
	if !result.OK {
		t.Fatal(result.Error)
	}
	state := result.Result.(HostState)
	if state.CaptureStarted {
		t.Fatal("control-only start claimed capture")
	}
	authority := Authority{ClassroomID: state.ClassroomID, HostAuthorization: state.HostAuthorization}
	result = call(host, "host.authorizeViewer", AuthorizeViewer{Authority: authority})
	if !result.OK {
		t.Fatal(result.Error)
	}
	grant := result.Result.(room.ModuleViewerGrant)
	viewer := New("", nil)
	defer viewer.Close()
	join := ViewerJoin{ClassroomID: state.ClassroomID, Endpoint: state.Endpoint, RoomID: state.RoomID, ParticipantID: grant.ParticipantID, Authorization: grant.Authorization, CertificatePEM: state.CertificatePEM}
	result = call(viewer, "viewer.join", join)
	if !result.OK {
		t.Fatal(result.Error)
	}
	result = call(host, "host.removeViewer", RemoveViewer{Authority: authority, ParticipantID: grant.ParticipantID, Reason: signal.RemovalReason{Code: "host-request"}})
	if !result.OK {
		t.Fatal(result.Error)
	}
	call(viewer, "viewer.leave", nil)
	if result = call(viewer, "viewer.join", join); result.OK {
		t.Fatal("revoked authorization reconnected")
	}
	result = call(host, "host.authorizeViewer", AuthorizeViewer{Authority: authority, ParticipantID: grant.ParticipantID})
	if !result.OK {
		t.Fatal(result.Error)
	}
	join.Authorization = result.Result.(room.ModuleViewerGrant).Authorization
	if result = call(viewer, "viewer.join", join); !result.OK {
		t.Fatal(result.Error)
	}
	if result = call(viewer, "viewer.leave", nil); !result.OK {
		t.Fatal(result.Error)
	}
	if result = call(host, "host.stop", authority); !result.OK {
		t.Fatal(result.Error)
	}
	if result = call(host, "host.start", HostStart{ClassroomID: "new-classroom"}); !result.OK {
		t.Fatal(result.Error)
	}
}
