// Decoded-frame handoff: one bounded buffer, bounded notifications, no queuing.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1"), "..", "..", "..");
const { FrameBridge } = require(path.join(repo, "native", "core", "frame-bridge.cjs"));

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  assert.ok(ok, name + " " + detail);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-frame-"));
const events = [];
const bridge = new FrameBridge({
  dataDir: dir,
  width: 64,
  height: 32,
  send: (message) => events.push(message),
});

const bytes = 64 * 32 * 4;
const frame = Buffer.alloc(bytes);
for (let index = 0; index < bytes; index += 4) {
  frame[index] = 10;
  frame[index + 1] = (index / 4) % 255;
  frame[index + 2] = 200;
  frame[index + 3] = 255;
}

try {
  check("valid frame is accepted", bridge.write({ width: 64, height: 32, bgra: frame, generation: 2, decodedOrdinal: 7 }) === true);
  const file = path.join(dir, "media-frame.bin");
  check("frame file exists", fs.existsSync(file));
  check("frame file has one frame between two sequence markers", fs.statSync(file).size === bytes + 8, String(fs.statSync(file).size));
  const written = fs.readFileSync(file);
  check("frame bytes are the decoded pixels", written.subarray(4, 4 + bytes).equals(frame));
  check("before marker carries the announced sequence", written.readUInt32LE(0) === 1, String(written.readUInt32LE(0)));
  check("after marker carries the announced sequence", written.readUInt32LE(4 + bytes) === 1, String(written.readUInt32LE(4 + bytes)));
  const event = events.at(-1);
  check("one frame notification is sent", events.length === 1);
  check("notification carries the bounded file descriptor", event?.event === "media.frame" && event.data.file === file);
  check("notification carries geometry", event.data.width === 64 && event.data.height === 32 && event.data.stride === 256 && event.data.bytes === bytes);
  check("notification carries the decoder ordinal", event.data.generation === 2 && event.data.ordinal === 7);

  check("wrong frame size is rejected", bridge.write({ width: 1280, height: 720, bgra: frame }) === false);
  check("short buffer is rejected", bridge.write({ width: 64, height: 32, bgra: frame.subarray(0, 100) }) === false);
  check("no extra event for rejected frames", events.length === 1);

  bridge.write({ width: 64, height: 32, bgra: frame, generation: 3, decodedOrdinal: 8 });
  check("sequence advances per painted frame", events.at(-1).data.seq === 2, String(events.at(-1).data.seq));

  bridge.close();
  check("closed bridge refuses frames", bridge.write({ width: 64, height: 32, bgra: frame }) === false);
} finally {
  bridge.close();
  const record = {
    at: new Date().toISOString(),
    suite: "native/core/tests/frame-bridge.mjs",
    checks,
    passed: checks.every((item) => item.ok),
  };
  fs.mkdirSync(path.join(repo, "native", "evidence"), { recursive: true });
  fs.writeFileSync(path.join(repo, "native", "evidence", "frame-bridge.json"), JSON.stringify(record, null, 2));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(JSON.stringify({ passed: record.passed, checks: checks.length }, null, 2));
}
