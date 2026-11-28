package uuuclass

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"sync"
	"time"

	"github.com/TNTcraftHIM/Piik/internal/app/nativecapture"
	serverapp "github.com/TNTcraftHIM/Piik/internal/server/app"
	"github.com/TNTcraftHIM/Piik/internal/server/config"
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
	"github.com/TNTcraftHIM/Piik/internal/server/room"
	"github.com/TNTcraftHIM/Piik/internal/server/signal"
	"github.com/TNTcraftHIM/Piik/internal/tlsconfig"
)

const Version = 1

type Request struct {
	Version int             `json:"version"`
	ID      string          `json:"id"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params"`
}
type Response struct {
	Version int       `json:"version"`
	ID      string    `json:"id"`
	OK      bool      `json:"ok"`
	Result  any       `json:"result,omitempty"`
	Error   *RPCError `json:"error,omitempty"`
}
type RPCError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}
type HostStart struct {
	ClassroomID        string                       `json:"classroomId"`
	BindAddress        string                       `json:"bindAddress,omitempty"`
	Port               int                          `json:"port,omitempty"`
	Source             *nativecapture.CaptureTarget `json:"source,omitempty"`
	STUNURLs           []string                     `json:"stunUrls,omitempty"`
	PredictionSTUNURLs []string                     `json:"predictionStunUrls,omitempty"`
	Video              VideoProfile                 `json:"video,omitempty"`
}
type VideoProfile struct {
	Width   uint32 `json:"width"`
	Height  uint32 `json:"height"`
	FPS     uint32 `json:"fps"`
	Bitrate uint32 `json:"bitrate"`
	Codec   string `json:"codec"`
}
type HostState struct {
	ClassroomID       string `json:"classroomId"`
	Endpoint          string `json:"endpoint"`
	RoomID            string `json:"roomId"`
	HostAuthorization string `json:"hostAuthorization"`
	CertificatePEM    string `json:"certificatePem"`
	CaptureStarted    bool   `json:"captureStarted"`
}
type Authority struct {
	ClassroomID       string `json:"classroomId"`
	HostAuthorization string `json:"hostAuthorization"`
}
type RemoveViewer struct {
	Authority
	ParticipantID string               `json:"participantId"`
	Reason        signal.RemovalReason `json:"reason"`
}
type AuthorizeViewer struct {
	Authority
	ParticipantID string `json:"participantId,omitempty"`
}
type Runtime struct {
	mu          sync.Mutex
	CapturePath string
	service     *serverapp.Server
	control     *signal.Server
	host        HostState
	created     room.CreatedRoom
	hostPeer    *Peer
	viewer      *Peer
	events      func(any)
}

func New(capturePath string, events func(any)) *Runtime {
	return &Runtime{CapturePath: capturePath, events: events}
}
func opaqueID() string {
	var value [16]byte
	_, _ = rand.Read(value[:])
	return base64.RawURLEncoding.EncodeToString(value[:])
}
func publicCertificate(configuration *tls.Config) string {
	return string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: configuration.Certificates[0].Certificate[0]}))
}
func trustedClient(certificate string) (*http.Client, error) {
	pool, err := x509.SystemCertPool()
	if err != nil {
		pool = x509.NewCertPool()
	}
	if certificate != "" && !pool.AppendCertsFromPEM([]byte(certificate)) {
		return nil, errors.New("invalid teacher certificate")
	}
	return &http.Client{Transport: &http.Transport{TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12, RootCAs: pool}}, Timeout: 15 * time.Second}, nil
}
func decode(data json.RawMessage, value any) error {
	if len(data) == 0 {
		data = []byte("{}")
	}
	return json.Unmarshal(data, value)
}
func (r *Runtime) Call(ctx context.Context, request Request) Response {
	response := Response{Version: Version, ID: request.ID}
	if request.Version != Version || len(request.ID) == 0 || len(request.ID) > 128 {
		return fail(response, "INVALID_REQUEST", errors.New("unsupported version or request identity"))
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	var result any
	var err error
	switch request.Method {
	case "module.info":
		result = map[string]any{"version": Version, "upstream": "c9dc5b8aa3ad3922a24a8fbbb96f2ec42ef5bb32", "maxViewers": 120, "maxParticipants": 121, "audio": false, "remoteControl": false, "independentServerRequired": false}
	case "capture.listSources":
		var sources []nativecapture.CaptureTarget
		sources, err = nativecapture.ListSources(ctx, r.CapturePath)
		if err == nil {
			filtered := []nativecapture.CaptureTarget{}
			for _, source := range sources {
				if source.Kind == "window" || source.Kind == "display" {
					filtered = append(filtered, source)
				}
			}
			result = filtered
		}
	case "host.start":
		var params HostStart
		err = decode(request.Params, &params)
		if err == nil {
			result, err = r.startHost(ctx, params)
		}
	case "host.authorizeViewer":
		var params AuthorizeViewer
		err = decode(request.Params, &params)
		if err == nil {
			err = r.authorized(params.Authority)
		}
		if err == nil {
			result, err = r.control.AuthorizeModuleViewer(r.created.RoomID, params.HostAuthorization, params.ParticipantID)
		}
	case "host.removeViewer":
		var params RemoveViewer
		err = decode(request.Params, &params)
		if err == nil {
			err = r.authorized(params.Authority)
		}
		if err == nil {
			result, err = r.control.RemoveModuleViewer(r.created.RoomID, params.HostAuthorization, params.ParticipantID, params.Reason)
		}
	case "host.stop":
		var params Authority
		err = decode(request.Params, &params)
		if err == nil {
			err = r.authorized(params)
		}
		if err == nil {
			err = r.stopHost(ctx)
			result = map[string]bool{"stopped": err == nil}
		}
	case "viewer.join":
		var params ViewerJoin
		err = decode(request.Params, &params)
		if err == nil {
			if r.viewer != nil {
				err = errors.New("viewer already joined")
			} else {
				r.viewer, err = JoinViewer(ctx, params, r.events)
				if err == nil {
					result = r.viewer.Status()
				}
			}
		}
	case "viewer.leave":
		if r.viewer != nil {
			err = r.viewer.Close()
			r.viewer = nil
		}
		result = map[string]bool{"left": err == nil}
	case "media.getStatus", "relay.getStatus", "diagnostics.getSnapshot":
		state := map[string]any{"hostRunning": r.service != nil}
		if r.hostPeer != nil {
			state["host"] = r.hostPeer.Status()
		}
		if r.viewer != nil {
			state["viewer"] = r.viewer.Status()
		}
		result = state
	case "relay.setPolicy":
		var params RelayPolicy
		err = decode(request.Params, &params)
		if err == nil {
			if r.viewer == nil {
				err = errors.New("viewer is not joined")
			} else {
				err = r.viewer.SetRelayPolicy(params)
				result = r.viewer.Status()
			}
		}
	case "module.shutdown":
		if r.viewer != nil {
			err = r.viewer.Close()
			r.viewer = nil
		}
		err = errors.Join(err, r.stopHost(ctx))
		result = map[string]bool{"stopped": err == nil}
	default:
		err = errors.New("unknown module method")
	}
	if err != nil {
		return fail(response, "OPERATION_FAILED", err)
	}
	response.OK = true
	response.Result = result
	return response
}
func fail(response Response, code string, err error) Response {
	response.Error = &RPCError{Code: code, Message: err.Error()}
	return response
}
func (r *Runtime) authorized(authority Authority) error {
	if r.control == nil || authority.ClassroomID != r.host.ClassroomID {
		return errors.New("classroom is not running")
	}
	if authority.HostAuthorization != r.created.HostToken {
		return errors.New("host authorization required")
	}
	return nil
}
func (r *Runtime) startHost(ctx context.Context, params HostStart) (HostState, error) {
	if r.service != nil {
		return HostState{}, errors.New("host already running")
	}
	if params.ClassroomID == "" || len(params.ClassroomID) > 128 {
		return HostState{}, errors.New("opaque classroom identity required")
	}
	address := params.BindAddress
	if address == "" {
		address = "127.0.0.1"
	}
	ip := net.ParseIP(address)
	if ip == nil || ip.IsUnspecified() {
		return HostState{}, errors.New("bind address must name a local endpoint")
	}
	listener, err := net.Listen("tcp", net.JoinHostPort(address, strconv.Itoa(params.Port)))
	if err != nil {
		return HostState{}, err
	}
	port := listener.Addr().(*net.TCPAddr).Port
	certificate, err := tlsconfig.SelfSigned(address)
	if err != nil {
		listener.Close()
		return HostState{}, err
	}
	origin := "https://" + net.JoinHostPort(address, strconv.Itoa(port))
	endpoint, _ := url.Parse(origin)
	configuration := config.Config{Env: config.EnvironmentProduction, Port: port, ListenHost: address, PublicBaseURL: endpoint, AllowedOrigins: map[string]struct{}{origin: {}}, MaxViewersPerRoom: protocol.MaxViewersPerRoomLimit, EndpointMediaCopyCapacity: protocol.DefaultEndpointMediaCopyCapacity, STUNURLs: params.STUNURLs, NATPredictionEnabled: len(params.PredictionSTUNURLs) == 2, NATPredictionSTUNURLs: params.PredictionSTUNURLs}
	if len(configuration.STUNURLs) == 0 {
		configuration.STUNURLs = []string{"stun:" + net.JoinHostPort(address, strconv.Itoa(port))}
		configuration.STUNListenAddresses = []string{net.JoinHostPort(address, strconv.Itoa(port))}
	}
	store, err := room.New(room.Options{MaxRooms: 1, MaxViewersPerRoom: 120})
	if err != nil {
		listener.Close()
		return HostState{}, err
	}
	service, err := serverapp.New(serverapp.Options{Config: configuration, RoomStore: store, Listeners: []net.Listener{tls.NewListener(listener, certificate)}, Logger: slog.New(slog.NewTextHandler(os.Stderr, nil))})
	if err != nil {
		listener.Close()
		return HostState{}, err
	}
	if _, err = service.Listen(context.Background()); err != nil {
		service.Close(ctx)
		return HostState{}, err
	}
	control, err := service.ModuleControl()
	if err != nil {
		service.Close(ctx)
		return HostState{}, err
	}
	created, err := control.CreateModuleRoom()
	if err != nil {
		service.Close(ctx)
		return HostState{}, err
	}
	r.service = service
	r.control = control
	r.created = created
	r.host = HostState{ClassroomID: params.ClassroomID, Endpoint: origin, RoomID: created.RoomID, HostAuthorization: created.HostToken, CertificatePEM: publicCertificate(certificate)}
	peer, err := StartHostPeer(ctx, r.host, params.Source, params.Video, r.CapturePath, r.events)
	if err != nil {
		r.stopHost(ctx)
		return HostState{}, err
	}
	r.hostPeer = peer
	r.host.CaptureStarted = params.Source != nil
	return r.host, nil
}
func (r *Runtime) stopHost(ctx context.Context) error {
	var err error
	if r.hostPeer != nil {
		err = r.hostPeer.Close()
		r.hostPeer = nil
	}
	if r.service != nil {
		err = errors.Join(err, r.service.End(ctx))
		r.service = nil
		r.control = nil
		r.host = HostState{}
		r.created = room.CreatedRoom{}
	}
	return err
}
func (r *Runtime) DrainEvents() []signal.ModuleEvent {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.control == nil {
		return nil
	}
	return r.control.DrainModuleEvents()
}
func (r *Runtime) Close() error {
	response := r.Call(context.Background(), Request{Version: Version, ID: "shutdown", Method: "module.shutdown"})
	if response.Error != nil {
		return fmt.Errorf("%s", response.Error.Message)
	}
	return nil
}
