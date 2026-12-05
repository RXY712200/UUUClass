package module

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
	"github.com/coder/websocket"
)

// signalClient is one authenticated room-signaling socket. It uses the
// upstream wire schemas and message decoder unchanged; it is not a second
// signaling protocol.
type signalClient struct {
	ctx    context.Context
	cancel context.CancelFunc
	conn   *websocket.Conn
	origin string

	writeMu sync.Mutex
	handler func(protocol.ServerMessage)

	closed    chan struct{}
	closeOnce sync.Once
	work      chan protocol.ServerMessage
}

func dialSignaling(parent context.Context, endpoint, origin string, httpClient *http.Client, handler func(protocol.ServerMessage)) (*signalClient, error) {
	parsed, err := url.Parse(endpoint)
	if err != nil || parsed.Host == "" {
		return nil, errors.New("teacher endpoint is invalid")
	}
	scheme := "ws"
	if parsed.Scheme == "https" {
		scheme = "wss"
	} else if parsed.Scheme != "http" {
		return nil, errors.New("teacher endpoint must use http or https")
	}
	signalURL := scheme + "://" + parsed.Host + "/signal"
	ctx, cancel := context.WithCancel(parent)
	conn, _, err := websocket.Dial(ctx, signalURL, &websocket.DialOptions{
		HTTPClient: httpClient,
		HTTPHeader: http.Header{"Origin": []string{origin}},
	})
	if err != nil {
		cancel()
		return nil, fmt.Errorf("signaling connection failed: %w", err)
	}
	conn.SetReadLimit(protocol.MaxSignalBytes + 8*1024)
	client := &signalClient{
		ctx: ctx, cancel: cancel, conn: conn, origin: origin,
		handler: handler, closed: make(chan struct{}), work: make(chan protocol.ServerMessage, 256),
	}
	go client.dispatchLoop()
	go client.readLoop()
	return client, nil
}

func (c *signalClient) readLoop() {
	defer c.close()
	for {
		kind, payload, err := c.conn.Read(c.ctx)
		if err != nil {
			return
		}
		if kind != websocket.MessageText {
			continue
		}
		message, err := protocol.DecodeServerMessage(payload)
		if err != nil {
			// A malformed server message is a protocol failure. Do not guess at
			// partial fields or continue with an unknown state transition.
			return
		}
		select {
		case c.work <- message:
		case <-c.ctx.Done():
			return
		default:
			return // bounded overload closes this connection instead of spawning workers
		}
	}
}

func (c *signalClient) send(value any) error {
	encoded, err := json.Marshal(value)
	if err != nil {
		return err
	}
	if len(encoded) > protocol.MaxSignalBytes {
		return errors.New("outgoing signaling message exceeds the upstream bound")
	}
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	return c.conn.Write(c.ctx, websocket.MessageText, encoded)
}

func (c *signalClient) close() {
	c.closeOnce.Do(func() {
		c.cancel()
		_ = c.conn.Close(websocket.StatusNormalClosure, "module closing")
		close(c.closed)
	})
}

func (c *signalClient) done() <-chan struct{} { return c.closed }

func (c *signalClient) sendSignal(targetPeerID string, payload protocol.SignalPayload) error {
	return c.send(protocol.ClientSignalMessage{
		Type: "signal", TargetPeerID: targetPeerID, Payload: payload,
	})
}

func (c *signalClient) sendDescription(targetPeerID, connectionID string, description *protocol.SessionDescription, punched bool) error {
	return c.sendSignal(targetPeerID, protocol.SignalPayload{
		Kind: "description", ConnectionID: connectionID,
		Description: description, Punched: punched,
	})
}

func (c *signalClient) sendCandidate(targetPeerID, connectionID string, candidate *protocol.IceCandidate) error {
	return c.sendSignal(targetPeerID, protocol.SignalPayload{
		Kind: "candidate", ConnectionID: connectionID, Candidate: candidate,
	})
}

func (c *signalClient) sendPunch(targetPeerID, connectionID string, punch *protocol.PunchSignal) error {
	return c.sendSignal(targetPeerID, protocol.SignalPayload{
		Kind: "punch", ConnectionID: connectionID, Punch: punch,
	})
}

func waitTCP(ctx context.Context, endpoint string, timeout time.Duration) error {
	parsed, err := url.Parse(endpoint)
	if err != nil || parsed.Host == "" {
		return errors.New("endpoint is invalid")
	}
	deadline := time.Now().Add(timeout)
	for {
		if time.Now().After(deadline) {
			return errors.New("teacher endpoint did not become reachable")
		}
		dialer := net.Dialer{Timeout: 500 * time.Millisecond}
		connection, err := dialer.DialContext(ctx, "tcp", parsed.Host)
		if err == nil {
			_ = connection.Close()
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(100 * time.Millisecond):
		}
	}
}

func normalizeOrigin(raw string) (string, error) {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Scheme == "" || parsed.Host == "" || parsed.User != nil {
		return "", errors.New("origin is invalid")
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return "", errors.New("origin must use http or https")
	}
	if parsed.Path != "" && parsed.Path != "/" {
		return "", errors.New("origin must not contain a path")
	}
	return parsed.Scheme + "://" + parsed.Host, nil
}

func (c *signalClient) dispatchLoop() {
	for {
		select {
		case <-c.ctx.Done():
			return
		case message := <-c.work:
			if c.handler != nil {
				c.handler(message)
			}
		}
	}
}
