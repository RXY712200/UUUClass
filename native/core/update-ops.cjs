"use strict";
// Native update support: the verified download chain from packaging/windows is
// reused unchanged, and only the installer handoff is native. The channel is
// configured by the operator in `<data>/update.json`; no endpoint is baked in and
// nothing is fetched unless a signed manifest and public key are configured.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { runStartupGate } = require("./app/packaging/windows/update-gate.cjs");

const NOTICE_UNCONFIGURED = "当前版本未配置更新通道；课堂功能不受影响。";
const NOTICE_ERROR = "无法完成版本检查，已进入课堂；可稍后手动重试。";

// Release builds ship the public channel metadata beside the core so ordinary
// users never enter URLs or keys; a user file only overrides it deliberately.
function loadDefaults() {
  try {
    const value = JSON.parse(fs.readFileSync(path.join(__dirname, "update-defaults.json"), "utf8"));
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

function loadConfig(dataDir) {
  const defaults = loadDefaults();
  // Legacy signed-MSI fixtures are an explicit isolated development boundary,
  // never an implicit replacement of the packaged publisher key.
  if (process.env.UUUCLASS_UPDATE_TEST === "1") {
    const stored = JSON.parse(fs.readFileSync(path.join(dataDir, "update.json"), "utf8"));
    if (stored.testMode !== true || !/^http:\/\/127\.0\.0\.1:\d+\//.test(stored.feedUrl || "")) throw Error("Isolated fixture URL required");
    return { ...stored, allowedHosts: ["127.0.0.1"], legacyFixture: true };
  }
  return defaults;
}

// Installer type from the file signature: MSI compound file vs PE executable (§267 bundles).
function sniffInstaller(file) {
  try {
    const handle = fs.openSync(file, "r");
    try {
      const header = Buffer.alloc(2);
      fs.readSync(handle, header, 0, 2, 0);
      return header[0] === 0xd0 && header[1] === 0xcf ? "msi" : "bundle";
    } finally {
      fs.closeSync(handle);
    }
  } catch {
    return "bundle";
  }
}

function safeRead(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function processAlive(pid) {
  if(!Number.isSafeInteger(pid)||pid<=0)return false;
  try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH';}
}
async function installationActive(attempt,root,role) {
  if(processAlive(attempt.helperPid)||processAlive(attempt.installerPid))return true;
  try{const lock=JSON.parse(fs.readFileSync(root+'.uuuclass-lock','utf8'));if(processAlive(lock.pid))return true;}catch{}
  if(process.platform!=='win32')return false;
  // Inno's existing setup mutex covers elevated children as well as the launcher.
  // MSI's existing execution mutex covers the older MSI handoff path.
  const names=['UUUCLASS-components-'+role,'UUUCLASS-components-test-'+role,'Global\\_MSIExecute'];
  const script=`$active=$false; foreach($name in @(${names.map(n=>"'"+n+"'").join(',')})){try{$m=[Threading.Mutex]::OpenExisting($name);$m.Dispose();$active=$true}catch [Threading.WaitHandleCannotBeOpenedException]{}catch{$active=$true}}; if($active){'active'}else{'idle'}`;
  try{
    const run=require('node:util').promisify(require('node:child_process').execFile);
    const {stdout}=await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:8000});
    return stdout.trim()!=='idle';
  }catch{return true;}
}
async function reconcileAttempt({dataDir,appRoot,role,isActive=installationActive}) {
  const file=path.join(dataDir,'update-state.json');let attempt;
  try{attempt=JSON.parse(fs.readFileSync(file,'utf8'));}catch{return null;}
  if(attempt.pending!==true||await isActive(attempt,appRoot,role))return attempt;
  attempt={...attempt,pending:false,success:false,interrupted:true,at:new Date().toISOString()};
  const temporary=file+'.tmp';fs.writeFileSync(temporary,JSON.stringify(attempt));fs.renameSync(temporary,file);
  return attempt;
}

function createUpdateOps({ dataDir, version, role, canInstall, send, channel: injectedChannel, appRoot: injectedRoot }) {
  let pending = null;
  let checking = null;

  function announce(event, data) {
    try {
      send({ event, data });
    } catch {
      /* progress reporting must not break the check */
    }
  }

  function check(options = {}) {
    if (checking) return checking;
    checking = checkOnce(options).finally(() => { checking = null; });
    return checking;
  }
  async function checkOnce({ manual = false } = {}) {
    const config = injectedChannel || loadConfig(dataDir);
    if (!config.legacyFixture) return componentCheck(config, manual);
    if (!config.publicKeyPem || !(config.feedUrl || config.versionPointerUrl))
      return { configured: false, action: "enter", notice: NOTICE_UNCONFIGURED, currentVersion: version };
    pending = null;
    let result;
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 150000);
    try {
      result = await runStartupGate({
        currentVersion: version,
        fetchImpl: (url, options = {}) => fetch(url, { ...options, signal: options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal }),
        role,
        arch: "x64",
        metadataUrl: config.feedUrl,
        versionPointerUrl: config.versionPointerUrl,
        atomgitApiBase: config.atomgitApiBase || undefined,
        allowedHosts: config.allowedHosts,
        trustedPublicKeyPem: config.publicKeyPem,
        allowInsecureHttp: config.testMode,
        manual,
        tempDir: os.tmpdir(),
        beforeInstall: () => {
          if (typeof canInstall !== "function") return true;
          try {
            return canInstall() === true;
          } catch {
            return false;
          }
        },
        applyUpdate: async ({ filePath, manifest }) => {
          // The verified artifact is either the complete offline setup bundle
          // (recommended, one click for end users) or a bare MSI. The type is read
          // from the bytes, never from a user-supplied name.
          controller.signal.throwIfAborted();
          const kind = sniffInstaller(filePath);
          const target = kind === "msi" && !/\.msi$/i.test(filePath)
            ? filePath.replace(/\.exe$/i, ".msi")
            : filePath;
          if (target !== filePath) fs.renameSync(filePath, target);
          pending = {
            path: target,
            kind,
            role,
            version: String(manifest?.version || ""),
            size: Number(manifest?.size || 0),
            sha512: String(manifest?.sha512 || ""),
          };
          return { restart: true };
        },
        onProgress: (progress) =>
          announce("update.progress", { received: progress.received, total: progress.total }),
        onStatus: (status) => announce("update.status", status),
      });
    } catch (error) {
      clearTimeout(deadline); pending = null;
      return { configured: true, action: "enter", notice: NOTICE_ERROR, error: String(error?.message || error) };
    }
    clearTimeout(deadline);
    if (result.action !== "restart" || !pending) {
      pending = null;
      return { configured: true, currentVersion: version, ...result, notice: result.notice || (result.current ? "已是最新版本。" : "") };
    }
    return {
      configured: true,
      currentVersion: version,
      action: "restart",
      updated: true,
      version: pending.version,
      installer: pending,
      notice: `已下载并校验 v${pending.version} 的完整安装包，可以立即安装。`,
    };
  }

  const components = require("./app/packaging/windows/components.cjs");
  const appRoot = path.resolve(injectedRoot || process.env.UUUCLASS_APP_ROOT || path.join(__dirname, ".."));
  async function componentCheck(channel, manual) {
    pending = null;
    if (!channel.publicKeyPem) return { configured: false, action: "enter", notice: "发行签名公钥尚未配置；当前版本可正常使用。正式发布准备完成后才能启用在线更新。" };
    if (canInstall && canInstall() !== true) return { configured: true, action: "enter", reason: "classroom-active", notice: "课堂进行中，更新已推迟。" };
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 150000);
    try {
      const release = await components.resolveRelease(channel, role, controller.signal);
      const m = release.manifest;
      if (components.compare(version, m.version) > 0) return { configured: true, action: "enter", current: true, warning: "local-newer" };
      const attempt = await reconcileAttempt({dataDir,appRoot,role});
      if (attempt?.pending === true || (!manual && attempt?.success === false && attempt?.version === m.version)) return { configured: true, action: "enter", reason: "install-previously-failed", notice: "上次更新尚未成功；当前版本保持可用。可稍后手动重试。" };
      if (components.compare(version,m.version) === 0) { try { await components.verifyTree(appRoot,m,controller.signal); return { configured:true,action:"enter",current:true }; } catch (error) { controller.signal.throwIfAborted(); } }
      announce("update.status",{phase:"downloading",version:m.version});
      const cache = path.join(dataDir,"component-cache");
      const plan = await components.downloadUpdate({channel,role,root:appRoot,cache,currentVersion:version,signal:controller.signal,release,onProgress:p=>announce("update.progress",p)});
      if (plan.action !== "ready") return {configured:true,action:"enter",warning:"local-newer"};
      const bootstrap = await components.getArchive(m.bootstrap,m.tag,path.join(cache,"archives"),release.net,controller.signal,p=>announce("update.progress",p));
      controller.signal.throwIfAborted();
      if (canInstall && canInstall() !== true) return {configured:true,action:"enter",reason:"classroom-active"};
      components.writeJSON(path.join(cache,"selected.json"),release.envelope);
      pending={path:bootstrap.file,kind:"setup",role,version:m.version,size:m.bootstrap.size,sha512:m.bootstrap.sha512,componentCache:cache,envelope:release.envelope};
      return {configured:true,action:"restart",version:m.version,installer:{...pending,envelope:undefined},downloadedBytes:plan.downloadedBytes+bootstrap.bytes,reused:plan.reused};
    } catch(error) { pending=null;return {configured:true,action:"enter",notice:NOTICE_ERROR,error:String(error.message)}; }
    finally { clearTimeout(timer); }
  }
  async function completeStartup() {
    const channel=injectedChannel || loadDefaults();
    const installed=channel.publicKeyPem?components.readInstalled(appRoot,channel,role):null;
    if(!installed||installed.manifest.version!==version)return {role,version,verified:false};
    let previous=null;try{previous=JSON.parse(fs.readFileSync(path.join(dataDir,"update-state.json"),"utf8"));}catch{}
    if(previous?.success===true&&previous?.version===version)return {role,version,verified:true};
    await components.verifyTree(appRoot,installed.manifest);
    // Starting the preserved old version is not successful installation of the target.
    if(previous?.version && previous.version!==version && previous.success!==true){
      await reconcileAttempt({dataDir,appRoot,role});
      return {role,version,verified:true};
    }
    components.writeJSON(path.join(dataDir,"update-state.json"),{...previous,version,role,success:true,pending:false,actualStarted:true,at:new Date().toISOString()});
    return {role,version,verified:true};
  }
  return {
    check,
    completeStartup,
    attemptStatus:()=>reconcileAttempt({dataDir,appRoot,role}),
    pending: () => pending,
    // The installer path is only handed out after a verified download in this
    // process; nothing is re-derived from user input.
    installer: async () => {
      if (!pending || (typeof canInstall === "function" && canInstall() !== true)) return null;
      const candidate = pending;
      if (candidate.envelope) {
        const m=components.verifyEnvelope(candidate.envelope,injectedChannel || loadDefaults(),{role,version:candidate.version});
        // Setup reconstructs and verifies the payload from signed archives before activation.
        // The executable handoff here independently rechecks its signed metadata and bytes.
      }
      const hash = require("node:crypto").createHash("sha512");
      let size = 0;
      for await (const bytes of fs.createReadStream(candidate.path)) { size += bytes.length; hash.update(bytes); }
      if (pending !== candidate || size !== candidate.size || hash.digest("base64") !== candidate.sha512) { pending = null; throw Error("更新安装包已改变，请重新检查更新"); }
      return { ...candidate };
    },
  };
}

module.exports = { reconcileAttempt, installationActive, createUpdateOps, loadConfig, NOTICE_UNCONFIGURED, NOTICE_ERROR };
