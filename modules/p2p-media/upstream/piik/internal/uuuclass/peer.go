package uuuclass

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/TNTcraftHIM/Piik/internal/app/mediaedge"
	"github.com/TNTcraftHIM/Piik/internal/app/nativecapture"
	"github.com/TNTcraftHIM/Piik/internal/app/nativehost"
	"github.com/TNTcraftHIM/Piik/internal/app/nativeviewer"
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
	"github.com/coder/websocket"
	"github.com/pion/webrtc/v4"
)

type ViewerJoin struct {
	ClassroomID    string `json:"classroomId"`
	Endpoint       string `json:"endpoint"`
	RoomID         string `json:"roomId"`
	ParticipantID  string `json:"participantId"`
	Authorization  string `json:"authorization"`
	CertificatePEM string `json:"certificatePem"`
}
type RelayPolicy struct {
	Classification   string   `json:"classification"`
	PreferredParents []string `json:"preferredParents,omitempty"`
}
type connection struct {
	id, parent, child                 string
	revision                          int64
	inbound, active, ready, receiving bool
	pending                           []*webrtc.ICECandidateInit
	source                            string
	punch                             *punchWork
	remotePrediction                  *mediaedge.PunchPrediction
}
type nativeEvent struct {
	connectionID, kind, state string
	candidate                 *webrtc.ICECandidateInit
	current                   func() bool
}
type peerWork struct {
	message protocol.ServerMessage
	event   *nativeEvent
	run     func()
}
type Peer struct {
	ctx                                                                                          context.Context
	cancel                                                                                       context.CancelFunc
	done                                                                                         chan struct{}
	wg                                                                                           sync.WaitGroup
	socket                                                                                       *websocket.Conn
	writeMu                                                                                      sync.Mutex
	mu                                                                                           sync.Mutex
	classroomID, participantID, role, roomID, peerID, state, routeState, active, prepared, codec string
	revision                                                                                     int64
	ice                                                                                          protocol.IceConfig
	policy                                                                                       protocol.RoutePolicy
	host                                                                                         *nativehost.Session
	viewer                                                                                       *nativeviewer.Session
	connections                                                                                  map[string]*connection
	queue                                                                                        chan peerWork
	notify                                                                                       func(any)
	authed                                                                                       chan error
	player                                                                                       *player
	relay                                                                                        RelayPolicy
}

func newPeer(ctx context.Context, endpoint, certificate, roomID, classroomID, participantID, role string, notify func(any)) (*Peer, error) {
	parsed, err := url.Parse(endpoint)
	if err != nil || parsed.Scheme != "https" || parsed.Host == "" {
		return nil, errors.New("HTTPS teacher endpoint required")
	}
	client, err := trustedClient(certificate)
	if err != nil {
		return nil, err
	}
	signalURL := *parsed
	signalURL.Scheme = "wss"
	signalURL.Path = "/signal"
	signalURL.RawQuery = ""
	signalURL.Fragment = ""
	socket, _, err := websocket.Dial(ctx, signalURL.String(), &websocket.DialOptions{HTTPClient: client, HTTPHeader: http.Header{"Origin": []string{endpoint}}})
	if err != nil {
		return nil, err
	}
	socket.SetReadLimit(256 * 1024)
	life, cancel := context.WithCancel(context.Background())
	peer := &Peer{ctx: life, cancel: cancel, done: make(chan struct{}), socket: socket, classroomID: classroomID, participantID: participantID, roomID: roomID, role: role, state: "authenticating", routeState: "waiting", connections: make(map[string]*connection), queue: make(chan peerWork, 256), notify: notify, authed: make(chan error, 1), relay: RelayPolicy{Classification: "FALLBACK"}}
	return peer, nil
}
func (p *Peer) start() {
	p.wg.Add(2)
	go p.read()
	go p.loop()
	go func() {
		<-p.ctx.Done()
		p.socket.CloseNow()
		if p.player != nil {
			p.player.Close()
		}
		if p.host != nil {
			p.host.Close()
		}
		if p.viewer != nil {
			p.viewer.Close()
		}
		p.wg.Wait()
		close(p.done)
	}()
}
func (p *Peer) post(work peerWork) {
	select {
	case p.queue <- work:
	case <-p.ctx.Done():
	}
}
func (p *Peer) read() {
	defer p.wg.Done()
	for {
		_, data, err := p.socket.Read(p.ctx)
		if err != nil {
			p.cancel()
			return
		}
		message, err := protocol.DecodeServerMessage(data)
		if err != nil {
			p.emit("media.error", map[string]any{"code": "INVALID_SIGNAL"})
			p.cancel()
			return
		}
		p.post(peerWork{message: message})
	}
}
func (p *Peer) loop() {
	defer p.wg.Done()
	for {
		select {
		case <-p.ctx.Done():
			return
		case work := <-p.queue:
			if work.run != nil {
				work.run()
			} else if work.event != nil {
				p.native(*work.event)
			} else if err := p.handle(work.message); err != nil {
				p.emit("media.error", map[string]any{"message": err.Error()})
			}
		}
	}
}
func (p *Peer) write(value any) error {
	p.writeMu.Lock()
	defer p.writeMu.Unlock()
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(p.ctx, 5*time.Second)
	defer cancel()
	return p.socket.Write(ctx, websocket.MessageText, data)
}
func (p *Peer) emit(name string, data any) {
	if p.notify != nil {
		p.notify(map[string]any{"version": Version, "event": name, "data": data})
	}
}
func (p *Peer) signal(target, id string, payload protocol.SignalPayload) error {
	payload.ConnectionID = id
	return p.write(protocol.ClientSignalMessage{Type: "signal", TargetPeerID: target, Payload: payload})
}
func nativeICE(ice protocol.IceConfig) []webrtc.ICEServer {
	out := []webrtc.ICEServer{}
	for _, server := range ice.IceServers {
		urls := server.URLs.List
		if server.URLs.Single != "" {
			urls = []string{server.URLs.Single}
		}
		out = append(out, webrtc.ICEServer{URLs: urls})
	}
	return out
}
func (p *Peer) awaitAuthentication(ctx context.Context) error {
	select {
	case err := <-p.authed:
		return err
	case <-ctx.Done():
		return ctx.Err()
	case <-p.ctx.Done():
		return errors.New("media authorization rejected or connection closed")
	}
}
func StartHostPeer(ctx context.Context, state HostState, source *nativecapture.CaptureTarget, profile VideoProfile, capturePath string, notify func(any)) (*Peer, error) {
	p, err := newPeer(ctx, state.Endpoint, state.CertificatePEM, state.RoomID, state.ClassroomID, "", "host", notify)
	if err != nil {
		return nil, err
	}
	p.policy = protocol.RoutePolicy{PeerOnly: true, TopologyOptimization: false, NatPrediction: true}
	if source != nil {
		if source.Kind != "window" && source.Kind != "display" && source.Kind != "picker" {
			p.socket.CloseNow()
			p.cancel()
			return nil, errors.New("only window or display capture is allowed")
		}
		if profile.Width == 0 {
			profile.Width = 1920
		}
		if profile.Height == 0 {
			profile.Height = 1080
		}
		if profile.FPS == 0 {
			profile.FPS = 10
		}
		if profile.Bitrate == 0 {
			profile.Bitrate = 1500000
		}
		if profile.Codec == "" {
			profile.Codec = "h264"
		}
		video := nativecapture.VideoProfile{Width: profile.Width, Height: profile.Height, Framerate: profile.FPS, Bitrate: profile.Bitrate, Preference: "balanced"}
		cancelStart := context.AfterFunc(ctx, p.cancel)
		p.host, err = nativehost.Start(p.ctx, nativehost.Options{ShareID: opaqueID(), CaptureProcess: capturePath, Video: nativecapture.VideoOptions{Target: *source, Codec: profile.Codec, Profile: video, SingleOutput: true}, Profile: nativehost.QualityProfile{Video: video, AudioBitrate: 128000}, EdgeCapacity: protocol.MaxEndpointMediaCopyCapacity, AudioEnabled: false, MicrophoneMixing: false, Events: func(_ context.Context, event nativehost.Event) {
			p.post(peerWork{event: &nativeEvent{connectionID: event.ConnectionID, kind: event.Type, state: event.State, candidate: event.Candidate, current: event.Current}})
		}})
		if !cancelStart() || err != nil {
			p.socket.CloseNow()
			p.cancel()
			if p.host != nil {
				p.host.Close()
			}
			if err == nil {
				err = ctx.Err()
			}
			return nil, err
		}
		p.codec = profile.Codec
	}
	p.start()
	generation := ""
	if p.host != nil {
		generation = p.host.ShareID()
	}
	err = p.write(protocol.AuthenticateHostMessage{Type: "authenticate", Protocol: protocol.SignalingProtocol, RoomID: state.RoomID, Role: protocol.RoleHost, Token: state.HostAuthorization, ClientID: opaqueID(), ShareGeneration: generation, RoomOnly: source == nil, RoomSession: true, ViewerPresence: true, RoutePolicy: p.policy})
	if err == nil {
		err = p.awaitAuthentication(ctx)
	}
	if err != nil {
		p.Close()
		return nil, err
	}
	return p, nil
}
func JoinViewer(ctx context.Context, params ViewerJoin, notify func(any)) (*Peer, error) {
	if !protocol.ValidOpaqueID(params.ParticipantID) || params.Authorization == "" || params.ClassroomID == "" {
		return nil, errors.New("opaque participant and media authorization required")
	}
	p, err := newPeer(ctx, params.Endpoint, params.CertificatePEM, params.RoomID, params.ClassroomID, params.ParticipantID, "viewer", notify)
	if err != nil {
		return nil, err
	}
	events := make(chan nativeviewer.Event, 256)
	p.viewer, err = nativeviewer.Start(p.ctx, nativeviewer.Options{ShareID: opaqueID(), EdgeCapacity: protocol.MaxEndpointMediaCopyCapacity, Events: events})
	if err != nil {
		p.socket.CloseNow()
		p.cancel()
		return nil, err
	}
	p.player, err = newPlayer(p)
	if err != nil {
		p.viewer.Close()
		p.socket.CloseNow()
		p.cancel()
		return nil, err
	}
	go func() {
		for {
			select {
			case event := <-events:
				p.post(peerWork{event: &nativeEvent{connectionID: event.ConnectionID, kind: event.Type, state: event.State, candidate: event.Candidate, current: event.Current}})
			case <-p.ctx.Done():
				return
			}
		}
	}()
	p.start()
	err = p.write(protocol.AuthenticateViewerMessage{Type: "authenticate", Protocol: protocol.SignalingProtocol, RoomID: params.RoomID, Role: protocol.RoleViewer, ClientID: params.ParticipantID, ViewerGrant: params.Authorization, ViewerPresence: true})
	if err == nil {
		err = p.awaitAuthentication(ctx)
	}
	if err != nil {
		p.Close()
		return nil, err
	}
	return p, nil
}
func (p *Peer) Status() map[string]any {
	p.mu.Lock()
	defer p.mu.Unlock()
	state := map[string]any{"classroomId": p.classroomID, "participantId": p.participantID, "role": p.role, "state": p.state, "routeState": p.routeState, "peerId": p.peerID, "revision": p.revision, "codec": p.codec, "audio": false, "relay": p.relay}
	if p.player != nil {
		state["viewUrl"] = p.player.URL()
	}
	return state
}
func (p *Peer) Close() error { p.cancel(); <-p.done; return nil }
func (p *Peer) SetRelayPolicy(policy RelayPolicy) error {
	if policy.Classification != "PREFERRED" && policy.Classification != "FALLBACK" && policy.Classification != "UNAVAILABLE" {
		return errors.New("invalid relay classification")
	}
	p.mu.Lock()
	p.relay = policy
	p.mu.Unlock()
	capacity := protocol.DefaultEndpointMediaCopyCapacity
	if policy.Classification == "UNAVAILABLE" {
		capacity = 0
	}
	if err := p.write(protocol.RelayCapacityMessage{Type: "relay-capacity", DownstreamEdges: protocol.Int(capacity)}); err != nil {
		return err
	}
	return p.write(map[string]any{"type": "set-relay-policy", "classification": policy.Classification, "preferredParentPeerIds": append([]string{}, policy.PreferredParents...)})
}
func (p *Peer) handle(message protocol.ServerMessage) error {
	switch value := message.(type) {
	case protocol.AuthenticatedHostMessage:
		p.mu.Lock()
		p.peerID = value.PeerID
		p.ice = value.IceConfig
		p.policy = value.RoutePolicy
		p.state = "connected"
		p.revision = int64(value.RouteRevision)
		p.mu.Unlock()
		p.authed <- nil
	case protocol.AuthenticatedViewerMessage:
		if err := p.updateProfile(value.QualitySettings); err != nil {
			return err
		}
		p.mu.Lock()
		p.peerID = value.PeerID
		p.ice = value.IceConfig
		p.policy = value.RoutePolicy
		p.state = "connected"
		p.revision = int64(value.RouteRevision)
		p.mu.Unlock()
		p.authed <- nil
		return p.SetRelayPolicy(p.relay)
	case protocol.QualitySettingsMessage:
		return p.updateProfile(value.QualitySettings)
	case protocol.RouteUpdatePrepareMessage:
		return p.prepare(value)
	case protocol.RouteUpdateActiveMessage:
		p.activate(value)
	case protocol.ServerSignalMessage:
		return p.accept(value)
	case protocol.ServerRestartRequestMessage:
		if edge := p.connections[value.ConnectionID]; edge != nil && !edge.inbound {
			p.closeConnection(edge.id)
			p.routeFailed(edge)
		}
	case protocol.RouteStatusMessage:
		if value.State == "failed" {
			for id, edge := range p.connections {
				if !edge.active {
					p.closeConnection(id)
				}
			}
		}
		p.mu.Lock()
		p.routeState = value.State
		p.mu.Unlock()
		p.emit("media.route."+value.State, map[string]any{"participantId": p.participantID, "reason": value.Reason})
	case protocol.SignalingChallengeResponseMessage:
	case protocol.ErrorMessage:
		select {
		case p.authed <- errors.New(value.Code):
		default:
		}
		return errors.New(value.Code)
	case protocol.ViewerGrantRevokedMessage, protocol.RoomClosedMessage:
		p.cancel()
	}
	return nil
}
func (p *Peer) prepare(message protocol.RouteUpdatePrepareMessage) error {
	if message.Candidate.Transport != "direct" {
		return errors.New("external media fallback is disabled")
	}
	inbound := message.Candidate.ChildPeerID == p.peerID
	parent := message.Assignment.Upstream.PeerID
	current := &connection{id: message.Candidate.ConnectionID, parent: parent, child: message.Candidate.ChildPeerID, revision: int64(message.Revision), inbound: inbound, source: p.active}
	for id, edge := range p.connections {
		if !edge.active && edge.inbound == inbound && id != current.id {
			p.closeConnection(id)
		}
	}
	p.connections[current.id] = current
	if inbound {
		p.prepared = current.id
		return nil
	}
	if p.host == nil && p.viewer == nil {
		p.routeFailed(current)
		return errors.New("capture or relay source is unavailable")
	}
	if p.policy.NatPrediction && message.Candidate.ConnectionAttempt != nil && message.Candidate.ConnectionAttempt.Current > 1 && p.beginSenderPunch(current) {
		return nil
	}
	return p.offer(current, false)
}
func (p *Peer) offer(edge *connection, punched bool) error {
	var offer webrtc.SessionDescription
	var err error
	if p.host != nil {
		offer, err = p.host.PrepareEdge(edge.id, nativeICE(p.ice), punched)
	} else {
		offer, err = p.viewer.PrepareEdge(edge.source, edge.id, nativeICE(p.ice), punched)
	}
	if err != nil {
		p.routeFailed(edge)
		return err
	}
	return p.signal(edge.child, edge.id, protocol.SignalPayload{Kind: "description", Description: &protocol.SessionDescription{Type: "offer", SDP: offer.SDP}, Punched: punched})
}
func (p *Peer) accept(message protocol.ServerSignalMessage) error {
	payload := message.Payload
	edge := p.connections[payload.ConnectionID]
	if payload.Kind == "punch" {
		return p.acceptPunch(message.FromPeerID, payload)
	}
	if edge == nil {
		return nil
	}
	expected := edge.child
	if edge.inbound {
		expected = edge.parent
	}
	if expected != message.FromPeerID {
		return errors.New("signal does not own current connection")
	}
	switch payload.Kind {
	case "description":
		description := webrtc.SessionDescription{SDP: payload.Description.SDP, Type: webrtc.NewSDPType(payload.Description.Type)}
		if strings.Contains(description.SDP, "m=audio ") {
			p.routeFailed(edge)
			return errors.New("audio negotiation is disabled")
		}
		if edge.inbound {
			if p.viewer == nil || description.Type != webrtc.SDPTypeOffer {
				return errors.New("unexpected inbound description")
			}
			if payload.Punched && !p.receiverPunchReady(edge.id) {
				p.routeFailed(edge)
				return errors.New("prepared socket was not proved")
			}
			answer, err := p.viewer.AcceptOffer(edge.id, description, nativeICE(p.ice), false, payload.Punched)
			if err != nil {
				p.routeFailed(edge)
				return err
			}
			edge.receiving = true
			p.mu.Lock()
			p.codec = answer.Codec
			p.mu.Unlock()
			for _, candidate := range edge.pending {
				p.viewer.AddReceiverCandidate(edge.id, candidate)
			}
			edge.pending = nil
			return p.signal(edge.parent, edge.id, protocol.SignalPayload{Kind: "description", Description: &protocol.SessionDescription{Type: "answer", SDP: answer.Answer.SDP}})
		}
		var err error
		if p.host != nil {
			err = p.host.SetAnswer(edge.id, description, "")
		} else {
			err = p.viewer.SetAnswer(edge.id, description, "")
		}
		if err != nil {
			p.routeFailed(edge)
		}
		return err
	case "candidate":
		var candidate *webrtc.ICECandidateInit
		if payload.Candidate != nil {
			data, _ := json.Marshal(payload.Candidate)
			candidate = &webrtc.ICECandidateInit{}
			if err := json.Unmarshal(data, candidate); err != nil {
				return err
			}
		}
		if edge.inbound {
			if len(edge.pending) >= 64 {
				return errors.New("candidate bound exceeded")
			}
			if edge.receiving {
				return p.viewer.AddReceiverCandidate(edge.id, candidate)
			}
			edge.pending = append(edge.pending, candidate)
		} else if p.host != nil {
			return p.host.AddCandidate(edge.id, candidate)
		} else {
			return p.viewer.AddCandidate(edge.id, candidate)
		}
	}
	return nil
}
func (p *Peer) native(event nativeEvent) {
	if event.current != nil && !event.current() {
		return
	}
	edge := p.connections[event.connectionID]
	if edge == nil {
		return
	}
	target := edge.child
	if edge.inbound {
		target = edge.parent
	}
	if event.kind == "edge-candidate" {
		var candidate *protocol.IceCandidate
		if event.candidate != nil {
			data, _ := json.Marshal(event.candidate)
			candidate = &protocol.IceCandidate{}
			if json.Unmarshal(data, candidate) != nil {
				return
			}
		}
		_ = p.signal(target, edge.id, protocol.SignalPayload{Kind: "candidate", Candidate: candidate})
	}
	if event.kind == "edge-state" {
		if event.state == "connected" && edge.inbound {
			edge.ready = true
			p.write(protocol.RouteTransportConnectedMessage{Type: "route-transport-connected", Revision: protocol.Int(edge.revision), ConnectionID: edge.id})
			if p.player != nil {
				p.player.SetSource(edge.id)
			}
		} else if event.state == "failed" {
			p.routeFailed(edge)
		}
	}
}
func (p *Peer) routeFailed(edge *connection) {
	phase := "prepare"
	revision := edge.revision
	if edge.active {
		phase = "active"
		revision = p.revision
	}
	id := edge.id
	p.write(protocol.RouteFailedMessage{Type: "route-failed", Revision: protocol.Int(revision), Phase: phase, ConnectionID: &id})
}
func (p *Peer) activate(message protocol.RouteUpdateActiveMessage) {
	p.mu.Lock()
	p.revision = int64(message.Revision)
	p.mu.Unlock()
	children := make(map[string]bool)
	for _, id := range message.Assignment.ChildPeerIDs {
		children[id] = true
	}
	prepared := p.connections[p.prepared]
	if prepared != nil && prepared.revision == int64(message.Revision) && prepared.parent == message.Assignment.Upstream.PeerID {
		old := p.active
		p.active = prepared.id
		prepared.active = true
		p.prepared = ""
		if old != "" && old != p.active {
			p.closeConnection(old)
		}
		p.mu.Lock()
		p.routeState = "active"
		p.mu.Unlock()
		p.emit("media.route.active", map[string]any{"participantId": p.participantID})
	}
	for id, edge := range p.connections {
		if edge.inbound {
			if id != p.active && edge.revision <= int64(message.Revision) {
				p.closeConnection(id)
			}
			continue
		}
		if !children[edge.child] {
			p.closeConnection(id)
			continue
		}
		if edge.revision == int64(message.Revision) {
			for oldID, old := range p.connections {
				if oldID != id && !old.inbound && old.child == edge.child {
					p.closeConnection(oldID)
				}
			}
			edge.active = true
		} else if !edge.active {
			p.closeConnection(id)
		}
	}
}
func (p *Peer) closeConnection(id string) {
	edge := p.connections[id]
	if edge == nil {
		return
	}
	delete(p.connections, id)
	if edge.punch != nil {
		edge.punch.Close()
	}
	if edge.inbound {
		if p.viewer != nil {
			p.viewer.CloseReceiver(id)
		}
	} else if p.host != nil {
		p.host.CloseEdge(id)
	} else if p.viewer != nil {
		p.viewer.CloseEdge(id)
	}
}

func (p *Peer) updateProfile(q protocol.QualitySettings) error {
	if p.viewer == nil {
		return nil
	}
	return p.viewer.UpdateProfile(nativecapture.VideoProfile{Width: uint32(q.Resolution.Width), Height: uint32(q.Resolution.Height), Framerate: uint32(q.MaxFramerate), Bitrate: uint32(q.MaxBitrate), Preference: q.DegradationPreference})
}
