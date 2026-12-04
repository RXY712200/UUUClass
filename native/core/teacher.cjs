"use strict";
// Teacher core: the only place that owns an authoritative Classroom, Gateway,
// classroom authority and teacher transport. Everything here is the existing
// portable implementation adapted to a native window instead of Electron IPC.
const fs = require("node:fs");
const path = require("node:path");
const { createHost, eventFor, RpcError, readJsonFile, writeJsonAtomic } = require("./host.cjs");

const { createDiagnostics } = require("./app/diagnostics.cjs");
const { createMaintenance } = require("./app/maintenance.cjs");
const { registerMaintenanceIpc } = require("./app/maintenance-ipc.cjs");
const { registerServerProfileIpc } = require("./app/server-profile-ipc.cjs");
const { loadStore, storePath, startupRouting } = require("./app/server-profiles.cjs");
const { Classroom } = require("./app/domain.cjs");
const { Gateway } = require("./app/gateway.cjs");
const {
  saveTempSnapshot,
  saveManualSnapshot,
  readStatisticsFile,
  renderStatisticsHtml,
  buildStatistics,
  createStatisticsScheduler,
  createPromptBookkeeper,
  hasStatisticsWork,
} = require("./app/statistics.cjs");
const { readSourceFile, writeSourceFile, associateCssFile } = require("./app/local-source.cjs");
const { exportClassroomZip, readClassroomZip } = require("./app/classroom-zip.cjs");
const { diagnose } = require("./app/review.cjs");
const { parseRoster } = require("./app/roster-import.cjs");
const { FrpLifecycle } = require("./app/deployment/business-relay/frp-lifecycle.cjs");
const { previewOps } = require("./preview-ops.cjs");
const { createUpdateOps } = require("./update-ops.cjs");
const { createTeacherMedia, createUnavailableMedia } = require("./media-teacher.cjs");

// Picks the loopback port of the classroom business proxy from an frpc config.
// The endpoint's published port (or a teacher-named tcp proxy) identifies it; the
// first localPort in the file is not assumed to be the classroom route.
function relayTransportPort(configText, endpoint) {
  let endpointPort = 0;
  try {
    endpointPort = Number(new URL(endpoint).port) || 0;
  } catch {
    endpointPort = 0;
  }
  const blocks = [];
  let current = null;
  for (const raw of String(configText).split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "[[proxies]]") {
      current = {};
      blocks.push(current);
      continue;
    }
    if (line.startsWith("[")) {
      current = null;
      continue;
    }
    if (!current || !line || line.startsWith("#")) continue;
    const match = /^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/.exec(line);
    if (match) current[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  const tcp = blocks.filter((block) => block.type === "tcp" && Number(block.localPort) > 0);
  const byPublishedPort = endpointPort ? tcp.find((block) => Number(block.remotePort) === endpointPort) : null;
  const byName = tcp.find((block) => /teacher/i.test(String(block.name || "")));
  const chosen = byPublishedPort || byName || tcp[0];
  const port = Number(chosen?.localPort);
  return Number.isSafeInteger(port) && port > 0 && port < 65536 ? port : 0;
}

async function startTeacherCore({ dataDir, version, options = {}, send }) {
  const host = createHost({ role: "teacher", dataDir, version, send });
  const event = () => eventFor("teacher");
  const diagnostics = createDiagnostics({ userData: dataDir, role: "teacher", version });
  diagnostics.log("info", "app", "startup", { phase: "core-ready" });

  const statisticsEligible = new Set();
  const promptedPath = path.join(dataDir, "statistics-prompted.json");
  const prompted = readJsonFile(promptedPath, []);
  const statsPrompted = createPromptBookkeeper(
    Array.isArray(prompted) ? prompted.filter((id) => typeof id === "string") : [],
    (ids) => {
      try {
        writeJsonAtomic(promptedPath, ids);
      } catch {
        /* prompt bookkeeping must never block the classroom */
      }
    },
  );
  const statisticsTempDir = () => path.join(dataDir, "statistics-temp");

  const service = new Classroom(path.join(dataDir, "classroom.json"));
  const maintenance = createMaintenance({ userData: dataDir });
  maintenance.bindClassroom(service);
  const gateway = new Gateway(service);

  const relayState = { requested: false, ready: false, error: "", endpoint: "", route: "" };
  let relayController = null;

  const profileFile = storePath(dataDir);
  const profileStore = loadStore(profileFile);
  const startupProfile =
    profileStore.profiles.find((profile) => profile.id === profileStore.selectedId) || null;

  let publicEndpoint = options.publicEndpoint || "";
  let transportRoute = options.route || "";
  let relayConfigPath = options.relayConfig || "";
  let frpcPath = options.frpc || "";
  let tlsCertPath = options.tlsCert || "";
  let tlsKeyPath = options.tlsKey || "";

  if (startupProfile?.mode === "volcengine-vps") {
    const routed = startupRouting(startupProfile, { endpoint: publicEndpoint, route: transportRoute });
    publicEndpoint = routed.endpoint;
    transportRoute = routed.route;
    relayConfigPath ||= startupProfile.relayConfigPath;
    frpcPath ||= startupProfile.frpcPath;
    tlsCertPath ||= startupProfile.tlsCertPath;
    tlsKeyPath ||= startupProfile.tlsKeyPath;
  }

  // The relay proxies a fixed loopback port declared in its own configuration.
  // The transport must listen on that exact port, otherwise frpc has a route with
  // nothing behind it and no media host can ever connect. With multiple proxies the
  // classroom business proxy is selected by its published remote port (or name),
  // never blindly by the first localPort in the file.
  if (!(Number.isFinite(options.transportPort) && options.transportPort > 0) && relayConfigPath) {
    try {
      const relayConfig = fs.readFileSync(relayConfigPath, "utf8");
      options = { ...options, transportPort: relayTransportPort(relayConfig, publicEndpoint) };
    } catch {
      /* unreadable relay config: keep the ephemeral transport port */
    }
  }

  const { createClassroomAuthority } = await import("./app/integration/authority.mjs");
  const { startTeacherTransport } = await import("./app/integration/teacher-host.mjs");
  const { createJoinBundle } = await import("./app/integration/join-bundle.mjs");

  const authority = createClassroomAuthority({
    classroom: service,
    gateway,
    options: { requireJoinCapability: true,administrator:require('./app/classroom-admin.cjs').createClassroomAdmin({classroom:service,gateway,userData:dataDir,connections:id=>authority.liveConnections(id)}) },
  });

  let teacherCertificatePem = "";
  // The relay route presents a leaf signed by the local test CA; verification and
  // the join bundle must trust that CA, not the leaf itself.
  let teacherTrustPem = "";
  let tls = null;
  if (tlsCertPath && tlsKeyPath) {
    try {
      teacherCertificatePem = fs.readFileSync(tlsCertPath, "utf8");
      const caName=/^business-\d+-client\.crt$/.test(path.basename(tlsCertPath))?path.basename(tlsCertPath).replace("client.crt","ca.crt"):"ca.crt";
      const caPath = path.join(path.dirname(tlsCertPath), caName);
      teacherTrustPem = fs.existsSync(caPath) ? fs.readFileSync(caPath, "utf8") : teacherCertificatePem;
      tls = { cert: teacherCertificatePem, key: fs.readFileSync(tlsKeyPath, "utf8") };
    } catch (error) {
      diagnostics.log("warn", "transport", "tls-unavailable", { error: error.message });
      teacherCertificatePem = "";
      tls = null;
    }
  }

  let transportHost = null;
  if (options.transport !== false) {
    try {
      transportHost = await startTeacherTransport({
        authority,
        host: options.transportHost || "127.0.0.1",
        port: Number.isFinite(options.transportPort) ? options.transportPort : 0,
        tls,
      });
    } catch (error) {
      diagnostics.log("error", "transport", "unavailable", { error: error.message });
    }
  }

  // Media control plane: the portable ClassroomMedia authority, the teacher server
  // link and the screen source are wired to this process instead of renderer IPC.
  let teacherMedia;
  try {
    teacherMedia = await createTeacherMedia({
      service,
      diagnostics,
      authority,
      transportHost,
      profile: startupProfile,
      send,
    });
  } catch (error) {
    diagnostics.log("error", "media", "control-plane-unavailable", { error: error.stack || error.message });
    teacherMedia = createUnavailableMedia(error.message);
  }

  // Real authenticated media-host state for the selected profile. The host socket is
  // capability-authenticated on the teacher transport; no RTC session is started to
  // answer a configuration check.
  let checkedHost = null;
  const runningProfile = JSON.stringify(startupProfile);
  function selectedMatchesRunning() {
    const store = loadStore(profileFile);
    return JSON.stringify(store.profiles.find(item => item.id === store.selectedId) || null) === runningProfile;
  }
  function mediaHostState() {
    const link = teacherMedia?.hostLink?.();
    const connected = !!link?.socket?.connected;
    const ready = connected && selectedMatchesRunning() && checkedHost?.socket === link.socket && checkedHost.ready;
    return {
      connected,
      ready: !!ready,
      authenticated: connected,
      profileId: startupProfile?.id || "",
      evidence: ready ? "authenticated formal host readiness response" : "",
      reason: ready ? "已连接并确认媒体主机就绪" : connected ? "媒体主机已连接，尚未确认就绪" : "媒体主机未连接",
    };
  }

  function connectionMissing(profile) {
    const missing = [];
    if (!Array.isArray(profile?.appIdPool) || profile.appIdPool.length !== 15) missing.push("15 个 AppId");
    if (!profile?.endpoint) missing.push("服务器地址");
    if (!profile?.route) missing.push("中继路由");
    if (!profile?.hostCapability) missing.push("hostCapability");
    if (!profile?.liveIngress) missing.push("liveIngress");
    if (profile?.id === startupProfile?.id) {
      if (!tls || !transportHost) missing.push("可用的课堂 TLS 证书、私钥及监听");
      if (relayConfigPath || frpcPath) {
        for (const [file, label] of [[relayConfigPath, "frpc 配置"], [frpcPath, "frpc 程序"]]) {
          try {
            if (!file || !fs.statSync(file).isFile()) throw Error("missing");
            fs.accessSync(file, fs.constants.R_OK);
          } catch { missing.push(label); }
        }
      }
    }
    return missing;
  }

  // Bounded connection check over the existing relay/TLS and media-host transport.
  // It never opens an RTC room or consumes a media grant; a different selected
  // profile is reported as restart-required because the core reads the startup
  // profile only once.
  async function checkServerConnection() {
    const store = loadStore(profileFile);
    const selected = store.profiles.find((item) => item.id === store.selectedId) || null;
    if (!selected)
      return { state: "failed", configured: false, ready: false, reason: "尚未选择服务器配置" };
    const missing = connectionMissing(selected);
    if (missing.length)
      return { state: "failed", configured: false, ready: false, missing, reason: "服务器配置不完整：" + missing.join("、") };
    if (!selectedMatchesRunning())
      return {
        state: "restart-required",
        configured: true,
        ready: false,
        reason: "服务器配置已更改，需要重启应用后才会连接到新的媒体主机",
      };
    try {
      await ensureRelayReady();
      if (relayConfigPath || frpcPath) {
        if (!relayState.ready) throw new Error(relayState.error || "中继尚未就绪");
      } else {
        const url = new URL(publicEndpoint);
        await verifyRouteTls(url.hostname, Number(url.port || 443), teacherTrustPem);
      }
    } catch (error) {
      return {
        state: "failed",
        configured: true,
        ready: false,
        reason: "中继或证书连接失败：" + String(error?.message || error).slice(0, 160),
      };
    }
    const until = Date.now() + 6000;
    while (Date.now() < until) {
      const link = teacherMedia.hostLink?.();
      const socket = link?.socket;
      if (socket?.connected) {
        let result;
        try { result = await link.status(); }
        catch { return { state: "connected", configured: true, ready: false, reason: "媒体主机已连接，但状态查询失败" }; }
        const ready = socket === link.socket && socket.connected && result?.readiness?.ready === true;
        checkedHost = { socket, ready };
        return {
          state: "connected",
          configured: true,
          ready,
          reason: ready ? "已连接并确认媒体主机就绪" : "媒体主机已连接，但未确认正式媒体就绪",
        };
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return {
      state: "connecting",
      configured: true,
      ready: false,
      reason: "中继与证书已就绪，等待媒体主机连接；请确认服务器端媒体代理正在运行后重试",
    };
  }
  function verifyRouteTls(hostname, port, trustPem) {
    return new Promise((resolve, reject) => {
      const socket = require("node:tls").connect(
        {
          host: hostname,
          port,
          ca: [trustPem || teacherTrustPem || teacherCertificatePem],
          servername: hostname,
          rejectUnauthorized: true,
          timeout: 5000,
        },
        () => {
          socket.end();
          resolve(true);
        },
      );
      socket.once("timeout", () => {
        socket.destroy();
        reject(new Error("route TLS timeout"));
      });
      socket.once("error", reject);
    });
  }

  async function startOwnedRelay() {
    if (!relayConfigPath && !frpcPath) return;
    relayState.requested = true;
    if (relayState.ready && relayController) return;
    relayState.error = "";
    relayState.endpoint = publicEndpoint;
    relayState.route = transportRoute;
    if (!relayConfigPath || !frpcPath || !publicEndpoint || !teacherCertificatePem) {
      relayState.error = "relay configuration or teacher TLS identity missing";
      return;
    }
    try {
      const url = new URL(publicEndpoint);
      if (url.protocol !== "https:") throw new Error("relay endpoint must be https");
      const remotePort = Number(url.port || 443);
      const config = fs.readFileSync(relayConfigPath, "utf8");
      if (!new RegExp(`remotePort\\s*=\\s*${remotePort}(\\D|$)`).test(config))
        throw new Error("relay config remotePort does not match endpoint");
      if (relayController) {
        await stopOwnedRelay();
        if (relayController) throw new Error("无法确认原中继进程已退出");
      }
      relayController = new FrpLifecycle({
        frpc: frpcPath,
        config: relayConfigPath,
        remotePort,
        remoteHost: url.hostname,
        localPort: transportHost.port,
        onExit: () => {
          relayState.ready = false;
          relayState.error = "relay process exited";
        },
      });
      await relayController.start();
      // frpc logs in before the remote proxy is registered; verify with a bounded
      // retry instead of failing the whole route on the first race.
      let lastError;
      const deadline = Date.now() + 10000;
      for (let attempt = 0; attempt < 20 && Date.now() < deadline; attempt += 1) {
        try {
          await verifyRouteTls(url.hostname, remotePort, teacherTrustPem);
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
      if (lastError) throw lastError;
      relayState.ready = true;
      diagnostics.log("info", "relay", "ready", { relayReady: true });
    } catch (error) {
      relayState.error = error.message;
      diagnostics.log("error", "relay", "startup-failed", { error: error.message });
      await stopOwnedRelay();
    }
  }

  let relayStartTask = null;
  async function ensureRelayReady() {
    if (relayState.ready) return;
    if (!relayConfigPath && !frpcPath) return;
    relayState.requested = true;
    relayStartTask ||= startOwnedRelay().finally(() => { relayStartTask = null; });
    await relayStartTask;
  }

  async function stopOwnedRelay() {
    relayState.ready = false;
    const owned = relayController;
    if (!owned) return;
    try {
      if (await owned.stop() !== false && relayController === owned) relayController = null;
    } catch (error) {
      diagnostics.log("warn", "relay", "stop-unconfirmed", { error: error.message });
    }
  }

  function currentClassroom() {
    try {
      return service.s.classes.at(-1) || null;
    } catch {
      return null;
    }
  }

  function currentJoinBundle() {
    if (!transportHost || !teacherCertificatePem)
      throw new RpcError("教师端未启用 TLS 课堂连接，无法生成加入信息");
    if (relayState.requested && !relayState.ready) throw new RpcError("中继路由尚未就绪");
    const current = currentClassroom();
    if (!current || current.ended) throw new RpcError("请先创建课堂");
    const expiresAt = Date.now() + 8 * 60 * 60 * 1000;
    const joinCapability = service.issueJoinCapability({
      classroomId: current.id,
      route: transportRoute,
      expiresAt,
    });
    return createJoinBundle({
      endpoint: publicEndpoint || transportHost.endpoint,
      classroomId: current.id,
      certificatePem: teacherTrustPem || teacherCertificatePem,
      expiresAt,
      route: transportRoute,
      joinCapability,
    });
  }

  function shouldPromptStatistics(c) {
    return !!c && statisticsEligible.has(c.id) && hasStatisticsWork(c) && statsPrompted.shouldPrompt(c.id);
  }

  async function saveStatisticsDialog() {
    const current = currentClassroom();
    if (!current) throw new RpcError("没有可保存的课堂统计");
    const result = await host.dialog.showSaveDialog({
      title: "保存学生统计文件",
      defaultPath: "uuuclass-statistics-" + current.id.slice(0, 8) + ".json",
      filters: [{ name: "学生统计 JSON", extensions: ["json"] }],
    });
    if (result.canceled || !result.filePath) return { saved: false };
    saveManualSnapshot(result.filePath, {...current,liveConnections:current.ended?{}:authority.liveConnections(current.id)});
    return { saved: true, path: result.filePath };
  }

  async function promptStatisticsSave() {
    const current = currentClassroom();
    if (!shouldPromptStatistics(current)) return "skipped";
    const { response } = await host.dialog.showMessageBox({
      type: "question",
      title: "保存学生统计",
      message: "是否保存本次课堂的学生统计文件？",
      detail: "统计文件只用于历史查看，不包含可恢复的课堂或练习源码。",
      buttons: ["保存统计文件…", "不保存", "取消"],
      defaultId: 0,
      cancelId: 2,
    });
    if (response === 2) return statsPrompted.record(current.id, "cancel");
    if (response === 0) {
      try {
        const result = await saveStatisticsDialog();
        if (!result.saved) return statsPrompted.record(current.id, "cancel");
        return statsPrompted.record(current.id, "saved");
      } catch (error) {
        await host.dialog.showMessageBox({
          type: "warning",
          title: "保存失败",
          message: "统计文件保存失败：" + error.message,
          buttons: ["确定"],
        });
        return statsPrompted.record(current.id, "error");
      }
    }
    return statsPrompted.record(current.id, "skipped");
  }

  function registerReusedModules() {
    const ipcMain = {
      handle(channel, fn) {
        ops[channel] = (args) => fn(event(), ...(Array.isArray(args) ? args : args === undefined ? [] : [args]));
      },
      on() {},
    };
    registerMaintenanceIpc({ ipcMain, roles: new Map([[1, "teacher"]]), classroom: service, maintenance, diagnostics });
    registerServerProfileIpc({
      ipcMain,
      roles: new Map([[1, "teacher"]]),
      classroom: service,
      storeFile: profileFile,
      startupSelectedId: startupProfile?.id || "",
      dialog: host.dialog,
      runtimeStatus: mediaHostState,
      checkConnection: checkServerConnection,
    });
  }

  const startMedia = teacherMedia.ops?.["media-start"];
  if (startMedia) teacherMedia.ops["media-start"] = async args => {
    if (!selectedMatchesRunning()) throw Error("服务器配置已更改，请重启应用后开始广播");
    return startMedia(args);
  };
  const statisticsScheduler = createStatisticsScheduler({
    save: (classroom) => saveTempSnapshot(statisticsTempDir(), {...classroom,liveConnections:classroom.ended?{}:authority.liveConnections(classroom.id)}),
  });

  let tickError = "";
  const timer = setInterval(() => {
    try {
      service.tick();
    } catch (error) {
      tickError = error.message;
      diagnostics.log("error", "classroom", "tick-failed", { error: error.message });
    }
    try {
      const snapshot = statisticsScheduler.tick(currentClassroom());
      if (snapshot?.error && !tickError) tickError = "统计快照失败：" + snapshot.error.message;
    } catch {
      /* statistics snapshots are advisory */
    }
  }, 500);

  // Recovered unfinished history is not live classroom or broadcast authorization.
  if (currentClassroom() && !currentClassroom().ended) service.act("end");

  const update = createUpdateOps({
    dataDir,
    version,
    role: "teacher",
    // Standard updates only run while no classroom is live; the gate discards the
    // verified download if the classroom state changed in the meantime.
    canInstall: () => {
      const current = currentClassroom();
      return !current || !!current.ended;
    },
    send,
  });
  const ops = {
    ...previewOps(),
    hello: () => ({ role: "teacher", version, dataDir, remote: false }),
    "app-version": () => version,
    "is-remote-student": () => false,
    state: () => gateway.command("teacher", 1, "state", {}),
    command: async ({ op, args }) => {
      const started = Date.now();
      if (String(op).startsWith("admin"))
        throw new RpcError("Maintenance operations require the owner-authorized boundary");
      const commandArgs =
        op === "create"
          ? { ...(args || {}), teacherVersion: version }
          : args || {};
      if (op === "end") {
        const current = service.current();
        if (commandArgs.classroom && commandArgs.classroom !== current.id)
          throw new RpcError("Invalid session");
        // Leave classroom authority and the relay up while viewers retire.
        await teacherMedia.media?.stop("classroom-ended");
      }
      const result = await gateway.command("teacher", 1, op, commandArgs);
      const currentId = result?.classes?.at(-1)?.id;
      if (
        currentId &&
        (op === "create" ||
          [
            "join",
            "draft",
            "submit",
            "confirm",
            "present",
            "attendance",
            "check",
            "checkAck",
            "checkRespond",
          ].includes(op))
      )
        statisticsEligible.add(currentId);
      if (String(op) !== "state")
        diagnostics.log(result?.ok === false ? "warn" : "info", "teacher", "command", {
          operation: String(op).slice(0, 40),
          ok: result?.ok !== false,
          durationMs: Date.now() - started,
          correlationId: typeof args?.operationId === "string" ? args.operationId : undefined,
          classroomId: typeof args?.classroom === "string" ? args.classroom : undefined,
        });
      if (op === "end" || op === "create" && result?.ok !== false) maintenance.clear();
      return result;
    },
    "import-roster": async ({ bytesBase64 }) => {
      if (!bytesBase64) throw new RpcError("未选择名单文件");
      const importClassroom = service.current().id;
      const buffer = Buffer.from(String(bytesBase64), "base64");
      const records = await parseRoster(buffer);
      if (service.current().id !== importClassroom) throw new RpcError("Classroom changed during import");
      return gateway.command("teacher", 1, "importRoster", { records });
    },
    "join-bundle": async () => { await ensureRelayReady(); return currentJoinBundle(); },
    "copy-join-text": async () => {
      await ensureRelayReady();
      const bundle = currentJoinBundle();
      const text = JSON.stringify(bundle);
      await host.clipboard.writeText(text);
      const readBack = await host.clipboard.readText();
      return { ok: true, length: text.length, copied: readBack === text };
    },
    "export-join": async () => {
      await ensureRelayReady();
      const bundle = currentJoinBundle();
      const result = await host.dialog.showSaveDialog({
        title: "保存课堂加入信息",
        defaultPath: "uuuclass-join.json",
        filters: [{ name: "课堂加入信息", extensions: ["json"] }],
      });
      if (result.canceled || !result.filePath) return { saved: false };
      fs.writeFileSync(result.filePath, JSON.stringify(bundle, null, 2));
      return { saved: true, path: result.filePath };
    },
    transport: () => {
      const current = currentClassroom();
      return transportHost
        ? {
            enabled: true,
            endpoint: publicEndpoint || transportHost.endpoint,
            classroomId: current && !current.ended ? current.id : null,
            tls: !!tls,
            relay: { ...relayState },
          }
        : { enabled: false };
    },
    "statistics-save": async () => await saveStatisticsDialog(),
    "statistics-open": async () => {
      const result = await host.dialog.showOpenDialog({
        title: "打开学生统计文件（只读）",
        properties: ["openFile"],
        filters: [{ name: "学生统计 JSON", extensions: ["json"] }],
      });
      if (result.canceled || !result.filePaths?.length) return { opened: false };
      const statistics = readStatisticsFile(result.filePaths[0]);
      return { opened: true, path: result.filePaths[0], html: renderStatisticsHtml(statistics) };
    },
    "statistics-prompt": async ({ classroomId }) => {
      const current = currentClassroom();
      if (!current || current.id !== classroomId) return { decision: "skipped" };
      return { decision: await promptStatisticsSave() };
    },
    "update-check": async (args) => await update.check(args || {}),
    "update-installer": () => update.installer(),
    "update-started": () => update.completeStartup(),
    "update-attempt-status": () => update.attemptStatus(),
    "classroom-export": async () => {      const current = currentClassroom();
      if (!current) throw new RpcError("没有可导出的课堂");
      if (!current.ended) throw new RpcError("只能导出已结束的课堂；请先结束当前课堂");
      const result = await host.dialog.showSaveDialog({
        title: "导出课堂 ZIP 归档",
        defaultPath: "uuuclass-classroom-" + current.id.slice(0, 8) + ".zip",
        filters: [{ name: "课堂归档", extensions: ["zip"] }],
      });
      if (result.canceled || !result.filePath) return { saved: false };
      let statistics = null;
      try {
        if (hasStatisticsWork(current)) statistics = buildStatistics(current);
      } catch {
        statistics = null;
      }
      const exported = await exportClassroomZip({
        classroom: {...current,resourceBlobs:Object.fromEntries([...new Set([...(current.materials||[]).map(m=>m.sha256),...current.exercises.flatMap(e=>[e,...Object.values(e.drafts||{}),...Object.values(e.submissions||{})]).flatMap(d=>(d.resources?.entries||[]).map(r=>r.sha256))])].filter(h=>service.s.resourceBlobs?.[h]).map(h=>[h,service.s.resourceBlobs[h]]))},
        statistics,
        version,
        file: result.filePath,
      });
      diagnostics.log("info", "classroom", "export-zip", { ok: true, bytes: exported.bytes });
      return { saved: true, path: exported.path, bytes: exported.bytes, summary: exported.summary };
    },
    "classroom-import": async () => {
      const result = await host.dialog.showOpenDialog({
        title: "导入课堂 ZIP 归档",
        properties: ["openFile"],
        filters: [{ name: "课堂归档", extensions: ["zip"] }],
      });
      const file = result?.filePaths?.[0];
      if (result?.canceled || !file) return { imported: false };
      const archive = await readClassroomZip(file);
      const state = service.importHistory(archive.classroom);
      diagnostics.log("info", "classroom", "import-zip", {
        ok: true,
        classroomId: archive.classroom.id,
      });
      return {
        imported: true,
        path: file,
        summary: archive.summary,
        classes: state?.classes?.length ?? 0,
      };
    },
    "classroom-export-summary": () => {
      const current = currentClassroom();
      if (!current) return { available: false };
      return {
        available: !!current.ended,
        classroomId: current.id,
        title: current.title || "",
        hasStatistics: hasStatisticsWork(current),
      };
    },
    "send-image": async ({ dataUrl, name }) => {
      if (!dataUrl || !/^data:image\/(png|jpeg|webp|bmp|gif);base64,/.test(dataUrl))
        throw new RpcError("Unsupported image");
      const base64 = dataUrl.split(",")[1] || "";
      if (base64.length > 900000) throw new RpcError("Image too large");
      const bytes = Buffer.from(base64, "base64");
      if (!bytes.length) throw new RpcError("Invalid image");
      const result = await gateway.command("teacher", 1, "addMaterial", {
        name: String(name || "课堂图片").slice(0, 120),
        type: "image/png",
        size: bytes.length,
        data: base64,
      });
      diagnostics.log("info", "teacher", "material", { operation: "send", ok: result?.ok !== false });
      return result;
    },
    thumbnail: ({ classroom, exercise, student }) => {
      const uploaded = service.thumbnailFor?.(classroom, exercise, student);
      if (uploaded)
        return {
          status: "uploaded",
          image: uploaded.image,
          width: uploaded.width,
          height: uploaded.height,
        };
      return { status: "missing" };
    },
    review: ({ classroom, exercise, student }) => diagnose(service, classroom, exercise, student),
    "local-open": async ({ filePath }) => {
      if (typeof filePath !== "string" || !filePath) throw new RpcError("缺少文件路径");
      return readSourceFile(filePath);
    },
    "local-save": async value => {
      if (!value || typeof value.filePath !== "string" || !value.filePath) throw new RpcError("缺少保存路径");
      return writeSourceFile(value.filePath, value);
    },
    "local-save-as": async value => {
      const result = await host.dialog.showSaveDialog({title:"保存本地源代码",defaultPath:(value?.suggestedName || "exercise") + ".html",filters:[{name:"网页文件",extensions:["html"]}]});
      if (result.canceled || !result.filePath) return null;
      if(value?.resolveResources)value=await value.resolveResources(result.filePath);
      value=associateCssFile(result.filePath,value);
      if (value?.cssMode === "external") {
        const sibling = path.join(path.dirname(result.filePath), require("./app/css-policy.cjs").validateCSSFilename(value.cssFilename));
        if (fs.existsSync(sibling)) {
          const answer = await host.dialog.showMessageBox({type:"warning", message:"同名 CSS 文件已存在，是否覆盖？", detail:sibling, buttons:["覆盖", "取消"], defaultId:1, cancelId:1});
          if (answer.response !== 0) return null;
        }
      }
      return writeSourceFile(result.filePath,value || {});
    },
    "diagnostics-log": ({ level, area, message, data }) => {
      diagnostics.log(level || "info", area || "ui", message || "", data || {});
      return true;
    },
    "diagnostics-export": ({ filePath }) => {
      diagnostics.exportTo(filePath);
      return { ok: true, path: filePath };
    },
    "diagnostics-folder": () => diagnostics.folder(),
    "classroom-status": () => {
      const current = currentClassroom();
      return {
        classroomId: current?.id || "",
        ended: current ? !!current.ended : true,
        tickError,
        promptStatistics: shouldPromptStatistics(current),
        transport: transportHost ? { enabled: true, endpoint: publicEndpoint || transportHost.endpoint } : { enabled: false },
        relay: { ...relayState },
      };
    },
    "transport-ready": () => ({
      enabled: !!transportHost,
      tls: !!tls,
      endpoint: transportHost ? publicEndpoint || transportHost.endpoint : "",
    }),
    shutdown: async ({ promptStatistics = true } = {}) => {
      let proceed = true;
      if (promptStatistics) {
        try {
          const decision = await promptStatisticsSave();
          if (decision === "cancel" || decision === "error") proceed = false;
        } catch {
          proceed = true;
        }
      }
      if (!proceed) return { quit: false };
      clearInterval(timer);
      // Wait for authenticated media teardown before taking down its relay.
      try { await teacherMedia.shutdown(); }
      catch (error) {
        diagnostics.log("warn", "media", "stop-unconfirmed", { error: error.message });
      } finally {
        await stopOwnedRelay();
      }
      try {
        authority?.close();
      } catch {
        /* authority close is best effort */
      }
      try {
        transportHost?.close();
      } catch {
        /* transport close is best effort */
      }
      maintenance.clear();
      diagnostics.log("info", "app", "exit", { phase: "shutdown" });
      host.close();
      return { quit: true };
    },
  };

  registerReusedModules();

  // Media operations are part of the same framed channel as the classroom.
  Object.assign(ops, teacherMedia.ops);
  ops['administrator-authorize']=({identityId,enabled=true})=>{
    const c=service.current();
    if(c.ended||!c.sessions[identityId])throw Error('请选择已加入当前课堂的身份');
    const file=path.join(dataDir,'administrator-authorizations.json');
    const previous=readJsonFile(file,{});
    const ids=new Set(previous.classroomId===c.id?previous.identities:[]);
    if(enabled)ids.add(identityId);else ids.delete(identityId);
    writeJsonAtomic(file,{classroomId:c.id,identities:[...ids]});
    diagnostics.log('info','maintenance','management-authorization',{ok:true,classroomId:c.id});
    return {ok:true};
  };

  // Teacher responses carry the live media snapshot (and the source catalog) so the
  // native window never has to guess whether a broadcast is running.
  const classroomState = ops.state;
  ops.state = async () => {
    const state = await classroomState();
    for(const classroom of state?.classes||[]){classroom.liveConnections=classroom.ended?{}:authority?.liveConnections(classroom.id)||{};classroom.windowPresence=classroom.ended?{}:authority?.windowPresence(classroom.id)||{};}
    return state && typeof state === "object" ? { ...state, media: teacherMedia.state() } : state;
  };
  const classroomCommand = ops.command;
  ops.command = async (args) => {
    const result = await classroomCommand(args);
    for (const classroom of result?.classes || []) {
      classroom.liveConnections=classroom.ended?{}:authority.liveConnections(classroom.id);
      classroom.windowPresence=classroom.ended?{}:authority.windowPresence(classroom.id);
    }
    const op = String(args?.op || "");
    try {
      return await teacherMedia.afterCommand(op, result);
    } finally {
      if (op === "end") await stopOwnedRelay();
    }
  };

  require('./resource-ops.cjs').attachResources({ops,dataDir,scopeKey:()=>service.s.classes.at(-1)?.id||"library",materials:()=>service.s.classes.at(-1)?.materials||[],
    command:async(op,args)=>gateway.command("teacher",1,op,args),
    getBlob:hash=>{const b=service.s.resourceBlobs?.[hash]||service.s.classes.flatMap(c=>c.materials||[]).find(m=>m.sha256===hash);if(!b)throw Error("图片资源不存在");return b;},
  });
  return { host, ops, diagnostics, service, gateway, authority, transportHost, stopOwnedRelay, teacherMedia };
}

module.exports = { startTeacherCore };
