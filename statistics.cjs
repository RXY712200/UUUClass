// Simple teacher student-statistics records: readable JSON snapshots.
// Historical/statistical only: never a restorable classroom or a live session.
const fs = require("node:fs");
const path = require("node:path");

const SCHEMA = "uuuclass.student-statistics.v1";
const MAX_TEMP_SNAPSHOTS = 3;
const TEMP_PATTERN = /^statistics-temp-\d{8}-\d{6}\.json$/;

function studentKeys(c) {
  return [
    ...new Set([
      ...(c.roster || []),
      ...Object.keys(c.unmatched || {}),
      ...Object.keys(c.identityArchive || {}),
      ...(c.exercises || []).flatMap((exercise) => [
        ...Object.keys(exercise.drafts || {}),
        ...Object.keys(exercise.submissions || {}),
      ]),
      ...(c.attendance || []).flatMap((round) =>
        Object.keys(round.confirmations || {}),
      ),
    ]),
  ];
}

function labelOf(c, key) {
  if (c.unmatched?.[key]) {
    const record = c.unmatched[key];
    return {
      label: record.label || "未知号",
      claimedId: record.claimedId || "",
      claimedName: record.claimedName || "",
      known: false,
    };
  }
  const record = c.students?.[key] || c.identityArchive?.[key];
  const studentId = record ? record.studentId : /^\d+$/.test(key) ? key : "";
  return {
    label: (studentId ? "学号 " + studentId : "学号未知") + " · " + (record?.name || "姓名未知"),
    studentId,
    name: record?.name || "",
    known: Boolean(record && studentId),
  };
}

function emptyBucket() {
  return { delivered: 0, confirmed: 0, missed: 0, declined: 0, unknown: 0 };
}

function checkCounts(c, sid) {
  const result = { manual: emptyBucket(), automatic: emptyBucket() };
  for (const check of c.checks || []) {
    if (!check.participants?.includes(sid)) continue;
    const bucket = result[check.trigger === "automatic" ? "automatic" : "manual"];
    if (check.delivered?.[sid]) bucket.delivered += 1;
    const final = check.outcomes?.[sid] || (check.confirmed?.[sid]?'confirmed':check.declined?.[sid]?'declined':null);
    if (final === "confirmed") bucket.confirmed += 1;
    else if (final === "declined") bucket.declined += 1;
    else if (final === "missed") bucket.missed += 1;
    else if (final === "unknown") bucket.unknown += 1;
  }
  return result;
}

function actualStatus(c, sid, now) {
  if(!c.ended&&c.liveConnections?.[sid])return 'online';
  return c.identityArchive?.[sid]||c.sessions?.[sid] ? "offline-after-join" : "never-joined";
}
function recordedStatus(c, sid, now) {
  const correction = c.adminConnection?.[sid]?.status;
  if (correction === "connected") return "corrected-connected";
  if (correction === "disconnected") return "corrected-disconnected";
  return actualStatus(c, sid, now);
}

function buildStatistics(c, { now = Date.now() } = {}) {
  if (!c || typeof c !== "object") throw Error("没有可导出的课堂");
  const students = studentKeys(c).map((sid) => {
    const identity = labelOf(c, sid);
    const attendanceRounds = (c.attendance || []).filter((round) =>
      round.participants?.includes(sid),
    );
    const attendanceConfirmed = attendanceRounds.filter(
      (round) => round.confirmations?.[sid],
    ).length;
    const exercises = (c.exercises || [])
      .filter((exercise) => exercise.participants?.includes(sid))
      .map((exercise) => {
        const actual = exercise.submissions?.[sid] ? "submitted" : "none";
        const correction = exercise.submissionCorrections?.[sid];
        return {
          exerciseId: exercise.id,
          title: exercise.title || "",
          closed: Boolean(exercise.closed),
          submitted: (correction?.status || actual) === "submitted",
          corrected: Boolean(correction),
          actualSubmitted: actual === "submitted",
          draft: Boolean(exercise.drafts?.[sid]),
          draftVersion: exercise.drafts?.[sid]?.version ?? null,
        };
      });
    const checks = checkCounts(c, sid);
    return {
      identityId: sid,
      label: identity.label,
      studentId: identity.studentId,
      name: identity.name,
      known: identity.known,
      claimedId: identity.claimedId || "",
      claimedName: identity.claimedName || "",
      recordedStatus: recordedStatus(c, sid, now),
      actualStatus: actualStatus(c, sid, now),
      attendance: {
        confirmedRounds: attendanceConfirmed,
        totalRounds: attendanceRounds.length,
      },
      exercises,
      exerciseSummary: {
        total: exercises.length,
        submitted: exercises.filter((item) => item.submitted).length,
        actualSubmitted: exercises.filter((item) => item.actualSubmitted).length,
        drafted: exercises.filter((item) => item.draft).length,
      },
      checks: {
        manual: checks.manual,
        automatic: checks.automatic,
        total: Object.fromEntries(
          Object.keys(emptyBucket()).map((key) => [
            key,
            checks.manual[key] + checks.automatic[key],
          ]),
        ),
      },
    };
  });
  return {
    schema: SCHEMA,
    kind: "student-statistics",
    generatedAt: new Date(now).toISOString(),
    classroom: {
      id: c.id,
      title: c.title || "",
      ended: Boolean(c.ended),
      endedAt: (c.endedAt || (typeof c.ended === "number" && c.ended > 0))
        ? new Date(c.endedAt || c.ended).toISOString() : null,
    },
    students,
  };
}

function writeStatisticsFile(filePath, statistics) {
  const target = path.resolve(filePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = target + ".tmp";
  fs.writeFileSync(temporary, JSON.stringify(statistics, null, 2), "utf8");
  fs.renameSync(temporary, target);
  return target;
}

function tempFileName(now) {
  const d = new Date(now);
  const pad = (value) => String(value).padStart(2, "0");
  return (
    "statistics-temp-" +
    d.getFullYear() +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) +
    "-" +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds()) +
    ".json"
  );
}

// Write first, rotate after: the oldest file is removed only once a fourth
// snapshot has been successfully written.
function saveTempSnapshot(directory, classroom, { now = Date.now() } = {}) {
  const dir = path.resolve(directory);
  fs.mkdirSync(dir, { recursive: true });
  const statistics = buildStatistics(classroom, { now });
  const file = path.join(dir, tempFileName(now));
  writeStatisticsFile(file, statistics);
  const files = fs
    .readdirSync(dir)
    .filter((name) => TEMP_PATTERN.test(name))
    .sort();
  const removed = [];
  while (files.length > MAX_TEMP_SNAPSHOTS) {
    const oldest = files.shift();
    fs.rmSync(path.join(dir, oldest), { force: true });
    removed.push(oldest);
  }
  return { file, kept: files, removed };
}

function saveManualSnapshot(filePath, classroom, { now = Date.now() } = {}) {
  return writeStatisticsFile(filePath, buildStatistics(classroom, { now }));
}

function readStatisticsFile(filePath) {
  const target = path.resolve(filePath);
  const text = fs.readFileSync(target, "utf8");
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw Error("统计文件不是有效的 JSON");
  }
  if (!value || value.schema !== SCHEMA || value.kind !== "student-statistics")
    throw Error("统计文件格式不受支持");
  if (!Array.isArray(value.students)) throw Error("统计文件缺少学生记录");
  return value;
}

// Active-class snapshot scheduling: one snapshot per interval, no writes while
// the class is absent/ended. A failed write keeps the schedule so the next tick
// retries without losing the previous snapshot.
function createStatisticsScheduler({
  save,
  intervalMs = 10 * 60 * 1000,
  retryMs = 60 * 1000,
  now = Date.now,
} = {}) {
  if (typeof save !== "function") throw Error("统计快照保存函数无效");
  let classId = null;
  let nextAt = 0;
  return {
    tick(classroom) {
      if (!classroom || classroom.ended) {
        classId = null;
        nextAt = 0;
        return null;
      }
      if (classId !== classroom.id) {
        classId = classroom.id;
        nextAt = now() + intervalMs;
        return null;
      }
      if (now() < nextAt) return null;
      try {
        const result = save(classroom);
        nextAt = now() + intervalMs;
        return result;
      } catch (error) {
        // Keep the previous snapshot and retry later, not on every tick.
        nextAt = now() + retryMs;
        return { error };
      }
    },
    state() {
      return { classId, nextAt };
    },
  };
}

// Teacher prompt bookkeeping: a classroom is only remembered after a definitive
// decision; Cancel, a cancelled save dialog or a failed save leave the prompt
// available for a later normal close.
function hasStatisticsWork(c) {
  if (!c || typeof c !== "object") return false;
  if (Object.keys(c.sessions || {}).length) return true;
  if (Object.keys(c.identityArchive || {}).length) return true;
  if (Object.keys(c.unmatched || {}).length) return true;
  if ((c.exercises || []).some((exercise) =>
    Object.keys(exercise.drafts || {}).length ||
    Object.keys(exercise.submissions || {}).length)) return true;
  if ((c.attendance || []).some((round) =>
    Object.keys(round.confirmations || {}).length)) return true;
  if ((c.checks || []).some((check) =>
    Object.keys(check.delivered || {}).length ||
    Object.keys(check.confirmed || {}).length ||
    Object.keys(check.declined || {}).length)) return true;
  return false;
}
function createPromptBookkeeper(initial = [], onRecord = null) {
  const prompted = new Set(Array.isArray(initial) ? initial.filter((id) => typeof id === "string" && id) : []);
  return {
    shouldPrompt(classroomId) {
      return Boolean(classroomId) && !prompted.has(classroomId);
    },
    record(classroomId, decision) {
      if (classroomId && decision !== "cancel" && decision !== "error") {
        const before = prompted.size;
        prompted.add(classroomId);
        if (prompted.size !== before && typeof onRecord === "function")
          onRecord([...prompted]);
      }
      return decision;
    },
    has(classroomId) {
      return prompted.has(classroomId);
    },
  };
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const STATUS_LABELS = {
  "corrected-connected": "维护记录：在线",
  "corrected-disconnected": "维护记录：离线",
  online: "在线",
  joined: "已加入（连接可能中断）",
  "offline-after-join": "曾加入，当前离线",
  "never-joined": "从未加入",
};
function checkCell(bucket) {
  if (!bucket || (!bucket.delivered && !bucket.unknown)) return "未抽查";
  return `${bucket.delivered}/${bucket.confirmed}/${bucket.missed}/${bucket.declined}/${bucket.unknown}`;
}
function statusText(student) {
  const recorded = STATUS_LABELS[student.recordedStatus] || student.recordedStatus;
  if (!student.actualStatus) return recorded;
  const actual = STATUS_LABELS[student.actualStatus] || student.actualStatus;
  return student.recordedStatus?.startsWith("corrected-") && student.actualStatus !== student.recordedStatus
    ? recorded + "（快照实际：" + actual + "）"
    : recorded;
}
function renderStatisticsHtml(statistics) {
  const rows = statistics.students
    .map((student) => {
      return (
        "<tr>" +
        [
          student.label,
          statusText(student),
          `${student.attendance.confirmedRounds}/${student.attendance.totalRounds}`,
          `${student.exerciseSummary.submitted}/${student.exerciseSummary.total}` +
            ((student.exercises || []).some((item) => item.corrected) ? "（含维护更正）" : ""),
          checkCell(student.checks.manual),
          checkCell(student.checks.automatic),
          checkCell(student.checks.total),
        ]
          .map((cell) => "<td>" + escapeHtml(cell) + "</td>")
          .join("") +
        "</tr>"
      );
    })
    .join("");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>学生统计（只读）</title>
<style>body{font-family:system-ui,sans-serif;margin:24px;color:#222}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:6px 8px;text-align:left;font-size:13px}th{background:#f2f2f2}h1{font-size:18px}p{margin:4px 0 16px}</style></head>
<body><h1>学生统计（只读历史记录）</h1>
<p>课堂：${escapeHtml(statistics.classroom.title || statistics.classroom.id)} · 生成时间：${escapeHtml(statistics.generatedAt)} · 结束：${statistics.classroom.ended ? "是" : "否"}</p>
<p>在线状态为记录时的历史观察，不代表当前连接。</p>
<table><thead><tr><th>学生</th><th>记录状态</th><th>签到（确认/总轮次）</th><th>作答（已交/总练习）</th><th>手动抽查（送达/确认/未应/拒绝/未知）</th><th>自动抽查（送达/确认/未应/拒绝/未知）</th><th>抽查合计</th></tr></thead><tbody>${rows}</tbody></table>
</body></html>`;
}

module.exports = {
  SCHEMA,
  MAX_TEMP_SNAPSHOTS,
  buildStatistics,
  writeStatisticsFile,
  saveTempSnapshot,
  saveManualSnapshot,
  readStatisticsFile,
  renderStatisticsHtml,
  createStatisticsScheduler,
  createPromptBookkeeper,
  hasStatisticsWork,
  studentKeys,
  statusText,
};
