"use strict";
// Versioned formal host contract. The existing authenticated teacher<->server
// link carries these frames unchanged; no new public listener or issuer.
import {EventEmitter} from "node:events";

const VERSION = "uuuclass.media-host/2";
const OPS = new Set(["start", "demand", "renew", "retire", "stop", "finishStop", "command", "status", "grantIssue", "grantClaim", "grantRenew", "grantRetire", "usage"]);

function validateRequest(frame) {
  if (!frame || typeof frame !== "object" || Array.isArray(frame)) throw new Error("host frame object required");
  // Existing host frames omit v; treat them as v2. Any explicit different
  // version is refused rather than silently interpreted.
  if (frame.v !== undefined && frame.v !== VERSION) throw new Error("host protocol version required");
  if (typeof frame.request !== "string" || !frame.request || Buffer.byteLength(frame.request) > 128)
    throw new Error("bounded request id required");
  if (!OPS.has(frame.op)) throw new Error("unsupported host operation");
  if (!frame.body || typeof frame.body !== "object" || Array.isArray(frame.body))
    throw new Error("host body required");
  if (Buffer.byteLength(JSON.stringify(frame.body)) > 16384) throw new Error("host body bound");
  return frame;
}

function response(ok, result, reason) {
  const envelope = { v: VERSION, ok: ok === true };
  if (result !== undefined) envelope.result = result;
  if (reason) envelope.reason = String(reason).slice(0, 300);
  return envelope;
}

class FormalMediaAgent extends EventEmitter {
  constructor({ runtime, agent }) {
    super();
    if (!runtime || typeof runtime.handle !== "function") throw new Error("formal runtime required");
    this.runtime = runtime;
    this.agent = agent || runtime.agent;
    this.version = VERSION;
    if (this.agent && typeof this.agent.on === "function")
      this.agent.on("event", (event) => this.emit("event", { v: VERSION, ...event }));
  }
  async handle(frame) {
    try {
      const request = validateRequest(frame);
      const result = await this.runtime.handle(request);
      // Existing TeacherServerLink.start/command consumers read the agent
      // envelope directly; preserve it and only add the protocol version.
      if (result && typeof result === "object" && result.ok === true)
        return { ...result, v: VERSION };
      if (result && typeof result === "object" && result.ok === false)
        return { ...result, v: VERSION };
      return response(true, result);
    } catch (error) {
      return response(false, undefined, error.message);
    }
  }
  lost() {
    if (this.agent && typeof this.agent.lost === "function") this.agent.lost();
    this.emit("event", { v: VERSION, data: { event: "formalHostLost" } });
  }
  readiness() {
    return this.runtime.grants.readiness();
  }
}

export { VERSION, OPS, validateRequest, response, FormalMediaAgent };
