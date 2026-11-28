package module

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"runtime"
	"sync"
	"time"

	"github.com/TNTcraftHIM/Piik/internal/app/nativecapture"
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
)

type Options struct {
	CaptureProcess string
	Logger         *Logger
	LogPath        string
}

type Manager struct {
	ctx            context.Context
	cancel         context.CancelFunc
	writer         *Writer
	logger         *Logger
	captureProcess string
	startedAt      time.Time

	mu       sync.Mutex
	host     *Host
	viewer   *Viewer
	policy   CapabilityPolicy
	closed   bool
	requests uint64
	errors   uint64
}

func Run(ctx context.Context, input io.Reader, output io.Writer, options Options) int {
	if options.Logger == nil {
		options.Logger = NewLogger(os.Stderr)
	}
	ctx, cancel := context.WithCancel(ctx)
	manager := &Manager{
		ctx: ctx, cancel: cancel, writer: NewWriter(output),
		logger: options.Logger, captureProcess: options.CaptureProcess,
		startedAt: time.Now().UTC(), policy: DefaultCapabilityPolicy(),
	}
	defer manager.Close()
	reader := bufio.NewReaderSize(input, 64*1024)
	for {
		payload, err := readRequest(reader, MaxRequestBytes)
		if err != nil {
			if errors.Is(err, io.EOF) {
				return 0
			}
			_ = manager.writer.Respond(Response{
				Version: ProtocolVersion, ID: "", OK: false,
				Error: moduleError("INVALID_JSON", "request line is not readable"),
			})
			continue
		}
		if len(payload) == 0 {
			continue
		}
		var request Request
		if err = json.Unmarshal(payload, &request); err != nil {
			manager.errors++
			_ = manager.writer.Respond(Response{
				Version: ProtocolVersion, ID: "", OK: false,
				Error: moduleError("INVALID_REQUEST", "request envelope is malformed"),
			})
			continue
		}
		if request.Version != ProtocolVersion {
			manager.errors++
			_ = manager.writer.Respond(Response{
				Version: ProtocolVersion, ID: request.ID, OK: false,
				Error: moduleError("UNSUPPORTED_VERSION", "only protocol version 1 is supported"),
			})
			continue
		}
		if request.ID == "" || request.Method == "" {
			manager.errors++
			_ = manager.writer.Respond(Response{
				Version: ProtocolVersion, ID: request.ID, OK: false,
				Error: moduleError("INVALID_REQUEST", "id and method are required"),
			})
			continue
		}
		manager.requests++
		result, requestErr := manager.handle(request)
		if requestErr != nil {
			manager.errors++
			_ = manager.writer.Respond(Response{
				Version: ProtocolVersion, ID: request.ID, OK: false, Error: requestErr,
			})
		} else {
			_ = manager.writer.Respond(Response{
				Version: ProtocolVersion, ID: request.ID, OK: true, Result: result,
			})
		}
		if request.Method == "module.shutdown" {
			return 0
		}
	}
}

func (m *Manager) handle(request Request) (any, *ModuleError) {
	switch request.Method {
	case "module.info":
		return m.info(), nil
	case "module.shutdown":
		m.Close()
		return map[string]any{"stopped": true}, nil
	case "capture.listSources":
		return m.listSources(request.Params)
	case "host.start":
		return m.hostStart(request.Params)
	case "host.stop":
		return m.hostStop()
	case "host.authorizeViewer":
		return m.hostAuthorizeViewer(request.Params)
	case "host.removeViewer":
		return m.hostRemoveViewer(request.Params)
	case "viewer.join":
		return m.viewerJoin(request.Params)
	case "viewer.leave":
		return m.viewerLeave()
	case "media.getStatus":
		return m.mediaStatus(), nil
	case "relay.getStatus":
		return m.relayStatus(), nil
	case "relay.setPolicy":
		return m.relaySetPolicy(request.Params)
	case "diagnostics.getSnapshot":
		return m.diagnostics(), nil
	default:
		return nil, moduleError("UNKNOWN_METHOD", "method is not part of protocol 1")
	}
}

func (m *Manager) info() map[string]any {
	return map[string]any{
		"name":     "uuuclass-p2p",
		"version":  Version,
		"protocol": ProtocolVersion,
		"upstream": map[string]any{
			"repository": UpstreamRepository,
			"revision":   UpstreamRevision,
		},
		"platform": map[string]any{
			"os": runtime.GOOS, "arch": runtime.GOARCH,
		},
		"capabilities": map[string]any{
			"capture":                  runtime.GOOS == "windows",
			"audio":                    false,
			"microphone":               false,
			"camera":                   false,
			"remoteInput":              false,
			"screenCapture":            runtime.GOOS == "windows",
			"singlePublisher":          true,
			"peerForwarding":           true,
			"sfu":                      false,
			"externalMediaService":     false,
			"natPrediction":            "optional-survey-configured",
			"maxViewers":               120,
			"maxEndpointFanout":        3,
			"participantAuthorization": true,
			"presentation":             "loopback-webrtc",
		},
		"profiles": []map[string]any{
			{"width": 1920, "height": 1080, "framerate": 10, "bitrate": 800_000},
			{"width": 1920, "height": 1080, "framerate": 15, "bitrate": 1_000_000},
			{"width": 1920, "height": 1080, "framerate": 15, "bitrate": 1_500_000},
			{"width": 1920, "height": 1080, "framerate": 15, "bitrate": 2_000_000},
		},
		"captureProcess": m.captureProcess != "",
	}
}

func (m *Manager) listSources(raw json.RawMessage) (any, *ModuleError) {
	if m.captureProcess == "" {
		return nil, moduleError("CAPTURE_UNAVAILABLE", "native capture sidecar is not configured")
	}
	var params struct {
		IncludeCapabilities bool `json:"includeCapabilities"`
	}
	if len(raw) > 0 {
		if err := decodeParams(raw, &params); err != nil {
			return nil, moduleError("INVALID_REQUEST", err.Error())
		}
	}
	sources, err := nativecapture.ListSources(m.ctx, m.captureProcess)
	if err != nil {
		return nil, moduleErrorDetails("CAPTURE_UNAVAILABLE", "native capture source list failed", map[string]any{"reason": err.Error()})
	}
	result := map[string]any{"sources": sources}
	if params.IncludeCapabilities {
		capabilities, capabilityErr := nativecapture.Discover(m.ctx, m.captureProcess)
		if capabilityErr != nil {
			result["capabilities"] = map[string]any{"available": false, "reason": capabilityErr.Error()}
		} else {
			summary := capabilities.Summary()
			result["capabilities"] = map[string]any{
				"available": true, "video": summary.Video,
				"hardwareH264": summary.HardwareH264, "softwareVP8": summary.SoftwareVP8,
				"audio": false, "microphone": false, "remoteInput": false,
				"adapters": capabilities.Adapters,
			}
		}
	}
	return result, nil
}

func (m *Manager) hostStart(raw json.RawMessage) (any, *ModuleError) {
	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return nil, moduleError("SHUTTING_DOWN", "module is shutting down")
	}
	if m.host != nil {
		m.mu.Unlock()
		return nil, moduleError("CONFLICT", "a teacher host session is already active")
	}
	if m.viewer != nil {
		m.mu.Unlock()
		return nil, moduleError("CONFLICT", "this process is already a viewer")
	}
	m.mu.Unlock()
	var params HostStartParams
	if err := decodeParams(raw, &params); err != nil {
		return nil, moduleError("INVALID_REQUEST", err.Error())
	}
	host, err := m.startHost(m.ctx, params)
	if err != nil {
		var moduleErr *ModuleError
		if errors.As(err, &moduleErr) {
			return nil, moduleErr
		}
		return nil, moduleErrorDetails("HOST_START_FAILED", "teacher host could not start", map[string]any{"reason": err.Error()})
	}
	m.mu.Lock()
	m.host = host
	m.mu.Unlock()
	result := host.statusSnapshot()
	result["join"] = map[string]any{
		"classroomId":           params.ClassroomID,
		"roomId":                host.server.roomID,
		"endpoint":              host.server.endpoint,
		"viewerGrant":           host.server.viewerGrant,
		"teacherCertificatePem": host.server.certificatePEM,
		"inviteUrl":             host.server.inviteURL,
	}
	result["nat"] = map[string]any{
		"predictionEnabled": host.natEnabled,
		"localStun":         len(host.server.config.STUNListenAddresses) > 0,
	}
	return result, nil
}

func (m *Manager) hostStop() (any, *ModuleError) {
	m.mu.Lock()
	host := m.host
	m.host = nil
	m.mu.Unlock()
	if host == nil {
		return map[string]any{"stopped": true}, nil
	}
	if err := host.Close(); err != nil {
		return nil, moduleErrorDetails("HOST_STOP_FAILED", "teacher host did not stop cleanly", map[string]any{"reason": err.Error()})
	}
	return map[string]any{"stopped": true}, nil
}

func (m *Manager) hostAuthorizeViewer(raw json.RawMessage) (any, *ModuleError) {
	var params struct {
		ParticipantID string `json:"participantId"`
	}
	if err := decodeParams(raw, &params); err != nil {
		return nil, moduleError("INVALID_REQUEST", err.Error())
	}
	m.mu.Lock()
	host := m.host
	m.mu.Unlock()
	if host == nil {
		return nil, moduleError("CONFLICT", "no teacher host session is active")
	}
	token, err := host.authorizeParticipant(params.ParticipantID)
	if err != nil {
		return nil, moduleError("INVALID_AUTHORIZATION", err.Error())
	}
	return map[string]any{
		"participantId": params.ParticipantID, "participantToken": token,
	}, nil
}

func (m *Manager) hostRemoveViewer(raw json.RawMessage) (any, *ModuleError) {
	var params struct {
		ParticipantID string `json:"participantId"`
		Reason        string `json:"reason"`
	}
	if err := decodeParams(raw, &params); err != nil {
		return nil, moduleError("INVALID_REQUEST", err.Error())
	}
	if !protocol.ValidOpaqueID(params.ParticipantID) {
		return nil, moduleError("INVALID_REQUEST", "participantId is not an opaque id")
	}
	if len(params.Reason) > 256 {
		return nil, moduleError("INVALID_REQUEST", "reason is too long")
	}
	m.mu.Lock()
	host := m.host
	m.mu.Unlock()
	if host == nil {
		return nil, moduleError("CONFLICT", "no teacher host session is active")
	}
	removed := host.removeParticipant(params.ParticipantID, params.Reason)
	return map[string]any{
		"participantId": params.ParticipantID, "removed": removed,
		"alreadyRemoved": !removed,
	}, nil
}

func (m *Manager) viewerJoin(raw json.RawMessage) (any, *ModuleError) {
	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return nil, moduleError("SHUTTING_DOWN", "module is shutting down")
	}
	if m.viewer != nil {
		m.mu.Unlock()
		return nil, moduleError("CONFLICT", "a viewer session is already active")
	}
	if m.host != nil {
		m.mu.Unlock()
		return nil, moduleError("CONFLICT", "this process is already a teacher host")
	}
	m.mu.Unlock()
	var params ViewerJoinParams
	if err := decodeParams(raw, &params); err != nil {
		return nil, moduleError("INVALID_REQUEST", err.Error())
	}
	viewer, err := m.startViewer(m.ctx, params)
	if err != nil {
		var moduleErr *ModuleError
		if errors.As(err, &moduleErr) {
			return nil, moduleErr
		}
		return nil, moduleErrorDetails("VIEWER_JOIN_FAILED", "viewer could not join", map[string]any{"reason": err.Error()})
	}
	m.mu.Lock()
	m.viewer = viewer
	m.mu.Unlock()
	return map[string]any{
		"peerId":          viewer.peerID,
		"classroomId":     params.ClassroomID,
		"presentationUrl": presentationURL(viewer.presentation),
		"class":           viewer.decision.Class,
		"capacity":        viewer.policy.Capacity,
	}, nil
}

func (m *Manager) viewerLeave() (any, *ModuleError) {
	m.mu.Lock()
	viewer := m.viewer
	m.viewer = nil
	m.mu.Unlock()
	if viewer == nil {
		return map[string]any{"left": true}, nil
	}
	if err := viewer.Close(); err != nil {
		return nil, moduleErrorDetails("VIEWER_LEAVE_FAILED", "viewer did not leave cleanly", map[string]any{"reason": err.Error()})
	}
	return map[string]any{"left": true}, nil
}

func (m *Manager) mediaStatus() map[string]any {
	m.mu.Lock()
	host, viewer := m.host, m.viewer
	m.mu.Unlock()
	if host != nil {
		return map[string]any{"role": "host", "state": "publishing", "host": host.statusSnapshot()}
	}
	if viewer != nil {
		status := viewer.statusSnapshot()
		return map[string]any{"role": "viewer", "state": viewer.playbackState(), "viewer": status}
	}
	return map[string]any{"role": "none", "state": "idle"}
}

func (m *Manager) relayStatus() map[string]any {
	m.mu.Lock()
	host, viewer := m.host, m.viewer
	m.mu.Unlock()
	if host != nil {
		host.mu.Lock()
		downstream := len(host.edges)
		capacity := host.capacity
		host.mu.Unlock()
		return map[string]any{
			"role": "host", "class": "preferred", "classReason": "publisher",
			"downstreamCount": downstream, "capacity": capacity,
			"state": "publishing",
		}
	}
	if viewer != nil {
		return viewer.statusSnapshot()
	}
	return map[string]any{"role": "none", "class": "unavailable", "classReason": "no-session"}
}

func (m *Manager) relaySetPolicy(raw json.RawMessage) (any, *ModuleError) {
	var params struct {
		RelayPolicy
		MinHealthyFPS          float64 `json:"minHealthyFps"`
		MaxEvidenceAgeMS       int     `json:"maxEvidenceAgeMs"`
		MinAvailableKbps       float64 `json:"minAvailableKbps"`
		AllowUnknownAsFallback *bool   `json:"allowUnknownAsFallback"`
	}
	if err := decodeParams(raw, &params); err != nil {
		return nil, moduleError("INVALID_REQUEST", err.Error())
	}
	params.RelayPolicy.applyDefaults()
	if err := params.RelayPolicy.validateViewer(); err != nil {
		return nil, moduleError("INVALID_RELAY_POLICY", err.Error())
	}
	m.mu.Lock()
	m.policy = CapabilityPolicy{
		Enabled: params.Enabled, Capacity: params.Capacity,
		PreferredParentIDs: append([]string{}, params.PreferredParentPeerIDs...),
		MinHealthyFPS:      params.MinHealthyFPS, MaxEvidenceAgeMS: params.MaxEvidenceAgeMS,
		MinAvailableKbps:       params.MinAvailableKbps,
		AllowUnknownAsFallback: params.AllowUnknownAsFallback == nil || *params.AllowUnknownAsFallback,
	}
	m.policy.applyDefaults()
	viewer := m.viewer
	host := m.host
	m.mu.Unlock()
	if err := m.policy.validate(); err != nil {
		if moduleErr, ok := err.(*ModuleError); ok {
			return nil, moduleErr
		}
		return nil, moduleError("INVALID_POLICY", err.Error())
	}
	if viewer != nil {
		viewer.mu.Lock()
		if params.Capacity > viewer.policy.Capacity {
			viewer.mu.Unlock()
			return nil, moduleError("CAPACITY_LOCKED", "viewer native source capacity is fixed for the current media generation")
		}
		viewer.policy = m.policy
		viewer.mu.Unlock()
		if err := viewer.applyRelayPolicy(); err != nil {
			return nil, moduleErrorDetails("SIGNALING_FAILED", "capability report was not accepted", map[string]any{"reason": err.Error()})
		}
		return viewer.statusSnapshot(), nil
	}
	if host != nil {
		host.mu.Lock()
		hostCapacity := host.capacity
		host.mu.Unlock()
		if params.Capacity != 0 && params.Capacity != hostCapacity {
			return nil, moduleError("CAPACITY_LOCKED", "teacher capture fanout is fixed at host.start")
		}
		return host.statusSnapshot(), nil
	}
	return map[string]any{"policy": m.policy}, nil
}

func (m *Manager) diagnostics() map[string]any {
	m.mu.Lock()
	host, viewer := m.host, m.viewer
	policy := m.policy
	m.mu.Unlock()
	status := map[string]any{"role": "none"}
	if host != nil {
		status = host.statusSnapshot()
	} else if viewer != nil {
		status = viewer.statusSnapshot()
	}
	return map[string]any{
		"version": Version, "protocol": ProtocolVersion,
		"upstreamRevision": UpstreamRevision,
		"startedAt":        m.startedAt,
		"requests":         m.requests,
		"errors":           m.errors,
		"policy":           policy,
		"status":           status,
		"logs":             m.logger.Snapshot(),
	}
}

func (m *Manager) emit(event string, data any) error {
	m.mu.Lock()
	closed := m.closed
	m.mu.Unlock()
	if closed {
		return nil
	}
	return m.writer.Emit(event, data)
}

func (m *Manager) Close() {
	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return
	}
	m.closed = true
	host, viewer := m.host, m.viewer
	m.host, m.viewer = nil, nil
	m.mu.Unlock()
	if host != nil {
		_ = host.Close()
	}
	if viewer != nil {
		_ = viewer.Close()
	}
	m.cancel()
	m.logger.Slog().Info("module stopped")
}
