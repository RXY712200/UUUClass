"use strict";
const { loadStore, saveStore, validateProfile, readiness, publicExport } = require("./server-profiles.cjs");

function registerServerProfileIpc({ ipcMain, roles, classroom, storeFile, startupSelectedId }) {
  let store = loadStore(storeFile);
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
      profiles: store.profiles,
      selectedId: store.selectedId,
      selected,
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
    "server-profiles-import"(event, value, confirmed) {
      teacher(event);
      if (activeClassroom()) throw Error("请先结束当前课堂，再导入服务器配置");
      if (confirmed !== true) throw Error("请确认导入内容可信");
      let parsed;
      try { parsed = JSON.parse(value); } catch { throw Error("Server profile bundle is not JSON"); }
      if (!Array.isArray(parsed?.profiles)) throw Error("Server profile bundle is invalid");
      const profiles = parsed.profiles.map(validateProfile);
      if (profiles.length > 50) throw Error("Too many server profiles");
      const selectedId = profiles.some((profile) => profile.id === parsed.selectedId) ? parsed.selectedId : "";
      store = saveStore(storeFile, { schema: parsed.schema || "uuuclass.server-profile/1", selectedId, profiles });
      dirty = true;
      return status();
    },
  };
  for (const [channel, handler] of Object.entries(handlers)) ipcMain.handle(channel, handler);
  return { handlers, status: () => status() };
}
module.exports = { registerServerProfileIpc };
