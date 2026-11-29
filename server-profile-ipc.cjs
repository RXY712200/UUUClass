"use strict";
const { loadStore, saveStore, validateProfile, readiness, publicExport, publicProfile } = require("./server-profiles.cjs");

function registerServerProfileIpc({ ipcMain, roles, classroom, storeFile, startupSelectedId, dialog }) {
  let store = loadStore(storeFile);
  let pendingFile = null;
  let dirty = false;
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
      restartRequired: dirty || (store.selectedId || "") !== (startupSelectedId || ""),
      readiness: readiness(selected),
    };
  }
  const handlers = {
    "server-profiles-status"(event) { teacher(event); return status(); },
    "server-profiles-save"(event, input) {
      teacher(event);
      const profile = validateProfile(input);
      if (activeClassroom() && profile.id === store.selectedId)
        throw Error("请先结束当前课堂，再修改当前选中的服务器配置");
      const existing = store.profiles.findIndex((p) => p.id === profile.id);
      if (existing >= 0) store.profiles[existing] = profile;
      else store.profiles.push(profile);
      store = saveStore(storeFile, store);
      dirty = true;
      return status();
    },
    "server-profiles-select"(event, id) {
      teacher(event);
      if (activeClassroom()) throw Error("请先结束当前课堂，再切换服务器配置");
      if (id && !store.profiles.some((p) => p.id === id)) throw Error("Unknown server profile");
      store = saveStore(storeFile, { ...store, selectedId: id || "" });
      dirty = true;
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
      dirty = true;
      return status();
    },
    "server-profiles-check"(event) { teacher(event); return status().readiness; },
    "server-profiles-export"(event) { teacher(event); return publicExport(store); },
    async "server-profiles-choose"(event) {
      teacher(event);
      if (activeClassroom()) throw Error("请先结束当前课堂，再导入服务器配置");
      if (!dialog?.showOpenDialog) throw Error("File chooser unavailable");
      const picked = await dialog.showOpenDialog({ properties: ["openFile"], filters: [{ name: "Teacher configuration", extensions: ["uuuconfig", "json"] }] });
      if (picked.canceled || !picked.filePaths?.[0]) return null;
      const stat = require("node:fs").statSync(picked.filePaths[0]);
      if (stat.size <= 0 || stat.size > 64 * 1024) throw Error("Configuration file is empty or too large");
      const value = require("node:fs").readFileSync(picked.filePaths[0], "utf8");
      let parsed;
      try { parsed = JSON.parse(value); } catch { throw Error("Configuration file is not JSON"); }
      if (parsed?.schema !== "uuuclass.server-profile/1" || !Array.isArray(parsed.profiles) || parsed.profiles.length > 50)
        throw Error("Configuration schema is invalid");
      const profiles = parsed.profiles.map(validateProfile);
      const selectedId = profiles.some((profile) => profile.id === parsed.selectedId) ? parsed.selectedId : "";
      pendingFile = { schema: parsed.schema, profiles, selectedId };
      return { profiles: profiles.map(publicProfile), selectedId, bytes: stat.size };
    },
    "server-profiles-cancel"(event) { teacher(event); pendingFile = null; return true; },
    "server-profiles-confirm"(event, replace) {
      teacher(event);
      if (activeClassroom()) throw Error("请先结束当前课堂，再导入服务器配置");
      if (!pendingFile) throw Error("No configuration file selected");
      let next = pendingFile;
      if (replace !== true) {
        const merged = [...store.profiles];
        for (const profile of pendingFile.profiles) {
          const index = merged.findIndex((item) => item.id === profile.id);
          if (index >= 0) merged[index] = profile; else merged.push(profile);
        }
        next = { schema: pendingFile.schema, selectedId: pendingFile.selectedId || store.selectedId, profiles: merged };
      }
      store = saveStore(storeFile, next);
      pendingFile = null;
      dirty = true;
      return status();
    },
    "server-profiles-import"(event, value, confirmed, replace) {
      teacher(event);
      if (activeClassroom()) throw Error("请先结束当前课堂，再导入服务器配置");
      if (confirmed !== true) throw Error("请确认导入内容可信");
      if (typeof value !== "string" || Buffer.byteLength(value) > 256 * 1024) throw Error("服务器配置文本过大或无效");
      let parsed;
      try { parsed = JSON.parse(value); } catch { throw Error("Server profile bundle is not JSON"); }
      if (parsed?.schema !== "uuuclass.server-profile/1" || !Array.isArray(parsed.profiles) || parsed.profiles.length < 1 || parsed.profiles.length > 50)
        throw Error("Server profile bundle schema is invalid");
      const profiles = parsed.profiles.map(validateProfile);
      const selectedId = profiles.some((profile) => profile.id === parsed.selectedId) ? parsed.selectedId : "";
      let next = { schema: parsed.schema, selectedId: selectedId || store.selectedId, profiles };
      if (replace !== true) {
        const merged = [...store.profiles];
        for (const profile of profiles) {
          const index = merged.findIndex((item) => item.id === profile.id);
          if (index >= 0) merged[index] = profile; else merged.push(profile);
        }
        next = { schema: "uuuclass.server-profile/1", selectedId: selectedId || store.selectedId, profiles: merged };
      }
      store = saveStore(storeFile, next);
      dirty = true;
      return status();
    },
  };
  for (const [channel, handler] of Object.entries(handlers)) ipcMain.handle(channel, handler);
  return { handlers, status: () => status() };
}
module.exports = { registerServerProfileIpc };
