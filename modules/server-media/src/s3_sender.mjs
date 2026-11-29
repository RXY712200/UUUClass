#!/usr/bin/env node
// uuu-class S.3 teacher-side ingest sender.
//
// Sends the existing deterministic Annex-B H.264 fixture to the Linux relay over
// mutual TLS 1.3 using the S.3 framed protocol. It never joins an RTC room and
// never prints certificate/key contents.
//
// Dry run (no network):
//   node src/s3_sender.mjs --fixture .local/fixture/s2-code-text.h264 --dry-run
//
// Live:
//   node src/s3_sender.mjs --fixture ... --host ... --port 9443 \
//     --ca <ca.pem> --cert <client.pem> --key <client-key.pem> --seconds 60

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { connect, checkServerIdentity } from "node:tls";
import { isIP } from "node:net";
import { fileURLToPath } from "node:url";

const MAGIC = Buffer.from([0x55, 0x53, 0x33, 0x31]);
const HEADER = 64;
const MAX_PAYLOAD = 2 * 1024 * 1024;
const TYPE = { HELLO: 1, READY: 2, VIDEO: 3, KEYFRAME: 4, STOP: 5 };
const FLAG = { IDR: 1, SPS: 2, PPS: 4 };

function usage() {
  console.error("--fixture <h264> --dry-run | --host --port --ca --cert --key [--seconds 60]");
}

function parseArgs(argv) {
  const out = { seconds: 60, fps: 15, dryRun: false, corruptHashAt: 0, badHello: false, truncateAt: 0, readyTimeoutMs: 30000, mediaSeconds: 0 };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") out.dryRun = true;
    else if (arg === "--fixture") out.fixture = argv[++i];
    else if (arg === "--host") out.host = argv[++i];
    else if (arg === "--port") out.port = Number(argv[++i]);
    else if (arg === "--ca") out.ca = argv[++i];
    else if (arg === "--cert") out.cert = argv[++i];
    else if (arg === "--key") out.key = argv[++i];
    else if (arg === "--servername") out.servername = argv[++i];
    else if (arg === "--seconds") out.seconds = Number(argv[++i]);
    else if (arg === "--fps") out.fps = Number(argv[++i]);
    else if (arg === "--corrupt-hash-at") out.corruptHashAt = Number(argv[++i]);
    else if (arg === "--bad-hello") out.badHello = true;
    else if (arg === "--truncate-at") out.truncateAt = Number(argv[++i]);
    else if (arg === "--ready-timeout-ms") out.readyTimeoutMs = Number(argv[++i]);
    else if (arg === "--media-seconds") out.mediaSeconds = Number(argv[++i]);
    else { usage(); process.exit(2); }
  }
  if (!out.fixture) { usage(); process.exit(2); }
  if (!out.dryRun && (!out.host || !out.port || !out.ca || !out.cert || !out.key)) {
    usage();
    process.exit(2);
  }
  if (!Number.isFinite(out.seconds) || out.seconds < 5 || out.seconds > 60) {
    console.error("--seconds must be in [5,60]");
    process.exit(2);
  }
  if (!Number.isFinite(out.readyTimeoutMs) || out.readyTimeoutMs < 1000 || out.readyTimeoutMs > 30000) {
    console.error("--ready-timeout-ms must be in [1000,30000]");
    process.exit(2);
  }
  if (!Number.isFinite(out.mediaSeconds) || out.mediaSeconds < 0 || out.mediaSeconds > out.seconds) {
    console.error("--media-seconds must be in [0,seconds]");
    process.exit(2);
  }
  if (!Number.isFinite(out.fps) || out.fps < 5 || out.fps > 30) {
    console.error("--fps must be in [5,30]");
    process.exit(2);
  }
  return out;
}

function splitAccessUnits(data) {
  const starts = [];
  for (let i = 0; i + 3 < data.length; i += 1) {
    if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 0 && data[i + 3] === 1) {
      starts.push(i);
      i += 3;
    } else if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1) {
      starts.push(i);
      i += 2;
    }
  }
  const nals = starts.map((begin, i) => {
    const end = i + 1 < starts.length ? starts[i + 1] : data.length;
    let header = begin + 3;
    if (data[begin + 2] === 0) header = begin + 4;
    return { begin, end, type: data[header] & 0x1f };
  });
  const units = [];
  let current = { parts: [], sps: false, pps: false, idr: false, vcl: false };
  const finish = () => {
    if (current.vcl) {
      units.push({
        bytes: Buffer.concat(current.parts),
        sps: current.sps,
        pps: current.pps,
        idr: current.idr,
      });
    }
    current = { parts: [], sps: false, pps: false, idr: false, vcl: false };
  };
  for (const nal of nals) {
    if (nal.type === 9 && current.vcl) finish();
    current.parts.push(data.subarray(nal.begin, nal.end));
    if (nal.type === 1) current.vcl = true;
    if (nal.type === 5) { current.vcl = true; current.idr = true; }
    if (nal.type === 7) current.sps = true;
    if (nal.type === 8) current.pps = true;
  }
  finish();
  return units;
}

function header(type, flags, sequence, timestampUs, payload, hash) {
  const buf = Buffer.alloc(HEADER);
  MAGIC.copy(buf, 0);
  buf[4] = type;
  buf[5] = flags;
  buf.writeBigUInt64LE(BigInt(sequence), 8);
  buf.writeBigInt64LE(BigInt(timestampUs), 16);
  buf.writeUInt32LE(payload.length, 24);
  hash.copy(buf, 28);
  return buf;
}

function makeVideoFrame(unit, sequence, corruptHashAt = 0) {
  const hash = corruptHashAt === sequence
    ? createHash("sha256").update("corrupt").digest()
    : createHash("sha256").update(unit.bytes).digest();
  let flags = 0;
  if (unit.idr) flags |= FLAG.IDR;
  if (unit.sps) flags |= FLAG.SPS;
  if (unit.pps) flags |= FLAG.PPS;
  return { type: TYPE.VIDEO, flags, sequence, hash, payload: unit.bytes };
}

function writeFrame(socket, frame) {
  return new Promise((resolve, reject) => {
    socket.write(header(frame.type, frame.flags, frame.sequence, frame.timestamp_us, frame.payload, frame.hash), (err) => {
      if (err) return reject(err);
      socket.write(frame.payload, (err2) => (err2 ? reject(err2) : resolve()));
    });
  });
}

function parseIncoming(buf, onFrame) {
  let offset = 0;
  while (buf.length - offset >= HEADER) {
    if (!buf.subarray(offset, offset + 4).equals(MAGIC)) throw new Error("bad relay magic");
    const type = buf[offset + 4];
    const size = buf.readUInt32LE(offset + 24);
    if (size > MAX_PAYLOAD) throw new Error("relay frame too large");
    if (buf.length - offset < HEADER + size) break;
    onFrame({ type, size });
    offset += HEADER + size;
  }
  return buf.subarray(offset);
}

const args = parseArgs(process.argv.slice(2));
const bytes = readFileSync(args.fixture);
const units = splitAccessUnits(bytes);
if (units.length === 0) throw new Error("fixture has no access units");
const idrCount = units.filter((u) => u.idr).length;
const spsCount = units.filter((u) => u.sps).length;
const ppsCount = units.filter((u) => u.pps).length;
if (!units[0].idr || !units[0].sps || !units[0].pps) throw new Error("first access unit lacks SPS/PPS/IDR");
console.log(`sender: access_units=${units.length} idr=${idrCount} sps=${spsCount} pps=${ppsCount}`);

if (args.dryRun) {
  process.exit(0);
}

const deadline = Date.now() + args.seconds * 1000;
const expectedIdentity = args.servername || args.host;
const tlsOptions = {
  host: args.host,
  port: args.port,
  ca: readFileSync(args.ca),
  cert: readFileSync(args.cert),
  key: readFileSync(args.key),
  minVersion: "TLSv1.3",
  rejectUnauthorized: true,
};
if (isIP(expectedIdentity)) {
  // Do not send an IP as TLS SNI (RFC 6066 deprecation). Certificate chain
  // verification remains enabled; the expected IP identity is checked against
  // the certificate SAN explicitly.
  tlsOptions.checkServerIdentity = (_host, cert) => checkServerIdentity(expectedIdentity, cert);
} else {
  tlsOptions.servername = expectedIdentity;
}
let idrCursor = 0;
const socket = connect(tlsOptions);

let incoming = Buffer.alloc(0);
let needKeyframe = false;
let ready = false;
socket.on("data", (chunk) => {
  incoming = Buffer.concat([incoming, chunk]);
  incoming = parseIncoming(incoming, (frame) => {
    if (frame.type === TYPE.READY) {
      ready = true;
      console.log("sender: relay ready");
    } else if (frame.type === TYPE.KEYFRAME) {
      needKeyframe = true;
      console.log("sender: relay requested keyframe");
    }
  });
});
socket.on("error", (err) => {
  console.error(`sender: TLS error: ${err.code || "tls-error"}`);
  process.exit(3);
});

socket.on("secureConnect", async () => {
  try {
    if (!socket.authorized) throw new Error("relay certificate not authorized");
    const hello = Buffer.alloc(args.badHello ? 8 : 16);
    if (!args.badHello) {
      hello.writeUInt32LE(1920, 0);
      hello.writeUInt32LE(1080, 4);
      hello.writeUInt32LE(15, 8);
      hello.writeUInt32LE(1, 12);
    }
    const helloHash = createHash("sha256").update(hello).digest();
    await writeFrame(socket, { type: TYPE.HELLO, flags: 0, sequence: 0, timestamp_us: 0, payload: hello, hash: helloHash });
    const waitStart = Date.now();
    while (!ready && Date.now() - waitStart < args.readyTimeoutMs && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20));
    }
    if (!ready) throw new Error("relay READY timeout");

    let sequence = 1;
    let sent = 0;
    const mediaEnd = args.mediaSeconds > 0
      ? Math.min(deadline, Date.now() + args.mediaSeconds * 1000)
      : deadline;
    while (Date.now() < mediaEnd) {
      if (needKeyframe) {
        needKeyframe = false;
        const found = units.findIndex((u) => u.idr);
        if (found < 0) throw new Error("no IDR available for keyframe request");
        idrCursor = found;
      }
      const unit = units[idrCursor % units.length];
      await writeFrame(socket, { ...makeVideoFrame(unit, sequence, args.corruptHashAt), timestamp_us: Math.round(sent * 1_000_000 / args.fps) });
      sequence += 1;
      sent += 1;
      if (args.truncateAt > 0 && sent >= args.truncateAt) { socket.destroy(); return; }
      idrCursor = (idrCursor + 1) % units.length;
      await new Promise((r) => setTimeout(r, 1000 / args.fps));
    }
    await writeFrame(socket, { type: TYPE.STOP, flags: 0, sequence, timestamp_us: 0, payload: Buffer.alloc(0), hash: createHash("sha256").digest() });
    console.log(`sender: sent_frames=${sent}`);
    socket.end();
  } catch (err) {
    console.error(`sender: ${err.message}`);
    socket.destroy();
    process.exit(4);
  }
});
