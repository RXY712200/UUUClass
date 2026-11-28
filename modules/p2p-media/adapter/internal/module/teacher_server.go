package module

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/TNTcraftHIM/Piik/internal/app/lan"
	serverapp "github.com/TNTcraftHIM/Piik/internal/server/app"
	serverconfig "github.com/TNTcraftHIM/Piik/internal/server/config"
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
	"github.com/TNTcraftHIM/Piik/internal/tlsconfig"
)

// teacherServer owns the teacher-hosted HTTP, room-authority and signaling
// listeners. It binds no external media service and starts no SFU.
type teacherServer struct {
	certificatePEM string
	controlToken   string
	server         *serverapp.Server
	listener       net.Listener
	endpoint       string
	origin         string
	localOrigin    string
	roomID         string
	hostToken      string
	viewerGrant    string
	inviteURL      string
	config         serverconfig.Config
	client         *http.Client
	authorizer     *participantAuthorizer
}

type serverStartConfig struct {
	TestOnlyLoopback                bool
	Synthetic                       bool
	Bind                            BindParams
	ClassroomID                     string
	NAT                             NATParams
	Video                           VideoParams
	MaxViewers                      int
	Relay                           RelayPolicy
	RequireParticipantAuthorization bool
}

func startTeacherServer(ctx context.Context, options serverStartConfig) (*teacherServer, error) {
	advertised, err := chooseAdvertisedAddress(options.Bind)
	if err != nil {
		return nil, err
	}
	bindAddress := strings.TrimSpace(options.Bind.Address)
	if bindAddress == "" {
		bindAddress = "0.0.0.0"
	}
	port := options.Bind.Port
	listenAddress := net.JoinHostPort(bindAddress, strconv.Itoa(port))
	listener, err := net.Listen("tcp4", listenAddress)
	if err != nil {
		return nil, fmt.Errorf("teacher signaling listener: %w", err)
	}
	actualPort := listener.Addr().(*net.TCPAddr).Port
	certificatePEM := ""
	scheme := "https://"
	client := &http.Client{Timeout: 8 * time.Second}
	// Plaintext is restricted to the explicit synthetic loopback fixture.
	if options.Synthetic && options.TestOnlyLoopback && net.ParseIP(advertised).IsLoopback() && net.ParseIP(bindAddress).IsLoopback() {
		scheme = "http://"
	} else {
		configuration, certErr := tlsconfig.SelfSigned(advertised)
		if certErr != nil {
			_ = listener.Close()
			return nil, certErr
		}
		certificatePEM = string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: configuration.Certificates[0].Certificate[0]}))
		client, err = teacherTrustClient(certificatePEM)
		if err != nil {
			_ = listener.Close()
			return nil, err
		}
		listener = tls.NewListener(listener, configuration)
	}
	endpoint := scheme + net.JoinHostPort(advertised, strconv.Itoa(actualPort))
	localOrigin := endpoint
	allowed := map[string]struct{}{endpoint: {}}
	stunURLs, stunListeners, predictionEnabled, predictionURLs, err := stunComposition(options.NAT, advertised)
	if err != nil {
		_ = listener.Close()
		return nil, err
	}
	base, err := url.Parse(endpoint + "/")
	if err != nil {
		_ = listener.Close()
		return nil, err
	}
	configuration := serverconfig.Config{
		Env:                       serverconfig.EnvironmentDevelopment,
		Port:                      actualPort,
		ListenHost:                bindAddress,
		PublicBaseURL:             base,
		AllowedOrigins:            allowed,
		MaxViewersPerRoom:         options.MaxViewers,
		EndpointMediaCopyCapacity: options.Relay.Capacity,
		STUNURLs:                  stunURLs,
		STUNListenAddresses:       stunListeners,
		NATPredictionEnabled:      predictionEnabled,
		NATPredictionSTUNURLs:     predictionURLs,
	}
	controlToken, err := randomOpaqueID("control")
	if err != nil {
		_ = listener.Close()
		return nil, err
	}
	authorizer := newParticipantAuthorizer()
	serverOptions := serverapp.Options{
		Config: configuration, Listeners: []net.Listener{listener}, MediaOnly: true, ModuleControlToken: controlToken,
	}
	if options.RequireParticipantAuthorization {
		serverOptions.AuthorizeViewer = authorizer.authorize
	}
	server, err := serverapp.New(serverOptions)
	if err != nil {
		_ = listener.Close()
		return nil, fmt.Errorf("teacher signaling service: %w", err)
	}
	started, err := server.Listen(ctx)
	if err != nil {
		_ = server.Close(ctx)
		return nil, fmt.Errorf("teacher signaling listener: %w", err)
	}
	if started != actualPort {
		_ = server.Close(ctx)
		return nil, errors.New("teacher signaling listener changed ports")
	}
	teacher := &teacherServer{
		server: server, listener: listener, endpoint: endpoint, origin: endpoint,
		localOrigin: localOrigin, config: configuration, authorizer: authorizer,
		client: client, certificatePEM: certificatePEM, controlToken: controlToken,
	}
	created, err := teacher.createRoom(ctx, options.ClassroomID)
	if err != nil {
		_ = teacher.close(ctx)
		return nil, err
	}
	teacher.roomID = created.RoomID
	teacher.hostToken = created.HostToken
	teacher.inviteURL = created.InviteURL
	if parsed, parseErr := url.Parse(created.InviteURL); parseErr == nil {
		teacher.viewerGrant = strings.TrimPrefix(parsed.Fragment, "v=")
	}
	if teacher.viewerGrant == "" {
		_ = teacher.close(ctx)
		return nil, errors.New("teacher room did not issue a viewer grant")
	}
	return teacher, nil
}

func chooseAdvertisedAddress(bind BindParams) (string, error) {
	if value := strings.TrimSpace(bind.AdvertisedAddress); value != "" {
		if net.ParseIP(value) == nil {
			return "", errors.New("advertisedAddress is not an IP address")
		}
		return value, nil
	}
	if value := strings.TrimSpace(bind.Address); value != "" && value != "0.0.0.0" && value != "::" {
		if net.ParseIP(value) == nil {
			return "", errors.New("bind address is not an IP address")
		}
		return value, nil
	}
	addresses, err := lan.Addresses()
	if err != nil {
		return "", fmt.Errorf("no classroom-reachable address: %w", err)
	}
	for _, address := range addresses {
		ip := net.ParseIP(address)
		if ip != nil && ip.IsPrivate() {
			return address, nil
		}
	}
	if len(addresses) == 0 {
		return "", errors.New("no active LAN address is available")
	}
	return addresses[0], nil
}

func stunComposition(nat NATParams, advertised string) (urls []string, listeners []string, prediction bool, survey []string, err error) {
	if len(nat.STUNSurveyURLs) > 0 {
		// The three survey destinations need the media socket's mapped port
		// sequence. A teacher-local listener cannot observe the teacher's own
		// NAT mapping, so survey mode intentionally does not also advertise it.
		return []string{nat.STUNSurveyURLs[0]}, nil, true, append([]string{}, nat.STUNSurveyURLs[1:]...), nil
	}
	if nat.LocalSTUN == nil || !*nat.LocalSTUN {
		return []string{}, []string{}, false, []string{}, nil
	}
	port, err := freeUDPPort(nat.LocalSTUNPort)
	if err != nil {
		return nil, nil, false, nil, fmt.Errorf("teacher STUN listener: %w", err)
	}
	return []string{"stun:" + net.JoinHostPort(advertised, strconv.Itoa(port))},
		[]string{"0.0.0.0:" + strconv.Itoa(port)}, false, []string{}, nil
}

func freeUDPPort(preferred int) (int, error) {
	if preferred < 1 || preferred > 65535 {
		preferred = 0
	}
	listener, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4zero, Port: preferred})
	if err != nil {
		if preferred != DefaultLocalSTUNPort {
			return 0, err
		}
		listener, err = net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4zero, Port: 0})
		if err != nil {
			return 0, err
		}
	}
	port := listener.LocalAddr().(*net.UDPAddr).Port
	_ = listener.Close()
	return port, nil
}

func (t *teacherServer) createRoom(ctx context.Context, classroomID string) (protocol.CreateRoomResponse, error) {
	body, _ := json.Marshal(protocol.CreateRoomRequest{CodeEntryPolicy: protocol.CodeEntryOpen})
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, t.localOrigin+"/api/rooms", bytes.NewReader(body))
	if err != nil {
		return protocol.CreateRoomResponse{}, err
	}
	request.Header.Set("X-Uuu-Class-Control", t.controlToken)
	request.Header.Set("Origin", t.localOrigin)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")
	response, err := t.client.Do(request)
	if err != nil {
		return protocol.CreateRoomResponse{}, fmt.Errorf("create classroom room: %w", err)
	}
	defer response.Body.Close()
	payload, err := io.ReadAll(io.LimitReader(response.Body, 16*1024))
	if err != nil {
		return protocol.CreateRoomResponse{}, err
	}
	if response.StatusCode != http.StatusCreated {
		return protocol.CreateRoomResponse{}, fmt.Errorf("create classroom room: HTTP %d", response.StatusCode)
	}
	var created protocol.CreateRoomResponse
	if err = json.Unmarshal(payload, &created); err != nil {
		return protocol.CreateRoomResponse{}, fmt.Errorf("invalid room response: %w", err)
	}
	if created.RoomID == "" || created.HostToken == "" || created.InviteURL == "" {
		return protocol.CreateRoomResponse{}, errors.New("room response is incomplete")
	}
	return created, nil
}

func (t *teacherServer) close(ctx context.Context) error {
	if t == nil || t.server == nil {
		return nil
	}
	done := make(chan error, 1)
	go func() { done <- t.server.Close(ctx) }()
	select {
	case err := <-done:
		return err
	case <-time.After(5 * time.Second):
		return errors.New("teacher signaling service did not stop")
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (t *teacherServer) iceServers() []protocol.IceServer {
	return serverconfig.IceConfig(t.config).IceServers
}

func (t *teacherServer) natPredictionURLs() []string {
	return serverconfig.IceConfig(t.config).NatPredictionStunURLs
}
