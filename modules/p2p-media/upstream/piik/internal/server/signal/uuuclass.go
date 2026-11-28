package signal

import (
	"errors"
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
	"github.com/TNTcraftHIM/Piik/internal/server/room"
	"github.com/TNTcraftHIM/Piik/internal/server/route"
)

// RemovalReason carries the teaching application's decision, never an inactivity policy.
type RemovalReason struct {
	Code   string `json:"code"`
	Detail string `json:"detail,omitempty"`
}

func (r RemovalReason) Valid() bool {
	switch r.Code {
	case "host-request", "classroom-ended", "admission-revoked", "inactive-unknown", "replaced":
		return len(r.Detail) <= 256
	}
	return false
}

type ModuleEvent struct {
	Name          string         `json:"event"`
	RoomID        string         `json:"roomId,omitempty"`
	ParticipantID string         `json:"participantId,omitempty"`
	State         string         `json:"state,omitempty"`
	Reason        *RemovalReason `json:"reason,omitempty"`
	ViewerCount   int            `json:"viewerCount,omitempty"`
	Revision      int64          `json:"revision,omitempty"`
}
type ModuleRemoval struct {
	Removed     bool `json:"removed"`
	ViewerCount int  `json:"viewerCount"`
}

func (s *Server) CreateModuleRoom() (room.CreatedRoom, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.store.CreateModuleRoom()
}
func (s *Server) AuthorizeModuleViewer(roomID, hostToken, participantID string) (room.ModuleViewerGrant, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.store.AuthorizeModuleViewer(roomID, hostToken, participantID)
}

// RemoveModuleViewer is linearized with authentication/admission by the existing signaling mutex.
func (s *Server) RemoveModuleViewer(roomID, hostToken, participantID string, reason RemovalReason) (ModuleRemoval, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !reason.Valid() {
		return ModuleRemoval{}, errors.New("invalid removal reason")
	}
	removed, err := s.store.RemoveModuleViewer(roomID, hostToken, participantID)
	if err != nil {
		return ModuleRemoval{}, err
	}
	if removed == nil {
		return ModuleRemoval{ViewerCount: s.store.ModuleViewerCount(roomID)}, nil
	}
	if removed.PeerID != "" {
		if rm, ok := s.router.rooms.Get(roomID); ok && rm.controller != nil {
			snapshot := rm.controller.Snapshot()
			for child, edge := range snapshot.UpstreamByViewer.All() {
				if child == removed.PeerID || edge.ParentPeerID == removed.PeerID {
					rm.controller.InvalidateEdge(route.EdgeGuard{ChildPeerID: child, ChildSessionID: edge.ChildSessionID, RouteRevision: snapshot.Revision, ConnectionID: edge.ConnectionID, ParentSessionID: edge.ParentSessionID}, s.router.nowPtr())
					if child != removed.PeerID {
						s.queueModuleEvent(ModuleEvent{Name: "route.recovery.started", RoomID: roomID, ParticipantID: s.store.ModuleParticipantID(roomID, child), Reason: &reason})
					}
				}
			}
			rm.controller.DisconnectSession(removed.PeerID, removed.SessionID)
		}
		// Reuses upstream's admission-first, route-retirement, socket-close ordering.
		s.revokeGrantViewers(roomID, room.ViewerGrantUpdate{PreviousViewerAuthorizationGeneration: s.store.ModuleAuthorizationGeneration(roomID), RevokedViewers: []room.RevokedViewer{*removed}})
	}
	count := s.store.ModuleViewerCount(roomID)
	s.queueModuleEvent(ModuleEvent{Name: "participant.removed", RoomID: roomID, ParticipantID: participantID, Reason: &reason})
	s.queueModuleEvent(ModuleEvent{Name: "capacity.changed", RoomID: roomID, ViewerCount: count})
	return ModuleRemoval{Removed: true, ViewerCount: count}, nil
}
func (s *Server) StopModuleRoom(roomID, hostToken string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, err := s.store.HostManagedRoom(roomID, hostToken); err != nil {
		return err
	}
	return s.abandonRoom(roomID)
}
func (s *Server) DrainModuleEvents() []ModuleEvent {
	s.mu.Lock()
	defer s.mu.Unlock()
	events := s.moduleEvents
	s.moduleEvents = nil
	return events
}
func (s *Server) queueModuleEvent(event ModuleEvent) {
	if len(s.moduleEvents) >= 4096 {
		s.moduleEvents = []ModuleEvent{{Name: "module.eventsOverflow", State: "resync-required"}}
	}
	s.moduleEvents = append(s.moduleEvents, event)
}
func (s *Server) observeModuleMessage(sess *session, message protocol.ServerMessage) {
	if sess.authenticated == nil || !s.store.IsModuleRoom(sess.authenticated.roomID) {
		return
	}
	participant := s.store.ModuleParticipantID(sess.authenticated.roomID, sess.authenticated.peerID)
	if participant == "" {
		return
	}
	event := ModuleEvent{RoomID: sess.authenticated.roomID, ParticipantID: participant}
	switch value := message.(type) {
	case protocol.RouteStatusMessage:
		event.Name = "media.route." + value.State
		event.Revision = int64(value.Revision)
	case protocol.RouteUpdateActiveMessage:
		event.Name = "media.route.active"
		event.Revision = int64(value.Revision)
	case protocol.RouteUpdatePrepareMessage:
		event.Name = "media.route.preparing"
		event.Revision = int64(value.Revision)
	default:
		return
	}
	s.queueModuleEvent(event)
}
