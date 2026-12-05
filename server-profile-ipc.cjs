"use strict";
const { isDeepStrictEqual } = require("node:util");
const {
  loadStore,
  saveStore,
  validateProfile,
  readiness,
  publicExport,
  publicProfile,
} = require("./server-profiles.cjs");

function uniqueById(profiles) {
  const seen = new Set();
  for (const profile of profiles) {
    if (seen.has(profile.id)) throw Error("服务器配置包含重复标识");
    seen.add(profile.id);
  }
  return profiles;
}
function validateWithExisting(input, store, options = {}) {
  const existing = store.profiles.find((item) => item.id === input?.id) || null;
  return validateProfile(input, { ...options, existing });
}
function mergeProfiles(base, incoming, selectedId) {
  const merged = [...base.profiles];
  let resolvedSelection = selectedId;
  for (const profile of incoming) {
    const index = merged.findIndex((item) => item.id === profile.id);
    if (index >= 0) {
      merged[index] = validateProfile(profile, { existing: merged[index] });
    } else {
      const { id, ...values } = profile;
      const equivalent = merged.find(({ id: existingId, ...existing }) => isDeepStrictEqual(existing, values));
      if (!equivalent) merged.push(profile);
      else if (resolvedSelection === id) resolvedSelection = equivalent.id;
    }
  }
  if (merged.length > 50) throw Error("服务器配置最多支持 50 项");
  return {
    schema: "uuuclass.server-profile/1",
    selectedId:
      (resolvedSelection && merged.some((item) => item.id === resolvedSelection)
        ? resolvedSelection
        : "") || base.selectedId,
    profiles: merged,
  };
}

function registerServerProfileIpc({ ipcMain, roles, classroom, storeFile, startupSelectedId, dialog, runtimeStatus = null, checkConnection = null }) {
  let store = loadStore(storeFile);
  const startupSelected = store.profiles.find((profile) => profile.id === startupSelectedId) || null;
  let pendingFile = null;
  function teacher(event) {
    if (event.senderFrame !== event.sender.mainFrame || roles.get(event.sender.id) !== "teacher")
      throw Error("Teacher only");
  }
  function activeClassroom() {
    const current = classroom.s.classes.at(-1);
    return current && !current.ended ? current : null;
  }
  function status() {
    const selected = store.profiles.find((p) => p.id === store.selectedId) || null;
    return {
      schema: store.schema,
      profiles: store.profiles.map(publicProfile),
      selectedId: store.selectedId,
      selected: selected ? publicProfile(selected) : null,
      startupSelectedId,
      restartRequired: (store.selectedId || "") !== (startupSelectedId || "") || !isDeepStrictEqual(selected, startupSelected),
      readiness: readiness(selected, isDeepStrictEqual(selected, startupSelected) && typeof runtimeStatus === "function" ? runtimeStatus(selected) : null),
    };
  }
  const handlers = {
    "server-profiles-status"(event) { teacher(event); return status(); },
    "server-profiles-save"(event, input) {
      teacher(event);
      if (!input || typeof input !== "object" || Array.isArray(input))
        throw Error("服务器配置无效");
      const clearProtected = Array.isArray(input.clearProtected)
        ? input.clearProtected
        : [];
      const raw = { ...input };
      delete raw.clearProtected;
      const existing = store.profiles.find((p) => p.id === raw.id) || null;
      const profile = validateProfile(raw, { existing, clearProtected });
      if (activeClassroom() && profile.id === store.selectedId)
        throw Error("请先结束当前课堂，再修改当前选中的服务器配置");
      const index = store.profiles.findIndex((p) => p.id === profile.id);
      const profiles = [...store.profiles];
      if (index >= 0) profiles[index] = profile;
      else profiles.push(profile);
      if (profiles.length > 50) throw Error("服务器配置最多支持 50 项");
      store = saveStore(storeFile, { ...store, profiles });
      return status();
    },
    "server-profiles-select"(event, id) {
      teacher(event);
      if (activeClassroom()) throw Error("请先结束当前课堂，再切换服务器配置");
      if (id && !store.profiles.some((p) => p.id === id)) throw Error("Unknown server profile");
      store = saveStore(storeFile, { ...store, selectedId: id || "" });
      return status();
    },
    "server-profiles-delete"(event, id) {
      teacher(event);
      if (activeClassroom()) throw Error("请先结束当前课堂，再删除服务器配置");
      store = saveStore(storeFile, {
        ...store,
        profiles: store.profiles.filter((p) => p.id !== id),
        selectedId: store.selectedId === id ? "" : store.selectedId,
      });
      return status();
    },
    "server-profiles-check"(event) {
      teacher(event);
      const current = status();
      if (current.restartRequired)
        return { ...current.readiness, ready: false, state: "restart-required", reason: "请重启应用以应用服务器配置" };
      return checkConnection ? checkConnection() : current.readiness;
    },
    "server-profiles-export"(event) { teacher(event); return publicExport(store); },
    async "server-profiles-choose"(event) {
      teacher(event);
      if (activeClassroom()) throw Error("请先结束当前课堂，再导入服务器配置");
      if (!dialog?.showOpenDialog) throw Error("File chooser unavailable");
      const picked = await dialog.showOpenDialog({ properties: ["openFile"], filters: [{ name: "Teacher configuration", extensions: ["uuuconfig", "json"] }] });
      if (picked.canceled || !picked.filePaths?.[0]) return null;
      const stat = require("node:fs").statSync(picked.filePaths[0]);
      if (stat.size <= 0 || stat.size > 64 * 1024) throw Error("服务器配置文件为空或过大");
      const value = require("node:fs").readFileSync(picked.filePaths[0], "utf8");
      let parsed;
      try { parsed = JSON.parse(value); } catch { throw Error("服务器配置文件不是有效的 JSON"); }
      if (parsed?.schema !== "uuuclass.server-profile/1" || !Array.isArray(parsed.profiles) || parsed.profiles.length < 1 || parsed.profiles.length > 50)
        throw Error("服务器配置格式无效");
      const profiles = uniqueById(
        parsed.profiles.map((profile) => validateWithExisting(profile, store)),
      );
      const selectedId = profiles.some((profile) => profile.id === parsed.selectedId) ? parsed.selectedId : "";
      pendingFile = { schema: parsed.schema, profiles, selectedId };
      return { profiles: profiles.map(publicProfile), selectedId, bytes: stat.size };
    },
    "server-profiles-cancel"(event) { teacher(event); pendingFile = null; return true; },
    "server-profiles-confirm"(event, replace) {
      teacher(event);
      if (activeClassroom()) throw Error("请先结束当前课堂，再导入服务器配置");
      if (!pendingFile) throw Error("No configuration file selected");
      let next;
      if (replace === true) {
        const profiles = uniqueById(pendingFile.profiles);
        next = {
          schema: "uuuclass.server-profile/1",
          selectedId: pendingFile.selectedId || "",
          profiles,
        };
      } else {
        next = mergeProfiles(store, pendingFile.profiles, pendingFile.selectedId);
      }
      store = saveStore(storeFile, next);
      pendingFile = null;
      return status();
    },
    "server-profiles-import"(event, value, confirmed, replace, clearProtected) {
      teacher(event);
      if (activeClassroom()) throw Error("请先结束当前课堂，再导入服务器配置");
      if (confirmed !== true) throw Error("请确认导入内容可信");
      if (typeof value !== "string" || Buffer.byteLength(value) > 256 * 1024) throw Error("服务器配置文本过大或无效");
      let parsed;
      try { parsed = JSON.parse(value); } catch { throw Error("Server profile bundle is not JSON"); }
      if (parsed?.schema !== "uuuclass.server-profile/1" || !Array.isArray(parsed.profiles) || parsed.profiles.length < 1 || parsed.profiles.length > 50)
        throw Error("服务器配置格式无效");
      const clear = Array.isArray(clearProtected) ? clearProtected : [];
      const profiles = uniqueById(
        parsed.profiles.map((profile) =>
          validateWithExisting(profile, store, { clearProtected: clear }),
        ),
      );
      const selectedId = profiles.some((profile) => profile.id === parsed.selectedId) ? parsed.selectedId : "";
      let next;
      if (replace === true) {
        next = { schema: parsed.schema, selectedId, profiles };
      } else {
        next = mergeProfiles(store, profiles, selectedId);
      }
      store = saveStore(storeFile, next);
      return status();
    },
  };
  for (const [channel, handler] of Object.entries(handlers)) ipcMain.handle(channel, handler);
  return { handlers, status: () => status() };
}
module.exports = { registerServerProfileIpc };
