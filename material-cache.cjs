"use strict";
const fs = require("node:fs");
const path = require("node:path");

const EXT = { "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/bmp": ".bmp", "image/gif": ".gif" };
function materialFile(dir, material) {
  if (!material || typeof material.id !== "string" || !EXT[material.type])
    throw Error("Unsupported material");
  const safe = material.id.replace(/[^A-Za-z0-9_-]/g, "");
  if (!safe) throw Error("Invalid material id");
  return path.join(dir, safe + EXT[material.type]);
}
function saveMaterialFile(dir, material, bytes, { replace = false } = {}) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 700000)
    throw Error("Invalid image payload");
  fs.mkdirSync(dir, { recursive: true });
  const file = materialFile(dir, material);
  if (!replace && fs.existsSync(file)) return { ok: true, path: file, cached: true };
  const temp = file + ".tmp";
  fs.writeFileSync(temp, bytes);
  fs.renameSync(temp, file);
  return { ok: true, path: file, cached: false };
}
module.exports = { materialFile, saveMaterialFile };
