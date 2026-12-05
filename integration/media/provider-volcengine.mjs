"use strict";
// Actual provider adapter for the formal server runtime. Two supported paths:
// 1) an official token-generation tool (configured executable) is invoked with
//    a structured stdin request; no AppKey appears in argv or logs;
// 2) documented RTC OpenAPI calls (BanRoomUser 2020-12-01, GetRoomUsersProperty,
//    ListUsages 2024-03-01) are signed with Volcengine V4 and sent through an
//    injectable transport. Tests use mock transport/tool; no live call is made.
import crypto from "node:crypto";
import {spawn} from "node:child_process";
import fs from "node:fs";

const REGION = "cn-north-1";
const SERVICE = "rtc";
const HOST = "rtc.volcengineapi.com";
const API_ORIGIN = "https://" + HOST;

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}
function hmac(key, value) {
  return crypto.createHmac("sha256", key).update(value).digest();
}
function amzDate(now) {
  return new Date(now).toISOString().replace(/[:-]|\.\d{3}/g, "");
}

function signV4({ method, path, query, body, ak, sk, now, region = REGION, service = SERVICE, host = HOST }) {
  const bodyText = body === undefined ? "" : JSON.stringify(body);
  const date = amzDate(now);
  const shortDate = date.slice(0, 8);
  const queryPairs = [];
  for (const key of Object.keys(query || {}).sort()) {
    const value = query[key];
    for (const item of Array.isArray(value) ? value : [value])
      queryPairs.push(encodeURIComponent(key) + "=" + encodeURIComponent(item));
  }
  const queryString = queryPairs.join("&");
  const payloadHash = sha256Hex(bodyText);
  const headers = {
    "content-type": "application/json",
    host,
    "x-content-sha256": payloadHash,
    "x-date": date,
  };
  const signedHeaders = Object.keys(headers).sort().join(";");
  const canonicalHeaders = Object.keys(headers)
    .sort()
    .map((key) => key + ":" + headers[key] + "\n")
    .join("");
  const canonicalRequest = [method, path, queryString, canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const scope = shortDate + "/" + region + "/" + service + "/request";
  const stringToSign = ["HMAC-SHA256", date, scope, sha256Hex(canonicalRequest)].join("\n");
  const signingKey = hmac(hmac(hmac(hmac(sk, shortDate), region), service), "request");
  const signature = crypto.createHmac("sha256", signingKey).update(stringToSign).digest("hex");
  return {
    headers: {
      ...headers,
      authorization:
        "HMAC-SHA256 Credential=" + ak + "/" + scope + ", SignedHeaders=" + signedHeaders + ", Signature=" + signature,
    },
    body: bodyText,
    url: API_ORIGIN + path + (queryString ? "?" + queryString : ""),
  };
}

async function callOpenApi({ action, version, body = undefined, query = {}, method = "POST", ak, sk, fetchImpl = globalThis.fetch, now = Date.now, region, service, timeoutMs = 8000 }) {
  if (typeof fetchImpl !== "function") throw new Error("provider transport unavailable");
  const params = { Action: action, Version: version, ...query };
  const signed = signV4({ method, path: "/", query: params, body: method === "GET" ? undefined : body, ak, sk, now, region, service });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  let json;
  try {
    response = await fetchImpl(signed.url, {
      method,
      headers: signed.headers,
      body: method === "GET" ? undefined : signed.body,
      signal: controller.signal,
    });
    if (!response || response.status !== 200) throw new Error("provider http " + (response?.status ?? "none"));
    json = await response.json();
  } finally {
    clearTimeout(timer);
  }
  const meta = json?.ResponseMetadata;
  if (meta && meta.Error) throw new Error("provider error " + (meta.Error.Code || "unknown"));
  return json?.Result ?? json;
}

function tokenToolInvoke({ tool, args = [], request, timeoutMs = 8000, spawnImpl = spawn }) {
  return new Promise((resolve, reject) => {
    const child = spawnImpl(tool, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("token tool deadline"));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      out += chunk.toString();
      if (Buffer.byteLength(out) > 16384) {
        clearTimeout(timer);
        child.kill("SIGKILL");
        reject(new Error("token tool oversize"));
      }
    });
    child.stderr.on("data", (chunk) => {
      err = (err + chunk.toString()).slice(-2048);
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(new Error("token tool failed: " + error.message));
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error("token tool exited " + code));
      try {
        resolve(JSON.parse(out));
      } catch {
        reject(new Error("token tool returned invalid JSON"));
      }
    });
    child.stdin.end(JSON.stringify(request));
  });
}

function parseRoomUsers(status) {
  const lists = [status?.Users, status?.UserList, status?.Result?.Users, status?.Result?.UserList].filter(Array.isArray);
  if (!lists.length) return { known: false, present: false, users: [] };
  const users = lists[0];
  // The actual 2023-11-01 response uses UserID and integer Status: 0 absent,
  // 1 present. Keep legacy boolean fixtures, but never infer absence for an
  // unknown status or malformed identity.
  const states=users.map(user=>{
    const id=user?.UserID ?? user?.UserId ?? user?.userId;
    if(typeof id!=="string"||!id)return null;
    if(Object.hasOwn(user,"Status"))return user.Status===0?false:user.Status===1?true:null;
    const value=user?.InRoom ?? user?.inRoom ?? user?.Online ?? user?.online;
    return typeof value==="boolean"?value:null;
  });
  if(states.some(value=>value===null))return {known:false,present:false,users:[]};
  const present=states.some(Boolean);
  return { known: true, present, users };
}

function createVolcengineProvider({
  config,
  references = {},
  fetchImpl = globalThis.fetch,
  spawnImpl = spawn,
  now = Date.now,
} = {}) {
  if (!config || config.schema !== "uuuclass.provider-volcengine/1")
    throw new Error("provider configuration required");
  const resolve = (ref) => {
    if (!/^secret:\/\/[A-Za-z0-9_./-]{1,220}$/.test(ref || "")) throw new Error("provider secret reference required");
    const file = references[ref];
    if (!file) throw new Error("unresolved provider secret");
    return fs.readFileSync(file, "utf8").trim();
  };

  const bans=new Map();
  return Object.freeze({
    kind: "verified-volcengine-server",
    async issue({ appId, roomId, userId, role, expiresAtMs, issuerRef }) {
      if (!appId || !roomId || !userId) throw new Error("issuer identity required");
      if (!["publisher", "viewer"].includes(role)) throw new Error("issuer role required");
      if (!Number.isSafeInteger(expiresAtMs) || expiresAtMs <= now()) throw new Error("issuer expiry required");
      // Per-slot issuer reference is mandatory in the formal pool; the global
      // appKeyRef fallback is retained only for legacy single-app fixtures.
      const appKey = issuerRef ? resolve(issuerRef) : resolve(config.appKeyRef);
      const result = await tokenToolInvoke({
        tool: config.tokenTool,
        args: Array.isArray(config.tokenToolArgs) ? config.tokenToolArgs : [],
        spawnImpl,
        request: {
          appId,
          roomId,
          userId,
          privileges: [role === "publisher" ? "publish" : "subscribe"],
          expiresAtMs,
          appKey,
        },
      });
      if (
        !result ||
        result.appId !== appId ||
        result.roomId !== roomId ||
        result.userId !== userId ||
        result.expiresAtMs !== expiresAtMs ||
        !Array.isArray(result.privileges) ||
        JSON.stringify(result.privileges) !== JSON.stringify([role === "publisher" ? "publish" : "subscribe"]) ||
        typeof result.token !== "string" ||
        !result.token ||
        Buffer.byteLength(result.token) > 8192 ||
        typeof result.streamId !== "string" ||
        !result.streamId
      )
        throw new Error("token tool returned mismatched grant");
      return Object.freeze({ ...result });
    },
    async retire({ operationId, providerIdentity, banUntilMs, localStopped }) {
      if (!providerIdentity) return { confirmed: false };
      const seconds = Math.max(1, Math.ceil((banUntilMs - now()) / 1000));
      const key=JSON.stringify([operationId,providerIdentity.appId,providerIdentity.roomId,providerIdentity.userId]);
      for(const [id,until] of bans)if(until<=now())bans.delete(id);
      let blockedUntil=bans.get(key)||0;
      if(blockedUntil<banUntilMs){
      const banStarted=now();
      const result = await callOpenApi({
        action: "BanRoomUser",
        version: "2020-12-01",
        body: {
          AppId: providerIdentity.appId,
          RoomId: providerIdentity.roomId,
          UserId: providerIdentity.userId,
          ForbiddenInterval: seconds,
        },
        ak: resolve(config.accessKeyRef),
        sk: resolve(config.secretKeyRef),
        fetchImpl,
        now: now(),
      });
      const accepted =
        result === true ||
        result?.Result === true ||
        result?.success === true ||
        result?.Message === "success" ||
        result?.message === "success" ||
        result?.Result?.message === "success";
      if (!accepted) return { operationId, confirmed: false, reason:"Provider ban expiry not confirmed" };
      blockedUntil=banStarted+seconds*1000;
      if(bans.size>=1024)throw Error("Provider ban receipt bound");
      bans.set(key,blockedUntil);
      }
      // Acceptance of the ban call is not proof of removal. Query the room and
      // require the user to be absent before settling; otherwise retain
      // uncertainty (the provider may take time, and the lease still owns it).
      let absent = false,reason="Provider still reports user in room";
      try {
        const status = await callOpenApi({
          action: "GetRoomUsersProperty",
          version: "2023-11-01",
          method: "GET",
          query: { AppId: providerIdentity.appId, RoomId: providerIdentity.roomId, UserIds: [providerIdentity.userId] },
          ak: resolve(config.accessKeyRef),
          sk: resolve(config.secretKeyRef),
          fetchImpl,
          now: now(),
        });
        const users = parseRoomUsers(status);
        absent = users.known && !users.present;
        if(!users.known)reason="Provider room-user response not recognized";
      } catch(error) {
        reason=String(error?.message||"Provider status unavailable").slice(0,160);
        absent = false;
      }
      const accessRevoked = absent && blockedUntil >= banUntilMs;
      const confirmed = accessRevoked && localStopped === true;
      return {
        operationId,
        confirmed,
        accessRevoked,
        reentryBlockedUntilMs: accessRevoked ? blockedUntil : undefined,
        reason: confirmed?undefined:reason,
      };
    },
    async status({ appId, roomId, userIds }) {
      const result = await callOpenApi({
        action: "GetRoomUsersProperty",
        version: "2023-11-01",
        method: "GET",
        query: { AppId: appId, RoomId: roomId, UserIds: userIds },
        ak: resolve(config.accessKeyRef),
        sk: resolve(config.secretKeyRef),
        fetchImpl,
        now: now(),
      });
      return { ...parseRoomUsers(result), raw: result };
    },
    async usage({ appId, startTime, endTime }) {
      const result = await callOpenApi({
        action: "ListUsages",
        version: "2024-03-01",
        body: { AppId: appId, StartTime: startTime, EndTime: endTime },
        ak: resolve(config.accessKeyRef),
        sk: resolve(config.secretKeyRef),
        fetchImpl,
        now: now(),
      });
      // Vendor usage has an 8-hour delay; callers must retain uncertainty.
      return result;
    },
  });
}

export { REGION, SERVICE, HOST, signV4, callOpenApi, tokenToolInvoke, parseRoomUsers, createVolcengineProvider };
