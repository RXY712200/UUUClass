"use strict";
// Provider-neutral server profile contract. No credentials or runtime launch.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const SCHEMA = "uuuclass.server-profile/1";
const MODES = new Set(["volcengine-vps", "self-hosted-experimental"]);
const EXPERIMENTAL = "实验性功能：未经真实服务器测试，不保证实际可用性。";
const FORBIDDEN = /secret|token|password|private.?key|credential|api.?key/i;
const PRIVATE_FIELDS = ["relayConfigPath", "frpcPath", "tlsCertPath", "tlsKeyPath"];

// Public profile updates and public-only imports omit protected main-only
// values. Preserve them unless the caller explicitly asks to clear a field.
function preserveProtected(input, existing, clearProtected = []) {
  const source = { ...input };
  const clear = new Set(Array.isArray(clearProtected) ? clearProtected : []);
  for (const field of PRIVATE_FIELDS) {
    if (clear.has(field)) {
      source[field] = "";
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
    route: profile.route || "",
    trust: profile.trust || "",
  };
}
function validateProfile(input, { existing = null, clearProtected = [] } = {}) {
  if (!input || typeof input !== "object") throw Error("Invalid server profile");
  input = { ...input };

  delete input.appIdPool;
  delete input.hostCapability;
  delete input.liveIngress;

  input = preserveProtected(input, existing, clearProtected);

  const allowed = new Set([
    "id", "name", "mode", "endpoint", "port", "route",
    "trust", "relayConfigPath", "frpcPath",
    "tlsCertPath", "tlsKeyPath"
  ]);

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
  const trust = typeof input.trust === "string" ? input.trust.trim().slice(0, 200) : "";
  const localRef = (value) => {
    if (value === undefined || value === "") return "";
    if (typeof value !== "string" || value.length > 500 || !path.isAbsolute(value) || /^[a-z][a-z0-9+.-]*:\/\//i.test(value))
      throw Error("Protected local reference must be an absolute filesystem path");
    return value;
  };
  
  return {
    id: typeof input.id === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(input.id) ? input.id : crypto.randomUUID(),
    name, mode: input.mode, endpoint, port, route, trust,
    relayConfigPath: localRef(input.relayConfigPath), frpcPath: localRef(input.frpcPath),
    tlsCertPath: localRef(input.tlsCertPath), tlsKeyPath: localRef(input.tlsKeyPath),
  };
}
function emptyStore() { return { schema: SCHEMA, selectedId: "", profiles: [] }; }
function loadStore(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    if (value?.schema !== SCHEMA || !Array.isArray(value.profiles)) return emptyStore();
    const profiles = [];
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
  if (!profile)
    return {
      ready: false, configured: false, live: false,
      mode: "", missing: [],
      reason: "未选择服务器配置"
    };

  if (profile.mode === "self-hosted-experimental")
    return {
      ready: false, configured: false, live: false,
      experimental: true, mode: profile.mode,
      missing: [], reason: EXPERIMENTAL
    };

  const missing = [];

  if (!profile.endpoint) missing.push("服务器地址");
  if (!profile.route) missing.push("中继路由");

  if (missing.length)
    return {
      ready: false, configured: false, live: false,
      mode: profile.mode, missing,
      reason: "服务器配置不完整：" + missing.join("、")
    };

  const ready =
    runtime?.ready === true &&
    runtime.profileId === profile.id;

  return {
    ready,
    configured: true,
    live: ready,
    mode: profile.mode,
    missing: [],
    reason: ready
      ? "课堂连接已就绪"
      : runtime?.reason || "尚未确认课堂连接"
  };
}

function publicExport(store) {
  return JSON.stringify({ schema: SCHEMA, selectedId: store.selectedId, profiles: store.profiles.map(publicProfile) }, null, 2);
}
module.exports = { SCHEMA, MODES, EXPERIMENTAL, PRIVATE_FIELDS, storePath, validateProfile, preserveProtected, loadStore, saveStore, readiness, publicExport, publicProfile, startupRouting };
