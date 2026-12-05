"use strict";
// Classroom archive: one ZIP that carries a complete ended classroom plus its
// statistics so a teacher can move or keep a record outside the live classroom.
//
// The archive is deliberately narrow: only known entry names are accepted, every
// entry is hashed in the manifest, and imports are validated before any classroom
// history is touched. Nothing here reads or writes server configuration,
// credentials or the live classroom.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const JSZip = require("jszip");

const FORMAT = "uuuclass-classroom-zip";
const SCHEMA = 1;
const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
const MAX_ENTRY_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_BYTES = 256 * 1024 * 1024;
const ALLOWED_ENTRIES = new Set(["manifest.json", "classroom.json", "statistics.json", "README.txt"]);
const allowedEntry=name=>ALLOWED_ENTRIES.has(name)||/^images\/[a-f\d]{64}$/.test(name);

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function declaredSize(entry) {
  const size = entry?._data?.uncompressedSize;
  return Number.isFinite(size) && size >= 0 ? size : 0;
}

function archiveError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function describeClassroom(classroom) {
  const exercises = Array.isArray(classroom.exercises) ? classroom.exercises : [];
  return {
    id: String(classroom.id || ""),
    title: String(classroom.title || "").slice(0, 200),
    ended: Boolean(classroom.ended),
    startedAt: classroom.startedAt ?? null,
    endedAt: classroom.endedAt ?? (typeof classroom.ended === "number" ? classroom.ended : null),
    roster: Array.isArray(classroom.roster) ? classroom.roster.length : 0,
    exercises: exercises.length,
    submissions: exercises.reduce((total, item) => total + Object.keys(item.submissions || {}).length, 0),
    recordedSubmissions:exercises.reduce((total,e)=>total+(e.participants||[]).filter(id=>(e.submissionCorrections?.[id]?.status||(e.submissions?.[id]?'submitted':'none'))==='submitted').length,0),
    attendanceRounds: Array.isArray(classroom.attendance) ? classroom.attendance.length : 0,
    checks: Array.isArray(classroom.checks) ? classroom.checks.length : 0,
    materials: Array.isArray(classroom.materials) ? classroom.materials.length : 0,
  };
}

function readmeFor(summary, exportedAt) {
  return [
    "UUUCLASS 课堂归档",
    "",
    `课堂：${summary.title || "(无标题)"}`,
    `课堂编号：${summary.id}`,
    `导出时间：${exportedAt}`,
    `名单人数：${summary.roster}`,
    `练习数量：${summary.exercises}`,
    `实际作品数量：${summary.submissions}`,
    `记录提交数量：${summary.recordedSubmissions}`,
    `签到轮次：${summary.attendanceRounds}`,
    `抽查轮次：${summary.checks}`,
    "",
    "classroom.json 是完整课堂记录（含身份、签到、抽查、草稿、提交与图片）。",
    "statistics.json 是导出时生成的学生统计快照，只用于查看历史，不能还原课堂源码。",
    "manifest.json 记录每个文件的 SHA-256；导入时会逐项校验。",
    "本归档不包含服务器配置、账号口令或教师私密连接信息。",
  ].join("\n");
}

/**
 * Writes one classroom archive. `statistics` is optional; when present it is
 * stored verbatim so the reader sees exactly the snapshot the teacher saved.
 */
async function exportClassroomZip({ classroom, statistics = null, version = "0.0.0", file }) {
  if (!classroom || typeof classroom !== "object") throw archiveError("INVALID", "没有可导出的课堂");
  if (!classroom.id) throw archiveError("INVALID", "课堂记录缺少编号");
  if (!classroom.ended) throw archiveError("NOT_ENDED", "只能导出已结束的课堂；进行中的课堂请先结束");
  const exportedAt = new Date().toISOString();
  const summary = describeClassroom(classroom);
  const record=structuredClone(classroom),imageEntries=[];
  for(const [hash,blob] of Object.entries(record.resourceBlobs||{})){
    const bytes=Buffer.from(blob.data||"","base64"),meta=require("./image-resources.cjs").image(bytes);
    if(meta.sha256!==hash||meta.mime!==blob.mime||meta.length!==blob.length)throw archiveError("CHECKSUM","图片校验失败");
    imageEntries.push(["images/"+hash,bytes]);record.resourceBlobs[hash]={...meta};
  }
  const classroomJson = Buffer.from(JSON.stringify(record), "utf8");
  if (classroomJson.length > MAX_ENTRY_BYTES) throw archiveError("TOO_LARGE", "课堂记录超过归档大小限制");

  const zip = new JSZip();
  const entries = [];
  const add = (name, buffer) => {
    zip.file(name, buffer);
    entries.push({ name, bytes: buffer.length, sha256: sha256(buffer) });
  };
  add("classroom.json", classroomJson);
  for(const [name,bytes] of imageEntries)add(name,bytes);
  if (statistics) {
    const statsJson = Buffer.from(JSON.stringify(statistics), "utf8");
    if (statsJson.length <= MAX_ENTRY_BYTES) add("statistics.json", statsJson);
  }
  add("README.txt", Buffer.from(readmeFor(summary, exportedAt), "utf8"));
  add(
    "manifest.json",
    Buffer.from(
      JSON.stringify(
        {
          format: FORMAT,
          schema: SCHEMA,
          role: "teacher",
          appVersion: String(version || "0.0.0"),
          exportedAt,
          authorityCheck: "sha256",
          summary,
          entries,
        },
        null,
        2,
      ),
      "utf8",
    ),
  );

  if(entries.reduce((sum,e)=>sum+e.bytes,0)>MAX_TOTAL_BYTES)throw archiveError("TOO_LARGE","归档解压后超过大小限制");
  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  if (buffer.length > MAX_ARCHIVE_BYTES) throw archiveError("TOO_LARGE", "归档超过大小限制");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + ".tmp";
  fs.writeFileSync(temporary, buffer);
  fs.renameSync(temporary, file);
  return { ok: true, path: file, bytes: buffer.length, summary };
}

/**
 * Reads and validates one archive without touching classroom state. The caller
 * decides what to do with `classroom`; `manifest` and `statistics` are returned
 * for display and evidence.
 */
async function readClassroomZip(file) {
  const stats = fs.statSync(file);
  if (!stats.isFile()) throw archiveError("INVALID", "不是有效的归档文件");
  if (stats.size > MAX_ARCHIVE_BYTES) throw archiveError("TOO_LARGE", "归档超过 64 MB 限制");
  let zip;
  try {
    zip = await JSZip.loadAsync(fs.readFileSync(file));
  } catch {
    throw archiveError("INVALID", "无法读取 ZIP 归档，文件可能已损坏");
  }

  const names = Object.keys(zip.files).filter((name) => !zip.files[name].dir);
  const unknown = names.filter((name) => !allowedEntry(name));
  if (unknown.length) throw archiveError("ENTRY", "归档包含未知文件：" + unknown.slice(0, 3).join("、"));
  const required = ["manifest.json", "classroom.json"];
  for (const name of required) if (!names.includes(name)) throw archiveError("ENTRY", "归档缺少 " + name);

  // Bound the declared uncompressed sizes before allocating anything, so a
  // compression bomb is rejected without inflating it.
  let declared = 0;
  for (const name of names) {
    const size = declaredSize(zip.files[name]);
    if (size > MAX_ENTRY_BYTES) throw archiveError("TOO_LARGE", "归档条目超过大小限制：" + name);
    declared += size;
    if (declared > MAX_TOTAL_BYTES) throw archiveError("TOO_LARGE", "归档解压后超过大小限制");
  }

  let total = 0;
  const buffers = {};
  for (const name of names) {
    const buffer = await zip.files[name].async("nodebuffer");
    total += buffer.length;
    if (buffer.length > MAX_ENTRY_BYTES) throw archiveError("TOO_LARGE", "归档条目超过大小限制");
    if (total > MAX_TOTAL_BYTES) throw archiveError("TOO_LARGE", "归档解压后超过大小限制");
    buffers[name] = buffer;
  }

  let manifest;
  let classroom;
  try {
    manifest = JSON.parse(buffers["manifest.json"].toString("utf8"));
  } catch {
    throw archiveError("MANIFEST", "归档清单不是有效 JSON");
  }
  if (manifest?.format !== FORMAT) throw archiveError("MANIFEST", "不是 UUUCLASS 课堂归档");
  if (manifest?.schema !== SCHEMA) throw archiveError("MANIFEST", "归档版本不受支持");
  if (manifest?.role !== "teacher") throw archiveError("MANIFEST", "归档角色不是教师端");

  // Exact set equality: every file in the archive must be registered exactly once,
  // and every registered file must exist. A deleted manifest line cannot silently
  // exempt an entry from verification.
  const listed = Array.isArray(manifest.entries) ? manifest.entries : [];
  const registered = new Map();
  for (const entry of listed) {
    if (!entry || typeof entry.name !== "string")
      throw archiveError("MANIFEST", "归档清单条目无效");
    if (!allowedEntry(entry.name))
      throw archiveError("MANIFEST", "归档清单登记了未知文件：" + entry.name);
    if (registered.has(entry.name))
      throw archiveError("MANIFEST", "归档清单重复登记：" + entry.name);
    registered.set(entry.name, entry);
  }
  // manifest.json cannot hash itself; it is the only entry allowed to be absent
  // from its own list, and it must be present in the archive.
  const expected = new Set(names);
  expected.delete("manifest.json");
  for (const name of Object.keys(buffers)) {
    if (name === "manifest.json") continue;
    if (!registered.has(name)) throw archiveError("MANIFEST", "归档清单未登记文件：" + name);
  }
  for (const name of registered.keys()) {
    if (!expected.has(name)) throw archiveError("MANIFEST", "归档缺少清单登记的文件：" + name);
  }
  for (const [name, entry] of registered) {
    const buffer = buffers[name];
    if (typeof entry.bytes === "number" && entry.bytes !== buffer.length)
      throw archiveError("CHECKSUM", "归档文件长度不符：" + name);
    if (typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(entry.sha256))
      throw archiveError("MANIFEST", "归档清单缺少有效校验值：" + name);
    if (sha256(buffer) !== entry.sha256.toLowerCase())
      throw archiveError("CHECKSUM", "归档文件校验失败：" + name);
  }
  try {
    classroom = JSON.parse(buffers["classroom.json"].toString("utf8"));
  } catch {
    throw archiveError("INVALID", "课堂记录不是有效 JSON");
  }
  if (!classroom || typeof classroom !== "object" || Array.isArray(classroom))
    throw archiveError("INVALID", "课堂记录格式无效");
  if (typeof classroom.id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(classroom.id))
    throw archiveError("INVALID", "课堂编号无效");
  if (typeof classroom.title !== "string" || !classroom.title.trim())
    throw archiveError("INVALID", "课堂标题为空");
  if (!classroom.ended) throw archiveError("NOT_ENDED", "归档中的课堂尚未结束，不能导入为历史记录");
  if (!Array.isArray(classroom.roster) || classroom.roster.length > 120)
    throw archiveError("INVALID", "名单人数超过课堂上限");
  if (!Array.isArray(classroom.exercises) || classroom.exercises.length > 200)
    throw archiveError("INVALID", "练习数量超过限制");

  for(const [hash,blob] of Object.entries(classroom.resourceBlobs||{})){
    const bytes=buffers["images/"+hash]||(blob.data?Buffer.from(blob.data,"base64"):null);
    if(!bytes)throw archiveError("ENTRY","归档缺少图片："+hash);
    const meta=require("./image-resources.cjs").image(bytes);
    if(meta.sha256!==hash||meta.mime!==blob.mime||meta.length!==blob.length)throw archiveError("CHECKSUM","归档图片校验失败");
    blob.data=bytes.toString("base64");
  }
  let statistics = null;
  if (buffers["statistics.json"]) {
    try {
      statistics = JSON.parse(buffers["statistics.json"].toString("utf8"));
    } catch {
      statistics = null;
    }
  }
  return { manifest, classroom, statistics, summary: describeClassroom(classroom) };
}

module.exports = {
  FORMAT,
  SCHEMA,
  MAX_ARCHIVE_BYTES,
  ALLOWED_ENTRIES,
  describeClassroom,
  exportClassroomZip,
  readClassroomZip,
};
