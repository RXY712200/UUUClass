package module

import (
	"time"

	"github.com/pion/webrtc/v4"
)

func (h *Host) Role() string { return "host" }

func (h *Host) PreparePresentation(_, connectionID, offerID string) (webrtc.SessionDescription, error) {
	return h.native.PrepareLocalEdge(connectionID, offerID, false)
}

func (h *Host) AcceptPresentationAnswer(connectionID string, answer webrtc.SessionDescription, offerID string) error {
	return h.native.SetAnswer(connectionID, answer, offerID)
}

func (h *Host) AddPresentationCandidate(connectionID string, candidate *webrtc.ICECandidateInit) error {
	return h.native.AddCandidate(connectionID, candidate)
}

func (h *Host) ClosePresentation(connectionID string) { h.native.CloseEdge(connectionID) }

func (h *Host) PresentationFirstFrame(connectionID string, width, height int) {
	h.emit("media.firstFrame", map[string]any{
		"connectionId": connectionID, "width": width, "height": height,
		"role": "host", "at": time.Now().UTC(),
	})
}

func (h *Host) PresentationState(connectionID, state string) {
	h.emit("media.state", map[string]any{"connectionId": connectionID, "state": state, "role": "host"})
}

func (v *Viewer) Role() string { return "viewer" }

func (v *Viewer) PreparePresentation(sourceConnectionID, connectionID, offerID string) (webrtc.SessionDescription, error) {
	v.mu.Lock()
	source := v.upstreamConn
	if sourceConnectionID != "" {
		source = sourceConnectionID
	}
	v.presentationConn = connectionID
	v.presentationUpstream = source
	v.presentationRevision = v.upstreamRev
	v.mu.Unlock()
	return v.native.PrepareLocalEdge(source, connectionID, offerID, false)
}

func (v *Viewer) presentationCallbackCurrent(connectionID string) bool {
	return connectionID != "" &&
		connectionID == v.presentationConn &&
		v.presentationUpstream != "" &&
		v.presentationUpstream == v.upstreamConn &&
		v.presentationRevision == v.upstreamRev &&
		v.upstreamReady
}

func (v *Viewer) AcceptPresentationAnswer(connectionID string, answer webrtc.SessionDescription, offerID string) error {
	return v.native.SetAnswer(connectionID, answer, offerID)
}

func (v *Viewer) AddPresentationCandidate(connectionID string, candidate *webrtc.ICECandidateInit) error {
	return v.native.AddCandidate(connectionID, candidate)
}

func (v *Viewer) ClosePresentation(connectionID string) { v.native.CloseEdge(connectionID) }

func (v *Viewer) PresentationFirstFrame(connectionID string, width, height int) {
	v.mu.Lock()
	if !v.presentationCallbackCurrent(connectionID) {
		v.mu.Unlock()
		return
	}
	v.firstFrameAt = time.Now().UTC()
	v.firstFramePresented = true
	v.decoderReady = true
	v.playbackInterrupted = false
	revision := v.upstreamRev
	presentation := v.presentation
	v.mu.Unlock()
	if presentation != nil {
		presentation.sendState(connectionID, "playing", map[string]any{
			"width": width, "height": height,
		})
	}
	v.emit("media.firstFrame", map[string]any{
		"connectionId": connectionID, "width": width, "height": height,
		"role": "viewer", "revision": revision,
	})
}

func (v *Viewer) PresentationState(connectionID, state string) {
	v.mu.Lock()
	if !v.presentationCallbackCurrent(connectionID) {
		v.mu.Unlock()
		return
	}
	switch state {
	case "decoder-ready":
		v.decoderReady = true
	case "interrupted", "failed":
		v.playbackInterrupted = true
		v.firstFramePresented = false
		v.decoderReady = false
	case "recovered":
		v.playbackInterrupted = false
	}
	v.mu.Unlock()
	v.emit("media.state", map[string]any{"connectionId": connectionID, "state": state, "role": "viewer"})
	if state == "interrupted" {
		v.emit("media.interrupted", map[string]any{"connectionId": connectionID})
	}
}

func (v *Viewer) isPresentationConnection(connectionID string) bool {
	return isPresentationConnectionID(connectionID)
}

func (v *Viewer) sendPresentationCandidate(connectionID string, candidate *webrtc.ICECandidateInit) {
	v.mu.Lock()
	presentation := v.presentation
	v.mu.Unlock()
	if presentation != nil {
		presentation.sendCandidate(connectionID, candidate)
	}
}

func (v *Viewer) sendPresentationState(connectionID, state string) {
	v.mu.Lock()
	presentation := v.presentation
	v.mu.Unlock()
	if presentation != nil {
		presentation.sendState(connectionID, state, nil)
	}
}
