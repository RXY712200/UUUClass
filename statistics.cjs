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
    const final = check.outcomes?.[sid];
    if (final === "confirmed") bucket.confirmed += 1;
    else if (final === "declined") bucket.declined += 1;
    else if (final === "missed") bucket.missed += 1;
    else if (final === "unknown") bucket.unknown += 1;
  }
  return result;
}

function recordedStatus(c, sid, now) {
  const presence = c.presence?.[sid];
  if (c.sessions?.[sid]) {
    const recentlySeen = presence?.lastSeen && now - presence.lastSeen < 30000;
    return recentlySeen ? "online" : "joined";
  }
  return c.identityArchive?.[sid] ? "offline-after-join" : "never-joined";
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
    const exercises = (c.exercises || []).map((exercise) => ({
      exerciseId: exercise.id,
      title: exercise.title || "",
      closed: Boolean(exercise.closed),
      submitted: Boolean(exercise.submissions?.[sid]),
      draft: Boolean(exercise.drafts?.[sid]),
      draftVersion: exercise.drafts?.[sid]?.version ?? null,
    }));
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
      attendance: {
        confirmedRounds: attendanceConfirmed,
        totalRounds: attendanceRounds.length,
      },
      exercises,
      exerciseSummary: {
        total: exercises.length,
        submitted: exercises.filter((item) => item.submitted).length,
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
      endedAt: c.endedAt ? new Date(c.endedAt).toISOString() : null,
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

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderStatisticsHtml(statistics) {
  const rows = statistics.students
    .map((student) => {
      const checks = student.checks.total;
      return (
        "<tr>" +
        [
          student.label,
          student.recordedStatus,
          `${student.attendance.confirmedRounds}/${student.attendance.totalRounds}`,
          `${student.exerciseSummary.submitted}/${student.exerciseSummary.total}`,
          `${checks.delivered}/${checks.confirmed}/${checks.missed}/${checks.declined}/${checks.unknown}`,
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
<table><thead><tr><th>学生</th><th>记录状态</th><th>签到（确认/总轮次）</th><th>作答（已交/总练习）</th><th>抽查（送达/确认/未应/拒绝/未知）</th></tr></thead><tbody>${rows}</tbody></table>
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
  studentKeys,
};
