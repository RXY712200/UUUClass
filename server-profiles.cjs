"use strict";
// Provider-neutral server profile contract. No credentials or runtime launch.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const SCHEMA = "uuuclass.server-profile/1";
const MODES = new Set(["volcengine-vps", "self-hosted-experimental"]);
const EXPERIMENTAL = "实验性功能：未经真实服务器测试，不保证实际可用性。";
const FORBIDDEN = /secret|token|password|private.?key|credential|api.?key/i;
const PRIVATE_FIELDS = ["relayConfigPath", "frpcPath", "tlsCertPath", "tlsKeyPath", "hostCapability", "liveIngress"];

// Public profile updates and public-only imports omit protected main-only
// values. Preserve them unless the caller explicitly asks to clear a field.
function preserveProtected(input, existing, clearProtected = []) {
  const source = { ...input };
  const clear = new Set(Array.isArray(clearProtected) ? clearProtected : []);
  for (const field of PRIVATE_FIELDS) {
    if (clear.has(field)) {
      source[field] = field === "liveIngress" ? null : "";
      continue;
    }
    const supplied = Object.prototype.hasOwnProperty.call(input, field)
      ? input[field]
      : undefined;
    if ((supplied === undefined || supplied === "" || supplied === null) && existing)
      source[field] = existing[field];
  }
  return source;
}

function storePath(userData) { return path.join(userData, "server-profiles.json"); }
function startupRouting(profile, { endpoint = "", route = "" } = {}) {
  if (profile?.mode !== "volcengine-vps") return { endpoint, route };
  let selectedEndpoint = endpoint;
  let selectedRoute = route;
  if (!selectedEndpoint && profile.endpoint) {
    const url = new URL(profile.endpoint);
    if (profile.port) url.port = String(profile.port);
    selectedEndpoint = url.origin;
  }
  if (!selectedRoute && profile.route) selectedRoute = profile.route;
  return { endpoint: selectedEndpoint, route: selectedRoute };
}
function publicProfile(profile) {
  return {
    id: profile.id, name: profile.name, mode: profile.mode,
    endpoint: profile.endpoint || "", port: profile.port || 0,
    route: profile.route || "", appIdPool: Array.isArray(profile.appIdPool) ? [...profile.appIdPool] : [],
    trust: profile.trust || "",
  };
}
function validateProfile(input, { existing = null, clearProtected = [] } = {}) {
  if (!input || typeof input !== "object") throw Error("Invalid server profile");
  input = preserveProtected(input, existing, clearProtected);
  const allowed = new Set(["id", "name", "mode", "endpoint", "port", "route", "appIdPool", "trust", "relayConfigPath", "frpcPath", "tlsCertPath", "tlsKeyPath", "hostCapability", "liveIngress"]);
  for (const key of Object.keys(input)) {
    if (FORBIDDEN.test(key)) throw Error("Server profile cannot contain secrets");
    if (!allowed.has(key)) throw Error("Unknown server profile field");
  }
  if (!MODES.has(input.mode)) throw Error("Unsupported server mode");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 80) throw Error("Server profile name required");
  const endpoint = typeof input.endpoint === "string" ? input.endpoint.trim() : "";
  if (endpoint) {
    let url;
    try { url = new URL(endpoint); } catch { throw Error("Invalid server endpoint"); }
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || (url.pathname && url.pathname !== "/"))
      throw Error("Server endpoint must be a bare HTTPS origin without credentials, query, fragment or path");
  }
  const port = input.port === undefined || input.port === "" ? 0 : Number(input.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error("Invalid server port");
  const route = typeof input.route === "string" ? input.route.trim().slice(0, 128) : "";
  const appIdPool = Array.isArray(input.appIdPool)
    ? [...new Set(input.appIdPool.filter((id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id)))]
    : [];
  if (appIdPool.length > 15) throw Error("Server profile supports at most 15 AppId identifiers");
  const trust = typeof input.trust === "string" ? input.trust.trim().slice(0, 200) : "";
  const localRef = (value) => {
    if (value === undefined || value === "") return "";
    if (typeof value !== "string" || value.length > 500 || !path.isAbsolute(value) || /^[a-z][a-z0-9+.-]*:\/\//i.test(value))
      throw Error("Protected local reference must be an absolute filesystem path");
    return value;
  };
  if (input.hostCapability !== undefined && input.hostCapability !== "" && (typeof input.hostCapability !== "string" || input.hostCapability.length < 43 || input.hostCapability.length > 256))
    throw Error("Protected host capability is invalid");
  if (input.liveIngress !== undefined && input.liveIngress !== null) {
    if (typeof input.liveIngress !== "object" || Array.isArray(input.liveIngress)) throw Error("Live ingress is invalid");
    const keys = Object.keys(input.liveIngress);
    if (keys.length < 1 || keys.length > 6 || keys.some((key) => !['host','port','ca','cert','key','servername'].includes(key)))
      throw Error("Live ingress is invalid");
    for (const value of Object.values(input.liveIngress)) {
      if (!["string", "number", "boolean"].includes(typeof value) || (typeof value === "string" && value.length > 512))
        throw Error("Live ingress is invalid");
    }
    for(const field of ['host','servername'])if(input.liveIngress[field]!==undefined && (typeof input.liveIngress[field]!=="string"||!input.liveIngress[field].trim()||/[\s/\\]/.test(input.liveIngress[field])))throw Error('Invalid media ingress '+field);
    for (const field of ['ca','cert','key']) if (input.liveIngress[field]) localRef(input.liveIngress[field]);
    if (input.liveIngress.port !== undefined && (!Number.isInteger(input.liveIngress.port) || input.liveIngress.port < 1 || input.liveIngress.port > 65535)) throw Error('Invalid media ingress port');
    if (JSON.stringify(input.liveIngress).length > 2048) throw Error("Live ingress is invalid");
  }
  return {
    id: typeof input.id === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(input.id) ? input.id : crypto.randomUUID(),
    name, mode: input.mode, endpoint, port, route, appIdPool, trust,
    relayConfigPath: localRef(input.relayConfigPath), frpcPath: localRef(input.frpcPath),
    tlsCertPath: localRef(input.tlsCertPath), tlsKeyPath: localRef(input.tlsKeyPath),
    hostCapability: input.hostCapability || "", liveIngress: input.liveIngress || null,
  };
}
function emptyStore() { return { schema: SCHEMA, selectedId: "", profiles: [] }; }
function loadStore(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    if (value?.schema !== SCHEMA || !Array.isArray(value.profiles)) return emptyStore();
    const profiles = [];
    for(const item of value.profiles)if(item.liveIngress && Object.keys(item.liveIngress).length===1 && typeof item.liveIngress.room==="string")item.liveIngress=null;
    for (const item of value.profiles) { try { profiles.push(validateProfile(item)); } catch {} }
    const selectedId = profiles.some((p) => p.id === value.selectedId) ? value.selectedId : "";
    return { schema: SCHEMA, selectedId, profiles };
  } catch { return emptyStore(); }
}
function saveStore(file, store) {
  const profiles = store.profiles.map(validateProfile);
  const selectedId = profiles.some((p) => p.id === store.selectedId) ? store.selectedId : "";
  const value = { schema: SCHEMA, selectedId, profiles };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + ".tmp";
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2));
  fs.renameSync(temporary, file);
  return value;
}
function readiness(profile, runtime = null) {
  if (!profile) return { ready: false, configured: false, live: false, mode: "", missing: [], reason: "未选择服务器配置" };
  if (profile.mode === "self-hosted-experimental")
    return { ready: false, configured: false, live: false, experimental: true, mode: profile.mode, missing: [], reason: EXPERIMENTAL };
  const missing = [];
  if (!Array.isArray(profile.appIdPool) || profile.appIdPool.length !== 15) missing.push("15 个 AppId");
  if (!profile.endpoint) missing.push("endpoint");
  if (!profile.route) missing.push("route");
  if (!profile.hostCapability) missing.push("hostCapability");
  if (!profile.liveIngress || typeof profile.liveIngress !== "object") missing.push("liveIngress");
  if (missing.length)
    return { ready: false, configured: false, live: false, mode: profile.mode, missing,
      reason: "服务器配置不完整：" + missing.join("、") };
  if (!runtime)
    return { ready: false, configured: true, live: false, mode: profile.mode, missing: [],
      reason: "配置完整；尚未确认实际媒体主机已连接" };
  const live = runtime.connected === true && runtime.ready === true && runtime.authenticated === true &&
    runtime.profileId === profile.id && typeof runtime.evidence === "string" && runtime.evidence.length > 0;
  return { ready: live, configured: true, live, mode: profile.mode, missing: [],
    reason: live ? "已连接并确认当前媒体主机" : (runtime.reason || "未确认当前媒体主机连接") };
}
function publicExport(store) {
  return JSON.stringify({ schema: SCHEMA, selectedId: store.selectedId, profiles: store.profiles.map(publicProfile) }, null, 2);
}
module.exports = { SCHEMA, MODES, EXPERIMENTAL, PRIVATE_FIELDS, storePath, validateProfile, preserveProtected, loadStore, saveStore, readiness, publicExport, publicProfile, startupRouting };
