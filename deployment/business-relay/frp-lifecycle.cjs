"use strict";
// Minimal main-process frpc lifecycle adapter. No server/auth redesign.
const fs = require("node:fs");
const net = require("node:net");
const { spawn } = require("node:child_process");

function waitPort(port, timeoutMs = 10000, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const end = Date.now() + timeoutMs;
    const attempt = () => {
      const s = net.connect(port, host);
      let settled = false;
      const retry = () => {
        if (settled) return;
        settled = true;
        s.destroy();
        if (Date.now() >= end) resolve(false);
        else setTimeout(attempt, 100);
      };
      s.setTimeout(1500, retry);
      s.once("connect", () => { if (settled) return; settled = true; s.destroy(); resolve(true); });
      s.once("error", retry);
    };
    attempt();
  });
}

class FrpLifecycle {
  constructor({ frpc, config, remotePort, remoteHost = "127.0.0.1", localPort, logLimit = 8192, onExit = null }) {
    for (const p of [frpc, config]) {
      if (!p || !fs.existsSync(p)) throw new Error("frpc binary/config missing");
    }
    this.frpc = frpc;
    this.config = config;
    this.remotePort = remotePort;
    this.remoteHost = remoteHost;
    this.localPort = localPort;
    this.logLimit = logLimit;
    this.onExit = onExit;
    this.proc = null;
    this.stopping = false;
    this.spawnError = null;
    this.logs = "";
    this.ready = false;
  }
  async start() {
    this.spawnError = null;
    this.proc = spawn(this.frpc, ["-c", this.config], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    const add = (d) => {
      this.logs = (this.logs + d.toString()).slice(-this.logLimit);
    };
    this.proc.stdout.on("data", add);
    this.proc.stderr.on("data", add);
    this.proc.once("error", (error) => { this.spawnError = error; });
    this.proc.once("exit", () => {
      this.ready = false;
      if (!this.stopping && this.onExit) this.onExit();
    });
    const routeReady = await waitPort(this.remotePort, 12000, this.remoteHost);
    const localReady = await waitPort(this.localPort, 2000);
    if (this.proc.exitCode !== null || this.proc.signalCode !== null || this.spawnError || !routeReady || !localReady) {
      await this.stop();
      throw new Error("frpc route was not registered: " + this.logs);
    }
    if (this.proc.exitCode !== null || this.proc.signalCode !== null || this.spawnError) throw new Error("frpc exited before readiness");
    this.ready = true;
    return this;
  }
  async stop() {
    const p = this.proc;
    const exited = () => !p || p.exitCode !== null || p.signalCode !== null || this.spawnError;
    this.ready = false;
    if (!exited()) {
      this.stopping = true;
      await new Promise((resolve) => {
        let killTimer;
        let timeout;
        const finish = () => {
          clearTimeout(killTimer);
          clearTimeout(timeout);
          p.off("exit", finish);
          resolve();
        };
        p.once("exit", finish);
        killTimer = setTimeout(() => {
          if (!exited()) p.kill("SIGKILL");
        }, 3000);
        timeout = setTimeout(finish, 4500);
        p.kill("SIGTERM");
        if (exited()) finish();
      });
    }
    if (!exited()) return false;
    this.proc = null;
    this.stopping = false;
    return true;
  }
  status() {
    return { ready: this.ready, remotePort: this.remotePort, localPort: this.localPort,
      alive: !!this.proc && this.proc.exitCode === null && this.proc.signalCode === null && !this.spawnError, logTail: this.logs.slice(-512) };
  }
}

module.exports = { FrpLifecycle, waitPort };
