#!/usr/bin/env node
// Offline fake S.4 worker. Reads one JSON frame per line; echoes an ACK carrying
// the exact sequence and hash. Modes exercise slow/crash/stop isolation.
import { createInterface } from "node:readline";

const mode = process.argv[2] || "normal";
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on("line", async (line) => {
  const frame = JSON.parse(line);
  if (mode === "crash" && frame.sequence === 2) process.exit(23);
  if (mode === "slow") await new Promise((r) => setTimeout(r, 80));
  if (mode === "stop") {
    process.stdout.write(JSON.stringify({ type: "stopped", sequence: frame.sequence }) + "\n");
    process.exit(0);
  }
  process.stdout.write(JSON.stringify({
    type: "ack",
    sequence: frame.sequence,
    hash: frame.hash,
  }) + "\n");
});
process.stdin.resume();
