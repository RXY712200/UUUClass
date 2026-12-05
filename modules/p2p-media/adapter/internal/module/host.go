package module

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/TNTcraftHIM/Piik/internal/app/mediaedge"
	"github.com/TNTcraftHIM/Piik/internal/app/nativecapture"
	"github.com/TNTcraftHIM/Piik/internal/app/nativehost"
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
	"github.com/pion/webrtc/v4"
)

type hostEdge struct {
	answerApplied bool
	connectionID  string
	childPeerID   string
	revision      int64
	phase         string
	childSession  string
	punched       bool
	offerSent     bool
	connected     bool
	closed        bool
}

type Host struct {
	prepareQueue   chan protocol.RouteUpdatePrepareMessage
	activeRevision int64
	admissionMu    sync.Mutex
	manager        *Manager
	ctx            context.Context
	cancel         context.CancelFunc
	server         *teacherServer
	signal         *signalClient
	native         *nativehost.Session

	events chan nativehost.Event

	mu            sync.Mutex
	peerID        string
	shareID       string
	classroomID   string
	video         VideoParams
	profile       ProfileStatus
	codec         string
	iceServers    []protocol.IceServer
	survey        []string
	natEnabled    bool
	capacity      int
	authorizer    *participantAuthorizer
	requireAuth   bool
	removed       map[string]struct{}
	capture       string
	edges         map[string]*hostEdge
	childCount    int
	startedAt     time.Time
	lastError     string
	authenticated chan struct{}
	punch         map[string]*hostPunch
	presentation  *presentationServer
	closed        bool
}

func (m *Manager) startHost(ctx context.Context, params HostStartParams) (*Host, error) {
	if params.ClassroomID == "" || len(params.ClassroomID) > 256 {
		return nil, moduleError("INVALID_REQUEST", "classroomId is required and bounded")
	}
	params.Video.applyDefaults()
	if params.Synthetic {
		params.Source = nativecapture.CaptureTarget{Kind: "display", SourceID: "1", Title: "synthetic-verification"}
		params.Video = VideoParams{
			Width: 640, Height: 360, Framerate: 10, Bitrate: 500_000,
			Codec: "vp8", DegradationPreference: "maintain-resolution",
		}
	}
	if err := params.Video.validate(); err != nil {
		return nil, moduleErrorDetails("INVALID_VIDEO_PROFILE", err.Error(), nil)
	}
	params.Relay.applyDefaults()
	if err := params.Relay.validateHost(); err != nil {
		return nil, moduleError("INVALID_RELAY_POLICY", err.Error())
	}
	params.NAT.applyDefaults()
	if err := params.NAT.validate(); err != nil {
		return nil, moduleError("INVALID_NAT_CONFIGURATION", err.Error())
	}
	if !params.Source.Valid() {
		return nil, moduleError("INVALID_CAPTURE_SOURCE", "source is missing or malformed")
	}
	if !params.Synthetic {
		capabilities, err := nativecapture.Discover(ctx, m.captureProcess)
		if err != nil {
			return nil, moduleErrorDetails("CAPTURE_UNAVAILABLE", "native capture capability probe failed", map[string]any{"reason": err.Error()})
		}
		if !capabilities.VideoCapture {
			return nil, moduleError("CAPTURE_UNAVAILABLE", "native capture does not report video support")
		}
		summary := capabilities.Summary()
		switch params.Video.Codec {
		case "h264":
			if !summary.HardwareH264 {
				return nil, moduleError("CODEC_UNAVAILABLE", "requested H.264 capture encoder is unavailable")
			}
		case "vp8":
			if !summary.SoftwareVP8 {
				return nil, moduleError("CODEC_UNAVAILABLE", "requested VP8 capture encoder is unavailable")
			}
		default:
			if !summary.HardwareH264 && !summary.SoftwareVP8 {
				return nil, moduleError("CODEC_UNAVAILABLE", "no supported capture video encoder is available")
			}
		}
	}

	ctx, cancel := context.WithCancel(ctx)
	server, err := startTeacherServer(ctx, serverStartConfig{
		Synthetic: params.Synthetic, TestOnlyLoopback: params.TestOnlyLoopback,
		Bind: params.Bind, ClassroomID: params.ClassroomID, NAT: params.NAT,
		Video: params.Video, MaxViewers: 120, Relay: params.Relay,
		RequireParticipantAuthorization: params.RequireParticipantAuthorization,
	})
	if err != nil {
		cancel()
		return nil, moduleErrorDetails("SIGNALING_UNAVAILABLE", "teacher signaling could not start", map[string]any{"reason": err.Error()})
	}
	host := &Host{
		manager: m, ctx: ctx, cancel: cancel,
		prepareQueue: make(chan protocol.RouteUpdatePrepareMessage, 8), server: server,
		events: make(chan nativehost.Event, 512),
		peerID: "", classroomID: params.ClassroomID,
		video: params.Video, profile: params.Video.status(""), startedAt: time.Now().UTC(),
		capacity:   params.Relay.Capacity,
		authorizer: server.authorizer, requireAuth: params.RequireParticipantAuthorization,
		removed:    make(map[string]struct{}),
		iceServers: server.iceServers(), survey: server.natPredictionURLs(),
		natEnabled: len(server.natPredictionURLs()) == 2,
		capture:    m.captureProcess, edges: make(map[string]*hostEdge),
		authenticated: make(chan struct{}), punch: make(map[string]*hostPunch),
	}
	mediaBind := ""
	if params.Synthetic {
		// The synthetic fixture is a loopback verification source. Restrict its
		// ICE candidates to loopback so a CI runner's unrelated virtual adapters
		// cannot win the first candidate attempt.
		mediaBind = "127.0.0.1:0"
	}
	native, err := nativehost.Start(ctx, nativehost.Options{
		ShareID:        mustShareID(),
		CaptureProcess: m.captureProcess,
		BindAddress:    mediaBind,
		Video: nativecapture.VideoOptions{
			Target: params.Source, Codec: params.Video.Codec,
			Profile: params.Video.nativeProfile(),
		},
		Profile: nativehost.QualityProfile{
			Video: params.Video.nativeProfile(), AudioBitrate: 64_000,
		},
		EdgeCapacity: params.Relay.Capacity,
		PortMapping:  params.NAT.PortMapping,
		AudioEnabled: false,
		Capture: func() nativehost.CaptureProvider {
			if params.Synthetic {
				return syntheticCaptureProvider{}
			}
			return nil
		}(),
		Events: func(callbackCtx context.Context, event nativehost.Event) {
			select {
			case host.events <- event:
			case <-callbackCtx.Done():
			case <-ctx.Done():
			}
		},
	})
	if err != nil {
		_ = server.close(ctx)
		cancel()
		return nil, moduleErrorDetails("CAPTURE_UNAVAILABLE", "native capture pipeline could not start", map[string]any{"reason": err.Error()})
	}
	host.native = native
	host.shareID = native.ShareID()
	host.codec = native.Codec()
	host.profile = params.Video.status(host.codec)

	signal, err := dialSignaling(ctx, server.localOrigin, server.localOrigin, server.client, host.handleSignal)
	if err != nil {
		_ = native.Close()
		_ = server.close(ctx)
		cancel()
		return nil, moduleErrorDetails("SIGNALING_UNAVAILABLE", "teacher signaling connection failed", map[string]any{"reason": err.Error()})
	}
	host.signal = signal
	if err = host.authenticate(server); err != nil {
		signal.close()
		_ = native.Close()
		_ = server.close(ctx)
		cancel()
		return nil, err
	}
	if err = host.applyRelayPolicy(CapabilityPolicy{
		Enabled: params.Relay.Enabled, Capacity: params.Relay.Capacity,
		PreferredParentIDs: nil, MinHealthyFPS: 6, MaxEvidenceAgeMS: 6000,
		AllowUnknownAsFallback: true,
	}); err != nil {
		host.Close()
		return nil, moduleErrorDetails("SIGNALING_FAILED", "host relay policy was not accepted", map[string]any{"reason": err.Error()})
	}
	go host.runPrepareLoop()
	go host.runNativeEvents()
	if params.Presentation == nil || *params.Presentation {
		presentation, presentationErr := startPresentation(ctx, m, host)
		if presentationErr != nil {
			m.logger.Slog().Warn("host presentation unavailable", "error", presentationErr)
		} else {
			host.presentation = presentation
		}
	}
	m.logger.Slog().Info("host ready", "room", server.roomID, "codec", host.codec,
		"width", host.profile.Width, "height", host.profile.Height,
		"framerate", host.profile.Framerate, "bitrate", host.profile.Bitrate)
	m.emit("host.ready", host.statusSnapshot())
	return host, nil
}

func (h *Host) authenticate(server *teacherServer) error {
	shareID := mustShareID()
	h.shareID = shareID
	quality := protocol.QualitySettings{
		Resolution:   protocol.QualityResolution{Width: protocol.Int(h.video.Width), Height: protocol.Int(h.video.Height)},
		MaxFramerate: protocol.Num(h.video.Framerate), MaxBitrate: protocol.Int(h.video.Bitrate),
		DegradationPreference: h.video.DegradationPreference,
	}
	route := protocol.RoutePolicy{
		PeerOnly: true, TopologyOptimization: true, NatPrediction: h.natEnabled,
	}
	clientID, err := randomOpaqueID("host")
	if err != nil {
		return err
	}
	if err = h.signal.send(protocol.AuthenticateHostMessage{
		Type: "authenticate", Protocol: protocol.SignalingProtocol,
		RoomID: server.roomID, Role: protocol.RoleHost, Token: server.hostToken,
		ClientID: clientID, ShareGeneration: shareID,
		QualitySettings: &quality, RoutePolicy: route,
	}); err != nil {
		return moduleErrorDetails("SIGNALING_FAILED", "host authentication could not be sent", map[string]any{"reason": err.Error()})
	}
	select {
	case <-h.authenticated:
		return nil
	case <-h.signal.done():
		return moduleError("SIGNALING_FAILED", "teacher signaling closed before authentication")
	case <-time.After(8 * time.Second):
		return moduleError("SIGNALING_TIMEOUT", "teacher authentication timed out")
	case <-h.ctx.Done():
		return h.ctx.Err()
	}
}

func (h *Host) handleSignal(message protocol.ServerMessage) {
	switch message := message.(type) {
	case protocol.AuthenticatedHostMessage:
		h.mu.Lock()
		h.peerID = message.PeerID
		h.iceServers = message.IceConfig.IceServers
		if len(message.IceConfig.NatPredictionStunURLs) == 2 {
			h.natEnabled = true
			h.survey = append([]string{}, message.IceConfig.NatPredictionStunURLs...)
		}
		h.mu.Unlock()
		select {
		case <-h.authenticated:
		default:
			close(h.authenticated)
		}
	case protocol.SharingStartedMessage:
		h.mu.Lock()
		h.shareID = message.ShareGeneration
		h.mu.Unlock()
	case protocol.RouteUpdatePrepareMessage:
		select {
		case h.prepareQueue <- message:
		case <-h.ctx.Done():
		default:
			h.cancel()
		}
	case protocol.RouteUpdateActiveMessage:
		h.mu.Lock()
		staleUpdate := int64(message.Revision) < h.activeRevision
		if !staleUpdate {
			h.activeRevision = int64(message.Revision)
		}
		h.mu.Unlock()
		if staleUpdate {
			return
		}
		allowed := make(map[string]struct{}, len(message.Assignment.ChildPeerIDs))
		for _, peerID := range message.Assignment.ChildPeerIDs {
			allowed[peerID] = struct{}{}
		}
		h.mu.Lock()
		stale := make([]string, 0)
		for connectionID, edge := range h.edges {
			if _, keep := allowed[edge.childPeerID]; keep {
				if edge.revision <= int64(message.Revision) {
					edge.phase = "active"
				}
				continue
			}
			// Preparing candidates may not be in the committed assignment yet.
			// Retire only authoritative committed/connected edges that the
			// server has already removed.
			if edge.phase == "active" || edge.connected {
				delete(h.edges, connectionID)
				stale = append(stale, connectionID)
			}
		}
		h.mu.Unlock()
		for _, connectionID := range stale {
			h.native.CloseEdge(connectionID)
		}
	case protocol.ServerSignalMessage:
		h.handlePeerSignal(message)
	case protocol.RouteStatusMessage:
		if message.State == "failed" {
			h.emit("module.error", map[string]any{
				"code": "ROUTE_EXHAUSTED", "message": "no usable upstream route exists",
				"revision": int64(message.Revision),
			})
		}
	case protocol.ErrorMessage:
		h.mu.Lock()
		h.lastError = message.Code + ": " + message.Message
		h.mu.Unlock()
		h.emit("module.error", map[string]any{"code": message.Code, "message": message.Message})
	case protocol.RoomClosedMessage:
		h.emit("host.stopped", map[string]any{"reason": "room-closed"})
	case protocol.SharingStoppedMessage:
		h.emit("host.stopped", map[string]any{"reason": "sharing-stopped"})
	}
}

func (h *Host) handlePrepare(message protocol.RouteUpdatePrepareMessage) {
	if message.Candidate.Transport != "direct" {
		return
	}
	revision := int64(message.Revision)
	connectionID := message.Candidate.ConnectionID
	childPeerID := message.Candidate.ChildPeerID
	if connectionID == "" || childPeerID == "" {
		return
	}
	h.mu.Lock()
	if _, exists := h.edges[connectionID]; exists {
		h.mu.Unlock()
		return
	}
	edge := &hostEdge{
		connectionID: connectionID, childPeerID: childPeerID,
		revision: revision, phase: "prepare",
	}
	// Piik has one room operation. A newer prepare supersedes an older
	// unconnected candidate, but never an established or committed child.
	stale := make([]string, 0)
	for id, previous := range h.edges {
		if id != connectionID && previous.phase == "prepare" && !previous.connected && previous.revision < revision {
			stale = append(stale, id)
		}
	}
	h.edges[connectionID] = edge
	ice := append([]protocol.IceServer{}, h.iceServers...)
	survey := append([]string{}, h.survey...)
	nat := h.natEnabled
	h.mu.Unlock()

	for _, id := range stale {
		h.closeEdge(id, "superseded-prepare")
	}
	h.logger().Info("host preparing edge", "connection", connectionID, "child", childPeerID, "retry", message.Candidate.ConnectionAttempt != nil)
	punched := false
	if nat && message.Candidate.ConnectionAttempt != nil &&
		int64(message.Candidate.ConnectionAttempt.Current) > 1 && len(survey) == 2 {
		punched = h.preparePunch(edge, punchServerURLs(ice, survey))
	}
	offer, err := h.native.PrepareEdge(connectionID, protocolICEServers(ice), punched)
	if err != nil {
		h.logger().Warn("host edge preparation failed", "connection", connectionID, "error", err)
		h.emit("module.error", map[string]any{"code": "EDGE_PREPARE_FAILED", "message": err.Error()})
		h.failEdge(edge, "prepare")
		return
	}
	h.mu.Lock()
	edge.punched = punched
	edge.offerSent = true
	h.mu.Unlock()
	description := &protocol.SessionDescription{Type: offer.Type.String(), SDP: offer.SDP}
	if err = h.signal.sendDescription(childPeerID, connectionID, description, punched); err != nil {
		h.logger().Warn("host offer send failed", "connection", connectionID, "error", err)
		h.failEdge(edge, "prepare")
	} else {
		h.logger().Info("host offer sent", "connection", connectionID, "child", childPeerID)
	}
}

func (h *Host) preparePunch(edge *hostEdge, survey []string) bool {
	secret, err := randomSecret()
	if err != nil {
		return false
	}
	if len(survey) != 3 {
		return false
	}
	ice := []protocol.IceServer{{URLs: protocol.IceServerURLList(append([]string{}, survey...)...)}}
	prep, err := h.native.BeginPunch(edge.connectionID, protocolICEServers(ice), secret)
	if err != nil {
		return false
	}
	punch := newHostPunch(h, edge, prep)
	h.mu.Lock()
	h.punch[edge.connectionID] = punch
	h.mu.Unlock()
	if err = h.signal.sendPunch(edge.childPeerID, edge.connectionID, &protocol.PunchSignal{
		Phase: "prepare", Secret: secret,
	}); err != nil {
		punch.abort()
		return false
	}
	return punch.wait()
}

func (h *Host) handlePeerSignal(message protocol.ServerSignalMessage) {
	payload := message.Payload
	h.mu.Lock()
	edge := h.edges[payload.ConnectionID]
	allowed := edge != nil && !edge.closed && edge.childPeerID == message.FromPeerID
	h.mu.Unlock()
	if !allowed {
		return
	}
	switch payload.Kind {
	case "punch":
		h.mu.Lock()
		punch := h.punch[payload.ConnectionID]
		h.mu.Unlock()
		if punch != nil && payload.Punch != nil {
			punch.accept(payload.Punch)
		}
	case "description":
		if payload.Description == nil || payload.Description.Type != "answer" {
			return
		}
		edge := h.edge(payload.ConnectionID)
		if edge == nil {
			return
		}
		h.mu.Lock()
		if edge.answerApplied || edge.closed {
			h.mu.Unlock()
			return
		}
		edge.answerApplied = true
		h.mu.Unlock()
		if err := h.native.SetAnswer(payload.ConnectionID, webrtc.SessionDescription{
			Type: webrtc.SDPTypeAnswer, SDP: payload.Description.SDP,
		}, ""); err != nil {
			h.logger().Warn("host answer rejected", "connection", payload.ConnectionID, "error", err)
			h.failEdge(edge, "prepare")
		} else {
			h.logger().Info("host answer applied", "connection", payload.ConnectionID)
		}
	case "candidate":
		if payload.Candidate == nil {
			return
		}
		candidate, err := iceCandidate(payload.Candidate)
		if err != nil {
			return
		}
		_ = h.native.AddCandidate(payload.ConnectionID, candidate)
	}
}

func (h *Host) runNativeEvents() {
	for {
		select {
		case <-h.ctx.Done():
			return
		case event := <-h.events:
			if event.Current != nil && !event.Current() && event.Type != "capture-state" {
				continue
			}
			switch event.Type {
			case "capture-state":
				if event.State == "failed" {
					h.emit("module.error", map[string]any{"code": "CAPTURE_FAILED", "message": "screen capture failed"})
				}
			case "edge-candidate":
				if event.Candidate == nil || event.ConnectionID == "" {
					continue
				}
				if isPresentationConnectionID(event.ConnectionID) {
					h.mu.Lock()
					presentation := h.presentation
					h.mu.Unlock()
					if presentation != nil {
						presentation.sendCandidate(event.ConnectionID, event.Candidate)
					}
					continue
				}
				edge := h.edge(event.ConnectionID)
				if edge == nil {
					continue
				}
				candidate := protocolIceCandidate(event.Candidate)
				if err := h.signal.sendCandidate(edge.childPeerID, edge.connectionID, candidate); err != nil {
					h.logger().Warn("host candidate send failed", "connection", event.ConnectionID, "error", err)
				}
			case "edge-path":
				h.emit("route.changed", map[string]any{
					"connectionId": event.ConnectionID,
					"path":         event.NatTraversalPath,
					"localType":    event.LocalType,
					"remoteType":   event.RemoteType,
				})
			case "edge-state":
				h.logger().Info("host edge state", "connection", event.ConnectionID, "state", event.State)
				if isPresentationConnectionID(event.ConnectionID) {
					h.mu.Lock()
					presentation := h.presentation
					h.mu.Unlock()
					if presentation != nil {
						presentation.sendState(event.ConnectionID, event.State, nil)
					}
					continue
				}
				edge := h.edge(event.ConnectionID)
				if edge == nil {
					continue
				}
				if event.State == "connected" {
					h.mu.Lock()
					edge.connected = true
					revision := edge.revision
					h.mu.Unlock()
					go h.closeUnconnectedSiblings(edge.childPeerID, edge.connectionID)
					_ = h.signal.send(protocol.RouteTransportConnectedMessage{
						Type: "route-transport-connected", Revision: protocol.Int(revision),
						ConnectionID: edge.connectionID,
					})
					h.emit("viewer.state", map[string]any{
						"viewerId": edge.childPeerID, "connectionId": edge.connectionID,
						"state": "transport-connected",
					})
				} else if event.State == "failed" {
					h.failEdge(edge, "prepare")
				} else if event.State == "closed" && (event.Current == nil || event.Current()) {
					h.mu.Lock()
					delete(h.edges, event.ConnectionID)
					h.mu.Unlock()
					h.native.CloseEdge(event.ConnectionID)
				}
			case "edge-quality":
				if event.Quality != nil {
					h.emit("relay.quality", map[string]any{
						"connectionId": event.ConnectionID,
						"fps":          event.Quality.FramesPerSecond,
						"bitrateKbps":  event.Quality.BitrateKbps,
						"width":        event.Quality.Width,
						"height":       event.Quality.Height,
						"state":        event.Quality.State,
					})
				}
			case "publication-state":
				h.emit("media.state", map[string]any{"state": event.State})
			}
		}
	}
}

func (h *Host) failEdge(edge *hostEdge, phase string) {
	if edge == nil {
		return
	}
	h.mu.Lock()
	if edge.closed {
		h.mu.Unlock()
		return
	}
	edge.closed = true
	delete(h.edges, edge.connectionID)
	h.mu.Unlock()
	h.native.CloseEdge(edge.connectionID)
	connectionID := edge.connectionID
	_ = h.signal.send(protocol.RouteFailedMessage{
		Type: "route-failed", Revision: protocol.Int(edge.revision), Phase: phase,
		ConnectionID: &connectionID,
	})
}

func (h *Host) closeEdge(connectionID, reason string) {
	h.mu.Lock()
	edge := h.edges[connectionID]
	if edge != nil {
		edge.closed = true
		delete(h.edges, connectionID)
	}
	punch := h.punch[connectionID]
	if punch != nil {
		delete(h.punch, connectionID)
	}
	h.mu.Unlock()
	h.native.ClosePunch(connectionID)
	if punch != nil {
		punch.abort()
	}
	if edge != nil {
		h.native.CloseEdge(connectionID)
		h.emit("viewer.state", map[string]any{
			"viewerId": edge.childPeerID, "connectionId": connectionID,
			"state": "closed", "reason": reason,
		})
	}
}

func (h *Host) closeUnconnectedSiblings(childPeerID, keepConnectionID string) {
	time.Sleep(250 * time.Millisecond)
	h.mu.Lock()
	stale := make([]string, 0)
	for connectionID, edge := range h.edges {
		if edge.childPeerID == childPeerID && connectionID != keepConnectionID && !edge.connected {
			edge.closed = true
			delete(h.edges, connectionID)
			stale = append(stale, connectionID)
		}
	}
	h.mu.Unlock()
	for _, connectionID := range stale {
		h.native.CloseEdge(connectionID)
		h.logger().Info("host retired unconnected candidate", "connection", connectionID)
	}
}

func (h *Host) edge(connectionID string) *hostEdge {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.edges[connectionID]
}

func (h *Host) applyRelayPolicy(policy CapabilityPolicy) error {
	if err := policy.validate(); err != nil {
		return err
	}
	class := CapabilityPreferred
	if policy.Capacity < 1 || !policy.Enabled {
		class = CapabilityUnavailable
	}
	physical := protocol.Int(policy.Capacity)
	return h.signal.send(protocol.SetRelayVolunteerMessage{
		Type: "set-relay-volunteer", Enabled: policy.Enabled,
		Capacity: protocol.Int(policy.Capacity), Settings: true,
		PhysicalCapacity:       &physical,
		Class:                  protocol.RelayCapabilityClass(class),
		PreferredParentPeerIDs: nil,
	})
}

func (h *Host) statusSnapshot() map[string]any {
	h.mu.Lock()
	defer h.mu.Unlock()
	children := make([]map[string]any, 0, len(h.edges))
	for _, edge := range h.edges {
		if edge.closed {
			continue
		}
		children = append(children, map[string]any{
			"viewerId": edge.childPeerID, "connectionId": edge.connectionID,
			"state": edge.phase, "connected": edge.connected,
		})
	}
	return map[string]any{
		"role":                  "host",
		"classroomId":           h.classroomID,
		"roomId":                h.server.roomID,
		"endpoint":              h.server.endpoint,
		"teacherCertificatePem": h.server.certificatePEM,
		"inviteUrl":             h.server.inviteURL,
		"presentationUrl":       presentationURL(h.presentation),
		"shareGeneration":       h.shareID,
		"profile":               h.profile,
		"codec":                 h.codec,
		"natPrediction":         h.natEnabled,
		"children":              children,
		"authorizationRequired": h.requireAuth,
		"startedAt":             h.startedAt,
		"lastError":             h.lastError,
	}
}

func (h *Host) authorizeParticipant(participantID string) (string, error) {
	h.admissionMu.Lock()
	defer h.admissionMu.Unlock()
	if h.authorizer == nil || !h.requireAuth {
		return "", errors.New("per-participant authorization is not enabled for this host")
	}
	if !protocol.ValidOpaqueID(participantID) {
		return "", errors.New("participantId is not an opaque id")
	}
	h.mu.Lock()
	delete(h.removed, participantID)
	h.mu.Unlock()
	return h.authorizer.issue(participantID)
}

// removeParticipant revokes the teacher-issued token before disconnecting the
// current session. Revocation is durable for the classroom lifetime, so a
// removed participant cannot silently re-enter with the old credential.
func (h *Host) removeParticipant(participantID, reason string) bool {
	h.admissionMu.Lock()
	defer h.admissionMu.Unlock()
	h.mu.Lock()
	if _, already := h.removed[participantID]; already {
		h.mu.Unlock()
		return false
	}
	h.removed[participantID] = struct{}{}
	h.mu.Unlock()
	if h.authorizer != nil {
		h.authorizer.revoke(participantID)
	}
	if reason == "" {
		reason = "removed by teacher"
	}
	removed := h.server.server.RemoveViewer(participantID, reason)
	h.emit("host.viewerRemoved", map[string]any{
		"participantId": participantID, "reason": reason, "removed": removed,
	})
	return removed
}

func (h *Host) Close() error {
	h.mu.Lock()
	if h.closed {
		h.mu.Unlock()
		return nil
	}
	h.closed = true
	h.mu.Unlock()
	h.emit("host.stopped", map[string]any{"reason": "stopped"})
	h.mu.Lock()
	signal := h.signal
	edges := make([]string, 0, len(h.edges))
	for id := range h.edges {
		edges = append(edges, id)
	}
	presentation := h.presentation
	h.mu.Unlock()
	for _, id := range edges {
		h.native.CloseEdge(id)
	}
	if signal != nil {
		_ = signal.send(protocol.StopSharingMessage{Type: "stop-sharing", ShareGeneration: h.shareID})
		signal.close()
	}
	if presentation != nil {
		presentation.Close()
	}
	if h.native != nil {
		_ = h.native.Close()
	}
	err := h.server.close(context.Background())
	h.cancel()
	return err
}

func (h *Host) emit(event string, data any) {
	if h.manager != nil {
		_ = h.manager.emit(event, data)
	}
}

func (h *Host) logError(format string, values ...any) {
	h.manager.logger.Slog().Error(format, values...)
}

func protocolICEServers(values []protocol.IceServer) []webrtc.ICEServer {
	result := make([]webrtc.ICEServer, 0, len(values))
	for _, server := range values {
		urls := append([]string{}, server.URLs.List...)
		if len(urls) == 0 && server.URLs.Single != "" {
			urls = []string{server.URLs.Single}
		}
		if len(urls) > 0 {
			result = append(result, webrtc.ICEServer{URLs: urls})
		}
	}
	return result
}

func iceCandidate(value *protocol.IceCandidate) (*webrtc.ICECandidateInit, error) {
	if value == nil || value.Candidate == "" {
		return nil, errors.New("candidate is empty")
	}
	result := &webrtc.ICECandidateInit{Candidate: value.Candidate}
	if value.SDPMid.Value != nil {
		result.SDPMid = value.SDPMid.Value
	}
	if value.SDPMLineIndex.Value != nil {
		index := uint16(*value.SDPMLineIndex.Value)
		result.SDPMLineIndex = &index
	}
	if value.UsernameFragment.Value != nil {
		result.UsernameFragment = value.UsernameFragment.Value
	}
	return result, nil
}

func protocolIceCandidate(value *webrtc.ICECandidateInit) *protocol.IceCandidate {
	if value == nil {
		return nil
	}
	result := &protocol.IceCandidate{Candidate: value.Candidate}
	if value.SDPMid != nil {
		result.SDPMid = protocol.Nullable[string]{Set: true, Value: value.SDPMid}
	}
	if value.SDPMLineIndex != nil {
		v := protocol.Int(*value.SDPMLineIndex)
		result.SDPMLineIndex = protocol.Nullable[protocol.Int]{Set: true, Value: &v}
	}
	if value.UsernameFragment != nil {
		result.UsernameFragment = protocol.Nullable[string]{Set: true, Value: value.UsernameFragment}
	}
	return result
}

func randomSecret() (string, error) {
	buffer := make([]byte, 32)
	if _, err := rand.Read(buffer); err != nil {
		return "", err
	}
	return hex.EncodeToString(buffer), nil
}

func randomOpaqueID(prefix string) (string, error) {
	buffer := make([]byte, 16)
	if _, err := rand.Read(buffer); err != nil {
		return "", err
	}
	return prefix + "_" + hex.EncodeToString(buffer), nil
}

func mustShareID() string {
	value, err := randomOpaqueID("share")
	if err != nil {
		panic("crypto/rand is unavailable")
	}
	return value
}

func (h *Host) logger() *slog.Logger {
	if h.manager == nil {
		return slog.Default()
	}
	return h.manager.logger.Slog()
}

// hostPunch is the sender-side wrapper around upstream PunchPreparation. It
// keeps the 3.5-second preparation bound and never retries independently.
type hostPunch struct {
	host       *Host
	edge       *hostEdge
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

func newHostPunch(host *Host, edge *hostEdge, prep *mediaedge.PunchPreparation) *hostPunch {
	punch := &hostPunch{host: host, edge: edge, prep: prep, done: make(chan struct{})}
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

func (p *hostPunch) wait() bool {
	select {
	case <-p.done:
		p.mu.Lock()
		success := p.success
		p.mu.Unlock()
		return success
	case <-p.host.ctx.Done():
		p.finish(false)
		return false
	}
}

func (p *hostPunch) accept(signal *protocol.PunchSignal) {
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

// startIfReady advances the handshake whenever both the local survey result and
// the remote prediction are available, regardless of arrival order. The survey
// result alone is not connectivity success; prep.Run performs the authenticated
// check and owns the socket.
func (p *hostPunch) startIfReady() {
	p.mu.Lock()
	if p.finished || !punchStartReady(p.prepared, p.local != nil, p.remote != nil, p.started) {
		p.mu.Unlock()
		return
	}
	p.started = true
	local, remote := *p.local, *p.remote
	p.mu.Unlock()
	if err := p.host.signal.sendPunch(p.edge.childPeerID, p.edge.connectionID, &protocol.PunchSignal{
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

func (p *hostPunch) maybeFinish() {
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

func (p *hostPunch) finish(success bool) {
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
	if !success {
		p.host.native.ClosePunch(p.edge.connectionID)
	}
	close(p.done)
}

func (p *hostPunch) abort() { p.finish(false) }

// Native punch preparation can wait for a peer reply. Keep it off the ordered
// signaling worker so the reply can be dispatched, with one bounded worker.
func (h *Host) runPrepareLoop() {
	for {
		select {
		case <-h.ctx.Done():
			return
		case message := <-h.prepareQueue:
			h.handlePrepare(message)
		}
	}
}
