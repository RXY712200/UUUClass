(() => {
  "use strict";

  const token = new URLSearchParams(location.search).get("token") || "";
  const elements = {
    video: document.getElementById("screen"),
    empty: document.getElementById("empty-state"),
    emptyTitle: document.getElementById("empty-title"),
    emptyDetail: document.getElementById("empty-detail"),
    resolution: document.getElementById("resolution"),
    badge: document.getElementById("live-badge"),
    liveText: document.getElementById("live-text"),
    roleLine: document.getElementById("role-line"),
    roleValue: document.getElementById("role-value"),
    playback: document.getElementById("playback-value"),
    connection: document.getElementById("connection-value"),
    relay: document.getElementById("relay-value"),
    hint: document.getElementById("hint"),
  };

  let socket = null;
  let socketAttempt = 0;
  let active = null;
  let candidateSequence = 0;
  const pendingCandidates = new Map();
  const frameSent = new Set();
  const pcById = new Map();
  const videosById = new Map();

  function setBadge(state, text) {
    elements.badge.dataset.state = state;
    elements.liveText.textContent = text;
  }

  function setEmpty(title, detail, spinner = true) {
    elements.empty.classList.remove("hidden");
    elements.emptyTitle.textContent = title;
    elements.emptyDetail.textContent = detail;
    const old = elements.empty.querySelector(".spinner");
    if (spinner && !old) {
      const value = document.createElement("span");
      value.className = "spinner";
      value.setAttribute("aria-hidden", "true");
      elements.empty.prepend(value);
    }
    if (!spinner && old) old.remove();
  }

  function setPlaying(width, height) {
    elements.empty.classList.add("hidden");
    elements.video.classList.add("visible");
    elements.playback.textContent = "正在播放";
    elements.resolution.textContent = width && height ? `${width} × ${height}` : "原始编码流";
    elements.resolution.classList.add("visible");
    setBadge("live", "画面已接收");
  }

  function send(value) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(value));
    return true;
  }

  function queueCandidate(connectionId, candidate) {
    if (!pendingCandidates.has(connectionId)) pendingCandidates.set(connectionId, []);
    pendingCandidates.get(connectionId).push(candidate);
  }

  async function addCandidate(connectionId, candidate) {
    const pc = pcById.get(connectionId);
    if (!pc) {
      queueCandidate(connectionId, candidate);
      return;
    }
    try {
      await pc.addIceCandidate(candidate);
    } catch (_) {
      // A stale candidate belongs to a retired generation. ICE state owns
      // transport failure; one rejected candidate does not end playback.
    }
  }

  function firstFrame(connectionId, video) {
    const report = () => {
      if (frameSent.has(connectionId)) return;
      frameSent.add(connectionId);
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      send({ type: "frame", connectionId, width, height });
      activate(connectionId, video);
    };
    if (typeof video.requestVideoFrameCallback === "function") {
      video.requestVideoFrameCallback(() => report());
    } else {
      const check = () => {
        if (video.videoWidth > 0) report();
        else requestAnimationFrame(check);
      };
      check();
    }
  }

  function activate(connectionId, video) {
    if (!video || !video.srcObject) return;
    const previous = active;
    elements.video.srcObject = video.srcObject;
    elements.video.play().catch(() => {});
    const width = video.videoWidth || 0;
    const height = video.videoHeight || 0;
    setPlaying(width, height);
    active = { connectionId, video, pc: pcById.get(connectionId) || null };
    if (previous && previous.connectionId !== connectionId) {
      const oldPc = pcById.get(previous.connectionId);
      pcById.delete(previous.connectionId);
      videosById.delete(previous.connectionId);
      if (oldPc) oldPc.close();
      previous.video.remove();
      elements.connection.textContent = "已切换到新上游";
      send({ type: "state", connectionId, state: "recovered" });
    } else {
      elements.connection.textContent = "已连接";
    }
  }

  async function acceptOffer(connectionId, description) {
    if (!connectionId || !description || !description.sdp) return;
    if (pcById.has(connectionId)) return;
    setBadge("connecting", "建立媒体连接");
    elements.playback.textContent = "协商中";
    elements.connection.textContent = "协商中";
    const pc = new RTCPeerConnection({ iceServers: [] });
    pcById.set(connectionId, pc);
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        send({ type: "candidate", connectionId, candidate: event.candidate.toJSON() });
      }
    };
    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === "connected") {
        elements.connection.textContent = "已连接";
        setBadge(active?.connectionId === connectionId ? "live" : "connecting",
          active?.connectionId === connectionId ? "画面已接收" : "已连接，等待画面");
      } else if (state === "failed") {
        elements.connection.textContent = "连接失败";
        setBadge("error", "连接失败");
        send({ type: "state", connectionId, state: "failed" });
      } else if (state === "disconnected") {
        elements.connection.textContent = "连接中断，正在恢复";
        setBadge("connecting", "连接中断");
        send({ type: "state", connectionId, state: "interrupted" });
      }
    };
    const video = document.createElement("video");
    video.autoplay = true;
    video.muted = true;
    video.playsInline = true;
    video.className = "next-video";
    video.style.position = "fixed";
    video.style.left = "-10000px";
    video.style.width = "2px";
    video.style.height = "2px";
    document.body.appendChild(video);
    video.addEventListener("canplay", () => {
      send({ type: "state", connectionId, state: "decoder-ready" });
    }, { once: true });
    videosById.set(connectionId, video);
    pc.ontrack = (event) => {
      const stream = event.streams[0] || new MediaStream([event.track]);
      video.srcObject = stream;
      video.play().catch(() => {});
      firstFrame(connectionId, video);
    };
    try {
      await pc.setRemoteDescription(new RTCSessionDescription(description));
      const queued = pendingCandidates.get(connectionId) || [];
      pendingCandidates.delete(connectionId);
      for (const candidate of queued) {
        try { await pc.addIceCandidate(candidate); } catch (_) { /* stale input */ }
      }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      send({ type: "answer", connectionId, sdp: answer.sdp });
    } catch (_) {
      elements.connection.textContent = "媒体协商失败";
      setBadge("error", "媒体协商失败");
      send({ type: "state", connectionId, state: "failed" });
    }
  }

  function connect() {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const url = `${scheme}://${location.host}/ws?token=${encodeURIComponent(token)}`;
    socket = new WebSocket(url);
    socket.onopen = () => {
      socketAttempt = 0;
      setBadge("connecting", "等待媒体");
      elements.connection.textContent = "本地控制已连接";
    };
    socket.onmessage = (event) => {
      let message;
      try { message = JSON.parse(event.data); } catch (_) { return; }
      switch (message.type) {
        case "presentation.info":
          elements.roleLine.textContent = message.role === "host"
            ? "教师屏幕预览（本机）"
            : "学生观看端（教师端分配上游）";
          elements.roleValue.textContent = message.role === "host" ? "教师" : "学生";
          if (message.role === "host") {
            elements.relay.textContent = "教师端发布源";
            elements.hint.textContent = "本页面只接收本机原生媒体管线的本地预览流，不访问外部网络。";
          }
          break;
        case "presentation.offer":
          acceptOffer(message.connectionId, message.sdp);
          break;
        case "presentation.candidate":
          if (message.candidate) addCandidate(message.connectionId, message.candidate);
          break;
        case "presentation.retiring":
          elements.connection.textContent = "切换上游中，保留当前画面";
          setBadge("connecting", "切换上游");
          break;
        case "presentation.state":
          if (message.state === "waiting") {
            setEmpty(message.message || "正在等待媒体源", "教师开始共享后，画面会自动出现。");
            setBadge("connecting", "等待画面");
          } else if (message.state === "connected") {
            elements.connection.textContent = "本地预览已连接";
          } else if (message.state === "playing") {
            setPlaying(message.width || 0, message.height || 0);
          }
          break;
        default:
          break;
      }
    };
    socket.onclose = () => {
      if (socketAttempt >= 20) {
        setBadge("error", "本地播放组件已断开");
        setEmpty("本地播放组件已断开", "请重新打开模块提供的播放地址。", false);
        return;
      }
      socketAttempt += 1;
      setBadge("connecting", "重新连接本地组件");
      window.setTimeout(connect, Math.min(1000 * socketAttempt, 5000));
    };
    socket.onerror = () => {
      // close drives bounded reconnect.
    };
  }

  window.addEventListener("beforeunload", () => {
    if (socket) socket.close();
    for (const pc of pcById.values()) pc.close();
  });

  if (!token) {
    setBadge("error", "缺少访问令牌");
    setEmpty("无法打开播放组件", "地址缺少模块访问令牌。", false);
    return;
  }
  connect();
})();
