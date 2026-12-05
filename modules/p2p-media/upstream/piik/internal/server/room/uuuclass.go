package room

import "github.com/TNTcraftHIM/Piik/internal/server/protocol"

// ModuleViewerGrant is media authorization only. Its opaque identifier has no student identity meaning.
type ModuleViewerGrant struct {
	ParticipantID string `json:"participantId"`
	Authorization string `json:"authorization"`
}

// CreateModuleRoom leaves classroom admission with the caller and disables shared-grant/code admission.
func (s *Store) CreateModuleRoom() (CreatedRoom, error) {
	created, err := s.CreateRoom(protocol.CodeEntryPrivate, nil, nil, "")
	if err != nil {
		return CreatedRoom{}, err
	}
	current, _ := s.rooms.Get(created.RoomID)
	current.externalAdmission = true
	current.externalViewerGrants = make(map[string][]byte)
	return created, nil
}

// AuthorizeModuleViewer issues fresh room-scoped media authority. An existing identity must first be removed.
func (s *Store) AuthorizeModuleViewer(roomID, hostToken, participantID string) (ModuleViewerGrant, error) {
	current, err := s.HostManagedRoom(roomID, hostToken)
	if err != nil {
		return ModuleViewerGrant{}, err
	}
	if !current.externalAdmission {
		return ModuleViewerGrant{}, codeError(CodeRoomAccessDenied)
	}
	if participantID == "" {
		participantID, err = s.uniqueID(16, func(id string) bool { _, exists := current.externalViewerGrants[id]; return exists })
		if err != nil {
			return ModuleViewerGrant{}, err
		}
	} else {
		digest, exists := current.externalViewerGrants[participantID]
		if !exists {
			return ModuleViewerGrant{}, codeError(CodeInvalidToken)
		}
		if len(digest) > 0 {
			return ModuleViewerGrant{}, codeError(CodeRoomBusy)
		}
	}
	grant, err := s.createViewerGrant()
	if err != nil {
		return ModuleViewerGrant{}, err
	}
	current.externalViewerGrants[participantID] = digest(grant)
	return ModuleViewerGrant{ParticipantID: participantID, Authorization: grant}, nil
}

// RemoveModuleViewer revokes before freeing the admitted slot. Nil means already removed.
func (s *Store) RemoveModuleViewer(roomID, hostToken, participantID string) (*RevokedViewer, error) {
	current, err := s.HostManagedRoom(roomID, hostToken)
	if err != nil {
		return nil, err
	}
	if !current.externalAdmission {
		return nil, codeError(CodeRoomAccessDenied)
	}
	digest, exists := current.externalViewerGrants[participantID]
	if !exists {
		return nil, codeError(CodeInvalidToken)
	}
	if len(digest) == 0 {
		return nil, nil
	}
	current.externalViewerGrants[participantID] = nil
	viewer, ok := current.viewers.Get(participantID)
	if !ok {
		return &RevokedViewer{}, nil
	}
	current.viewers.Delete(participantID)
	return &RevokedViewer{PeerID: viewer.peerID, SessionID: viewer.sessionID}, nil
}

func (s *Store) ModuleViewerCount(roomID string) int {
	current, ok := s.rooms.Get(roomID)
	if !ok {
		return 0
	}
	return current.viewers.Len()
}
func (s *Store) IsModuleRoom(roomID string) bool {
	current, ok := s.rooms.Get(roomID)
	return ok && current.externalAdmission
}

func (s *Store) ModuleParticipantID(roomID, peerID string) string {
	current, ok := s.rooms.Get(roomID)
	if !ok || !current.externalAdmission {
		return ""
	}
	viewer := findViewerByPeerID(current, peerID)
	if viewer == nil {
		return ""
	}
	return viewer.clientID
}
func (s *Store) ModuleAuthorizationGeneration(roomID string) string {
	current, ok := s.rooms.Get(roomID)
	if !ok {
		return ""
	}
	return current.viewerAuthorizationGeneration
}
