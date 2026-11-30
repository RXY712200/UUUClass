"use strict";
// Role-scoped headless classroom core for the native WPF client.
// Framed JSON lines on stdio: {id, op, args} -> {id, ok, result|error}.
const path = require("node:path");
const { Classroom } = require("./domain.cjs");
const { Gateway } = require("./gateway.cjs");

const argv = process.argv.slice(2);
const dataArg = argv.indexOf("--data");
const roleArg = argv.indexOf("--role");
const dataDir = dataArg >= 0 ? argv[dataArg + 1] : path.join(process.env.LOCALAPPDATA || process.cwd(), "uuuclass-native", "data");
const role = roleArg >= 0 ? argv[roleArg + 1] : "teacher";
const fs = require("node:fs");
fs.mkdirSync(dataDir, { recursive: true });
const domain = new Classroom(path.join(dataDir, "classroom.json"), Date.now, {});
const gateway = new Gateway(domain);

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}
function view() {
  try {
    return gateway.command(role === "student" ? "student" : "teacher", 0, "state", {});
  } catch (e) {
    return { error: String(e.message) };
  }
}
function run(req) {
  const op = String(req.op || "");
  const a = req.args || {};
  if (op === "state") return view();
  if (role === "student") {
    if (op === "join") return gateway.command("student", 0, "join", a);
    if (op === "confirm") return gateway.command("student", 0, "confirm", a);
    if (op === "checkRespond") return gateway.command("student", 0, "checkRespond", a);
    if (op === "draft" || op === "submit") return gateway.command("student", 0, op, a);
    throw Error("unsupported student op: " + op);
  }
  if (!["create", "roster", "attendance", "closeAttendance", "setCheckDuration", "check", "publish", "end", "state", "student", "disconnect", "draft", "submit", "review"].includes(op))
    throw Error("unsupported teacher op: " + op);
  if (op === "create" || op === "roster" || op === "publish" || op === "end")
    return gateway.command("teacher", 0, op, a);
  return gateway.command("teacher", 0, op, a);
}
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  let idx;
  while ((idx = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    let req;
    try { req = JSON.parse(line); } catch { continue; }
    try { send({ id: req.id, ok: true, result: run(req) }); }
    catch (e) { send({ id: req.id, ok: false, error: String(e && e.message || e) }); }
  }
});
process.stdin.on("end", () => process.exit(0));
process.stdout.write(JSON.stringify({ event: "core-ready", role, dataDir }) + "\n");
