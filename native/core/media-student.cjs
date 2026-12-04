"use strict";
// Student media receiver for the native client.
//
// The teacher authority already returns a student-specific media view with every
// classroom response (assignment, mustStop, privateBinding). This module keeps the
// owned receiver in step with that view: it starts on an assignment, stops on a
// stop instruction, retires on teacher loss and reports an explicit reason when the
// packaged media runtime or a licensed grant is unavailable. Decoded frames are
// presented by the packaged native player, not by the window process.
const path = require("node:path");
const fs = require("node:fs");
const { FrameBridge } = require("./frame-bridge.cjs");
const { prepareRuntime } = require("./media-runtime.cjs");

async function createStudentMedia({ send, proxy, helperPath, privateLive = null, dataDir = "", overrides = {} }) {
  // The receiver is vendor-SDK linked and therefore owner-supplied; the public
  // installer only carries the LGPL capture part. Discovery is shared with the
  // teacher side so both installed roles look in the same media-runtime folder.
  const runtime = prepareRuntime({});
  const load = async (key, mod) => (overrides.modules?.[key] ? overrides.modules[key] : await import(mod));
  const { StudentMedia } = await load("windowsHost", "./app/integration/media/windows-host.mjs");

  const presented = { frames: 0, lastAt: 0 };
  const bridge = new FrameBridge({ dataDir: dataDir || overrides.dataDir || path.dirname(process.execPath), send });
  const resolvedHelper =
    helperPath || overrides.helperPath || (runtime.hasReceiver ? runtime.receiver : "") || resolveHelper();
  const grantPort = !privateLive && runtime.hasSdk && runtime.hasReceiver && resolvedHelper && typeof proxy?.claimMediaGrant === "function"
    ? {
        ready: () => proxy.info?.().phase === "ready",
        acquire: (binding) => proxy.claimMediaGrant(binding),
        renew: (id, binding, proof) => proxy.renewMediaGrant(id, binding, proof),
        retire: (id, binding, proof) => proxy.retireMediaGrant(id, binding, proof),
      }
    : null;
  const live = privateLive || (grantPort ? { sdkDirectory: runtime.sdkDirectory, approved: true, fixture: false, port: grantPort } : null);
  const receiver = new StudentMedia({
    present: async (frame) => {
      // The decoded BGRA frame goes to the native window through the bounded
      // frame bridge; the window owns the actual rendering surface.
      presented.frames += 1;
      presented.lastAt = Date.now();
      if (!resolvedHelper) throw new Error("媒体播放组件未随包安装");
      // Tag the frame with the binding of the receiver that actually produced it,
      // not a mutable last-view snapshot; a frame from a retired scope is dropped.
      const binding = frame.mediaBinding || {};
      if (!bridge.write({
        ...frame,
        broadcast: binding.broadcastId || "",
        broadcastGeneration: binding.broadcastGeneration || 0,
      })) throw new Error("解码帧格式不符合播放边界");
      return undefined;
    },
    helperPath: resolvedHelper,
    privateLive:
      live ||
      (process.env.UUUCLASS_MEDIA_PRIVATE_LIVE ? JSON.parse(process.env.UUUCLASS_MEDIA_PRIVATE_LIVE) : null),
    onDiagnostic: entry => diag(entry),
    onStatus: (status) => {
      diag({ event: "status", status, lastFailure: receiver.lastFailure || "" });
      try {
        send({ event: "media.status", data: { status, frames: presented.frames } });
      } catch {
        /* window closing */
      }
    },
  });

  let lastView = { state: "stopped", mode: "no-room", reason: "尚未加入课堂" };
  let lastError = "";
  let failedBinding='';
  let retryRequested=false;
  const diagFile = dataDir ? path.join(dataDir, "media-diag.jsonl") : "";
  function diag(entry) {
    if (!diagFile) return;
    try {
      if (fs.existsSync(diagFile) && fs.statSync(diagFile).size >= 512 * 1024) {
        const previous = diagFile + ".1";
        if (fs.existsSync(previous)) fs.unlinkSync(previous);
        fs.renameSync(diagFile, previous);
      }
      fs.appendFileSync(diagFile, JSON.stringify({ t: Date.now(), ...entry }) + "\n", { mode: 0o600 });
    } catch {
      /* diagnostics must never break playback */
    }
  }

  async function apply(result) {
    if (!result || typeof result !== "object" || !result.media) return result;
    const view = { ...result.media };
    lastView = view;
    diag({
      event: "apply",
      state: view.state,
      mode: view.mode,
      mustStop: view.mustStop === true,
      broadcast: view.broadcast || "",
      broadcastGeneration: view.broadcastGeneration,
      assignment: view.assignment || null,
      privateBinding: view.privateBinding || null,
      receiverStatus: receiver.status || "",
      retirementPending: receiver.retirementPending === true,
    });
    try {
      const key=JSON.stringify(view.privateBinding||null);
      if(view.assignment&&!view.mustStop&&failedBinding===key&&!retryRequested){lastView={...view,state:'media-failed',reason:lastError};return {...result,media:viewForWindow()};}
      if(!retryRequested&&receiver.lastFailure&&receiver.status!=='playing'&&view.assignment){failedBinding=key;lastError=receiver.lastFailure;lastView={...view,state:'media-failed',reason:lastError};return {...result,media:viewForWindow()};}
      retryRequested=false;
      await receiver.apply({ ...view, authenticated: result.mediaAuthenticated !== false });
      lastError = "";failedBinding='';
    } catch (error) {
      lastError = String(error?.message || error);
      failedBinding=JSON.stringify(view.privateBinding||null);
      lastView = { ...view, state: "media-failed", reason: lastError };
      diag({
        event: "apply-failed",
        error: lastError,
        receiverStatus: receiver.status || "",
        lastFailure: receiver.lastFailure || "",
      });
    }
    return { ...result, media: viewForWindow() };
  }

  function viewForWindow() {
    return {
      ...lastView,
      receiverStatus: receiver.status || "",
      frames: presented.frames,
      error: lastError,
      runtime: resolvedHelper ? "player-present" : "player-missing",
      runtimeRoot: runtime.root,
      runtimeReason: runtime.receiverReason || runtime.reason,
      sdkAvailable: runtime.hasSdk,
      sdkDirectory: runtime.sdkDirectory,
      grantPort: grantPort ? "transport" : "missing",
    };
  }

  return {
    apply,
    retry(){retryRequested=true;failedBinding='';},
    state: () => viewForWindow(),
    async tick() {
      await receiver.tick();
    },
    async shutdown() {
      try { await receiver.stop(); }
      finally { bridge.close(); }
    },
  };
}

// The packaged native player lives beside the application, next to the staged core.
function resolveHelper() {
  const candidates = [
    process.env.UUUCLASS_MEDIA_HELPER,
    path.join(path.dirname(process.execPath), "media-runtime", "native", "rtc-receiver.exe"),
    path.join(path.dirname(process.execPath), "media-runtime", "native", "player.exe"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      /* keep looking */
    }
  }
  return "";
}

module.exports = { createStudentMedia };
