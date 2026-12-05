package module

import (
	"context"
	"errors"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/TNTcraftHIM/Piik/internal/app/mediaedge"
	"github.com/TNTcraftHIM/Piik/internal/app/nativecapture"
	"github.com/TNTcraftHIM/Piik/internal/app/nativeviewer"
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
	"github.com/pion/webrtc/v4"
)

type viewerEdge struct {
	answerApplied      bool
	sourceConnectionID string
	connectionID       string
	childPeerID        string
	revision           int64
	phase              string
	punched            bool
	connected          bool
	closed             bool
}

type Viewer struct {
	prepareQueue         chan protocol.RouteUpdatePrepareMessage
	upstreamConnRevision int64
	activeRevision       int64
	upstreamOwners       map[string]string
	offerOwners          map[string]string
	manager              *Manager
	ctx                  context.Context
	cancel               context.CancelFunc
	signal               *signalClient
	native               *nativeviewer.Session

	events chan nativeviewer.Event

	mu               sync.Mutex
	peerID           string
	classroomID      string
	endpoint         string
	participantID    string
	participantToken string
	shareID          string
	parentPeerID     string
	upstreamID       string
	upstreamRev      int64
	upstreamConn     string
	previousUpstream string

	upstreamPunch          *viewerPunch
	relayPunch             map[string]*relayPunch
	upstreamGeneration     int
	upstreamAccepting      string
	upstreamCandidateQueue map[string][]*webrtc.ICECandidateInit
	upstreamReady          bool
	upstreamClosed         bool
	upstreamFailed         bool
	wasInterrupted         bool
	// Playback is deliberately not inferred from upstreamReady. Encoded RTP
	// receipt, decoder readiness and an actually presented video frame are
	// separate observations.
	signalingConnected   bool
	transportConnected   bool
	decoderReady         bool
	firstFramePresented  bool
	playbackInterrupted  bool
	iceServers           []protocol.IceServer
	survey               []string
	natEnabled           bool
	profile              nativecapture.VideoProfile
	quality              qualityState
	policy               CapabilityPolicy
	decision             CapabilityDecision
	lastSent             capabilityReport
	lastAck              capabilityReport
	capabilitySent       bool
	capabilityAck        bool
	capabilityTry        int
	capabilityNext       time.Time
	capabilitySend       func(protocol.SetRelayVolunteerMessage) error
	edges                map[string]*viewerEdge
	firstFrameAt         time.Time
	lastPacketAt         time.Time
	lastError            string
	presentation         *presentationServer
	presentationConn     string
	presentationUpstream string
	presentationRevision int64
	candidates           map[string][]*webrtc.ICECandidateInit
	offers               map[string]protocol.SessionDescription
	offerPunched         map[string]bool
	authenticated        chan struct{}
	closed               bool
}

func (m *Manager) startViewer(ctx context.Context, params ViewerJoinParams) (*Viewer, error) {
	if params.ClassroomID == "" || len(params.ClassroomID) > 256 {
		return nil, moduleError("INVALID_REQUEST", "classroomId is required and bounded")
	}
	endpoint, roomID, grant, err := resolveInvite(params)
	if err != nil {
		return nil, err
	}
	origin, err := normalizeOrigin(endpoint)
	if err != nil {
		return nil, moduleError("INVALID_ENDPOINT", err.Error())
	}
	client, err := viewerTrustClient(origin, params.TeacherCertificatePEM, params.TestOnlyLoopback)
	if err != nil {
		return nil, moduleError("INVALID_TEACHER_TRUST", err.Error())
	}
	params.Relay.applyDefaults()
	if err := params.Relay.validateViewer(); err != nil {
		return nil, moduleError("INVALID_RELAY_POLICY", err.Error())
	}
	if (params.ParticipantID == "") != (params.ParticipantToken == "") {
		return nil, moduleError("INVALID_AUTHORIZATION", "participantId and participantToken must be supplied together")
	}
	if params.ParticipantID != "" && (!protocol.ValidOpaqueID(params.ParticipantID) || !protocol.ValidToken(params.ParticipantToken)) {
		return nil, moduleError("INVALID_AUTHORIZATION", "participant authorization is malformed")
	}
	clientID, err := randomOpaqueID("viewer")
	if err != nil {
		return nil, moduleError("INTERNAL", "secure identity generation failed")
	}
	ctx, cancel := context.WithCancel(ctx)
	viewer := &Viewer{
		manager: m, ctx: ctx, cancel: cancel,
		prepareQueue:   make(chan protocol.RouteUpdatePrepareMessage, 8),
		upstreamOwners: make(map[string]string), offerOwners: make(map[string]string),
		events:      make(chan nativeviewer.Event, 512),
		classroomID: params.ClassroomID, endpoint: origin,
		participantID: params.ParticipantID, participantToken: params.ParticipantToken,
		edges: make(map[string]*viewerEdge), relayPunch: make(map[string]*relayPunch),
		candidates:             make(map[string][]*webrtc.ICECandidateInit),
		upstreamCandidateQueue: make(map[string][]*webrtc.ICECandidateInit),
		offers:                 make(map[string]protocol.SessionDescription), offerPunched: make(map[string]bool),
		authenticated: make(chan struct{}),
		profile:       nativecapture.VideoProfile{Width: DefaultVideoWidth, Height: DefaultVideoHeight, Framerate: DefaultVideoFPS, Bitrate: DefaultVideoBitrate, Preference: "maintain-resolution"},
		policy: CapabilityPolicy{
			Enabled: params.Relay.Enabled, Capacity: params.Relay.Capacity,
			PreferredParentIDs: append([]string{}, params.Relay.PreferredParentPeerIDs...),
			MinHealthyFPS:      6, MaxEvidenceAgeMS: 6000, AllowUnknownAsFallback: true,
		},
	}
	edgeCapacity := viewer.policy.Capacity
	if edgeCapacity < 1 {
		edgeCapacity = 1
	}
	native, err := nativeviewer.Start(ctx, nativeviewer.Options{
		ShareID: mustShareID(), EdgeCapacity: edgeCapacity,
		Events: viewer.events,
		// The UUUCLASS single-representation path forwards the original encoded
		// stream. Relay derivation (an extra encode) stays disabled.
		Relay: nil,
	})
	if err != nil {
		cancel()
		return nil, moduleErrorDetails("MEDIA_ENGINE_UNAVAILABLE", "native viewer engine could not start", map[string]any{"reason": err.Error()})
	}
	viewer.native = native
	go viewer.runPrepareLoop()
	go viewer.runNativeEvents()
	signal, err := dialSignaling(ctx, origin, origin, client, viewer.handleSignal)
	if err != nil {
		_ = native.Close()
		cancel()
		return nil, moduleErrorDetails("SIGNALING_UNAVAILABLE", "viewer signaling connection failed", map[string]any{"reason": err.Error()})
	}
	viewer.signal = signal
	if err = viewer.authenticate(roomID, grant, params.DisplayName, clientID); err != nil {
		signal.close()
		_ = native.Close()
		cancel()
		return nil, err
	}
	select {
	case <-viewer.authenticated:
	case <-signal.done():
		cancel()
		return nil, moduleError("SIGNALING_FAILED", "viewer signaling closed before authentication")
	case <-time.After(8 * time.Second):
		cancel()
		return nil, moduleError("SIGNALING_TIMEOUT", "viewer authentication timed out")
	}
	viewer.mu.Lock()
	profile := viewer.profile
	viewer.mu.Unlock()
	if err = native.UpdateProfile(profile); err != nil {
		_ = native.Close()
		viewer.signal.close()
		cancel()
		return nil, moduleErrorDetails("MEDIA_ENGINE_UNAVAILABLE", "native viewer profile is unsupported", map[string]any{"reason": err.Error()})
	}
	if params.Presentation == nil || *params.Presentation {
		presentation, presentationErr := startPresentation(ctx, m, viewer)
		if presentationErr != nil {
			m.logger.Slog().Warn("viewer presentation unavailable", "error", presentationErr)
		} else {
			viewer.presentation = presentation
		}
	}
	if err = viewer.applyRelayPolicy(); err != nil {
		viewer.Close()
		return nil, moduleErrorDetails("SIGNALING_FAILED", "viewer capability report was not accepted", map[string]any{"reason": err.Error()})
	}
	go viewer.runCapabilityLoop()
	m.logger.Slog().Info("viewer joined", "room", roomID, "peer", viewer.peerID, "capacity", edgeCapacity)
	m.emit("viewer.state", map[string]any{
		"state": "joining", "classroomId": params.ClassroomID,
		"peerId": viewer.peerID, "endpoint": origin,
	})
	return viewer, nil
}

func resolveInvite(params ViewerJoinParams) (endpoint, roomID, grant string, err error) {
	endpoint = strings.TrimSpace(params.Endpoint)
	roomID = strings.TrimSpace(params.RoomID)
	grant = strings.TrimSpace(params.ViewerGrant)
	if raw := strings.TrimSpace(params.InviteURL); raw != "" {
		parsed, parseErr := url.Parse(raw)
		if parseErr != nil || parsed.Scheme == "" || parsed.Host == "" {
			return "", "", "", moduleError("INVALID_INVITE", "inviteUrl is not a valid URL")
		}
		endpoint = parsed.Scheme + "://" + parsed.Host
		path := strings.TrimPrefix(parsed.Path, "/r/")
		if path != "" {
			roomID = path
		}
		if fragment := strings.TrimPrefix(parsed.Fragment, "v="); fragment != "" {
			grant = fragment
		}
	}
	if endpoint == "" || roomID == "" || grant == "" {
		return "", "", "", moduleError("INVALID_INVITE", "endpoint, roomId and viewerGrant are required")
	}
	return endpoint, roomID, grant, nil
}

func (v *Viewer) authenticate(roomID, grant, displayName, clientID string) error {
	preference := protocol.ViewerRoutePeer
	message := protocol.AuthenticateViewerMessage{
		Type: "authenticate", Protocol: protocol.SignalingProtocol,
		RoomID: roomID, Role: protocol.RoleViewer, ClientID: clientID,
		ViewerGrant: grant, ViewerPresence: true, RoutePreference: &preference,
		ParticipantID: v.participantID, ParticipantToken: v.participantToken,
	}
	if displayName != "" {
		name := protocol.DisplayName(displayName)
		message.DisplayName = &name
	}
	if err := v.signal.send(message); err != nil {
		return moduleErrorDetails("SIGNALING_FAILED", "viewer authentication could not be sent", map[string]any{"reason": err.Error()})
	}
	return nil
}

func (v *Viewer) handleSignal(message protocol.ServerMessage) {
	switch message := message.(type) {
	case protocol.AuthenticatedViewerMessage:
		v.mu.Lock()
		v.peerID = message.PeerID
		v.signalingConnected = true
		v.shareID = ""
		if message.ShareGeneration != nil {
			v.shareID = *message.ShareGeneration
		}
		v.iceServers = message.IceConfig.IceServers
		if len(message.IceConfig.NatPredictionStunURLs) == 2 {
			v.natEnabled = true
			v.survey = append([]string{}, message.IceConfig.NatPredictionStunURLs...)
		}
		v.profile = nativeProfileFromQuality(message.QualitySettings)
		v.mu.Unlock()
		select {
		case <-v.authenticated:
		default:
			close(v.authenticated)
		}
	case protocol.RelayVolunteerMessage:
		v.mu.Lock()
		v.lastAck = capabilityReport{
			Enabled: message.Enabled, Capacity: int(message.Capacity),
			Class:     CapabilityClass(message.Class),
			Preferred: append([]string{}, message.PreferredParentPeerIDs...),
		}
		v.capabilityAck = v.capabilitySent && v.lastSent.acknowledgedBy(v.lastAck)
		v.mu.Unlock()
	case protocol.SharingStartedMessage:
		v.mu.Lock()
		v.shareID = message.ShareGeneration
		v.mu.Unlock()
	case protocol.RouteUpdatePrepareMessage:
		select {
		case v.prepareQueue <- message:
		case <-v.ctx.Done():
		default:
			v.cancel()
		}
	case protocol.RouteUpdateActiveMessage:
		v.mu.Lock()
		staleUpdate := int64(message.Revision) < v.activeRevision
		if !staleUpdate {
			v.activeRevision = int64(message.Revision)
		}
		v.mu.Unlock()
		if staleUpdate {
			return
		}
		allowed := make(map[string]struct{}, len(message.Assignment.ChildPeerIDs))
		for _, peerID := range message.Assignment.ChildPeerIDs {
			allowed[peerID] = struct{}{}
		}
		v.mu.Lock()
		stale := make([]string, 0)
		for connectionID, edge := range v.edges {
			if _, keep := allowed[edge.childPeerID]; keep {
				if edge.revision <= int64(message.Revision) {
					edge.phase = "active"
				}
				continue
			}
			if edge.phase == "active" || edge.connected {
				delete(v.edges, connectionID)
				stale = append(stale, connectionID)
			}
		}
		v.mu.Unlock()
		for _, connectionID := range stale {
			v.native.CloseEdge(connectionID)
		}
	case protocol.ServerSignalMessage:
		v.handlePeerSignal(message)
	case protocol.RouteStatusMessage:
		if message.State == "failed" {
			v.mu.Lock()
			v.lastError = "route exhausted"
			v.mu.Unlock()
			v.emit("module.error", map[string]any{
				"code": "ROUTE_EXHAUSTED", "message": "no usable upstream route exists",
				"revision": int64(message.Revision),
			})
		}
	case protocol.ErrorMessage:
		v.mu.Lock()
		v.lastError = message.Code + ": " + message.Message
		v.mu.Unlock()
		v.emit("module.error", map[string]any{"code": message.Code, "message": message.Message})
	case protocol.RoomClosedMessage:
		v.emit("module.error", map[string]any{"code": "ROOM_CLOSED", "message": "classroom room closed"})
	case protocol.SharingStoppedMessage:
		v.emit("media.interrupted", map[string]any{"reason": "sharing-stopped"})
	}
}

func (v *Viewer) handlePrepare(message protocol.RouteUpdatePrepareMessage) {
	if message.Candidate.Transport != "direct" {
		return
	}
	v.mu.Lock()
	myPeer := v.peerID
	v.mu.Unlock()
	if message.Candidate.ChildPeerID == myPeer {
		parent := message.Assignment.Upstream
		if parent.Kind != "peer" || parent.PeerID == "" {
			return
		}
		v.mu.Lock()
		if int64(message.Revision) < v.upstreamRev {
			v.mu.Unlock()
			return
		}
		if v.upstreamRev != int64(message.Revision) || v.upstreamID != message.Candidate.ConnectionID {
			v.upstreamGeneration++
		}
		if int64(message.Revision) < v.upstreamRev {
			v.mu.Unlock()
			return
		}
		if v.upstreamOwners == nil {
			v.upstreamOwners = make(map[string]string)
		}
		v.upstreamOwners[message.Candidate.ConnectionID] = parent.PeerID
		if len(v.upstreamOwners) > 8 {
			for id := range v.upstreamOwners {
				if id != v.upstreamConn && id != v.upstreamID && id != message.Candidate.ConnectionID {
					delete(v.upstreamOwners, id)
				}
			}
		}
		v.parentPeerID = parent.PeerID
		v.upstreamRev = int64(message.Revision)
		v.upstreamID = message.Candidate.ConnectionID
		pending, hasOffer := v.offers[message.Candidate.ConnectionID]
		hasOffer = hasOffer && v.offerOwners[message.Candidate.ConnectionID] == parent.PeerID
		punched := v.offerPunched[message.Candidate.ConnectionID]
		nat := v.natEnabled
		survey := append([]string{}, v.survey...)
		v.mu.Unlock()
		if hasOffer {
			v.acceptUpstream(message.Candidate.ConnectionID, pending, punched)
		} else if nat && message.Candidate.ConnectionAttempt != nil &&
			int64(message.Candidate.ConnectionAttempt.Current) > 1 && len(survey) == 2 {
			// The parent initiates preparation; this side responds when its
			// punch-prepare signal arrives.
		}
		return
	}
	v.prepareChild(message)
}

func (v *Viewer) prepareChild(message protocol.RouteUpdatePrepareMessage) {
	v.mu.Lock()
	sourceID := v.upstreamConn
	ice := append([]protocol.IceServer{}, v.iceServers...)
	survey := append([]string{}, v.survey...)
	nat := v.natEnabled
	v.mu.Unlock()
	if sourceID == "" {
		return
	}
	connectionID := message.Candidate.ConnectionID
	childPeerID := message.Candidate.ChildPeerID
	edge := &viewerEdge{sourceConnectionID: sourceID, connectionID: connectionID, childPeerID: childPeerID, revision: int64(message.Revision), phase: "prepare"}
	stale := make([]string, 0)
	v.mu.Lock()
	if _, exists := v.edges[connectionID]; exists {
		v.mu.Unlock()
		return
	}
	for id, existing := range v.edges {
		if existing.childPeerID == childPeerID && !existing.connected {
			existing.closed = true
			delete(v.edges, id)
			stale = append(stale, id)
		}
	}
	v.edges[connectionID] = edge
	v.mu.Unlock()
	for _, id := range stale {
		v.native.CloseEdge(id)
	}
	punched := false
	if nat && message.Candidate.ConnectionAttempt != nil &&
		int64(message.Candidate.ConnectionAttempt.Current) > 1 && len(survey) == 2 {
		punched = v.prepareRelayPunch(edge, sourceID, survey)
	}
	offer, err := v.native.PrepareEdge(sourceID, connectionID, protocolICEServers(ice), punched)
	if err != nil {
		v.emit("module.error", map[string]any{"code": "EDGE_PREPARE_FAILED", "message": err.Error()})
		v.failChild(edge)
		return
	}
	description := &protocol.SessionDescription{Type: offer.Type.String(), SDP: offer.SDP}
	if err = v.signal.sendDescription(childPeerID, connectionID, description, punched); err != nil {
		v.failChild(edge)
	}
}

func (v *Viewer) handlePeerSignal(message protocol.ServerSignalMessage) {
	payload := message.Payload
	v.mu.Lock()
	owner := v.upstreamOwners[payload.ConnectionID]
	edgeOwner := v.edges[payload.ConnectionID]
	if edgeOwner != nil && !edgeOwner.closed {
		owner = edgeOwner.childPeerID
	}
	// Offers may precede prepare; buffer them by sender and validate at prepare.
	earlyOffer := payload.Kind == "description" && payload.Description != nil && payload.Description.Type == "offer" && owner == ""
	allowed := owner != "" && owner == message.FromPeerID
	v.mu.Unlock()
	if !allowed && !earlyOffer {
		return
	}
	switch payload.Kind {
	case "punch":
		v.mu.Lock()
		parent := v.parentPeerID
		punch := v.relayPunch[payload.ConnectionID]
		v.mu.Unlock()
		if message.FromPeerID == parent {
			v.handlePunchSignal(message.FromPeerID, payload)
		} else if punch != nil && payload.Punch != nil {
			punch.accept(payload.Punch)
		}
	case "description":
		if payload.Description == nil {
			return
		}
		if payload.Description.Type == "offer" {
			v.mu.Lock()
			if payload.ConnectionID == v.upstreamConn {
				v.mu.Unlock()
				return
			}
			if len(v.offers) >= 8 {
				// A failed/retired early offer must not permanently fill the buffer and
				// prevent a later valid recovery offer. Preserve the current planned one.
				for id := range v.offers {
					if id != v.upstreamID && id != v.upstreamConn {
						delete(v.offers, id)
						delete(v.offerOwners, id)
						delete(v.offerPunched, id)
						break
					}
				}
			}
			if v.offerOwners == nil {
				v.offerOwners = make(map[string]string)
			}
			v.offerOwners[payload.ConnectionID] = message.FromPeerID
			v.offers[payload.ConnectionID] = *payload.Description
			v.offerPunched[payload.ConnectionID] = payload.Punched
			parent := v.parentPeerID
			v.mu.Unlock()
			if parent == message.FromPeerID && owner != "" {
				v.acceptUpstream(payload.ConnectionID, *payload.Description, payload.Punched)
			}
			return
		}
		if payload.Description.Type == "answer" {
			v.mu.Lock()
			edge := v.edges[payload.ConnectionID]
			if edge == nil || edge.closed || edge.answerApplied {
				v.mu.Unlock()
				return
			}
			edge.answerApplied = true
			v.mu.Unlock()
			_ = v.native.SetAnswer(payload.ConnectionID, webrtc.SessionDescription{
				Type: webrtc.SDPTypeAnswer, SDP: payload.Description.SDP,
			}, "")
			return
		}
	case "candidate":
		if payload.Candidate == nil {
			return
		}
		candidate, err := iceCandidate(payload.Candidate)
		if err != nil {
			return
		}
		if v.isPresentationConnection(payload.ConnectionID) {
			v.AddPresentationCandidate(payload.ConnectionID, candidate)
			return
		}
		v.mu.Lock()
		edge := v.edges[payload.ConnectionID]
		isUpstream := payload.ConnectionID == v.upstreamConn || payload.ConnectionID == v.upstreamID
		receiverCreated := payload.ConnectionID == v.upstreamConn
		upstreamID := v.upstreamID
		v.mu.Unlock()
		if edge != nil && !edge.closed {
			if err := v.native.AddCandidate(payload.ConnectionID, candidate); err != nil {
				v.manager.logger.Slog().Warn("viewer downstream candidate rejected", "connection", payload.ConnectionID, "error", err)
			}
			return
		}
		if isUpstream {
			if receiverCreated {
				if err := v.native.AddReceiverCandidate(payload.ConnectionID, candidate); err != nil {
					// Missing receiver is not proof of application; keep the
					// candidate in its exact-connection queue.
					v.mu.Lock()
					v.candidates[payload.ConnectionID] = boundedCandidates(v.candidates[payload.ConnectionID], candidate)
					v.mu.Unlock()
				}
				return
			}
			v.mu.Lock()
			v.candidates[upstreamID] = boundedCandidates(v.candidates[upstreamID], candidate)
			v.mu.Unlock()
			return
		}
		v.manager.logger.Slog().Warn("viewer candidate dropped", "connection", payload.ConnectionID, "reason", "unknown-owner")
	}
}

func (v *Viewer) acceptUpstream(connectionID string, offer protocol.SessionDescription, punched bool) {
	if connectionID == "" || offer.SDP == "" {
		return
	}
	v.mu.Lock()
	generation := v.upstreamGeneration
	if connectionID != v.upstreamID || connectionID == v.upstreamConn {
		v.mu.Unlock()
		return
	}
	if v.upstreamAccepting == connectionID {
		v.mu.Unlock()
		return
	}
	v.upstreamAccepting = connectionID
	ice := append([]protocol.IceServer{}, v.iceServers...)
	pending := append([]*webrtc.ICECandidateInit{}, v.candidates[connectionID]...)
	delete(v.candidates, connectionID)
	outgoing := append([]*webrtc.ICECandidateInit{}, v.upstreamCandidateQueue[connectionID]...)
	delete(v.upstreamCandidateQueue, connectionID)
	delete(v.offers, connectionID)
	delete(v.offerPunched, connectionID)
	delete(v.offerOwners, connectionID)
	parent := v.upstreamOwners[connectionID]
	punch := v.upstreamPunch
	v.upstreamPunch = nil
	v.mu.Unlock()
	if punch != nil {
		_ = punch // preparation ownership transfers through TakePunchedSocket.
	}
	v.manager.logger.Slog().Info("viewer accepting offer", "connection", connectionID, "parent", parent)
	result, err := v.native.AcceptOffer(connectionID, webrtc.SessionDescription{
		Type: webrtc.SDPTypeOffer, SDP: offer.SDP,
	}, protocolICEServers(ice), false, punched)
	if err != nil {
		v.mu.Lock()
		v.lastError = err.Error()
		v.upstreamAccepting = ""
		v.mu.Unlock()
		v.emit("module.error", map[string]any{"code": "MEDIA_OFFER_FAILED", "message": err.Error()})
		return
	}
	answer := &protocol.SessionDescription{Type: "answer", SDP: result.Answer.SDP}
	if err = v.signal.sendDescription(parent, connectionID, answer, punched); err != nil {
		v.mu.Lock()
		v.upstreamAccepting = ""
		v.mu.Unlock()
		v.manager.logger.Slog().Warn("viewer answer send failed", "connection", connectionID, "error", err)
		v.emit("module.error", map[string]any{"code": "SIGNALING_FAILED", "message": err.Error()})
		return
	}
	v.manager.logger.Slog().Info("viewer answer sent", "connection", connectionID, "parent", parent, "punched", punched)
	// A newer prepare may have arrived while AcceptOffer ran. Do not install a
	// superseded receiver.
	v.mu.Lock()
	if v.upstreamGeneration != generation || v.upstreamID != connectionID {
		v.upstreamAccepting = ""
		v.mu.Unlock()
		v.native.CloseReceiver(connectionID)
		return
	}
	// Candidates can arrive while AcceptOffer is constructing the receiver;
	// re-read both incoming and locally generated queues after publication.
	pending = append(pending, v.candidates[connectionID]...)
	delete(v.candidates, connectionID)
	outgoing = append(outgoing, v.upstreamCandidateQueue[connectionID]...)
	delete(v.upstreamCandidateQueue, connectionID)
	old := v.upstreamConn
	if old != "" && old != connectionID {
		v.previousUpstream = old
	}
	v.upstreamConn = connectionID
	v.upstreamConnRevision = v.upstreamRev
	v.upstreamReady = false
	v.upstreamClosed = false
	v.upstreamFailed = false
	v.transportConnected = false
	v.decoderReady = false
	v.firstFramePresented = false
	v.playbackInterrupted = false
	v.upstreamAccepting = ""
	v.mu.Unlock()
	for _, candidate := range outgoing {
		_ = v.signal.sendCandidate(parent, connectionID, protocolIceCandidate(candidate))
	}
	for _, candidate := range pending {
		if candidateErr := v.native.AddReceiverCandidate(connectionID, candidate); candidateErr != nil {
			v.manager.logger.Slog().Warn("viewer queued candidate rejected", "connection", connectionID, "error", candidateErr)
		}
	}
	if old != "" && old != connectionID {
		// Make-before-break: the old receiver stays until the new candidate
		// proves encoded video, then the first-packet handler retires it.
		v.emit("route.changed", map[string]any{"state": "preparing", "connectionId": connectionID})
	}
	v.attachPresentation(connectionID)
}

func (v *Viewer) handleFirstPacket(connectionID string) {
	v.mu.Lock()
	if connectionID != v.upstreamConn {
		v.mu.Unlock()
		return
	}
	first := !v.upstreamReady
	v.upstreamReady = true
	v.upstreamFailed = false
	v.transportConnected = true
	v.playbackInterrupted = false
	v.decoderReady = false
	v.firstFramePresented = false
	interrupted := v.wasInterrupted
	v.wasInterrupted = false
	v.lastPacketAt = time.Now().UTC()
	revision := v.upstreamConnRevision
	retire := v.previousUpstream
	v.previousUpstream = ""
	v.mu.Unlock()
	if retire != "" && retire != connectionID {
		v.closeReceiverAndDependents(retire)
	}
	v.manager.logger.Slog().Info("viewer received video packet", "connection", connectionID, "first", first, "revision", revision)
	if interrupted {
		v.emit("media.recovered", map[string]any{"connectionId": connectionID, "revision": revision})
	}
	if !first {
		return
	}
	if err := v.signal.send(protocol.RouteReadyMessage{
		Type: "route-ready", Revision: protocol.Int(revision), Phase: "prepare",
	}); err != nil {
		v.emit("module.error", map[string]any{"code": "SIGNALING_FAILED", "message": err.Error()})
	}
	v.emit("viewer.state", map[string]any{"state": "media-received", "connectionId": connectionID})
}

func (v *Viewer) attachPresentation(sourceConnectionID string) {
	v.mu.Lock()
	presentation := v.presentation
	v.mu.Unlock()
	if presentation != nil {
		presentation.attach(sourceConnectionID)
	}
}

func (v *Viewer) runNativeEvents() {
	for {
		select {
		case <-v.ctx.Done():
			return
		case event := <-v.events:
			if event.Current != nil && !event.Current() && event.Type != "receiver-first-packet" {
				continue
			}
			switch event.Type {
			case "receiver-first-packet":
				v.handleFirstPacket(event.ConnectionID)
			case "edge-candidate":
				if event.Candidate == nil {
					continue
				}
				if v.isPresentationConnection(event.ConnectionID) {
					v.sendPresentationCandidate(event.ConnectionID, event.Candidate)
					continue
				}
				v.mu.Lock()
				isUpstream := event.ConnectionID == v.upstreamConn || event.ConnectionID == v.upstreamID
				receiverCreated := event.ConnectionID == v.upstreamConn
				parent := v.upstreamOwners[event.ConnectionID]
				v.mu.Unlock()
				if isUpstream {
					if receiverCreated {
						_ = v.signal.sendCandidate(parent, event.ConnectionID, protocolIceCandidate(event.Candidate))
					} else {
						v.mu.Lock()
						v.upstreamCandidateQueue[event.ConnectionID] = boundedCandidates(v.upstreamCandidateQueue[event.ConnectionID], event.Candidate)
						v.mu.Unlock()
					}
					continue
				}
				edge := v.childEdge(event.ConnectionID)
				if edge != nil {
					_ = v.signal.sendCandidate(edge.childPeerID, edge.connectionID, protocolIceCandidate(event.Candidate))
				} else {
					v.manager.logger.Slog().Warn("viewer candidate dropped", "connection", event.ConnectionID, "reason", "unknown-owner")
				}
			case "edge-state":
				v.manager.logger.Slog().Info("viewer edge state", "connection", event.ConnectionID, "state", event.State)
				if v.isPresentationConnection(event.ConnectionID) {
					v.sendPresentationState(event.ConnectionID, event.State)
					continue
				}
				v.mu.Lock()
				upstream := event.ConnectionID == v.upstreamConn
				v.mu.Unlock()
				if upstream {
					v.mu.Lock()
					if event.State == "connected" {
						v.transportConnected = true
					} else if event.State == "failed" || event.State == "closed" {
						v.transportConnected = false
					}
					v.mu.Unlock()
					if event.State == "failed" || event.State == "closed" {
						v.failUpstream(event.ConnectionID)
					} else if event.State == "disconnected" {
						v.mu.Lock()
						v.playbackInterrupted = true
						v.firstFramePresented = false
						v.decoderReady = false
						v.mu.Unlock()
						v.emit("media.interrupted", map[string]any{
							"connectionId": event.ConnectionID, "reason": "transport-disconnected",
						})
					}
					continue
				}
				edge := v.childEdge(event.ConnectionID)
				if edge == nil {
					continue
				}
				if event.State == "connected" {
					v.mu.Lock()
					edge.connected = true
					revision := edge.revision
					v.mu.Unlock()
					_ = v.signal.send(protocol.RouteTransportConnectedMessage{
						Type: "route-transport-connected", Revision: protocol.Int(revision),
						ConnectionID: edge.connectionID,
					})
				} else if event.State == "failed" {
					v.failChild(edge)
				}
			case "edge-path":
				v.emit("route.changed", map[string]any{
					"connectionId": event.ConnectionID, "path": event.NatTraversalPath,
					"localType": event.LocalType, "remoteType": event.RemoteType,
				})
			case "edge-quality":
				if event.Quality != nil {
					v.recordQuality(event.Quality)
				}
			}
		}
	}
}

func (v *Viewer) recordQuality(sample *mediaedge.QualitySample) {
	v.mu.Lock()
	defer v.mu.Unlock()
	health := QualityUnknown
	switch sample.State {
	case "healthy":
		health = QualityHealthy
	case "degraded", "congested":
		health = QualityDegraded
	}
	v.quality.observe(health, eventFPS(sample), eventAvailable(sample), time.Now().UTC())
	v.decision = classifyForwarding(v.policy, v.snapshotLocked(time.Now().UTC()), time.Now().UTC())
}

func eventFPS(sample *mediaedge.QualitySample) float64 {
	if sample == nil {
		return 0
	}
	return sample.FramesPerSecond
}

func eventAvailable(sample *mediaedge.QualitySample) float64 {
	if sample == nil {
		return 0
	}
	return sample.AvailableOutgoingKbps
}

func (v *Viewer) snapshotLocked(now time.Time) ForwardingSnapshot {
	health, fps, available, at := v.quality.snapshot()
	capacity := v.policy.Capacity
	downstream := 0
	for _, edge := range v.edges {
		if !edge.closed {
			downstream++
		}
	}
	return ForwardingSnapshot{
		Connected: v.upstreamConn != "", MediaReady: v.upstreamReady,
		Health: health, FPS: fps, AvailableOutgoing: available, EvidenceAt: at,
		DownstreamCount: downstream, Capacity: capacity,
		SourceUsable:     v.upstreamConn != "" && v.upstreamReady,
		HardConstraintOK: v.policy.Enabled,
	}
}

// capabilityReport is the complete state that the teacher-side route
// controller needs. Capability class alone is insufficient: policy changes can
// alter enabled/capacity/preference while leaving class and reason unchanged.
type capabilityReport struct {
	Enabled   bool
	Capacity  int
	Class     CapabilityClass
	Reason    string
	Preferred []string
}

func reportOf(policy CapabilityPolicy, decision CapabilityDecision) capabilityReport {
	return capabilityReport{
		Enabled: policy.Enabled, Capacity: policy.Capacity,
		Class: decision.Class, Reason: decision.Reason,
		Preferred: append([]string{}, policy.PreferredParentIDs...),
	}
}

func (r capabilityReport) equal(other capabilityReport) bool {
	return r.Enabled == other.Enabled && r.Capacity == other.Capacity &&
		r.Class == other.Class && r.Reason == other.Reason &&
		slices.Equal(r.Preferred, other.Preferred)
}

func (r capabilityReport) acknowledgedBy(ack capabilityReport) bool {
	return r.Enabled == ack.Enabled && r.Capacity == ack.Capacity &&
		r.Class == ack.Class && slices.Equal(r.Preferred, ack.Preferred)
}

func (v *Viewer) applyRelayPolicy() error {
	v.mu.Lock()
	policy := v.policy
	snapshot := v.snapshotLocked(time.Now().UTC())
	v.mu.Unlock()
	decision := classifyForwarding(policy, snapshot, time.Now().UTC())
	_, err := v.sendCapability(policy, decision)
	return err
}

func (v *Viewer) sendCapability(policy CapabilityPolicy, decision CapabilityDecision) (bool, error) {
	report := reportOf(policy, decision)
	v.mu.Lock()
	v.decision = decision
	signal := v.signal
	sender := v.capabilitySend
	if v.capabilitySent && v.lastSent.equal(report) {
		v.mu.Unlock()
		return false, nil
	}
	v.mu.Unlock()
	message := protocol.SetRelayVolunteerMessage{
		Type: "set-relay-volunteer", Enabled: policy.Enabled,
		Capacity:               protocol.Int(policy.Capacity),
		Class:                  protocol.RelayCapabilityClass(decision.Class),
		PreferredParentPeerIDs: append([]string{}, policy.PreferredParentIDs...),
	}
	var err error
	if sender != nil {
		err = sender(message)
	} else if signal == nil {
		err = errors.New("viewer signaling is not ready")
	} else {
		err = signal.send(message)
	}
	v.mu.Lock()
	defer v.mu.Unlock()
	if err != nil {
		v.capabilityTry++
		backoff := time.Duration(1<<min(v.capabilityTry, 3)) * time.Second
		if backoff > 8*time.Second {
			backoff = 8 * time.Second
		}
		v.capabilityNext = time.Now().Add(backoff)
		return true, err
	}
	v.lastSent, v.capabilitySent = report, true
	v.capabilityAck = false
	v.capabilityTry, v.capabilityNext = 0, time.Time{}
	return true, nil
}

func (v *Viewer) runCapabilityLoop() {
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-v.ctx.Done():
			return
		case now := <-ticker.C:
			v.mu.Lock()
			if now.Before(v.capabilityNext) {
				v.mu.Unlock()
				continue
			}
			policy := v.policy
			snapshot := v.snapshotLocked(now)
			v.mu.Unlock()
			decision := classifyForwarding(policy, snapshot, now)
			changed, err := v.sendCapability(policy, decision)
			if err != nil || !changed {
				continue
			}
			v.emit("relay.capability", map[string]any{
				"class": decision.Class, "reason": decision.Reason,
				"capacity": decision.Capacity, "used": decision.Used,
				"acceptingNewChildren": decision.AcceptingNewChildren,
			})
		}
	}
}

// failUpstream reports an exact active or preparing receiver failure to the
// teacher-hosted controller. The controller's normal invalidation and
// alternative-parent operation repairs the subtree; the module does not start
// an independent reconnect loop.
func (v *Viewer) failUpstream(connectionID string) {
	v.mu.Lock()
	if v.upstreamFailed || connectionID != v.upstreamConn {
		v.mu.Unlock()
		return
	}
	v.upstreamFailed = true
	v.wasInterrupted = true
	v.upstreamReady = false
	v.transportConnected = false
	v.decoderReady = false
	v.firstFramePresented = false
	v.playbackInterrupted = true
	revision := v.upstreamConnRevision
	phase := "active"
	if revision == 0 {
		phase = "prepare"
	}
	signal := v.signal
	v.mu.Unlock()
	v.emit("media.interrupted", map[string]any{
		"connectionId": connectionID, "reason": "transport-failed", "revision": revision,
	})
	if signal != nil {
		_ = signal.send(protocol.RouteFailedMessage{
			Type: "route-failed", Revision: protocol.Int(revision), Phase: phase,
			ConnectionID: &connectionID,
		})
	}
	v.closeReceiverAndDependents(connectionID)
	v.emit("viewer.state", map[string]any{
		"state": "interrupted", "connectionId": connectionID,
	})
}

func (v *Viewer) failChild(edge *viewerEdge) {
	if edge == nil {
		return
	}
	v.mu.Lock()
	if edge.closed {
		v.mu.Unlock()
		return
	}
	phase := edge.phase
	if phase != "active" {
		phase = "prepare"
	}
	edge.closed = true
	delete(v.edges, edge.connectionID)
	punch := v.relayPunch[edge.connectionID]
	delete(v.relayPunch, edge.connectionID)
	v.mu.Unlock()
	if punch != nil {
		punch.abort()
	}
	v.native.CloseEdge(edge.connectionID)
	connectionID := edge.connectionID
	_ = v.signal.send(protocol.RouteFailedMessage{
		Type: "route-failed", Revision: protocol.Int(edge.revision), Phase: phase,
		ConnectionID: &connectionID,
	})
}

func (v *Viewer) candidateDispatchKind(connectionID string) string {
	v.mu.Lock()
	defer v.mu.Unlock()
	if isPresentationConnectionID(connectionID) {
		return "presentation"
	}
	if _, ok := v.edges[connectionID]; ok {
		return "downstream"
	}
	if connectionID == v.upstreamConn {
		return "upstream-active"
	}
	if connectionID == v.upstreamID {
		return "upstream-pending"
	}
	return "unknown"
}

func (v *Viewer) childEdge(connectionID string) *viewerEdge {
	v.mu.Lock()
	defer v.mu.Unlock()
	return v.edges[connectionID]
}

func (v *Viewer) playbackStateLocked() string {
	if v.playbackInterrupted || v.upstreamFailed {
		return "interrupted"
	}
	if v.firstFramePresented {
		return "playing"
	}
	if v.decoderReady {
		return "decoder-ready"
	}
	if v.upstreamReady {
		return "media-received"
	}
	if v.transportConnected {
		return "transport-connected"
	}
	if v.signalingConnected {
		return "signaling-connected"
	}
	return "waiting"
}

func (v *Viewer) playbackState() string {
	v.mu.Lock()
	defer v.mu.Unlock()
	return v.playbackStateLocked()
}

func (v *Viewer) statusSnapshot() map[string]any {
	v.mu.Lock()
	defer v.mu.Unlock()
	children := make([]map[string]any, 0, len(v.edges))
	for _, edge := range v.edges {
		if edge.closed {
			continue
		}
		children = append(children, map[string]any{
			"connectionId": edge.connectionID, "peerId": edge.childPeerID,
			"state": edge.phase, "connected": edge.connected,
		})
	}
	health, fps, available, at := v.quality.snapshot()
	return map[string]any{
		"role":                   "viewer",
		"classroomId":            v.classroomID,
		"endpoint":               v.endpoint,
		"peerId":                 v.peerID,
		"class":                  v.decision.Class,
		"classReason":            v.decision.Reason,
		"parentPeerId":           v.parentPeerID,
		"connectionId":           v.upstreamConn,
		"upstreamReady":          v.upstreamReady,
		"encodedMediaReceived":   v.upstreamReady,
		"signalingConnected":     v.signalingConnected,
		"transportConnected":     v.transportConnected,
		"decoderReady":           v.decoderReady,
		"firstFramePresented":    v.firstFramePresented,
		"playbackInterrupted":    v.playbackInterrupted,
		"playbackState":          v.playbackStateLocked(),
		"downstreamCount":        len(children),
		"capacity":               v.policy.Capacity,
		"acceptingNewChildren":   v.decision.AcceptingNewChildren,
		"capabilitySent":         v.capabilitySent,
		"capabilityAcknowledged": v.capabilityAck,
		"capabilityAttempts":     v.capabilityTry,
		"quality": map[string]any{
			"health": health, "fps": fps, "availableOutgoingKbps": available,
			"evidenceAt": at, "fresh": !at.IsZero() && time.Since(at) <= 6000*time.Millisecond,
		},
		"children":        children,
		"presentationUrl": presentationURL(v.presentation),
		"firstFrameAt":    v.firstFrameAt,
		"lastError":       v.lastError,
	}
}

func (v *Viewer) Close() error {
	v.mu.Lock()
	if v.closed {
		v.mu.Unlock()
		return nil
	}
	v.closed = true
	signal := v.signal
	presentation := v.presentation
	peerID := v.peerID
	punches := make([]*relayPunch, 0, len(v.relayPunch))
	for _, punch := range v.relayPunch {
		punches = append(punches, punch)
	}
	v.relayPunch = make(map[string]*relayPunch)
	v.mu.Unlock()
	for _, punch := range punches {
		punch.finish(false)
	}
	if v.native != nil {
		_ = v.native.Close()
	}
	if signal != nil {
		signal.close()
	}
	if presentation != nil {
		presentation.Close()
	}
	v.emit("viewer.state", map[string]any{"state": "left", "peerId": peerID})
	v.cancel()
	return nil
}

func (v *Viewer) emit(event string, data any) {
	if v.manager != nil {
		_ = v.manager.emit(event, data)
	}
}

func nativeProfileFromQuality(settings protocol.QualitySettings) nativecapture.VideoProfile {
	width, height := uint32(settings.Resolution.Width), uint32(settings.Resolution.Height)
	fps, bitrate := uint32(settings.MaxFramerate), uint32(settings.MaxBitrate)
	if width == 0 || height == 0 || fps == 0 || bitrate == 0 {
		return nativecapture.VideoProfile{
			Width: DefaultVideoWidth, Height: DefaultVideoHeight,
			Framerate: DefaultVideoFPS, Bitrate: DefaultVideoBitrate,
			Preference: "maintain-resolution",
		}
	}
	preference := settings.DegradationPreference
	if preference == "" {
		preference = "maintain-resolution"
	}
	return nativecapture.VideoProfile{Width: width, Height: height, Framerate: fps, Bitrate: bitrate, Preference: preference}
}

// Viewer punch preparation uses the upstream receiver socket. The parent
// initiates a bounded retry; this side only responds on the same connection.
func (v *Viewer) handlePunchSignal(parentPeerID string, payload protocol.SignalPayload) {
	if payload.Punch == nil {
		return
	}
	v.mu.Lock()
	survey := punchServerURLs(v.iceServers, v.survey)
	nat := v.natEnabled
	connectionID := payload.ConnectionID
	v.mu.Unlock()
	switch payload.Punch.Phase {
	case "prepare":
		if !nat || len(survey) != 3 {
			_ = v.signal.sendPunch(parentPeerID, connectionID, &protocol.PunchSignal{Phase: "ready"})
			return
		}
		secret := payload.Punch.Secret
		if secret == "" {
			return
		}
		ice := []protocol.IceServer{{URLs: protocol.IceServerURLList(append([]string{}, survey...)...)}}
		prep, err := v.native.BeginPunch(connectionID, "", protocolICEServers(ice), secret)
		if err != nil {
			_ = v.signal.sendPunch(parentPeerID, connectionID, &protocol.PunchSignal{Phase: "ready"})
			return
		}
		punch := &viewerPunch{viewer: v, parentPeerID: parentPeerID, connectionID: connectionID, prep: prep}
		v.mu.Lock()
		v.upstreamPunch = punch
		v.mu.Unlock()
		go punch.prepare()
	case "start":
		v.mu.Lock()
		punch := v.upstreamPunch
		v.mu.Unlock()
		if punch != nil && payload.Punch.Prediction != nil {
			go punch.run(mediaedge.PunchPrediction{
				Address: payload.Punch.Prediction.Address,
				Port:    payload.Punch.Prediction.Port,
				Step:    payload.Punch.Prediction.Step,
			})
		}
	}
}

func (v *Viewer) prepareRelayPunch(edge *viewerEdge, sourceConnectionID string, survey []string) bool {
	secret, err := randomSecret()
	if err != nil {
		return false
	}
	survey = punchServerURLs(v.iceServers, survey)
	if len(survey) != 3 {
		return false
	}
	ice := []protocol.IceServer{{URLs: protocol.IceServerURLList(append([]string{}, survey...)...)}}
	prep, err := v.native.BeginPunch(edge.connectionID, sourceConnectionID, protocolICEServers(ice), secret)
	if err != nil {
		return false
	}
	punch := newRelayPunch(v, edge, prep)
	v.mu.Lock()
	v.relayPunch[edge.connectionID] = punch
	v.mu.Unlock()
	if err = v.signal.sendPunch(edge.childPeerID, edge.connectionID, &protocol.PunchSignal{
		Phase: "prepare", Secret: secret,
	}); err != nil {
		punch.abort()
		return false
	}
	return punch.wait()
}

// relayPunch is the sender-side NAT preparation for a Viewer acting as a
// parent. It reuses the upstream PunchPreparation and the route operation's
// bounded retry authority; it never starts an independent retry loop.
type relayPunch struct {
	viewer     *Viewer
	edge       *viewerEdge
	prep       *mediaedge.PunchPreparation
	done       chan struct{}
	mu         sync.Mutex
	local      *mediaedge.PunchPrediction
	remote     *mediaedge.PunchPrediction
	prepared   bool
	started    bool
	localDone  bool
	remoteDone bool
	localOK    bool
	remoteOK   bool
	finished   bool
	success    bool
	timeout    *time.Timer
}

func newRelayPunch(viewer *Viewer, edge *viewerEdge, prep *mediaedge.PunchPreparation) *relayPunch {
	punch := &relayPunch{viewer: viewer, edge: edge, prep: prep, done: make(chan struct{})}
	punch.timeout = time.AfterFunc(3500*time.Millisecond, func() { punch.finish(false) })
	go func() {
		prediction, err := prep.Prepare()
		if err != nil || prediction == nil {
			punch.finish(false)
			return
		}
		punch.mu.Lock()
		punch.local, punch.prepared = prediction, true
		punch.mu.Unlock()
		punch.startIfReady()
	}()
	return punch
}

func (p *relayPunch) wait() bool {
	select {
	case <-p.done:
		p.mu.Lock()
		success := p.success
		p.mu.Unlock()
		return success
	case <-p.viewer.ctx.Done():
		p.finish(false)
		return false
	}
}

func (p *relayPunch) accept(signal *protocol.PunchSignal) {
	switch signal.Phase {
	case "ready":
		if signal.Prediction == nil {
			p.finish(false)
			return
		}
		p.mu.Lock()
		if p.started {
			p.mu.Unlock()
			return
		}
		p.remote = &mediaedge.PunchPrediction{
			Address: signal.Prediction.Address, Port: signal.Prediction.Port,
			Step: signal.Prediction.Step,
		}
		p.mu.Unlock()
		p.startIfReady()
	case "complete":
		if signal.Connected == nil {
			p.finish(false)
			return
		}
		p.mu.Lock()
		p.remoteOK, p.remoteDone = *signal.Connected, true
		p.mu.Unlock()
		p.maybeFinish()
	}
}

func (p *relayPunch) startIfReady() {
	p.mu.Lock()
	if p.finished || !punchStartReady(p.prepared, p.local != nil, p.remote != nil, p.started) {
		p.mu.Unlock()
		return
	}
	p.started = true
	local, remote := *p.local, *p.remote
	p.mu.Unlock()
	if err := p.viewer.signal.sendPunch(p.edge.childPeerID, p.edge.connectionID, &protocol.PunchSignal{
		Phase: "start", Prediction: &protocol.PunchPrediction{
			Address: local.Address, Port: local.Port, Step: local.Step,
		},
	}); err != nil {
		p.finish(false)
		return
	}
	go func() {
		ok := p.prep.Run(remote)
		p.mu.Lock()
		p.localOK, p.localDone = ok, true
		p.mu.Unlock()
		if !ok {
			p.finish(false)
			return
		}
		p.maybeFinish()
	}()
}

func (p *relayPunch) maybeFinish() {
	p.mu.Lock()
	ok := p.localDone && p.remoteDone && p.localOK && p.remoteOK
	failed := (p.localDone && !p.localOK) || (p.remoteDone && !p.remoteOK)
	p.mu.Unlock()
	if failed {
		p.finish(false)
	} else if ok {
		p.finish(true)
	}
}

func (p *relayPunch) finish(success bool) {
	p.mu.Lock()
	if p.finished {
		p.mu.Unlock()
		return
	}
	p.finished, p.success = true, success
	p.mu.Unlock()
	if p.timeout != nil {
		p.timeout.Stop()
	}
	p.viewer.mu.Lock()
	delete(p.viewer.relayPunch, p.edge.connectionID)
	p.viewer.mu.Unlock()
	if !success {
		p.viewer.native.ClosePunch(p.edge.connectionID)
	}
	close(p.done)
}

func (p *relayPunch) abort() { p.finish(false) }

type viewerPunch struct {
	viewer       *Viewer
	parentPeerID string
	connectionID string
	prep         *mediaedge.PunchPreparation
}

func (p *viewerPunch) prepare() {
	prediction, err := p.prep.Prepare()
	if err != nil || prediction == nil {
		_ = p.viewer.signal.sendPunch(p.parentPeerID, p.connectionID, &protocol.PunchSignal{Phase: "ready"})
		p.viewer.native.ClosePunch(p.connectionID)
		return
	}
	_ = p.viewer.signal.sendPunch(p.parentPeerID, p.connectionID, &protocol.PunchSignal{
		Phase: "ready", Prediction: &protocol.PunchPrediction{
			Address: prediction.Address, Port: prediction.Port, Step: prediction.Step,
		},
	})
}

func (p *viewerPunch) run(remote mediaedge.PunchPrediction) {
	connected := p.prep.Run(remote)
	_ = p.viewer.signal.sendPunch(p.parentPeerID, p.connectionID, &protocol.PunchSignal{
		Phase: "complete", Connected: &connected,
	})
	if !connected {
		p.viewer.native.ClosePunch(p.connectionID)
	}
}

func boundedCandidates(queue []*webrtc.ICECandidateInit, candidate *webrtc.ICECandidateInit) []*webrtc.ICECandidateInit {
	if len(queue) >= 256 {
		return queue
	}
	return append(queue, candidate)
}

// CloseReceiver also closes its forwarding edges. Retire only that source's
// dependents and tell the existing controller to recover them; new-source and
// unrelated committed edges remain owned by their existing connections.
func (v *Viewer) closeReceiverAndDependents(connectionID string) {
	v.mu.Lock()
	dependents := make([]*viewerEdge, 0)
	for _, edge := range v.edges {
		if edge.sourceConnectionID == connectionID && !edge.closed {
			dependents = append(dependents, edge)
		}
	}
	delete(v.upstreamOwners, connectionID)
	delete(v.candidates, connectionID)
	delete(v.upstreamCandidateQueue, connectionID)
	delete(v.offers, connectionID)
	delete(v.offerOwners, connectionID)
	delete(v.offerPunched, connectionID)
	v.mu.Unlock()
	for _, edge := range dependents {
		v.failChild(edge)
	}
	v.native.CloseReceiver(connectionID)
}

// Native punch preparation can wait for a peer reply. Keep it off the ordered
// signaling worker so the reply can be dispatched, with one bounded worker.
func (v *Viewer) runPrepareLoop() {
	for {
		select {
		case <-v.ctx.Done():
			return
		case message := <-v.prepareQueue:
			v.handlePrepare(message)
		}
	}
}
