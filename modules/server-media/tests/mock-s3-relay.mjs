#!/usr/bin/env node
// Offline loopback TLS receiver for the S.3 sender.
// It validates the sender handshake, framing, SHA-256 and keyframe handling.
// It does not use the RTC SDK, decode or join a room.
//
//   node tests/mock-s3-relay.mjs --port 0 --ca .local/s3-certs/ca.crt \
//     --cert .local/s3-certs/relay.crt --key .local/s3-certs/relay.key

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:tls";

const args = process.argv.slice(2);
const opt = { port: 0 };
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === "--port") opt.port = Number(args[++i]);
  else if (args[i] === "--ca") opt.ca = args[++i];
  else if (args[i] === "--cert") opt.cert = args[++i];
  else if (args[i] === "--key") opt.key = args[++i];
}
if (!opt.ca || !opt.cert || !opt.key) {
  console.error("mock relay: --ca --cert --key required");
  process.exit(2);
}

const MAGIC = Buffer.from([0x55, 0x53, 0x33, 0x31]);
const HEADER = 64;
const MAX = 2 * 1024 * 1024;
const TYPE = { HELLO: 1, READY: 2, VIDEO: 3, KEYFRAME: 4, STOP: 5 };

function encode(type, payload = Buffer.alloc(0)) {
  const hash = createHash("sha256").update(payload).digest();
  const head = Buffer.alloc(HEADER);
  MAGIC.copy(head, 0);
  head[4] = type;
  head.writeBigUInt64LE(0n, 8);
  head.writeBigInt64LE(0n, 16);
  head.writeUInt32LE(payload.length, 24);
  hash.copy(head, 28);
  return Buffer.concat([head, payload]);
}

const server = createServer({
  ca: readFileSync(opt.ca),
  cert: readFileSync(opt.cert),
  key: readFileSync(opt.key),
  requestCert: true,
  rejectUnauthorized: true,
  minVersion: "TLSv1.3",
}, (socket) => {
  let buf = Buffer.alloc(0);
  let hello = false;
  let videos = 0;
  let keyframeSent = false;
  let maxSequence = 0n;
  let lastTimestamp = -1n;
  socket.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= HEADER) {
      if (!buf.subarray(0, 4).equals(MAGIC)) throw new Error("bad magic");
      const type = buf[4];
      const size = buf.readUInt32LE(24);
      if (size > MAX) throw new Error("oversize");
      if (buf.length < HEADER + size) break;
      const payload = buf.subarray(HEADER, HEADER + size);
      const expected = buf.subarray(28, 60);
      const actual = createHash("sha256").update(payload).digest();
      if (!expected.equals(actual)) throw new Error("hash mismatch");
      const sequence = buf.readBigUInt64LE(8);
      const timestamp = buf.readBigInt64LE(16);
      buf = buf.subarray(HEADER + size);
      if (type === TYPE.HELLO) {
        if (hello || size !== 16) throw new Error("bad hello");
        hello = true;
        socket.write(encode(TYPE.READY));
      } else if (type === TYPE.VIDEO) {
        if (!hello) throw new Error("video before hello");
        if (sequence <= maxSequence || timestamp <= lastTimestamp) throw new Error("non-monotonic");
        maxSequence = sequence;
        lastTimestamp = timestamp;
        videos += 1;
        if (videos >= 3 && !keyframeSent) {
          keyframeSent = true;
          socket.write(encode(TYPE.KEYFRAME));
        }
      } else if (type === TYPE.STOP) {
        console.log(`mock relay: hello=${hello} videos=${videos} keyframe_requested=${keyframeSent}`);
        socket.end();
        server.close();
        process.exit(0);
      } else {
        throw new Error(`unexpected type ${type}`);
      }
    }
  });
  socket.on("close", () => {
    console.log(`mock relay: closed hello=${hello} videos=${videos} keyframe_requested=${keyframeSent}`);
    server.close();
    process.exit(0);
  });
  socket.on("error", (err) => {
    console.error(`mock relay: socket error ${err.code || err.message}`);
  });
});

server.on("error", (err) => {
  console.error(`mock relay: ${err.message}`);
  process.exit(3);
});
server.listen(opt.port, "127.0.0.1", () => {
  console.log(`mock relay: listening ${server.address().port}`);
});
setTimeout(() => {
  console.error("mock relay: timeout");
  server.close();
  process.exit(4);
}, 20000);
