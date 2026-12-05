package uuuclass

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
	"github.com/pion/webrtc/v4"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

type player struct {
	peer                     *Peer
	server                   *http.Server
	listener                 net.Listener
	token, origin            string
	mu                       sync.Mutex
	source, localID, offerID string
	offer                    *webrtc.SessionDescription
}

func newPlayer(peer *Peer) (*player, error) {
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	p := &player{peer: peer, listener: listener, token: opaqueID(), origin: "http://" + listener.Addr().String()}
	p.server = &http.Server{Handler: p, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 10 * time.Second, IdleTimeout: 30 * time.Second}
	go p.server.Serve(listener)
	return p, nil
}
func (p *player) URL() string { return p.origin + "/#" + p.token }
func (p *player) SetSource(id string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.source != id {
		p.source = id
		p.localID = "local_" + opaqueID()
		p.offerID = opaqueID()
		p.offer = nil
	}
}
func (p *player) Close() {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	p.server.Shutdown(ctx)
	p.listener.Close()
}
func (p *player) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Host != p.listener.Addr().String() {
		http.Error(w, "invalid local host", http.StatusForbidden)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if r.URL.Path == "/" && r.Method == "GET" {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; media-src blob:; connect-src 'self'; frame-ancestors *")
		io.WriteString(w, playerHTML)
		return
	}
	if r.URL.Path == "/player.js" && r.Method == "GET" {
		w.Header().Set("Content-Type", "application/javascript")
		io.WriteString(w, playerJS)
		return
	}
	if r.Header.Get("Authorization") != "Bearer "+p.token {
		http.Error(w, "local playback authorization required", http.StatusForbidden)
		return
	}
	if origin := r.Header.Get("Origin"); origin != "" && origin != p.origin {
		http.Error(w, "invalid local origin", http.StatusForbidden)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	if r.URL.Path == "/state" && r.Method == "GET" {
		p.mu.Lock()
		source := p.source
		p.mu.Unlock()
		json.NewEncoder(w).Encode(map[string]any{"source": source, "media": p.peer.Status()})
		return
	}
	if r.Method != "POST" {
		http.Error(w, "method not allowed", 405)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 64*1024+1))
	if err != nil || len(body) > 64*1024 {
		http.Error(w, "invalid playback request", 400)
		return
	}
	var data struct {
		Source string                    `json:"source"`
		Answer webrtc.SessionDescription `json:"answer"`
	}
	if len(body) > 0 && json.Unmarshal(body, &data) != nil {
		http.Error(w, "invalid playback body", 400)
		return
	}
	result := make(chan any, 1)
	p.peer.post(peerWork{run: func() {
		value, err := p.handle(r.URL.Path, data.Source, data.Answer)
		if err != nil {
			result <- map[string]any{"error": err.Error()}
		} else {
			result <- value
		}
	}})
	select {
	case value := <-result:
		json.NewEncoder(w).Encode(value)
	case <-r.Context().Done():
	case <-p.peer.ctx.Done():
		http.Error(w, "playback ended", 410)
	}
}
func (p *player) handle(method, source string, answer webrtc.SessionDescription) (any, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if source == "" || source != p.source {
		return nil, errors.New("stale playback source")
	}
	switch method {
	case "/offer":
		if p.offer == nil {
			var offer webrtc.SessionDescription
			var err error
			if p.peer.host != nil {
				offer, err = p.peer.host.PrepareLocalEdge(p.localID, p.offerID, false)
			} else {
				offer, err = p.peer.viewer.PrepareLocalEdge(source, p.localID, p.offerID, false)
			}
			if err != nil {
				return nil, err
			}
			p.offer = &offer
		}
		return map[string]any{"source": source, "offer": p.offer}, nil
	case "/answer":
		if answer.Type != webrtc.SDPTypeAnswer || strings.Contains(answer.SDP, "m=audio ") {
			return nil, errors.New("video-only answer required")
		}
		var err error
		if p.peer.host != nil {
			err = p.peer.host.SetAnswer(p.localID, answer, p.offerID)
		} else {
			err = p.peer.viewer.SetAnswer(p.localID, answer, p.offerID)
		}
		return map[string]bool{"accepted": err == nil}, err
	case "/frame":
		if edge := p.peer.connections[source]; edge != nil && edge.inbound && !edge.active {
			err := p.peer.write(protocol.RouteReadyMessage{Type: "route-ready", Revision: protocol.Int(edge.revision), Phase: "prepare"})
			if err != nil {
				return nil, err
			}
			p.peer.emit("media.firstFrame", map[string]any{"participantId": p.peer.participantID, "connectionId": source})
		}
		return map[string]bool{"accepted": true}, nil
	}
	return nil, errors.New("unknown playback operation")
}

const playerHTML = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>UUUCLASS 课堂画面</title><style>html,body{margin:0;width:100%;height:100%;background:#17191b;color:#d7dce0;font:14px 'Segoe UI',sans-serif}main{height:100%;display:grid;place-items:center}video{width:100%;height:100%;object-fit:contain}#state{position:fixed;left:16px;bottom:12px;background:#17191bd9;padding:6px 10px}video.pending{position:fixed;opacity:0;pointer-events:none}</style><main id="screen"></main><div id="state">等待课堂画面</div><script src="/player.js"></script></html>`
const playerJS = `'use strict';const token=location.hash.slice(1);history.replaceState(null,'',location.pathname);let current='',busy=false,connection=null;const status=document.getElementById('state'),screen=document.getElementById('screen');async function request(path,data){const response=await fetch(path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined});if(!response.ok)throw Error('播放服务不可用');const result=await response.json();if(result.error)throw Error(result.error);return result}async function tick(){if(busy)return;busy=true;try{const state=await request('/state');if(!state.source){status.textContent='等待课堂画面';return}if(state.source===current)return;const source=state.source,answer=await request('/offer',{source});const peer=new RTCPeerConnection({iceServers:[]}),video=document.createElement('video');video.autoplay=true;video.muted=true;video.playsInline=true;video.className='pending';screen.append(video);peer.ontrack=event=>{if(event.track.kind!=='video'){event.track.stop();return}video.srcObject=event.streams[0]||new MediaStream([event.track]);video.requestVideoFrameCallback(async()=>{try{await request('/frame',{source});const old=connection;connection=peer;current=source;screen.replaceChildren(video);video.className='';old?.close();status.textContent='课堂画面已连接'}catch(error){peer.close();video.remove();status.textContent=error.message}})};await peer.setRemoteDescription(answer.offer);await peer.setLocalDescription(await peer.createAnswer());if(peer.iceGatheringState!=='complete')await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('本地播放连接超时')),5000);peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==='complete'){clearTimeout(timer);resolve()}}});await request('/answer',{source,answer:peer.localDescription});current=source;peer.onconnectionstatechange=()=>{if(peer.connectionState==='failed'){current='';status.textContent='画面连接中断';peer.close()}}}catch(error){status.textContent=error.message}finally{busy=false}}setInterval(tick,500);tick();addEventListener('pagehide',()=>connection?.close());`
