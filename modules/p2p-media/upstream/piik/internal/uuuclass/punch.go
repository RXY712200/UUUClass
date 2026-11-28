package uuuclass

// Coordination follows src/client/native/native-punch.ts. Socket preparation,
// prediction, authenticated probing and expiry remain owned by mediaedge.
import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"github.com/TNTcraftHIM/Piik/internal/app/mediaedge"
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
	"github.com/pion/webrtc/v4"
	"strings"
	"time"
)

type punchWork struct {
	preparation                  *mediaedge.PunchPreparation
	close                        func()
	timer                        *time.Timer
	prediction                   *mediaedge.PunchPrediction
	local, remote                *bool
	started, finished, committed bool
}

func (w *punchWork) Close() {
	if w.timer != nil {
		w.timer.Stop()
	}
	if !w.committed && w.preparation != nil {
		w.close()
	}
	w.finished = true
}
func (p *Peer) punchServers() []webrtc.ICEServer {
	if len(p.ice.NatPredictionStunURLs) != 2 {
		return nil
	}
	aux := p.ice.NatPredictionStunURLs
	var base string
	for _, server := range nativeICE(p.ice) {
		for _, u := range server.URLs {
			if strings.HasPrefix(u, "stun:") && u != aux[0] && u != aux[1] {
				if base == "" || strings.HasSuffix(u, ":3478") {
					base = u
				}
			}
		}
	}
	if base == "" || aux[0] == aux[1] {
		return nil
	}
	return []webrtc.ICEServer{{URLs: []string{base, aux[0], aux[1]}}}
}
func (p *Peer) newPunch(edge *connection, secret string) (*punchWork, error) {
	servers := p.punchServers()
	if len(servers) == 0 {
		return nil, errors.New("three configured survey destinations required")
	}
	var preparation *mediaedge.PunchPreparation
	var err error
	if p.host != nil {
		preparation, err = p.host.BeginPunch(edge.id, servers, secret)
	} else {
		source := edge.source
		if edge.inbound {
			source = ""
		}
		preparation, err = p.viewer.BeginPunch(edge.id, source, servers, secret)
	}
	if err != nil {
		return nil, err
	}
	w := &punchWork{preparation: preparation, close: func() {
		if p.host != nil {
			p.host.ClosePunch(edge.id)
		} else {
			p.viewer.ClosePunch(edge.id)
		}
	}}
	edge.punch = w
	w.timer = time.AfterFunc(3500*time.Millisecond, func() {
		p.post(peerWork{run: func() {
			if p.connections[edge.id] == edge && edge.punch == w && !w.finished {
				p.finishPunch(edge, false)
			}
		}})
	})
	return w, nil
}
func (p *Peer) beginSenderPunch(edge *connection) bool {
	var secret [32]byte
	if _, err := rand.Read(secret[:]); err != nil {
		return false
	}
	key := hex.EncodeToString(secret[:])
	w, err := p.newPunch(edge, key)
	if err != nil {
		return false
	}
	go func() {
		prediction, _ := w.preparation.Prepare()
		p.post(peerWork{run: func() {
			if p.connections[edge.id] != edge || w.finished {
				return
			}
			w.prediction = prediction
			if prediction == nil {
				p.finishPunch(edge, false)
			} else {
				p.startPunch(edge)
			}
		}})
	}()
	if p.signal(edge.child, edge.id, protocol.SignalPayload{Kind: "punch", Punch: &protocol.PunchSignal{Phase: "prepare", Secret: key}}) != nil {
		p.finishPunch(edge, false)
	}
	return true
}
func wirePrediction(v *mediaedge.PunchPrediction) *protocol.PunchPrediction {
	if v == nil {
		return nil
	}
	return &protocol.PunchPrediction{Address: v.Address, Port: v.Port, Step: v.Step}
}
func nativePrediction(v *protocol.PunchPrediction) mediaedge.PunchPrediction {
	return mediaedge.PunchPrediction{Address: v.Address, Port: v.Port, Step: v.Step}
}
func (p *Peer) acceptPunch(from string, payload protocol.SignalPayload) error {
	edge := p.connections[payload.ConnectionID]
	if edge == nil || payload.Punch == nil {
		return nil
	}
	expected := edge.child
	if edge.inbound {
		expected = edge.parent
	}
	if from != expected {
		return errors.New("punch sender does not own connection")
	}
	s := payload.Punch
	if edge.inbound && s.Phase == "prepare" {
		if edge.punch != nil {
			return nil
		}
		w, err := p.newPunch(edge, s.Secret)
		if err != nil {
			return p.signal(from, edge.id, protocol.SignalPayload{Kind: "punch", Punch: &protocol.PunchSignal{Phase: "ready"}})
		}
		go func() {
			prediction, _ := w.preparation.Prepare()
			p.post(peerWork{run: func() {
				if p.connections[edge.id] != edge || w.finished {
					return
				}
				w.prediction = prediction
				p.signal(from, edge.id, protocol.SignalPayload{Kind: "punch", Punch: &protocol.PunchSignal{Phase: "ready", Prediction: wirePrediction(prediction)}})
				if prediction == nil {
					p.finishPunch(edge, false)
				}
			}})
		}()
		return nil
	}
	w := edge.punch
	if w == nil || w.finished {
		return nil
	}
	if !edge.inbound && s.Phase == "ready" {
		if w.remote != nil || w.started {
			return nil
		}
		if s.Prediction == nil {
			p.finishPunch(edge, false)
			return nil
		}
		remote := nativePrediction(s.Prediction)
		edge.remotePrediction = &remote
		p.startPunch(edge)
	} else if edge.inbound && s.Phase == "start" && s.Prediction != nil && !w.started {
		p.runPunch(edge, nativePrediction(s.Prediction))
	} else if !edge.inbound && s.Phase == "complete" && w.started && s.Connected != nil {
		v := *s.Connected
		w.remote = &v
		p.completePunch(edge)
	}
	return nil
}
func (p *Peer) startPunch(edge *connection) {
	w := edge.punch
	if w.finished || w.started || w.prediction == nil || edge.remotePrediction == nil {
		return
	}
	if p.signal(edge.child, edge.id, protocol.SignalPayload{Kind: "punch", Punch: &protocol.PunchSignal{Phase: "start", Prediction: wirePrediction(w.prediction)}}) != nil {
		p.finishPunch(edge, false)
		return
	}
	p.runPunch(edge, *edge.remotePrediction)
}
func (p *Peer) runPunch(edge *connection, remote mediaedge.PunchPrediction) {
	w := edge.punch
	w.started = true
	go func() {
		ok := w.preparation.Run(remote)
		p.post(peerWork{run: func() {
			if p.connections[edge.id] != edge || w.finished {
				return
			}
			w.local = &ok
			if edge.inbound {
				p.signal(edge.parent, edge.id, protocol.SignalPayload{Kind: "punch", Punch: &protocol.PunchSignal{Phase: "complete", Connected: &ok}})
				if !ok {
					p.finishPunch(edge, false)
				}
			} else {
				p.completePunch(edge)
			}
		}})
	}()
}
func (p *Peer) completePunch(edge *connection) {
	w := edge.punch
	if (w.local != nil && !*w.local) || (w.remote != nil && !*w.remote) {
		p.finishPunch(edge, false)
	} else if w.local != nil && w.remote != nil {
		p.finishPunch(edge, true)
	}
}
func (p *Peer) finishPunch(edge *connection, ok bool) {
	w := edge.punch
	if w == nil || w.finished {
		return
	}
	w.finished = true
	if w.timer != nil {
		w.timer.Stop()
	}
	if !ok {
		w.close()
	}
	if !edge.inbound {
		if ok {
			w.committed = true
		}
		if err := p.offer(edge, ok); err != nil {
			p.closeConnection(edge.id)
		}
	}
}
func (p *Peer) receiverPunchReady(id string) bool {
	edge := p.connections[id]
	if edge == nil || edge.punch == nil {
		return false
	}
	w := edge.punch
	if w.finished || w.local == nil || !*w.local {
		return false
	}
	w.committed = true
	w.finished = true
	if w.timer != nil {
		w.timer.Stop()
	}
	return true
}
