"use strict";
// Headless role-scoped classroom core for the native WPF clients.
//
// One process per role. Requests arrive as newline-delimited JSON on stdin and
// responses leave on stdout; stdout carries protocol only, diagnostics go to the
// file log and stderr. The teaching authority stays in the portable JS modules.
const readline = require("node:readline");
const path = require("node:path");
const fs = require("node:fs");

const MAX_LINE_BYTES = 32 * 1024 * 1024;

function parseArgs(argv) {
  const values = {};
  for (const item of argv) {
    const match = /^--([a-z0-9-]+)(?:=(.*))?$/i.exec(item);
    if (!match) continue;
    values[match[1]] = match[2] === undefined ? true : match[2];
  }
  return values;
}

function fail(code) {
  process.stderr.write(code + "\n");
  process.exit(2);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const role = args.role === "student" ? "student" : "teacher";
  const dataDir = args.data ? path.resolve(String(args.data)) : "";
  if (!dataDir) fail("--data is required");
  fs.mkdirSync(dataDir, { recursive: true });
  const version = String(args.version || "0.0.0");

  let writeChain = Promise.resolve();
  function send(message) {
    const line = JSON.stringify(message) + "\n";
    writeChain = writeChain.then(
      () =>
        new Promise((resolve) => {
          if (process.stdout.write(line)) resolve();
          else process.stdout.once("drain", resolve);
        }),
    );
    return writeChain;
  }

  const options = {
    transport: args.transport !== "off",
    transportHost: args["transport-host"] ? String(args["transport-host"]) : "127.0.0.1",
    transportPort: Number.parseInt(String(args["transport-port"] || "0"), 10),
    tlsCert: args["tls-cert"] ? String(args["tls-cert"]) : "",
    tlsKey: args["tls-key"] ? String(args["tls-key"]) : "",
    relayConfig: args["relay-config"] ? String(args["relay-config"]) : "",
    frpc: args.frpc ? String(args.frpc) : "",
    publicEndpoint: args["public-endpoint"] ? String(args["public-endpoint"]) : "",
    route: args.route ? String(args.route) : "",
  };
  const joinFile = args["join-file"] ? String(args["join-file"]) : "";

  const core =
    role === "student"
      ? await require("./student.cjs").startStudentCore({ dataDir, version, joinFile, send })
      : await require("./teacher.cjs").startTeacherCore({ dataDir, version, options, send });

  await send({ event: "core.ready", data: { role, version, dataDir, pid: process.pid } });

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  let queue = Promise.resolve();

  async function handle(message) {
    const id = message.id;
    const op = String(message.op || "");
    try {
      if (op === "ui.respond") {
        core.host.answer(message.args?.id, message.args?.result, message.args?.error);
        if (id !== undefined) await send({ id, ok: true, result: true });
        return;
      }
      const handler = core.ops[op];
      if (!handler) throw new Error(`Unknown operation: ${op}`);
      const result = await handler(message.args || {});
      await send({ id, ok: true, result: result === undefined ? null : result });
      if (op === "shutdown") {
        setTimeout(() => process.exit(0), 50);
      }
    } catch (error) {
      await send({
        id,
        ok: false,
        error: { message: String(error?.message || error), code: String(error?.code || "ERROR") },
      });
    }
  }

  rl.on("line", (line) => {
    if (!line.trim()) return;
    if (Buffer.byteLength(line, "utf8") > MAX_LINE_BYTES) {
      void send({ id: 0, ok: false, error: { message: "request exceeds bound", code: "TOO_LARGE" } });
      return;
    }
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      void send({ id: 0, ok: false, error: { message: "malformed request", code: "BAD_REQUEST" } });
      return;
    }
    queue = queue.then(() => handle(message));
  });

  const shutdown = async () => {
    try {
      await core.ops.shutdown({ promptStatistics: false });
    } catch {
      /* explicit shutdown is best effort */
    }
    process.exit(0);
  };
  rl.on("close", shutdown);
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  process.on("uncaughtException", (error) => {
    process.stderr.write(`uncaught: ${error?.stack || error}\n`);
    void send({ event: "core.fatal", data: { message: String(error?.message || error) } });
  });
}

main().catch((error) => {
  process.stderr.write(`core failed: ${error?.stack || error}\n`);
  process.exit(1);
});
