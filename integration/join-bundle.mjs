// Teacher-generated classroom join information.
//
// The bundle is the out-of-band trust bootstrap: it carries the reachable
// endpoint, the classroom, and the teacher's certificate. The student app
// validates the declared SHA-256 fingerprint against the certificate before
// connecting, then pins the certificate as the only trusted CA for that
// connection. A substituted teacher or relay therefore fails closed; there is
// no silent trust-on-first-use.
import { X509Certificate } from "node:crypto";

export const JOIN_BUNDLE_VERSION = 1;
const MAX_BUNDLE_BYTES = 64 * 1024;

function normalizeFingerprint(value) {
  return String(value || "")
    .replace(/:/g, "")
    .toUpperCase();
}

export function certificateFingerprint(pem) {
  return new X509Certificate(pem).fingerprint256;
}

export function createJoinBundle({
  endpoint,
  classroomId,
  certificatePem,
  expiresAt,
  route = "",
  joinCapability = "",
}) {
  const url = new URL(endpoint);
  if (url.protocol !== "https:") throw Error("课堂加入地址必须使用 HTTPS");
  if (url.username || url.password) throw Error("课堂加入地址不能包含账号密码");
  if (typeof classroomId !== "string" || !classroomId || classroomId.length > 256)
    throw Error("课堂标识无效");
  const certificate = new X509Certificate(certificatePem);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now())
    throw Error("课堂加入信息有效期无效");
  if (joinCapability && !/^[a-f0-9]{64}$/.test(joinCapability))
    throw Error("课堂加入凭据无效");
  return {
    version: JOIN_BUNDLE_VERSION,
    endpoint: url.origin,
    classroomId,
    certificatePem: certificate.toString(),
    fingerprintSha256: certificate.fingerprint256,
    route: String(route || "").slice(0, 128),
    joinCapability,
    expiresAt,
    createdAt: Date.now(),
  };
}

export function parseJoinBundle(value, { now = Date.now() } = {}) {
  let bundle = value;
  if (typeof value === "string") {
    if (Buffer.byteLength(value, "utf8") > MAX_BUNDLE_BYTES)
      throw Error("课堂加入信息过大");
    try {
      bundle = JSON.parse(value);
    } catch {
      throw Error("课堂加入信息不是有效的 JSON");
    }
  }
  if (!bundle || bundle.version !== JOIN_BUNDLE_VERSION)
    throw Error("课堂加入信息版本不受支持");
  if (typeof bundle.certificatePem !== "string" || !bundle.certificatePem)
    throw Error("课堂加入信息缺少教师证书");
  let certificate;
  try {
    certificate = new X509Certificate(bundle.certificatePem);
  } catch {
    throw Error("课堂加入信息中的教师证书无法解析");
  }
  if (
    normalizeFingerprint(certificate.fingerprint256) !==
    normalizeFingerprint(bundle.fingerprintSha256)
  )
    throw Error("教师证书指纹不匹配，已拒绝该课堂加入信息");
  let url;
  try {
    url = new URL(bundle.endpoint);
  } catch {
    throw Error("课堂加入地址无效");
  }
  if (url.protocol !== "https:")
    throw Error("课堂加入地址必须使用 HTTPS");
  if (url.username || url.password)
    throw Error("课堂加入地址不能包含账号密码");
  if (
    typeof bundle.classroomId !== "string" ||
    !bundle.classroomId ||
    bundle.classroomId.length > 256
  )
    throw Error("课堂加入信息中的课堂标识无效");
  if (!Number.isFinite(bundle.expiresAt))
    throw Error("课堂加入信息缺少有效期");
  if (now > bundle.expiresAt)
    throw Error("课堂加入信息已过期，请向教师索取新的加入信息");
  const publicKey = certificate.publicKey;
  return {
    version: JOIN_BUNDLE_VERSION,
    endpoint: url.origin,
    classroomId: bundle.classroomId,
    certificatePem: certificate.toString(),
    fingerprintSha256: certificate.fingerprint256,
    route: typeof bundle.route === "string" ? bundle.route.slice(0, 128) : "",
    joinCapability:
      typeof bundle.joinCapability === "string" &&
      /^[a-f0-9]{64}$/.test(bundle.joinCapability)
        ? bundle.joinCapability
        : "",
    expiresAt: bundle.expiresAt,
    createdAt: Number.isFinite(bundle.createdAt) ? bundle.createdAt : 0,
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
  };
}
