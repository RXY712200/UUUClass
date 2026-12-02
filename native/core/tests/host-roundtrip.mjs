// Host round-trip regression: the headless core answers native `ui.request`
// events while its own business queue is occupied.
//
// The previous build queued `ui.respond` behind the operation that was awaiting
// the answer, so every dialog-backed operation (copy join text, export join,
// statistics save, server profile check, window policy apply) deadlocked.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
const coreEntry = path.join(repo, "native", "core", "main.cjs");
const node = process.env.UUUCLASS_NODE || process.execPath;

function startCore(args) {
  const child = spawn(node, [coreEntry, ...args], { cwd: repo, stdio: ["pipe", "pipe", "pipe"] });
  let buffer = "";
  let nextId = 1;
  const waiting = new Map();
  const events = [];
  const requests = [];
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      if (!line.trim()) continue;
      const message = JSON.parse(line);
      if (message.id && waiting.has(message.id)) {
        const entry = waiting.get(message.id);
        waiting.delete(message.id);
        if (message.ok) entry.resolve(message.result);
        else entry.reject(new Error(message.error?.message || "core error"));
      } else if (message.event) {
        events.push(message);
        if (message.event === "ui.request") requests.push(message.data);
      }
    }
  });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("core start timeout")), 20000);
    const check = setInterval(() => {
      if (events.some((item) => item.event === "core.ready")) {
        clearInterval(check);
        clearTimeout(timer);
        resolve();
      }
    }, 20);
  });
  return {
    child,
    ready,
    requests,
    closed: false,
    call(op, args = {}, timeout = 30000, expiresAt) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(new Error(`timeout: ${op}`));
        }, timeout);
        waiting.set(id, {
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
        child.stdin.write(JSON.stringify({ id, op, args, expiresAt }) + "\n");
      });
    },
    respond(id, result, error) {
      child.stdin.write(JSON.stringify({ id: 0, op: "ui.respond", args: { id, result, error } }) + "\n");
    },
    async close() {
      if (this.closed) return;
      this.closed = true;
      try {
        await this.call("shutdown", { promptStatistics: false });
      } catch {
        /* ignore */
      }
      child.kill();
    },
  };
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-native-host-"));
const core = startCore([
  "--role=teacher",
  "--data=" + dataDir,
  "--version=0.2.0",
  "--transport=off",
]);

let holdSaveAnswer = null;
const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  assert.ok(ok, name + " " + detail);
}

// Native UI stand-in: answers every request through the framed ui.respond path.
const requestLoop = setInterval(() => {
  for (const request of core.requests.splice(0)) {
    const { id, kind, options } = request;
    if (kind === "clipboard.write") {
      core.respond(id, true);
    } else if (kind === "clipboard.read") {
      core.respond(id, "");
    } else if (kind === "save") {
      holdSaveAnswer = () => core.respond(id, { canceled: true, filePath: "" });
    } else if (kind === "open") {
      core.respond(id, { canceled: true, filePaths: [] });
    } else if (kind === "message") {
      core.respond(id, { response: 0 });
    } else {
      core.respond(id, null, "unsupported");
    }
  }
}, 10);

try {
  await core.ready;
  await core.call("command", { op: "create", args: { title: "宿主往返测试课堂" } }, 20000);

  // 1. A dialog-backed operation completes instead of deadlocking the process.
  const pendingSave = core.call("statistics-save", {}, 30000);
  const waitForDialog = Date.now() + 5000;
  while (!holdSaveAnswer && Date.now() < waitForDialog) await new Promise((r) => setTimeout(r, 20));
  check("save dialog reached the host", typeof holdSaveAnswer === "function");

  // 2. While the dialog is open, a plain state snapshot must still answer.
  const stateStarted = Date.now();
  const state = await core.call("command", { op: "state" }, 5000);
  check("state stays responsive during a dialog", Date.now() - stateStarted < 3000, `${Date.now() - stateStarted}ms`);
  check("state carries the classroom", (state?.classes?.length || 0) === 1, JSON.stringify(state?.classes?.length));

  const expiredMutation = assert.rejects(
    core.call("command", { op: "end" }, 5000, Date.now() - 1),
    /已超时/,
  );
  holdSaveAnswer();
  holdSaveAnswer = null;
  const saved = await pendingSave;
  check("statistics-save resolves after the dialog", saved?.saved === false, JSON.stringify(saved));

  await expiredMutation;
  const afterExpiry = await core.call("command", { op: "state" });
  check("expired queued command leaves the classroom active", afterExpiry?.classes?.length === 1 && !afterExpiry.classes.at(-1).ended);

  // 3. The queue still serializes mutating operations in order.
  const created = await core.call("command", { op: "end", args: {} }, 15000);
  check("end classroom succeeds after dialog work", created?.ok !== false, JSON.stringify(created?.ok));

  await core.close();
  const record = {
    at: new Date().toISOString(),
    core: "native/core/tests/host-roundtrip.mjs",
    checks,
    passed: checks.every((item) => item.ok),
  };
  fs.mkdirSync(path.join(repo, "native", "evidence"), { recursive: true });
  fs.writeFileSync(path.join(repo, "native", "evidence", "core-host-roundtrip.json"), JSON.stringify(record, null, 2));
  console.log(JSON.stringify(record, null, 2));
} finally {
  clearInterval(requestLoop);
  try {
    await core.close();
  } catch {
    /* already stopped */
  }
}
