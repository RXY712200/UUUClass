import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

export const ASSET_MANIFEST = JSON.parse(readFileSync(new URL("../../modules/server-media/runtime-assets.json", import.meta.url), "utf8"));

function present(base, relative) {
  return { path: join(base, relative), present: existsSync(join(base, relative)) };
}

export function discoverLinuxRuntime({ root = process.cwd(), sdkRoot = process.env.SDK || "", worker = "", supervisor = "", frps = "", frpc = "" } = {}) {
  const manifest = ASSET_MANIFEST.linux;
  const missing = [];
  const assets = {};
  if (!sdkRoot) missing.push("SDK root (SDK env)");
  else {
    const sdk = manifest.sdk.required.map((file) => present(sdkRoot, file));
    sdk.filter((item) => !item.present).forEach((item) => missing.push(item.path));
    assets.sdkRoot = resolve(sdkRoot);
    assets.sdk = sdk;
  }
  const nativeBase = join(root, manifest.native.root || "");
  assets.worker = present(nativeBase, worker || manifest.native.worker);
  assets.supervisor = present(nativeBase, supervisor || manifest.native.supervisor);
  if (!assets.worker.present) missing.push(assets.worker.path);
  if (!assets.supervisor.present) missing.push(assets.supervisor.path);
  assets.frps = frps ? { path: resolve(frps), present: existsSync(frps) } : { path: "", present: false };
  assets.frpc = frpc ? { path: resolve(frpc), present: existsSync(frpc) } : { path: "", present: false };
  if (frps && !assets.frps.present) missing.push(assets.frps.path);
  if (frpc && !assets.frpc.present) missing.push(assets.frpc.path);
  return { ready: missing.length === 0, missing, assets, rights: manifest.sdk.redistribution };
}

export function discoverWindowsRuntime({ root = "", required = null } = {}) {
  const manifest = ASSET_MANIFEST.windows;
  const base = root || manifest.root;
  const missing = [];
  const assets = (required || manifest.required).map((relative) => {
    const item = present(base, relative);
    if (!item.present) missing.push(item.path);
    return item;
  });
  return { ready: missing.length === 0, missing, root: resolve(base), assets, rights: manifest.rights };
}

export function assetHandoff() {
  return {
    schema: ASSET_MANIFEST.schema,
    linux: {
      sdkRoot: "owner-supplied SDK extraction (SDK env)",
      worker: join(ASSET_MANIFEST.linux.native.root, ASSET_MANIFEST.linux.native.worker),
      supervisor: join(ASSET_MANIFEST.linux.native.root, ASSET_MANIFEST.linux.native.supervisor),
      frps: "owner/external binary",
      frpc: "owner/external binary",
    },
    windows: {
      root: ASSET_MANIFEST.windows.root,
      required: ASSET_MANIFEST.windows.required,
    },
    rights: ASSET_MANIFEST.rights,
  };
}

