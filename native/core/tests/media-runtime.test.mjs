// Media runtime discovery and student grant-port wiring.
//
// These are offline checks for the installed-build wiring; they do not run a real
// capture encoder or an RTC room. The vendor-SDK receiver and sdk/ are owner
// supplied, so the fixtures only prove the lookup, validation and the transport
// grant port wiring around the existing receiver.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { prepareRuntime } = require("../media-runtime.cjs");
const { createStudentMedia } = require("../media-student.cjs");

let root;
let passed = 0;
function check(name, condition, detail = "") {
  assert.ok(condition, name + " " + detail);
  passed += 1;
}

function write(file, content = "fixture") {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function makeRuntime({ manifest = null, ffmpeg = true, surface = true, receiver = false, sdk = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-media-rt-"));
  const m = manifest ?? { profile: "lgpl-mf", gpl: false, nonfree: false, encoders: ["h264_mf", "h264_mf_software"] };
  write(path.join(dir, "runtime-manifest.json"), JSON.stringify(m));
  if (ffmpeg) write(path.join(dir, "ffmpeg/bin/ffmpeg.exe"));
  if (surface) write(path.join(dir, "native/surface.exe"));
  if (receiver) write(path.join(dir, "native/rtc-receiver.exe"));
  if (sdk) write(path.join(dir, "sdk/bin/x64/VolcEngineRTC.dll"));
  return dir;
}

try {
  // 1. A development process without a runtime must stay non-strict.
  const dev = prepareRuntime({ execPath: path.join(os.tmpdir(), "node.exe"), env: {} });
  check("development runtime absent", dev.present === false && dev.reason.includes("开发"), dev.reason);

  // 2. An installed executable without a runtime must not fall back to PATH FFmpeg.
  const envInstalled = {};
  const installed = prepareRuntime({ execPath: path.join(os.tmpdir(), "UUUClass.Native.exe"), env: envInstalled });
  check("installed runtime absent is strict", installed.present === false && envInstalled.UUUB_RUNTIME_MODE === "shipping", String(installed.reason));

  // 2b. Installed mode may be stated explicitly by the WPF host even though the
  //     core process is core/node.exe.
  const envStated = { UUUCLASS_HOST_MODE: "installed" };
  const stated = prepareRuntime({ execPath: path.join(os.tmpdir(), "node.exe"), env: envStated });
  check("stated installed mode is strict without runtime", stated.present === false && envStated.UUUB_RUNTIME_MODE === "shipping", String(stated.reason));

  const good = makeRuntime();
  const envGood = {};
  const found = prepareRuntime({ execPath: path.join(good, "..", "UUUClass.Native.exe"), env: envGood, roots: [good] });
  check("valid runtime discovered", found.present === true, found.reason);
  check("runtime environment prepared", envGood.UUUB_RUNTIME_MODE === "shipping" && envGood.UUUB_MEDIA_RUNTIME_ROOT === good);
  check("capture paths resolved", found.ffmpeg.endsWith("ffmpeg.exe") && found.surface.endsWith("surface.exe"));
  check("private receiver absent by default", found.hasReceiver === false && found.hasSdk === false);

  // 4. GPL/nonfree or incomplete runtimes are rejected with a concrete reason.
  const gpl = makeRuntime({ manifest: { profile: "lgpl-mf", gpl: true, nonfree: false, encoders: ["h264_mf"] } });
  check("gpl runtime rejected", prepareRuntime({ roots: [gpl], env: {} }).present === false);
  const incomplete = makeRuntime({ ffmpeg: false });
  const missing = prepareRuntime({ roots: [incomplete], env: {} });
  check("incomplete runtime rejected", missing.present === false && missing.reason.includes("ffmpeg/bin/ffmpeg.exe"), missing.reason);

  // 4b. Installed layout: the core runs from <app>/core/node.exe and the runtime sits
  //     beside the application executable, one directory above the core.
  const layout = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-media-layout-"));
  fs.mkdirSync(path.join(layout, "core"), { recursive: true });
  write(path.join(layout, "UUUClass.Native.exe"));
  write(path.join(layout, "core", "node.exe"));
  fs.cpSync(good, path.join(layout, "media-runtime"), { recursive: true });
  const envLayout = {};
  const layoutRuntime = prepareRuntime({ execPath: path.join(layout, "core", "node.exe"), env: envLayout });
  check("installed layout finds media-runtime beside the app", layoutRuntime.present === true && envLayout.UUUB_MEDIA_RUNTIME_ROOT === path.join(layout, "media-runtime"), layoutRuntime.reason);

  // 4b. Installed layout: the core runs from <app>/core/node.exe and the runtime sits\n  //     beside the application executable, one directory above the core.\n  const layout = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-media-layout-"));\n  fs.mkdirSync(path.join(layout, "core"), { recursive: true });\n  write(path.join(layout, "UUUClass.Native.exe"));\n  write(path.join(layout, "core", "node.exe"));\n  fs.cpSync(good, path.join(layout, "media-runtime"), { recursive: true });\n  const envLayout = {};\n  const layoutRuntime = prepareRuntime({ execPath: path.join(layout, "core", "node.exe"), env: envLayout });\n  check("installed layout finds media-runtime beside the app", layoutRuntime.present === true && envLayout.UUUB_MEDIA_RUNTIME_ROOT === path.join(layout, "media-runtime"), layoutRuntime.reason);\n\n  // 5. Student media builds the transport-backed grant port only when the private
  //    receiver and sdk exist; the receiver follows the teacher's media view.
  const privateRuntime = makeRuntime({ receiver: true, sdk: true });
  process.env.UUUCLASS_MEDIA_RUNTIME_ROOT = privateRuntime;
  const calls = [];
  let captured = null;
  const fakeStudentMedia = class {
    constructor(options) {
      captured = options;
      this.status = "stopped";
    }
    apply(view) { this.view = view; }
    async tick() {}
    async stop() {}
  };
  const proxy = {
    info: () => ({ phase: "ready" }),
    claimMediaGrant: async (binding) => { calls.push(["claim", binding.bindingKey ?? ""]); return { id: "g1", rtc: {}, stopAtMs: Date.now() + 60000 }; },
    renewMediaGrant: async (id) => { calls.push(["renew", id]); return { id: "g2" }; },
    retireMediaGrant: async (id) => { calls.push(["retire", id]); return { confirmed: true }; },
  };
  const media = await createStudentMedia({
    send: () => {},
    proxy,
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "uuu-media-student-")),
    overrides: { modules: { windowsHost: { StudentMedia: fakeStudentMedia } } },
  });
  check("student receiver constructed", captured !== null);
  check("grant port comes from the student transport", captured.privateLive?.port && typeof captured.privateLive.port.acquire === "function");
  check("private sdk directory is the real DLL directory", captured.privateLive?.sdkDirectory === path.join(privateRuntime, "sdk", "bin", "x64"), captured.privateLive?.sdkDirectory);
  check("approved live receiver only", captured.privateLive?.approved === true && captured.privateLive?.fixture === false);
  const binding = { classroomId: "c1", sessionId: "s1", participantId: "p1", broadcastId: "b1", broadcastGeneration: 1, subscriptionGeneration: 1, workerGeneration: 1 };
  const grant = await captured.privateLive.port.acquire(binding);
  check("grant acquired through the transport", grant?.id === "g1" && calls.length === 1, JSON.stringify(calls));
  check("grant port ready follows the session", captured.privateLive.port.ready() === true);
  await media.shutdown();

  console.log(JSON.stringify({ passed, checks: passed }, null, 2));
} finally {
  if (root) fs.rmSync(root, { recursive: true, force: true });
}
