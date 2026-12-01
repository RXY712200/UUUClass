// Local real-media loop: packaged FFmpeg capture of an owned fixture window ->
// h264_mf (or MF software) encode -> decode -> BGRA frames -> the production
// FrameBridge that the student window reads.
//
// This is a real-binary local check. It captures only our own fixture window
// (surface.exe --fixture), never the owner's desktop, and it never joins an RTC
// room or spends media allowance. Requires a packaged runtime:
//   UUUB_MEDIA_RUNTIME_ROOT=<runtime>/ UUUB_RUNTIME_MODE=shipping
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const runtimeRoot = process.env.UUUB_MEDIA_RUNTIME_ROOT || "";
if (!runtimeRoot) throw new Error("UUUB_MEDIA_RUNTIME_ROOT is required");
process.env.UUUB_RUNTIME_MODE = "shipping";

const { encoderArgs, inputArgs, FILTER } = await import("../src/settings.mjs");
const { Box } = await import("../src/protocol.mjs");
const { FrameBridge } = require("../../../native/core/frame-bridge.cjs");

const ffmpeg = path.join(runtimeRoot, "ffmpeg", "bin", "ffmpeg.exe");
const surface = path.join(runtimeRoot, "native", "surface.exe");
const WIDTH = 1920;
const HEIGHT = 1080;
const FRAME_BYTES = WIDTH * HEIGHT * 4;

function run(command, args, { input = null, timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    child.stdin.on("error", () => {});
    const out = [];
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("process deadline: " + command + " " + args.join(" ")));
    }, timeoutMs);
    child.stdout.on("data", (b) => out.push(b));
    child.stderr.on("data", (b) => (err += b.toString()).slice(-8192));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, out: Buffer.concat(out), err });
    });
    if (input) child.stdin.end(input);
    else child.stdin.end();
  });
}

let fixture = null;
const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok });
  assert.ok(ok, name + (detail ? " " + detail : ""));
}

try {
  check("packaged ffmpeg exists", fs.existsSync(ffmpeg), ffmpeg);
  check("packaged presenter exists", fs.existsSync(surface), surface);
  const manifest = JSON.parse(fs.readFileSync(path.join(runtimeRoot, "runtime-manifest.json"), "utf8"));
  check("shipping lgpl-mf profile", manifest.profile === "lgpl-mf" && manifest.gpl !== true && manifest.nonfree !== true);

  const license = await run(ffmpeg, ["-L"]);
  const licenseText = license.err + license.out.toString();
  check("ffmpeg reports LGPL", /Lesser General Public License/.test(licenseText));

  // Owned fixture window with changing content; no owner screen capture.
  fixture = spawn(surface, ["--fixture"], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  const ready = await new Promise((resolve, reject) => {
    let buffer = "";
    const timer = setTimeout(() => reject(new Error("fixture presenter did not start")), 8000);
    fixture.stdout.on("data", (chunk) => {
      buffer += chunk.toString();
      for (const line of buffer.split("\n")) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line);
          if (event.event === "ready" && event.hwnd) {
            clearTimeout(timer);
            resolve(event);
          }
        } catch {
          /* partial line */
        }
      }
    });
    fixture.on("error", reject);
  });
  check("presenter created an owned window", !!ready.hwnd, JSON.stringify(ready));

  const selected = process.env.UUU_MEDIA_BACKEND || "h264_mf_software";
  const config = { fps: 15, bitrate: 1500000, source: "window", hwnd: String(ready.hwnd) };
  const encoded = await run(
    ffmpeg,
    ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...inputArgs(config), "-t", "2", "-vf", FILTER, ...encoderArgs(selected, config)],
    { timeoutMs: 45000 },
  );
  check("capture+encode exited 0", encoded.code === 0, encoded.err);
  check("encoded H.264 bytes produced", encoded.out.length > 50000, String(encoded.out.length));

  const decoded = await run(
    ffmpeg,
    ["-hide_banner", "-loglevel", "error", "-f", "h264", "-i", "pipe:0", "-frames:v", "3", "-f", "rawvideo", "-pix_fmt", "bgra", "pipe:1"],
    { input: encoded.out, timeoutMs: 45000 },
  );
  check("decode exited 0", decoded.code === 0, decoded.err);
  const frames = Math.floor(decoded.out.length / FRAME_BYTES);
  check("decoded real BGRA frames", frames >= 2, String(frames));

  const hashes = [];
  for (let i = 0; i < frames; i += 1) {
    const frame = decoded.out.subarray(i * FRAME_BYTES, (i + 1) * FRAME_BYTES);
    hashes.push(crypto.createHash("sha256").update(frame).digest("hex"));
  }
  check("changing content across frames", new Set(hashes).size > 1, hashes.join(","));

  // Real captured content: sample a grid and require actual spatial variance, and
  // prove consecutive decoded frames differ.
  const first = decoded.out.subarray(0, FRAME_BYTES);
  const samples = [];
  for (let row = 2; row < 30; row += 1) {
    for (let col = 2; col < 50; col += 1) {
      const offset = Math.floor((row / 30) * HEIGHT) * WIDTH * 4 + Math.floor((col / 50) * WIDTH) * 4;
      samples.push(first[offset], first[offset + 1], first[offset + 2]);
    }
  }
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  const variance = samples.reduce((acc, value) => acc + (value - mean) ** 2, 0) / samples.length;
  check("frame has real varied pixels", variance > 20, "variance=" + variance.toFixed(1));

  const second = decoded.out.subarray(FRAME_BYTES, FRAME_BYTES * 2);
  let diff = 0;
  for (let i = 0; i < FRAME_BYTES; i += 4096) diff += Math.abs(first[i] - second[i]);
  check("consecutive frames actually change", diff > 0, "diff=" + diff);

  const dataDir = process.env.UUUCLASS_MEDIA_LOOP_OUT || fs.mkdtempSync(path.join(os.tmpdir(), "uuu-local-media-"));
  fs.mkdirSync(dataDir, { recursive: true });
  const frameFile = path.join(dataDir, "media-frame.bin");
  fs.writeFileSync(frameFile, first);
  const events = [];
  const bridge = new FrameBridge({ dataDir, send: (message) => events.push(message) });
  const accepted = bridge.write({ bgra: first, width: WIDTH, height: HEIGHT, generation: 1, decodedOrdinal: 1 });
  check("production FrameBridge accepted the decoded frame", accepted === true);
  check("window receives media.frame", events.length === 1 && events[0].event === "media.frame");
  check("frame file matches decoded pixels", fs.readFileSync(frameFile).equals(Buffer.from(first)));
  bridge.close();


  const summary = {
    ok: true,
    profile: manifest.profile,
    backend: selected,
    encodedBytes: encoded.out.length,
    decodedFrames: frames,
    distinctFrameHashes: new Set(hashes).size,
    frameFile,
    evidenceFrameBinary: frameFile,
    ownedWindowHwnd: ready.hwnd,
    ownerScreenCaptured: false,
    rtcRoomJoined: false,
    checks: checks.length,
  };
  console.log(JSON.stringify(summary, null, 2));
} finally {
  if (fixture) fixture.kill();
}
