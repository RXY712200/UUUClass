"use strict";
// Locates the packaged Windows media runtime for the native client.
//
// Two parts exist and they have different distribution rules:
//   * the LGPL capture part (ffmpeg/, native/surface.exe, manifest, notices) can be
//     staged into the role installers after the licence/notice review;
//   * the vendor-SDK-linked receiver (native/rtc-receiver.exe plus the sdk/
//     directory) must stay private until the vendor approves redistribution, so
//     the operator installs it into the same media-runtime directory outside the
//     public installer.
//
// Installed builds must never fall back to a PATH-discovered FFmpeg: the shipping
// runtime profile only allows the packaged h264_mf/h264_mf_software encoders.
// The module therefore prepares UUUB_RUNTIME_MODE/UUUB_MEDIA_RUNTIME_ROOT before
// the local-screen-media modules are imported, and reports a precise reason when
// the runtime is absent instead of pretending capture or decoding exists.
const fs = require("node:fs");
const path = require("node:path");

const MANIFEST = "runtime-manifest.json";
const PUBLIC_REQUIRED = ["ffmpeg/bin/ffmpeg.exe", "native/surface.exe", MANIFEST];
const RECEIVER = "native/rtc-receiver.exe";
const SDK = "sdk";

function exists(file) {
  try {
    return fs.existsSync(file);
  } catch {
    return false;
  }
}

function readManifest(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, MANIFEST), "utf8"));
  } catch {
    return null;
  }
}

function inspect(root) {
  const manifest = readManifest(root);
  const missing = [];
  if (!manifest) missing.push(MANIFEST);
  for (const relative of PUBLIC_REQUIRED) {
    if (!exists(path.join(root, relative))) missing.push(relative);
  }
  let reason = "";
  if (manifest) {
    if (manifest.profile !== "lgpl-mf") reason = "媒体运行库清单不是 lgpl-mf 配置";
    else if (manifest.gpl === true || manifest.nonfree === true) reason = "媒体运行库清单包含不允许的分发选项";
    else if (!Array.isArray(manifest.encoders) || !manifest.encoders.includes("h264_mf_software"))
      reason = "媒体运行库清单缺少 h264_mf_software 编码器";
  }
  if (!reason && missing.length) reason = "媒体运行库不完整：缺少 " + missing.join("、");
  return {
    root,
    present: !reason,
    reason,
    manifest,
    ffmpeg: path.join(root, "ffmpeg/bin/ffmpeg.exe"),
    surface: path.join(root, "native/surface.exe"),
    receiver: path.join(root, RECEIVER),
    sdk: path.join(root, SDK),
    hasReceiver: exists(path.join(root, RECEIVER)),
    hasSdk: exists(path.join(root, SDK)),
  };
}

function candidateRoots(execPath = process.execPath, env = process.env) {
  const roots = [];
  for (const key of ["UUUCLASS_MEDIA_RUNTIME_ROOT", "UUUB_MEDIA_RUNTIME_ROOT"]) {
    if (env[key]) roots.push(env[key]);
  }
  const appDir = path.dirname(execPath || "");
  if (appDir) {
    roots.push(path.join(appDir, "media-runtime"));
    roots.push(path.join(appDir, "..", "media-runtime"));
  }
  return [...new Set(roots.map((root) => path.resolve(root)))];
}

/**
 * Finds and validates the media runtime, then prepares the environment used by
 * the local-screen-media modules. Never throws: the caller keeps the classroom
 * usable and reports the reason through the media state.
 */
function prepareRuntime({ execPath = process.execPath, env = process.env, roots = null } = {}) {
  const candidates = roots || candidateRoots(execPath, env);
  for (const root of candidates) {
    if (!exists(root)) continue;
    const found = inspect(root);
    if (!found.present) {
      // A present but invalid runtime is a real configuration error; report it
      // rather than silently using a PATH fallback.
      env.UUUB_RUNTIME_MODE = "shipping";
      env.UUUB_MEDIA_RUNTIME_ROOT = root;
      return found;
    }
    env.UUUB_RUNTIME_MODE = "shipping";
    env.UUUB_MEDIA_RUNTIME_ROOT = root;
    return found;
  }
  // Installed binaries are shipped strict even when the runtime folder is absent:
  // capture then fails visibly instead of using an arbitrary PATH FFmpeg.
  const installed = path.basename(execPath || "").toLowerCase() === "uuuclass.native.exe";
  if (installed && !env.UUUB_RUNTIME_MODE) env.UUUB_RUNTIME_MODE = "shipping";
  return {
    root: "",
    present: false,
    reason: installed ? "本机未安装媒体运行库；屏幕广播不可用" : "未找到媒体运行库（开发模式）",
    manifest: null,
    ffmpeg: "",
    surface: "",
    receiver: "",
    sdk: "",
    hasReceiver: false,
    hasSdk: false,
  };
}

module.exports = { prepareRuntime, inspect, candidateRoots, MANIFEST, PUBLIC_REQUIRED, RECEIVER, SDK };
