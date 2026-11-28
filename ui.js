const errorMessages = {
  "Classroom changed during import":
    "导入期间课堂已切换，请在目标课堂重新导入名单",
  "Roster name unavailable; ask teacher to complete roster":
    "名单缺少姓名，请联系教师补全后再加入",
  "Student ID and name do not match": "学号与姓名不匹配，请核对教师名单",
  "Unsafe numeric student ID; store long IDs as text":
    "Excel 中的长学号已失去精度，请将原始学号按文本保存后重新导入",
  "Roster cells must contain text or numbers, not formulas":
    "名单请填写文字或数字，不使用公式",
  "Invalid student name": "姓名内容无效",
  "Roster file exceeds 5 MB": "名单文件不能超过 5 MB",
  "Roster file is empty": "名单文件为空",
  "Excel workbook has no worksheet": "Excel 文件中没有工作表",
  "Classroom title required": "请填写课堂名称",
  "No active classroom": "当前没有进行中的课堂",
  "End current classroom first": "请先结束当前课堂",
  "Invalid arguments": "操作参数无效",
  "Unknown operation": "不支持的操作",
  "Exercise instructions required": "请填写练习要求",
  "Invalid duration": "时长必须大于 0 且不超过 240 分钟",
  "Invalid template": "模板内容无效或超过大小限制",
  "Roster must be text": "名单必须为文本",
  "Invalid or duplicate student IDs": "名单包含无效或重复学号",
  "Maximum 106": "名单最多支持 106 名学生",
  "Invalid session token": "会话凭据无效",
  "ID is not on roster": "学号不在课堂名单中",
  "ID already has a session": "此学号已有会话，请教师先释放原会话",
  "Invalid session": "会话已失效，请重新加入课堂",
  "Unknown attendance check": "找不到该签到记录",
  "No open attendance check": "当前没有开放的签到",
  "End active exercise first": "请先结束当前练习",
  "Duration must be 0–240 minutes": "时长必须大于 0 且不超过 240 分钟",
  "Exercise unavailable": "练习不可用",
  "Exercise closed; no saved content available":
    "练习已结束，没有可收取的已保存内容",
  "Invalid or oversized answer": "作答内容无效或超过大小限制",
  "Stale draft version": "草稿版本已过期，请恢复最新草稿后重试",
  "Teacher operation": "此操作仅限教师使用",
  "Unknown role": "角色无效",
  "Leave current identity before switching":
    "当前窗口已绑定学号，请关闭窗口后重新加入",
  "Session mismatch": "身份与当前会话不匹配",
  "Frame access denied": "预览内容不能访问课堂接口",
  "Teacher only": "此操作仅限教师使用",
  "Cannot remove IDs with participation records":
    "不能删除已有签到或作答记录的学号",
};
const $ = (id) => document.getElementById(id),
  teacher = new URLSearchParams(location.search).get("role") !== "student";
$("role").textContent = teacher ? "教师端" : "学生端";
let submitRequested = false,
  updateRequest = 0,
  appliedRequest = 0;
let revision = 0,
  saving = false,
  correctionSource;
let state,
  c,
  e,
  id = "",
  identityLabel = "",
  token = sessionStorage.getItem("sessionToken") || crypto.randomUUID(),
  loaded = "",
  dirty = false;
const h = CodeMirror.fromTextArea($("html"), {
    mode: "xml",
    lineNumbers: true,
  }),
  s = CodeMirror.fromTextArea($("css"), { mode: "css", lineNumbers: true });
function render(frame, html, css) {
  frame.srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; form-action 'none'; base-uri 'none'"><style>${css.replace(/<\/style/gi, "")}</style>${html}`;
}
function preview() {
  render($("preview"), h.getValue(), s.getValue());
}
h.on("change", () => {
  dirty = true;
  revision++;
  preview();
});
s.on("change", () => {
  dirty = true;
  revision++;
  preview();
});
$("refresh").onclick = preview;
async function act(op, a) {
  try {
    await classroom.act(op, a);
    $("error").textContent = "";
    await update();
    return true;
  } catch (err) {
    $("error").textContent =
      Object.entries(errorMessages).find(([key]) =>
        err.message.includes(key),
      )?.[1] || "操作失败：" + err.message;
  }
}
function button(parent, label, fn) {
  const b = document.createElement("button");
  b.textContent = label;
  b.onclick = fn;
  parent.append(b);
}
const ctl = $("controls");
if (teacher) {
  ctl.innerHTML =
    '<input id="title" placeholder="课堂名称 / 练习要求"><input id="minutes" type="number" min="1" max="240" value="3"><textarea id="roster" placeholder="学号列表：用换行或逗号分隔"></textarea><input id="file" type="file" accept=".txt,.csv"><input id="first" value="001"><input id="last" value="106">';
  $("file").onchange = async () => {
    $("roster").value = await $("file").files[0].text();
  };
  button(ctl, "生成学号范围（追加）", () => {
    let a = $("first").value,
      b = $("last").value;
    if (
      !/^\d+$/.test(a) ||
      !/^\d+$/.test(b) ||
      BigInt(b) < BigInt(a) ||
      BigInt(b) - BigInt(a) >= 106n
    )
      return ($("error").textContent = "学号范围无效");
    $("roster").value +=
      "\n" +
      Array.from({ length: Number(BigInt(b) - BigInt(a) + 1n) }, (_, i) =>
        String(BigInt(a) + BigInt(i)).padStart(a.length, "0"),
      ).join("\n");
  });
  button(ctl, "创建课堂", () => act("create", { title: $("title").value }));
  button(ctl, "保存名单", () => act("roster", { text: $("roster").value }));
  button(ctl, "打开学生端", () => classroom.student());
  button(ctl, "发起签到", () => act("attendance"));
  const definition = () => ({
    title: $("title").value,
    minutes: +$("minutes").value,
    html: h.getValue(),
    css: s.getValue(),
    source: correctionSource,
  });
  button(ctl, "保存到题库", () => act("prepare", definition()));
  button(ctl, "空白模板", () => {
    h.setValue("");
    s.setValue("");
  });
  button(ctl, "示例模板", () => {
    h.setValue("<h1>你好，课堂</h1><p>请修改这个网页。</p>");
    s.setValue("h1 { color: steelblue; }");
  });
  button(ctl, "发布练习", () => act("publish", definition()));
  button(ctl, "提前结束练习", () => act("stop", { exercise: e.id }));
  button(ctl, "结束课堂", () => act("end"));
} else {
  ctl.innerHTML =
    '<input id="studentId" placeholder="学号"><input id="studentName" placeholder="姓名">';
  button(ctl, "加入课堂", async () => {
    const candidate = $("studentId").value;
    try {
      const joined = await classroom.act("join", {
        id: candidate,
        name: $("studentName").value.trim(),
        token,
      });
      id = joined.identity?.id || candidate;
      identityLabel = joined.identity?.label || "";
      loaded = "";
      $("error").textContent = joined.identity?.label
        ? "未匹配名单，已作为" +
          joined.identity.label +
          "加入。作答和签到会保留。"
        : "";
      await update();
    } catch (err) {
      $("error").textContent =
        Object.entries(errorMessages).find(([key]) =>
          err.message.includes(key),
        )?.[1] || "加入课堂失败";
    }
  });
  button(ctl, "确认签到", () => act("confirm", { id, token }));
  button($("actions"), "保存草稿", () => save("draft"));
  button($("actions"), "提交作答", () => save("submit"));
}
async function save(op) {
  if (!e || !id) return;
  if (saving) {
    if (op === "submit") submitRequested = true;
    return;
  }
  const sentRevision = revision,
    sentExercise = e.id,
    sentHTML = h.getValue(),
    sentCSS = s.getValue();
  saving = true;
  try {
    const ok = await act(op, {
      exercise: sentExercise,
      id,
      token,
      html: sentHTML,
      css: sentCSS,
      version: (e.drafts[id]?.version || 0) + 1,
    });
    const acknowledged = e?.submissions[id] || e?.drafts[id];
    if (
      ok &&
      revision === sentRevision &&
      e?.id === sentExercise &&
      acknowledged?.html === sentHTML &&
      acknowledged?.css === sentCSS
    )
      dirty = false;
    else if (ok && e?.closed && dirty)
      $("error").textContent = "练习已结束：当前未保存改动不属于已提交快照。";
  } finally {
    saving = false;
    if (submitRequested) {
      submitRequested = false;
      await save("submit");
    }
  }
}
async function update() {
  const request = ++updateRequest;
  const result = await classroom.act("state");
  if (request < appliedRequest) return;
  appliedRequest = request;
  state = result;
  c = state.classes.at(-1);
  e = c?.exercises.at(-1);
  const status = [];
  if (c) {
    status.push(c.title, c.ended ? "已结束" : "进行中");
    if (teacher)
      status.push(
        "名单 " + c.roster.length + " 人",
        "在线会话 " + Object.keys(c.sessions).length,
      );
    else
      status.push(
        identityLabel ? "身份 " + identityLabel : "学号 " + (id || "尚未加入"),
      );
    const attendance = c.attendance.at(-1);
    if (attendance)
      status.push(
        "签到 " +
          (teacher
            ? Object.keys(attendance.confirmations).length +
              "/" +
              c.roster.length
            : attendance.confirmed
              ? "已确认"
              : "未确认"),
      );
    if (e) {
      status.push(
        e.closed
          ? "练习已结束"
          : Math.max(0, Math.ceil((e.deadline - Date.now()) / 1000)) +
              " 秒剩余",
      );
      if (teacher)
        status.push("已提交 " + Object.keys(e.submissions).length + " 份");
      else if (e.submissions[id]) status.push("已提交");
    }
  } else status.push("请先创建课堂");
  $("status").textContent = status.join(" | ");
  if (!teacher && e && loaded !== e.id) {
    if (dirty && loaded) {
      sessionStorage.setItem(
        "pending:" + loaded + ":" + id,
        JSON.stringify({ html: h.getValue(), css: s.getValue() }),
      );
      $("error").textContent =
        "上一练习的未保存改动已暂存于本窗口，未计入提交。";
    }
    loaded = e.id;
    const d = e.submissions[id] || e.drafts[id] || e;
    h.setValue(d.html);
    s.setValue(d.css);
    dirty = false;
    $("exerciseTitle").textContent = e.title;
  }
  $("answer").dataset.saveState = dirty
    ? "尚未保存"
    : e?.submissions?.[id]
      ? "已提交"
      : e?.drafts?.[id]
        ? "已保存"
        : "无可用内容";
  if (teacher && !e) {
    $("gallery").replaceChildren();
    $("gallery").dataset.key = "";
  }
  if (
    teacher &&
    e &&
    $("gallery").dataset.key !==
      JSON.stringify([e, c.roster, c.students, c.unmatched])
  ) {
    $("gallery").dataset.key = JSON.stringify([
      e,
      c.roster,
      c.students,
      c.unmatched,
    ]);
    gallery();
  }
}
function studentKeys(classroom) {
  return [...classroom.roster, ...Object.keys(classroom.unmatched || {})];
}
function studentLabel(classroom, key) {
  if (classroom.unmatched?.[key]) {
    const record = classroom.unmatched[key];
    return (
      record.label +
      " · 填报学号：" +
      (record.claimedId || "未知") +
      " · 填报姓名：" +
      (record.claimedName || "未知")
    );
  }
  const record = classroom.students?.[key];
  const studentId = record ? record.studentId : /^\d+$/.test(key) ? key : null;
  return (
    (studentId ? "学号 " + studentId : "学号未知") +
    " · " +
    (record?.name || "姓名未知")
  );
}
function gallery() {
  const g = $("gallery");
  g.replaceChildren();
  g.className = "gallery";
  for (const sid of studentKeys(c)) {
    const card = document.createElement("article"),
      d = e.submissions[sid];
    card.textContent =
      studentLabel(c, sid) +
      " · " +
      (d ? "已提交" : e.drafts[sid] ? "草稿" : "缺失 / 无可用内容");
    if (d) {
      const f = document.createElement("img");
      f.alt = "作品网页缩略图";
      f.style.width = "100%";
      const rendering = document.createElement("p");
      rendering.textContent = "缩略图等待生成";
      card.append(rendering, f);
      classroom
        .thumbnail({ classroom: c.id, exercise: e.id, student: sid })
        .then((result) => {
          f.src = result.image;
          rendering.textContent = "网页缩略图已渲染";
        })
        .catch(() => {
          rendering.textContent = "缩略图生成失败；仍可查看源码与网页";
        });

      button(card, "查看源码与网页", () => {
        h.setValue(d.html);
        s.setValue(d.css);
        $("exerciseTitle").textContent = "批阅 " + studentLabel(c, sid);
      });
      button(card, "复制为纠错练习", () => {
        h.setValue(d.html);
        s.setValue(d.css);
        correctionSource = { classroom: c.id, exercise: e.id, student: sid };
        $("title").value = "纠错练习";
        $("error").textContent =
          "已创建独立代码副本。请修改要求，在当前练习结束后发布。";
      });
    }
    g.append(card);
  }
}
setInterval(async () => {
  if (!teacher && dirty && e && !e.closed) await save("draft");
  await update();
}, 1000);
update();

if (teacher) {
  const tools = document.createElement("section");
  ctl.append(tools);
  const library = document.createElement("select");
  const libraryLabel = document.createElement("label");
  libraryLabel.textContent = "题库练习";
  libraryLabel.style.fontSize = "12px";
  tools.append(libraryLabel, library);
  let libraryKey = "";
  button(tools, "载入选中练习", () => {
    const d = state.library.find((x) => x.id === library.value);
    if (d) {
      $("title").value = d.title;
      $("minutes").value = d.minutes;
      h.setValue(d.html);
      s.setValue(d.css);
    }
  });
  button(tools, "删除选中练习", () =>
    act("deleteDefinition", { definition: library.value }),
  );
  button(tools, "结束签到", () => {
    const a = c?.attendance.at(-1);
    if (a) act("closeAttendance", { check: a.id });
  });
  const records = document.createElement("section");
  records.id = "records";
  ctl.after(records);
  button(tools, "签到与作答明细", () => {
    records.replaceChildren();
    for (const a of c?.attendance || []) {
      const heading = document.createElement("h3");
      heading.textContent =
        "签到 " +
        new Date(a.started).toLocaleString() +
        " · " +
        (a.closed ? "已结束" : "进行中");
      records.append(heading);
      for (const sid of studentKeys(c)) {
        const row = document.createElement("p");
        row.textContent =
          studentLabel(c, sid) +
          " | " +
          (a.confirmations[sid]
            ? "已签到 " + new Date(a.confirmations[sid]).toLocaleTimeString()
            : "未签到") +
          " | " +
          (e?.submissions[sid]
            ? "已提交"
            : e?.drafts[sid]
              ? "草稿已保存"
              : "无作答记录");
        records.append(row);
      }
    }
  });
  button(tools, "管理学生会话", () => {
    records.replaceChildren();
    for (const sid of c?.roster || []) {
      const row = document.createElement("p");
      row.textContent =
        studentLabel(c, sid) + " | " + (c.sessions[sid] ? "已连接" : "未连接");
      if (c.sessions[sid])
        button(row, "释放会话", () => act("disconnect", { id: sid }));
      records.append(row);
    }
  });
  button(tools, "浏览课堂历史", () => {
    records.replaceChildren();
    for (const historic of state.classes) {
      const card = document.createElement("article");
      const title = document.createElement("h3");
      title.textContent =
        historic.title + " | " + (historic.ended ? "已结束" : "进行中");
      card.append(title);
      for (const exercise of historic.exercises) {
        const line = document.createElement("p");
        line.textContent =
          exercise.title +
          " | " +
          Object.keys(exercise.submissions).length +
          " 份提交";
        card.append(line);
        for (const [sid, d] of Object.entries(exercise.submissions))
          button(card, "批阅 " + studentLabel(historic, sid), () => {
            h.setValue(d.html);
            s.setValue(d.css);
            $("exerciseTitle").textContent =
              historic.title + " / " + exercise.title + " / " + sid;
          });
      }
      records.append(card);
    }
  });
  setInterval(() => {
    if (!state) return;
    const key = JSON.stringify(state.library);
    if (key === libraryKey) return;
    libraryKey = key;
    library.replaceChildren();
    for (const d of state.library) {
      const option = document.createElement("option");
      option.value = d.id;
      option.textContent = d.title;
      library.append(option);
    }
  }, 1000);
}

// Apply product hierarchy without changing classroom operations.
document.body.classList.add(teacher ? "teacher" : "student");
for (const b of document.querySelectorAll("button")) {
  if (["发布练习", "提交作答", "加入课堂"].includes(b.textContent))
    b.classList.add("primary");
  if (["结束课堂", "提前结束练习", "删除选中练习"].includes(b.textContent))
    b.classList.add("danger");
}
if (teacher) {
  const title = document.createElement("h2");
  title.className = "control-title";
  title.textContent = "课堂与练习";
  ctl.prepend(title);
  const roster = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "学生名单与学号范围";
  roster.append(summary);
  for (const field of ["roster", "file", "first", "last"])
    roster.append($(field));
  const rosterButtons = [...ctl.children].filter(
    (x) =>
      x.tagName === "BUTTON" &&
      ["生成学号范围（追加）", "保存名单"].includes(x.textContent),
  );
  roster.append(...rosterButtons);
  ctl.append(roster);
}

if (teacher) {
  for (const [key, label] of [
    ["minutes", "练习时长（分钟）"],
    ["first", "起始学号"],
    ["last", "结束学号"],
  ]) {
    const field = $(key);
    field.setAttribute("aria-label", label);
    const text = document.createElement("label");
    text.htmlFor = key;
    text.textContent = label;
    text.style.display = "block";
    text.style.fontSize = "12px";
    field.before(text);
  }
}

if (teacher) {
  const section = document.createElement("section");
  section.className = "excel-import";
  const heading = document.createElement("h2");
  heading.className = "control-title";
  heading.textContent = "Excel 学生名单";
  const note = document.createElement("p");
  note.textContent =
    "创建课堂后导入：首列学号，第二列姓名，无表头。支持 .xlsx。";
  note.style.fontSize = "12px";
  const file = document.createElement("input");
  file.type = "file";
  file.accept = ".xlsx";
  file.id = "excelRoster";
  file.hidden = true;
  const importButton = document.createElement("button");
  importButton.textContent = "导入 Excel 名单";
  importButton.onclick = () => file.click();
  file.setAttribute("aria-label", "导入 Excel 学生名单");
  const result = document.createElement("p");
  result.id = "excelResult";
  file.onchange = async () => {
    if (!file.files[0]) return;
    try {
      await classroom.importRoster(
        new Uint8Array(await file.files[0].arrayBuffer()),
      );
      await update();
      result.textContent = "已导入 " + c.roster.length + " 人";
      $("error").textContent = "";
    } catch (error) {
      $("error").textContent =
        Object.entries(errorMessages).find(([key]) =>
          error.message.includes(key),
        )?.[1] || "Excel 导入失败，请检查文件格式与名单内容。";
    }
  };
  section.append(heading, note, importButton, file, result);
  ctl.prepend(section);
  const preview = document.createElement("div");
  preview.id = "rosterNames";
  preview.style.fontSize = "12px";
  section.append(preview);
  setInterval(() => {
    if (c)
      preview.textContent = c.roster
        .map((sid) => studentLabel(c, sid))
        .join("； ");
  }, 1000);
}
