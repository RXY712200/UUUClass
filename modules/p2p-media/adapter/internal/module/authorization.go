package module

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"sync"
)

// participantAuthorizer is the teacher-owned, per-participant admission gate.
// The shared room grant still authorizes the room; this credential authorizes a
// specific classroom participant and can be revoked individually.
type participantAuthorizer struct {
	mu      sync.Mutex
	tokens  map[string][32]byte
	revoked map[string]struct{}
}

func newParticipantAuthorizer() *participantAuthorizer {
	return &participantAuthorizer{
		tokens:  make(map[string][32]byte),
		revoked: make(map[string]struct{}),
	}
}

func (a *participantAuthorizer) issue(participantID string) (string, error) {
	buffer := make([]byte, 32)
	if _, err := rand.Read(buffer); err != nil {
		return "", err
	}
	token := hex.EncodeToString(buffer)
	a.mu.Lock()
	a.tokens[participantID] = sha256.Sum256([]byte(token))
	delete(a.revoked, participantID)
	a.mu.Unlock()
	return token, nil
}

func (a *participantAuthorizer) authorize(participantID, token string) bool {
	a.mu.Lock()
	digest, exists := a.tokens[participantID]
	_, revoked := a.revoked[participantID]
	a.mu.Unlock()
	if !exists || revoked || token == "" {
		return false
	}
	presented := sha256.Sum256([]byte(token))
	return subtle.ConstantTimeCompare(digest[:], presented[:]) == 1
}

func (a *participantAuthorizer) revoke(participantID string) {
	a.mu.Lock()
	delete(a.tokens, participantID)
	a.revoked[participantID] = struct{}{}
	a.mu.Unlock()
}

func (a *participantAuthorizer) isRevoked(participantID string) bool {
	a.mu.Lock()
	_, revoked := a.revoked[participantID]
	a.mu.Unlock()
	return revoked
}
