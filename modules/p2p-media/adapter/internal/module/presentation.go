package module

import (
	"context"
	"crypto/rand"
	"embed"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"github.com/pion/webrtc/v4"
)

//go:embed presentation/*
var presentationAssets embed.FS

// presentationMedia is the narrow bridge from the isolated local Browser view
// to the preserved native media edge. The Browser never receives Go handles or
// Electron APIs; it only exchanges SDP and ICE with the loopback service.
type presentationMedia interface {
	Role() string
	PreparePresentation(sourceConnectionID, connectionID, offerID string) (webrtc.SessionDescription, error)
	AcceptPresentationAnswer(connectionID string, answer webrtc.SessionDescription, offerID string) error
	AddPresentationCandidate(connectionID string, candidate *webrtc.ICECandidateInit) error
	ClosePresentation(connectionID string)
	PresentationFirstFrame(connectionID string, width, height int)
	PresentationState(connectionID, state string)
}

type presentationMessage struct {
	Type         string                   `json:"type"`
	ConnectionID string                   `json:"connectionId"`
	SDP          string                   `json:"sdp,omitempty"`
	Candidate    *webrtc.ICECandidateInit `json:"candidate,omitempty"`
	Width        int                      `json:"width,omitempty"`
	Height       int                      `json:"height,omitempty"`
	State        string                   `json:"state,omitempty"`
}

type presentationServer struct {
	ctx    context.Context
	cancel context.CancelFunc
	http   *http.Server
	url    string
	token  string
	media  presentationMedia
	origin string
	logger *Logger

	mu            sync.Mutex
	connections   map[*presentationConnection]struct{}
	connectionSeq int
	current       string
	source        string
	closed        bool
}

type presentationConnection struct {
	server *presentationServer
	socket *websocket.Conn
	ctx    context.Context
	cancel context.CancelFunc
	mu     sync.Mutex
	write  sync.Mutex
}

func startPresentation(parent context.Context, manager *Manager, media presentationMedia) (*presentationServer, error) {
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, fmt.Errorf("presentation listener: %w", err)
	}
	port := listener.Addr().(*net.TCPAddr).Port
	token, err := presentationToken()
	if err != nil {
		_ = listener.Close()
		return nil, err
	}
	ctx, cancel := context.WithCancel(parent)
	server := &presentationServer{
		ctx: ctx, cancel: cancel, token: token, media: media,
		origin: "http://127.0.0.1:" + strconv.Itoa(port), logger: manager.logger,
		connections: make(map[*presentationConnection]struct{}),
	}
	server.url = server.origin + "/?token=" + url.QueryEscape(token)
	mux := http.NewServeMux()
	mux.HandleFunc("/", server.servePage)
	mux.HandleFunc("/app.js", server.serveAsset("presentation/app.js", "text/javascript; charset=utf-8"))
	mux.HandleFunc("/style.css", server.serveAsset("presentation/style.css", "text/css; charset=utf-8"))
	mux.HandleFunc("/favicon.ico", func(writer http.ResponseWriter, _ *http.Request) {
		writer.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("/ws", server.serveWebSocket)
	server.http = &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       30 * time.Second,
	}
	go func() {
		if serveErr := server.http.Serve(listener); serveErr != nil && !errors.Is(serveErr, http.ErrServerClosed) {
			server.logger.Slog().Warn("presentation server stopped", "error", serveErr)
		}
	}()
	go func() {
		<-ctx.Done()
		_ = server.http.Close()
	}()
	return server, nil
}

func presentationToken() (string, error) {
	buffer := make([]byte, 24)
	if _, err := rand.Read(buffer); err != nil {
		return "", err
	}
	return hex.EncodeToString(buffer), nil
}

func (s *presentationServer) servePage(writer http.ResponseWriter, request *http.Request) {
	if request.URL.Path != "/" {
		http.NotFound(writer, request)
		return
	}
	if request.URL.Query().Get("token") != s.token {
		http.Error(writer, "unauthorized", http.StatusUnauthorized)
		return
	}
	writer.Header().Set("Content-Type", "text/html; charset=utf-8")
	writer.Header().Set("Cache-Control", "no-store")
	writer.Header().Set("Content-Security-Policy",
		"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "+
			"connect-src 'self' ws://127.0.0.1:*; media-src 'self' blob:; frame-ancestors 'none'; "+
			"base-uri 'none'; form-action 'none'")
	writer.Header().Set("X-Frame-Options", "DENY")
	writer.Header().Set("X-Content-Type-Options", "nosniff")
	payload, err := presentationAssets.ReadFile("presentation/index.html")
	if err != nil {
		http.Error(writer, "presentation unavailable", http.StatusInternalServerError)
		return
	}
	_, _ = writer.Write(payload)
}

func (s *presentationServer) serveAsset(name, contentType string) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		payload, err := presentationAssets.ReadFile(name)
		if err != nil {
			http.NotFound(writer, request)
			return
		}
		writer.Header().Set("Content-Type", contentType)
		writer.Header().Set("Cache-Control", "no-store")
		writer.Header().Set("X-Content-Type-Options", "nosniff")
		_, _ = writer.Write(payload)
	}
}

func (s *presentationServer) serveWebSocket(writer http.ResponseWriter, request *http.Request) {
	if request.URL.Query().Get("token") != s.token {
		http.Error(writer, "unauthorized", http.StatusUnauthorized)
		return
	}
	if origin := request.Header.Get("Origin"); origin != s.origin {
		http.Error(writer, "origin not allowed", http.StatusForbidden)
		return
	}
	socket, err := websocket.Accept(writer, request, &websocket.AcceptOptions{
		OriginPatterns: []string{strings.TrimPrefix(s.origin, "http://")},
	})
	if err != nil {
		return
	}
	socket.SetReadLimit(256 * 1024)
	ctx, cancel := context.WithCancel(s.ctx)
	connection := &presentationConnection{server: s, socket: socket, ctx: ctx, cancel: cancel}
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		_ = socket.Close(websocket.StatusNormalClosure, "module closing")
		return
	}
	s.connections[connection] = struct{}{}
	s.connectionSeq++
	connectionID := "presentation_" + strconv.Itoa(s.connectionSeq)
	s.current = connectionID
	s.mu.Unlock()
	_ = connection.send(map[string]any{
		"type": "presentation.info", "role": s.media.Role(),
		"connectionId": connectionID, "state": "connected",
	})
	go s.prepare(connectionID)
	for {
		var message presentationMessage
		if err = wsjson.Read(ctx, socket, &message); err != nil {
			break
		}
		switch message.Type {
		case "answer":
			if message.ConnectionID != connectionID || message.SDP == "" {
				continue
			}
			if answerErr := s.media.AcceptPresentationAnswer(connectionID, webrtc.SessionDescription{
				Type: webrtc.SDPTypeAnswer, SDP: message.SDP,
			}, connectionID); answerErr != nil {
				s.logger.Slog().Warn("presentation answer rejected", "connection", connectionID, "error", answerErr)
			} else {
				s.logger.Slog().Info("presentation answer applied", "connection", connectionID)
			}
		case "candidate":
			if message.ConnectionID == connectionID && message.Candidate != nil {
				if candidateErr := s.media.AddPresentationCandidate(connectionID, message.Candidate); candidateErr != nil {
					s.logger.Slog().Warn("presentation candidate rejected", "connection", connectionID, "error", candidateErr)
				}
			}
		case "frame":
			s.mu.Lock()
			current := s.current == connectionID
			s.mu.Unlock()
			if !current {
				continue
			}
			s.logger.Slog().Info("presentation first frame", "connection", connectionID,
				"width", message.Width, "height", message.Height)
			s.media.PresentationFirstFrame(connectionID, message.Width, message.Height)
		case "state":
			s.mu.Lock()
			current := s.current == connectionID
			s.mu.Unlock()
			if current && message.State != "" {
				s.media.PresentationState(connectionID, message.State)
			}
		}
	}
	s.mu.Lock()
	delete(s.connections, connection)
	if s.current == connectionID {
		s.current = ""
	}
	s.mu.Unlock()
	s.media.ClosePresentation(connectionID)
	connection.cancel()
	_ = socket.Close(websocket.StatusNormalClosure, "presentation closed")
}

func (s *presentationServer) prepare(connectionID string) {
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return
	}
	source := s.source
	media := s.media
	s.mu.Unlock()
	offer, err := media.PreparePresentation(source, connectionID, connectionID)
	if err != nil {
		s.logger.Slog().Info("presentation waiting for source", "connection", connectionID, "error", err)
		s.broadcast(map[string]any{
			"type": "presentation.state", "state": "waiting",
			"message": "正在等待媒体源",
		})
		return
	}
	s.logger.Slog().Info("presentation offer ready", "connection", connectionID)
	s.broadcast(map[string]any{
		"type": "presentation.offer", "connectionId": connectionID,
		"sdp": map[string]any{"type": "offer", "sdp": offer.SDP},
	})
}

// attach recreates the presentation edge after a Viewer route change. The old
// Browser peer remains visible until the new peer reports its first decoded
// frame, so a route handoff does not blank the classroom picture first.
func (s *presentationServer) attach(sourceConnectionID string) {
	if s == nil {
		return
	}
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return
	}
	s.source = sourceConnectionID
	if len(s.connections) == 0 {
		s.mu.Unlock()
		return
	}
	s.connectionSeq++
	connectionID := "presentation_" + strconv.Itoa(s.connectionSeq)
	old := s.current
	s.current = connectionID
	s.mu.Unlock()
	if old != "" {
		s.broadcast(map[string]any{
			"type": "presentation.retiring", "connectionId": old,
			"nextConnectionId": connectionID,
		})
	}
	go s.prepare(connectionID)
}

func (s *presentationServer) sendCandidate(connectionID string, candidate *webrtc.ICECandidateInit) {
	if s == nil || candidate == nil {
		return
	}
	s.broadcast(map[string]any{
		"type": "presentation.candidate", "connectionId": connectionID,
		"candidate": candidate,
	})
}

func (s *presentationServer) sendState(connectionID, state string, extra map[string]any) {
	if s == nil {
		return
	}
	message := map[string]any{
		"type": "presentation.state", "connectionId": connectionID, "state": state,
	}
	for key, value := range extra {
		message[key] = value
	}
	s.broadcast(message)
}

func (s *presentationServer) broadcast(value any) {
	s.mu.Lock()
	connections := make([]*presentationConnection, 0, len(s.connections))
	for connection := range s.connections {
		connections = append(connections, connection)
	}
	s.mu.Unlock()
	for _, connection := range connections {
		_ = connection.send(value)
	}
}

func (s *presentationServer) Close() {
	if s == nil {
		return
	}
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return
	}
	s.closed = true
	connections := make([]*presentationConnection, 0, len(s.connections))
	for connection := range s.connections {
		connections = append(connections, connection)
	}
	s.connections = make(map[*presentationConnection]struct{})
	s.mu.Unlock()
	for _, connection := range connections {
		connection.cancel()
		_ = connection.socket.Close(websocket.StatusNormalClosure, "module closing")
	}
	s.cancel()
	_ = s.http.Close()
}

func (c *presentationConnection) send(value any) error {
	c.write.Lock()
	defer c.write.Unlock()
	return wsjson.Write(c.ctx, c.socket, value)
}

func presentationURL(server *presentationServer) string {
	if server == nil {
		return ""
	}
	return server.url
}

func isPresentationConnectionID(connectionID string) bool {
	return strings.HasPrefix(connectionID, "presentation_")
}
