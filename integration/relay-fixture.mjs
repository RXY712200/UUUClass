// Local relay fixture for the C.2 join path.
//
// Production selection is frp v0.72.0 (Apache-2.0), documented in
// docs/C2-JOIN.md; no vendor binary is bundled or deployed. This fixture
// implements the same smallest reverse-tunnel topology for loopback proof:
//
//   teacher agent ---- outbound control ----> relay
//   relay <---- student connections (public port)
//   teacher TLS Socket.IO server bound to 127.0.0.1 only
//
// A student connection is paired with a teacher data connection that the agent
// opens outbound after an `open` message; payload bytes are forwarded verbatim,
// so the teacher's TLS terminates in the teacher process and the relay only
// sees ciphertext.
import net from "node:net";
import { randomUUID } from "node:crypto";

const MAX_LINE = 4096;

function readLine(socket, limit = MAX_LINE) {
  return new Promise((resolve, reject) => {
    let buffer = "";
    const onData = (chunk) => {
      buffer += chunk.toString("utf8");
      const end = buffer.indexOf("\n");
      if (end === -1) {
        if (buffer.length > limit) finish(Error("relay handshake too large"));
        return;
      }
      finish(null, buffer.slice(0, end));
    };
    const onError = (error) => finish(error);
    const onClose = () => finish(Error("relay connection closed during handshake"));
    function finish(error, value) {
      socket.off("data", onData);
      socket.off("error", onError);
      socket.off("close", onClose);
      socket.pause();
      if (error) reject(error);
      else resolve(value);
    }
    socket.on("data", onData);
    socket.on("error", onError);
    socket.on("close", onClose);
  });
}

function sendLine(socket, value) {
  socket.write(JSON.stringify(value) + "\n");
}

function pipe(left, right) {
  left.pipe(right);
  right.pipe(left);
  const close = () => {
    left.destroy();
    right.destroy();
  };
  left.on("close", close);
  right.on("close", close);
  left.on("error", close);
  right.on("error", close);
}

export async function startRelay({
  routes,
  host = "127.0.0.1",
  maxStreams = 160,
  pendingTimeoutMs = 8000,
} = {}) {
  // routes: { [routeId]: { token, expiresAt? } }
  const registry = new Map();
  for (const [routeId, config] of Object.entries(routes || {}))
    registry.set(routeId, {
      token: config.token,
      expiresAt: config.expiresAt || 0,
      control: null,
      pending: new Map(),
      streams: new Set(),
      active: 0,
    });
  const controlSockets = new Set();
  const publicSockets = new Set();
  let closed = false;

  function routeAvailable(entry) {
    if (!entry) return false;
    if (entry.expiresAt && Date.now() > entry.expiresAt) return false;
    return !!entry.control;
  }

  const controlServer = net.createServer((socket) => {
    controlSockets.add(socket);
    socket.on("close", () => controlSockets.delete(socket));
    socket.on("error", () => {});
    readLine(socket)
      .then((line) => {
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          socket.destroy();
          return;
        }
        if (message?.type === "register") {
          const entry = registry.get(message.route);
          if (
            !entry ||
            entry.token !== message.token ||
            (entry.expiresAt && Date.now() > entry.expiresAt)
          ) {
            sendLine(socket, { type: "register-denied", reason: "unauthorized-route" });
            socket.destroy();
            return;
          }
          // Stale route fencing: a new registration replaces the old control
          // link and drops its pending students.
          if (entry.control) entry.control.destroy();
          for (const pending of entry.pending.values()) pending.socket.destroy();
          entry.pending.clear();
          // A lost or replaced teacher route must not leave student streams
          // alive against a stale tunnel.
          for (const stream of entry.streams) stream.destroy();
          entry.streams.clear();
          entry.control = socket;
          sendLine(socket, {
            type: "registered",
            route: message.route,
            expiresAt: entry.expiresAt,
          });
          socket.on("close", () => {
            if (entry.control === socket) {
              entry.control = null;
              for (const stream of entry.streams) stream.destroy();
              entry.streams.clear();
              for (const pending of entry.pending.values()) pending.socket.destroy();
              entry.pending.clear();
            }
          });
          socket.on("data", (chunk) => {
            for (const raw of chunk.toString("utf8").split("\n")) {
              if (!raw.trim()) continue;
              let command;
              try {
                command = JSON.parse(raw);
              } catch {
                continue;
              }
              if (command?.type === "ping") sendLine(socket, { type: "pong" });
            }
          });
          return;
        }
        if (message?.type === "close") {
          const entry = registry.get(message.route);
          const pending = entry?.pending.get(message.streamId);
          if (pending) {
            clearTimeout(pending.timer);
            entry.pending.delete(message.streamId);
            pending.socket.destroy();
          }
          return;
        }
        if (message?.type === "attach") {
          const entry = registry.get(message.route);
          if (!entry || entry.token !== message.token) {
            socket.destroy();
            return;
          }
          const pending = entry.pending.get(message.streamId);
          if (!pending) {
            socket.destroy();
            return;
          }
          entry.pending.delete(message.streamId);
          clearTimeout(pending.timer);
          if (entry.pending.size + entry.active >= maxStreams + 1) {
            pending.socket.destroy();
            socket.destroy();
            return;
          }
          entry.active += 1;
          entry.streams.add(pending.socket);
          entry.streams.add(socket);
          const release = () => {
            entry.active = Math.max(0, entry.active - 1);
            entry.streams.delete(pending.socket);
            entry.streams.delete(socket);
          };
          socket.on("close", release);
          pending.socket.on("close", release);
          pipe(pending.socket, socket);
          return;
        }
        socket.destroy();
      })
      .catch(() => socket.destroy());
  });

  const publicServer = net.createServer((socket) => {
    publicSockets.add(socket);
    socket.on("close", () => publicSockets.delete(socket));
    socket.on("error", () => {});
    // The public port serves exactly one route; a student connection with no
    // live registered teacher is refused, never held.
    const entry = [...registry.values()].find((candidate) => routeAvailable(candidate));
    if (!entry) {
      socket.destroy();
      return;
    }
    if (entry.pending.size + entry.active >= maxStreams) {
      socket.destroy();
      return;
    }
    const streamId = randomUUID();
    const timer = setTimeout(() => {
      entry.pending.delete(streamId);
      socket.destroy();
    }, pendingTimeoutMs);
    timer.unref?.();
    entry.pending.set(streamId, { socket, timer });
    sendLine(entry.control, { type: "open", streamId });
  });

  await new Promise((resolve, reject) => {
    controlServer.once("error", reject);
    controlServer.listen(0, host, () => {
      controlServer.removeListener("error", reject);
      resolve();
    });
  });
  await new Promise((resolve, reject) => {
    publicServer.once("error", reject);
    publicServer.listen(0, host, () => {
      publicServer.removeListener("error", reject);
      resolve();
    });
  });

  return {
    controlPort: controlServer.address().port,
    publicPort: publicServer.address().port,
    host,
    routes: registry,
    async close() {
      if (closed) return;
      closed = true;
      for (const socket of controlSockets) socket.destroy();
      for (const socket of publicSockets) socket.destroy();
      await new Promise((resolve) => controlServer.close(() => resolve()));
      await new Promise((resolve) => publicServer.close(() => resolve()));
    },
  };
}

export async function startRelayAgent({
  relayHost = "127.0.0.1",
  controlPort,
  route,
  token,
  targetHost = "127.0.0.1",
  targetPort,
  retryMs = 250,
}) {
  let closed = false;
  let control = null;
  let reconnectTimer = null;
  let paused = false;

  function scheduleReconnect() {
    if (closed || paused || reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectControl();
    }, retryMs);
    reconnectTimer.unref?.();
  }

  function connectControl() {
    if (closed || paused) return;
    const socket = net.connect(controlPort, relayHost);
    control = socket;
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      if (control === socket) control = null;
      scheduleReconnect();
    });
    sendLineAfterRegister(socket);
  }

  function sendLineAfterRegister(socket) {
    socket.on("connect", () => {
      sendLine(socket, { type: "register", route, token });
    });
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let index;
      while ((index = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        if (!line.trim()) continue;
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        if (message?.type === "register-denied") {
          closed = true;
          socket.destroy();
          return;
        }
        if (message?.type === "open") handleOpen(message.streamId);
      }
    });
  }

  function handleOpen(streamId) {
    const target = net.connect(targetPort, targetHost);
    target.on("error", () => {
      target.destroy();
      if (control) sendLine(control, { type: "close", route, token, streamId });
    });
    target.on("connect", () => {
      const data = net.connect(controlPort, relayHost);
      data.on("error", () => {
        data.destroy();
        target.destroy();
      });
      data.on("connect", () => {
        sendLine(data, { type: "attach", route, token, streamId });
        pipe(target, data);
      });
    });
  }

  connectControl();

  return {
    get connected() {
      return !!control && !control.destroyed;
    },
    // Simulates losing the outbound relay link without stopping the teacher.
    disconnect() {
      paused = true;
      if (control) control.destroy();
      control = null;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
    },
    resume() {
      if (closed) return;
      paused = false;
      connectControl();
    },
    close() {
      closed = true;
      paused = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
      if (control) control.destroy();
      control = null;
    },
  };
}
