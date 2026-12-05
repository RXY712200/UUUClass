"use strict";
// Teacher media control plane for the native client.
//
// The classroom media authority (`ClassroomMedia`), the teacher server link, the
// screen encoder source and the student receiver are the existing portable
// implementations. The Electron build wired them to renderer IPC; here the same
// objects are wired to the framed native channel and to a bounded heartbeat, with
// no change to the server protocol or to the teacher authority.
//
// Real capture needs the packaged media runtime (LGPL FFmpeg with the Media
// Foundation encoder) and real RTC publication needs the owner's licensed
// provider profile; when either is absent the control plane reports an explicit
// reason instead of pretending a broadcast exists.
const os = require("node:os");
const { prepareRuntime } = require("./media-runtime.cjs");

const MEDIA_MODULES = {
  coordinator: "./app/integration/media/coordinator.mjs",
  windowsHost: "./app/integration/media/windows-host.mjs",
  formal: "./app/integration/media/formal-client-runtime.mjs",
};

function clampIdle(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(value, 24 * 60 * 60);
}

async function createTeacherMedia({
  service,
  diagnostics,
  authority,
  transportHost = null,
  profile = null,
  send,
  overrides = {},
}) {
  // Prepare the packaged runtime environment before the local-screen-media modules
  // are imported: their shipping flag is read at module load time.
  let runtime = prepareRuntime({});
  const runtimeAuto=require("./runtime-auto.cjs").automaticRuntime({onReady:async()=>{runtime=prepareRuntime({});}});
  const usingRealSource = !overrides.source;
  const load = async (key, path) => (overrides.modules?.[key] ? overrides.modules[key] : await import(path));
  const { ClassroomMedia } = await load("coordinator", MEDIA_MODULES.coordinator);
  const { TeacherScreenSource } = await load("windowsHost", MEDIA_MODULES.windowsHost);
  const { createFormalTeacherLink, formalReadiness } = await load("formal", MEDIA_MODULES.formal);

  const idle = { seconds: 0, at: 0 };
  const idleSeconds = overrides.idleSeconds || (() => idle.seconds);
  let source = overrides.source || null;
  if (!source) {
    try {
      source = new TeacherScreenSource();
    } catch (error) {
      diagnostics.log("warn", "media", "source-unavailable", { error: error.message });
      source = null;
    }
  }

  let server = overrides.server || null;
  let mode = overrides.mode || "no-room";
  let reason = "";
  if (profile?.mode === "volcengine-vps" || overrides.mode === "formal") {
    mode = "formal";
    const formal = formalReadiness(profile || {}, {
      transportReady: !!transportHost,
      grantPortReady: !!transportHost,
      // Receiver capability is evaluated separately on each student host.
      sdkReady: overrides.sdkReady ?? (runtime.hasReceiver && runtime.hasSdk),
    });
    if (server) {
      // Injected test or pre-built link.
    } else if (formal.missing.every((item) => item === "pinned receiver SDK") && transportHost?.transport) {
      try {
        server = createFormalTeacherLink({ transport: transportHost.transport, profile });
      } catch (error) {
        server = null;
        reason = "正式媒体未就绪：" + String(error.message || error);
      }
    } else {
      reason = "正式媒体未就绪：" + (formal.missing?.join("、") || "缺少媒体服务配置");
    }
  } else if (!server) {
    reason = "未配置正式媒体服务器；可继续使用课堂与作业";
  }

  const media = new ClassroomMedia({
    classroom: service,
    server,
    source,
    idleSeconds,
    mode,
    now: overrides.now,
    appIdPool: profile?.appIdPool || [],
    log: (entry) => {
      try {
        diagnostics.log(entry.ok === false ? "warn" : "info", "media", entry.event || "media", entry);
      } catch {
        /* diagnostics never block media */
      }
    },
  });
  if (reason && media.snapshot.state === "stopped") {
    media.snapshot = { ...media.snapshot, mode, reason };
  }

  // The classroom authority serves student media views and media commands through
  // this object; without it student media requests are refused as unavailable.
  authority?.setMedia?.(media);

  function emit(state) {
    try {
      send({ event: "media.state", data: {...state,capture:source?.activeDisplay||null} });
    } catch {
      /* the window may be closing */
    }
  }
  media.on("state", emit);
  media.on("diagnostic", (entry) => diagnostics.log("warn", "media", entry.event || "media", { error: entry.error }));

  let timer = null;
  const tickMs = overrides.tickMs === undefined ? 500 : overrides.tickMs;
  let lastTickAt = Date.now();
  let ticking = false;
  async function tick() {
    if (ticking) return;
    ticking = true;
    const now = Date.now();
    if (now - lastTickAt > 2000)
      diagnostics.log("warn", "media", "tick-gap", { ms: now - lastTickAt });
    lastTickAt = now;
    if (now - idle.at < 5000 || overrides.idleSeconds) media.heartbeat();
    try {
      await media.tick();
    } catch (error) {
      await media.fail(error);
    } finally {
      ticking = false;
    }
  }
  if (tickMs > 0) {
    timer = setInterval(() => void tick(), tickMs);
    timer.unref?.();
  }

  let cachedSources = [];
  let sourceTask = null;
  let sourceError="";
  async function refreshSources() {
    if (!source) return cachedSources;
    sourceTask ??= (async () => {
      try {
        const list = await source.sources();
        if (Array.isArray(list)) cachedSources = list;
        sourceError="";
      } catch (error) {
        cachedSources=[];sourceError="读取显示器失败："+error.message+"；请刷新重试";
        diagnostics.log("warn", "media", "sources-unavailable", { error: error.stack || error.message });
      } finally {
        sourceTask = null;
      }
    })();
    await sourceTask;
    return cachedSources;
  }
  void refreshSources();

  const ops = {
    "media-state": () => ({ ...media.snapshot, capture:source?.activeDisplay||null, sources: cachedSources, sourceError, provisioning:runtimeAuto.state() }),
    "runtime-retry":async()=>{void runtimeAuto.retry();return runtimeAuto.state();},
    "media-sources": async () => ({
      sources: await refreshSources(),
      runtime: runtimeSummary(),
      reason: sourceError || media.snapshot.reason || "",
    }),
    "media-start": async ({ sourceToken } = {}) => {
      if (usingRealSource && !runtime.present) throw Error(runtime.reason);
      if (mode === 'formal') {
        const readiness = formalReadiness(profile || {}, {transportReady: !!transportHost, grantPortReady: !!transportHost, sdkReady: true});
        if (!readiness.ready) throw Error('正式媒体未就绪：' + readiness.missing.join('、'));
      }
      // The catalog is refreshed by media-sources; refreshing here would invalidate
      // the very token the caller selected. A stale token fails explicitly instead.
      const snapshot = await media.start(sourceToken);
      return { ok: true, media: { ...snapshot, capture:source?.activeDisplay||null, sources: cachedSources } };
    },
    "media-stop": async () => ({ ok: true, media: await media.stop("teacher-stop") }),
    "media-continue": () => ({ ok: true, media: {...media.continueBroadcast(),capture:source?.activeDisplay||null} }),
    // The native window owns the Windows idle clock; it reports the system idle
    // seconds so the 30 s warning / 40 s stop stays a teacher-side rule.
    "media-idle": ({ seconds } = {}) => {
      idle.seconds = clampIdle(seconds);
      idle.at = Date.now();
      media.heartbeat();
      return { idleSeconds: idle.seconds, media: {...media.snapshot,capture:source?.activeDisplay||null} };
    },
  };

  function runtimeSummary() {
    const ffmpeg = process.env.UUUB_FFMPEG || "";
    const shipping = process.env.UUUB_RUNTIME_MODE === "shipping";
    return {
      platform: os.platform(),
      shipping,
      ffmpegOverride: !!ffmpeg,
      captureConfigured: !!source,
      captureRuntime: runtime.present ? "staged" : "missing",
      captureRuntimeReason: runtime.reason,
      receiverAvailable: runtime.hasReceiver,
      sdkAvailable: runtime.hasSdk,
      runtimeRoot: runtime.root,
      serverConfigured: !!server,
      hostAuthenticated: server?.socket?.connected === true,
      mode,
      reason,
    };
  }

  return {
    media,
    ops,
    hostLink: () => server,
    /** Attaches the teacher-facing media snapshot and the classroom lifecycle. */
    async afterCommand(op, result) {
      if (op === "create" && result?.ok !== false) media.authorizeOpen();
      if (op === "end") await media.stop("classroom-ended");
      if (result && typeof result === "object" && !Array.isArray(result))
        return { ...result, media: { ...media.snapshot, capture:source?.activeDisplay||null, sources: cachedSources } };
      return result;
    },
    state: () => ({ ...media.snapshot, capture:source?.activeDisplay||null, sources: cachedSources, sourceError, provisioning: runtimeAuto.state() }),
    snapshot: () => media.snapshot,
    tick,
    async shutdown() {
      runtimeAuto.close();
      if (timer) clearInterval(timer);
      timer = null;
      await media.stop("teacher-exit");
    },
  };
}

module.exports = { createTeacherMedia, createUnavailableMedia };

// A control plane that is unavailable must not take the classroom down: every
// media action reports the concrete reason and the rest of the client keeps working.
function createUnavailableMedia(reason) {
  const snapshot = { state: "stopped", mode: "no-room", reason: "媒体控制面不可用：" + reason };
  const refused = () => {
    const error = new Error(snapshot.reason);
    error.code = "MEDIA_UNAVAILABLE";
    throw error;
  };
  return {
    media: null,
    ops: {
      "media-state": () => ({ ...snapshot, sources: [] }),
      "media-sources": () => ({ sources: [], runtime: { captureConfigured: false, serverConfigured: false }, reason: snapshot.reason }),
      "media-start": async () => refused(),
      "media-stop": async () => ({ ok: true, media: snapshot }),
      "media-continue": async () => refused(),
      "media-idle": () => ({ idleSeconds: 0, media: snapshot }),
    },
    afterCommand: async (op, result) => (result && typeof result === "object" && !Array.isArray(result) ? { ...result, media: snapshot } : result),
    state: () => snapshot,
    snapshot: () => snapshot,
    tick: async () => {},
    shutdown: async () => {},
  };
}
