"use strict";
// Small fail-open diagnostic log shared by teacher/student clients.
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const MAX_BYTES = 512 * 1024;
const KEEP = 3;
const ALLOWED = new Set(["operation", "phase", "classroomId", "relayReady", "ok", "code", "error", "durationMs", "correlationId"]);

function sanitize(value) {
  return String(value)
    .replace(/[\r\n\t]+/g, " ")
    .replace(/(token|credential|secret|password|admission)\s*[:=]\s*\S+/gi, "$1=[redacted]")
    .slice(0, 120);
}
function safeMeta(meta = {}) {
  const out = {};
  for (const [key, value] of Object.entries(meta)) {
    if (!ALLOWED.has(key)) continue;
    if (typeof value === "string") out[key] = sanitize(value);
    else if (typeof value === "number" || typeof value === "boolean") out[key] = value;
  }
  return out;
}
class Diagnostics {
  constructor({ userData, role, version }) {
    this.dir = path.join(userData, "logs");
    this.file = path.join(this.dir, "diagnostics.log");
    this.role = role;
    this.version = version;
  }
  log(level, component, event, meta = {}) {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      this.rotate();
      const record = {
        time: new Date().toISOString(),
        version: this.version,
        role: this.role,
        component,
        severity: level,
        event,
        ...safeMeta(meta),
        correlationId: safeMeta(meta).correlationId || randomUUID(),
      };
      fs.appendFileSync(this.file, JSON.stringify(record) + "\n", "utf8");
    } catch {
      // Diagnostics must never break ordinary classroom work.
    }
  }
  rotate() {
    try {
      if (!fs.existsSync(this.file) || fs.statSync(this.file).size < MAX_BYTES) return;
      for (let i = KEEP - 1; i >= 1; i -= 1) {
        const from = i === 1 ? this.file : `${this.file}.${i - 1}`;
        const to = `${this.file}.${i}`;
        if (fs.existsSync(from)) fs.renameSync(from, to);
      }
    } catch {}
  }
  folder() { return this.dir; }
  exportTo(destination) {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    for (const [from, to] of [
      [this.file, destination],
      [this.file + ".1", destination + ".1"],
      [this.file + ".2", destination + ".2"],
    ]) if (fs.existsSync(from)) fs.copyFileSync(from, to);
    return destination;
  }
}
function createDiagnostics(options) { return new Diagnostics(options); }
module.exports = { createDiagnostics, MAX_BYTES, KEEP };
