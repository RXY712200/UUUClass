"use strict";
// Networked student core: no local Classroom and no teaching authority.
// The original `createStudentTransportProxy` owns the join bundle, scoped resume
// credential, pending-command store, reconnection and authority revocation; this
// module only adapts it to the native window.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { createHost, eventFor, RpcError } = require("./host.cjs");
const { saveMaterialFile, materialFile } = require("./app/material-cache.cjs");
const { readSourceFile, writeSourceFile, associateCssFile } = require("./app/local-source.cjs");
const { createDiagnostics } = require("./app/diagnostics.cjs");
const { createMaintenance } = require("./app/maintenance.cjs");
const { registerStudentMaintenanceIpc } = require("./app/student-maintenance-ipc.cjs");
const { previewOps } = require("./preview-ops.cjs");
const { createUpdateOps } = require("./update-ops.cjs");
const { createStudentMedia } = require("./media-student.cjs");

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/bmp", "image/gif"];
const MAX_MATERIAL_BYTES = 700000;

function extensionFor(data) {
  if (data.startsWith("iVBORw0KGgo")) return ".png";
  if (data.startsWith("/9j/")) return ".jpg";
  if (data.startsWith("R0lGOD")) return ".gif";
  if (data.startsWith("Qk")) return ".bmp";
  if (data.startsWith("UklGR")) return ".webp";
  return "";
}

async function startStudentCore({ dataDir, version, joinFile, send }) {
  const host = createHost({ role: "student", dataDir, version, send });
  const diagnostics = createDiagnostics({ userData: dataDir, role: "student", version });
  diagnostics.log("info", "app", "startup", { phase: "core-ready" });
  const { createStudentTransportProxy } = await import("./app/integration/student-client.mjs");
  const proxy = createStudentTransportProxy({ dataDir, appVersion: version });
  let maintenanceInitializationError='';
  try{require('./app/maintenance.cjs').initializePrivateMaintenance({userData:dataDir,initializationFile:path.join(__dirname,'runtime-assets','maintenance-init.json'),publicKey:require('./update-defaults.json').publicKeyPem});}
  catch(error){maintenanceInitializationError=error.message;}
  const maintenance = createMaintenance({ userData: dataDir });
  let maintenanceScope='';
  function synchronizeMaintenance(view){
    if(!view||!Array.isArray(view.classes)||view.mediaAuthenticated===false)return;
    const c=view.classes?.at(-1),identity=view.identity;
    const scope=c&&!c.ended&&identity?.id?`${c.id}:${identity.id}`:'';
    if(maintenanceScope&&scope!==maintenanceScope)maintenance.clearLocal();
    maintenanceScope=scope;
    maintenance.bindLocalScope(scope);
  }
  if (joinFile) {
    try {
      proxy.configure(fs.readFileSync(joinFile, "utf8"));
    } catch (error) {
      diagnostics.log("warn", "student", "join", { phase: "rejected", error: error.message });
    }
  }

  // Student media receiver: the teacher authority already returns a student view
  // with each classroom response, so the receiver only has to follow that view.
  let studentMedia;
  try {
    studentMedia = await createStudentMedia({ send, proxy, dataDir });
  } catch (error) {
    diagnostics.log("error", "media", "receiver-unavailable", { error: error.stack || error.message });
    studentMedia = {
      apply: async (result) =>
        result && result.media ? { ...result, media: { ...result.media, state: "stopped", error: error.message } } : result,
      state: () => ({ state: "stopped", mode: "no-room", reason: "媒体接收组件不可用：" + error.message, error: error.message }),
      tick: async () => {},
      shutdown: async () => {},
    };
  }
  let latestMediaResult;
  const runtimeAuto = require('./runtime-auto.cjs').automaticRuntime({onReady:async()=>{
    const next=await createStudentMedia({send,proxy,dataDir});
    await studentMedia.shutdown(); studentMedia=next;
    if(latestMediaResult)await studentMedia.apply(latestMediaResult);
  }});
  const event = () => eventFor("student");

  async function retrieveMaterial(material) {
    if (!material || typeof material.id !== "string") throw new RpcError("Invalid material");
    if (material.type !== undefined && !IMAGE_TYPES.includes(material.type))
      throw new RpcError("Unsupported material");
    const dir = path.join(dataDir, "materials");
    const file = materialFile(dir, material);
    const checksum = (bytes) => createHash("sha256").update(bytes).digest("hex");
    if (material.sha256 && fs.existsSync(file)) {
      const bytes = fs.readFileSync(file);
      if (checksum(bytes) === material.sha256)
        return { ok: true, path: file, cached: true, dataUrl: "data:" + material.type + ";base64," + bytes.toString("base64") };
    }
    const result = await proxy.command("student", 1, "getMaterial", {
      id: "",
      token: "",
      material: material.id,
    });
    if (!result?.ok) throw new RpcError("Image retrieval failed");
    const payload = result.result?.material;
    if (!payload?.data) throw new RpcError("Image retrieval failed");
    const bytes = Buffer.from(payload.data, "base64");
    if (!bytes.length || bytes.length > MAX_MATERIAL_BYTES) throw new RpcError("Image too large");
    const data = bytes.toString("base64");
    if (!extensionFor(data)) throw new RpcError("Invalid image");
    if (material.sha256 && checksum(bytes) !== material.sha256)
      throw new RpcError("课堂图片校验失败");
    const saved = saveMaterialFile(dir, material, bytes, { replace: true });
    diagnostics.log("info", "student", "material", { operation: "retrieve", ok: true });
    return { ok: true, path: saved.path, dataUrl: "data:" + material.type + ";base64," + data };
  }

  const update = createUpdateOps({
    dataDir,
    version,
    role: "student",
    canInstall: () => {
      const view = proxy.getView();
      const current = view?.classes?.at(-1);
      return !view?.identity || !current || !!current.ended;
    },
    send,
  });
  const ops = {
    ...previewOps(),
    "update-check": async (args) => await update.check(args || {}),
    "update-installer": () => update.installer(),
    "update-started": () => update.completeStartup(),
    "update-attempt-status": () => update.attemptStatus(),
    hello: () => ({ role: "student", version, dataDir, remote: true }),
    "app-version": () => version,
    "is-remote-student": () => true,
    "join-status": () => proxy.status(),
    "import-join": async ({ value }) => {
      if (typeof value !== "string" || value.length > 64 * 1024)
        throw new RpcError("课堂加入信息无效");
      const result = await proxy.configure(value);
      diagnostics.log("info", "student", "join", { phase: "configured", ok: true });
      return result;
    },
    "pending-archive": () => proxy.listPendingArchive(),
    "dismiss-pending": ({ id }) => proxy.dismissPending(id),
    command: async ({ op, args }) => {
      const started = Date.now();
      try {
        const result = await proxy.command("student", 1, op, args || {});
        if (String(op) !== "state" && String(op) !== "activity" && String(op) !== "heartbeat")
          diagnostics.log(result?.ok === false ? "warn" : "info", "student", "command", {
            operation: String(op).slice(0, 40),
            ok: result?.ok !== false,
            durationMs: Date.now() - started,
            correlationId: typeof args?.operationId === "string" ? args.operationId : undefined,
            classroomId: typeof args?.classroom === "string" ? args.classroom : undefined,
          });
        return result;
      } catch (error) {
        diagnostics.log("error", "student", "command", {
          operation: String(op).slice(0, 40),
          ok: false,
          code: error.message,
        });
        throw error;
      }
    },
    "retrieve-material": retrieveMaterial,
    "apply-window-policy": async ({ policy }) => host.windows.applyPolicy(policy || {}),
    "local-open": async ({ filePath }) => {
      if (typeof filePath !== "string" || !filePath) throw new RpcError("缺少文件路径");
      const extension = path.extname(filePath).toLowerCase();
      if (![".html", ".htm", ".css"].includes(extension)) throw new RpcError("不支持的文件类型");
      const stats = fs.statSync(filePath);
      if (!stats.isFile() || stats.size > 5 * 1024 * 1024)
        throw new RpcError("文件过大或不是普通文件");
      return readSourceFile(filePath);
    },
    "read-local-image": async ({ filePath }) => {
      if (typeof filePath !== "string" || !filePath) throw new RpcError("缺少图片路径");
      const extension = path.extname(filePath).toLowerCase();
      if (![".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif"].includes(extension))
        throw new RpcError("Unsupported or corrupted image");
      if (fs.statSync(filePath).size > 40 * 1024 * 1024) throw new RpcError("Local image too large");
      const dataUrl = await host.images.readAsPngDataUrl(filePath);
      if (!dataUrl) throw new RpcError("Unsupported or corrupted image");
      return { name: path.basename(filePath), dataUrl };
    },
    "local-save": async (value) => {
      if (!value || typeof value.filePath !== "string") throw new RpcError("缺少保存路径");
      return writeSourceFile(value.filePath, value);
    },
    "local-save-as": async (value) => {
      const result = await host.dialog.showSaveDialog({
        title: "保存本地源代码",
        defaultPath: (value?.suggestedName || "exercise") + ".html",
        filters: [{ name: "网页文件", extensions: ["html"] }],
      });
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
      return writeSourceFile(result.filePath, value || {});
    },
    "submit-thumbnail": async (a) => {
      if (
        !a ||
        typeof a.exercise !== "string" ||
        !Number.isSafeInteger(a.version) ||
        typeof a.image !== "string" ||
        Buffer.byteLength(a.image, "utf8") > 180 * 1024
      )
        return { ok: false, reason: "invalid" };
      try {
        const result = await proxy.command("student", 1, "thumbnailUpload", {
          exercise: a.exercise,
          version: a.version,
          image: a.image,
          width: a.width,
          height: a.height,
        });
        if (result?.ok === false)
          return { ok: false, reason: result.error?.message || "缩略图未获确认" };
        return { ok: true };
      } catch (error) {
        return { ok: false, reason: String(error.message || error).slice(0, 160) };
      }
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
    "media-state": () => ({...studentMedia.state(),provisioning:runtimeAuto.state()}),
    "runtime-retry": async()=>{void runtimeAuto.retry();return runtimeAuto.state();},
    shutdown: async () => {
      maintenance.clearLocal();
      runtimeAuto.close();
      clearInterval(mediaTimer);
      try { await studentMedia.shutdown(); }
      finally {
        proxy.close();
        host.close();
      }
      return { ok: true };
    },
  };

  let mediaTickRunning = false;
  const mediaTimer = setInterval(async () => {
    if (mediaTickRunning) return;
    mediaTickRunning = true;
    try { await studentMedia.tick(); }
    catch (error) { diagnostics.log("warn", "media", "receiver-tick-failed", { error: error.message }); }
    finally { mediaTickRunning = false; }
  }, 500);
  mediaTimer.unref();

  // Every classroom response can carry a new media view; the receiver follows it.
  const classroomCommand = ops.command;
  ops.command = async (args) => {
    if(args?.op==='mediaDemand')studentMedia.retry?.();
    latestMediaResult=await classroomCommand(args);
    synchronizeMaintenance(latestMediaResult);
    const result=await studentMedia.apply(latestMediaResult);
    return result && typeof result==='object'
      ? {...result,media:{...(result.media || studentMedia.state()),provisioning:runtimeAuto.state()}}
      : result;
  };

  require('./resource-ops.cjs').attachResources({ops,dataDir,scopeKey:()=>proxy.getView()?.identity?.classroom||"unjoined",materials:()=>proxy.getView()?.classes?.at(-1)?.materials||[],command:async(op,args)=>{
    const r=await proxy.command("student",1,op,args);if(r?.ok===false)throw Error(r.error?.message||"图片传输失败");return r?.result||r;
  }});
  registerStudentMaintenanceIpc({
    ipcMain: {
      handle(channel, fn) {
        ops[channel] = (args) => fn(event(), ...(Array.isArray(args) ? args : [args]));
      },
      on() {},
    },
    roles: new Map([[1, "student"]]),
    maintenance,
    classroom:{current:()=>{const view=proxy.getView();synchronizeMaintenance(view);return {id:maintenanceScope};}},
    initializationError:()=>maintenanceInitializationError,
    diagnostics,
    dialog: host.dialog,
  });

  ops['student-maintenance-authenticate']=async(input)=>{
    const password=typeof input==='string'?input:input?.password;
    synchronizeMaintenance(proxy.getView());
    maintenance.activateLocal(password,maintenanceScope);
    maintenance.activateAuthorizedLocal(maintenanceScope);
    if(input?.remote===true)await proxy.administrator('administratorAuthenticate',{password});
    return maintenance.status();
  };
  ops['student-administrator-view']=()=>proxy.administrator('administratorView',{});
  ops['student-administrator-correct']=args=>proxy.administrator('administratorCorrect',args);
  return { host, ops, diagnostics, proxy };
}

module.exports = { startStudentCore };
