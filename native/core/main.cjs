"use strict";
// Headless role-scoped classroom core for the native WPF clients.
//
// One process per role. Requests arrive as newline-delimited JSON on stdin and
// responses leave on stdout; stdout carries protocol only, diagnostics go to the
// file log and stderr. The teaching authority stays in the portable JS modules.
const readline = require("node:readline");
const path = require("node:path");
const fs = require("node:fs");

// Bounded framed transport. The largest legitimate request is a roster import
// (an XLSX file read by the teacher UI) or a packaged classroom image; both stay
// far below this, and every operation still enforces its own product limit.
const MAX_LINE_BYTES = 64 * 1024 * 1024;

// Snapshot and diagnostic operations never mutate classroom state, so they run
// alongside a pending dialog instead of waiting for it. Everything else stays
// serialized in arrival order.
const READ_ONLY_OPS = new Set([
  "hello",
  "app-version",
  "is-remote-student",
  "state",
  "join-status",
  "media-idle",
  "pending-archive",
  "transport",
  "transport-ready",
  "classroom-status",
  "diagnostics-folder",
  "diagnostics-log",
  "builtin-html",
  "validate-html",
  "preview-build",
  "review",
  "thumbnail",
  "local-open",
  "read-local-image",
]);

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
  // The WPF host knows the real application layout; the core runs as core/node.exe
  // and cannot infer it from process.execPath.
  if (args["app-root"]) process.env.UUUCLASS_APP_ROOT = path.resolve(String(args["app-root"]));
  if (args["host-mode"]) process.env.UUUCLASS_HOST_MODE = String(args["host-mode"]);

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

  core.ops["provision-import"] = async () => {
    if(role === "teacher") {
      const state = await core.ops["classroom-status"]();
      if(state.classroomId && !state.ended) throw Error("请先结束当前课堂，再导入部署模块");
    }
    const picked=await core.host.dialog.showOpenDialog({properties:["openFile"],filters:[{name:"部署配置",extensions:["uuuconfig","zip"]}]});
    if(picked.canceled || !picked.filePaths?.[0])return null;
    return require("./provisioning.cjs").importFile(picked.filePaths[0],{role,dataDir,importConfig:async value=>{
      const profiles=require('./app/server-profiles.cjs');
      const selected=()=>{const s=profiles.loadStore(profiles.storePath(dataDir));return s.profiles.find(p=>p.id===s.selectedId)||null;};
      const before=JSON.stringify(selected());
      await core.ops['server-profiles-import']([value,true,false]);
      return {restartRequired:before!==JSON.stringify(selected())};
    }});
  };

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
      if (Number.isFinite(message.expiresAt) && Date.now() >= message.expiresAt) {
        const error = new Error("操作在开始前已超时");
        error.code = "TIMEOUT";
        throw error;
      }
      const handler = core.ops[op];
      if (!handler) throw new Error(`Unknown operation: ${op}`);
      const result = await handler(message.args || {});
      await send({ id, ok: true, result: result === undefined ? null : result });
      if (op === "shutdown" && result?.quit !== false) {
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
    // Host round-trips must bypass the ordered business queue. An operation that
    // awaits a native dialog (copy join text, statistics save, profile check) is
    // already occupying the queue; queueing its `ui.respond` behind that same
    // operation deadlocks the process, so answers are applied immediately.
    // Read-only snapshots bypass it too: the window keeps polling state while a
    // dialog is open, and that snapshot must not stack up behind the dialog.
    if (["local-save-as", "local-save"].includes(message.op) || message.op === "ui.respond" || message.op === "update-check" || message.op === "media-idle" || (READ_ONLY_OPS.has(String(message.op || "")) || (message.op === "command" && ["state", "checkAck"].includes(message.args?.op)))) {
      void handle(message);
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
  // A rejected background task (media enumeration, relay probe) must be reported
  // and contained; it must never terminate the classroom process.
  process.on("unhandledRejection", (reason) => {
    const message = String(reason?.message || reason);
    process.stderr.write(`unhandled rejection: ${reason?.stack || message}\n`);
    void send({ event: "core.rejection", data: { message } });
  });
}

main().catch((error) => {
  process.stderr.write(`core failed: ${error?.stack || error}\n`);
  process.exit(1);
});
