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

async function createStudentMedia({ send, proxy, helperPath, privateLive = null, overrides = {} }) {
  const load = async (key, mod) => (overrides.modules?.[key] ? overrides.modules[key] : await import(mod));
  const { StudentMedia } = await load("windowsHost", "./app/integration/media/windows-host.mjs");

  const presented = { frames: 0, lastAt: 0 };
  const resolvedHelper =
    helperPath || overrides.helperPath || resolveHelper();
  const receiver = new StudentMedia({
    present: async (frame) => {
      presented.frames += 1;
      presented.lastAt = Date.now();
      // Frames are handed to the packaged player surface; if it is absent the
      // bridge reports the failure instead of presenting a synthetic image.
      if (!resolvedHelper) throw new Error("媒体播放组件未随包安装");
      return undefined;
    },
    helperPath: resolvedHelper,
    privateLive:
      privateLive ||
      (process.env.UUUCLASS_MEDIA_PRIVATE_LIVE ? JSON.parse(process.env.UUUCLASS_MEDIA_PRIVATE_LIVE) : null),
    onStatus: (status) => {
      try {
        send({ event: "media.status", data: { status, frames: presented.frames } });
      } catch {
        /* window closing */
      }
    },
  });

  let lastView = { state: "stopped", mode: "no-room", reason: "尚未加入课堂" };
  let lastError = "";

  async function apply(result) {
    if (!result || typeof result !== "object" || !result.media) return result;
    const view = { ...result.media };
    lastView = view;
    try {
      await receiver.apply(view);
      lastError = "";
    } catch (error) {
      lastError = String(error?.message || error);
      lastView = { ...view, state: "media-failed", reason: lastError };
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
    };
  }

  return {
    apply,
    state: () => viewForWindow(),
    async tick() {
      await receiver.tick();
    },
    async shutdown() {
      await receiver.stop();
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
