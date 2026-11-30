const errorMessages = {
  "CSS filename required": "请先为独立 CSS 文件命名（例如 lesson.css）",
  "Invalid CSS filename":
    "CSS 文件名须以 .css 结尾，可用中文、字母、数字、短横线和下划线，不含路径或空格",
  "Invalid CSS policy": "CSS 写法设置无效",
  "Invalid CSS mode": "CSS 写法无效",
  "CSS mode required by teacher":
    "请按教师指定的 CSS 写法作答；锁定独立 CSS 时不能在 HTML 中混入 style 标签或 style 属性。",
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
  "Maximum 120": "名单最多支持 120 名学生",
  "Classroom full":
    "课堂已满（120 人），暂无可回收席位。请稍后重试或请教师释放会话",
  "Attendance confirmation pending":
    "已向不活跃会话发出在场确认，请稍后重试加入",
  "Invalid resume credential": "恢复凭据已失效，请重新加入；原记录仍保留",
  "Identity already active": "此恢复身份正在另一窗口使用，请先关闭原窗口",
  "Invalid presence challenge": "在场确认已过期，请刷新后重试",
  "Invalid correction source": "纠错来源必须为真实的已提交作品",
  "Invalid session token": "会话凭据无效",
  "ID is not on roster": "学号不在课堂名单中",
  "ID already has a session": "此学号已有会话，请教师先释放原会话",
  "Invalid session": "会话已失效，请重新加入课堂",
  "请先导入": "请先导入教师提供的课堂加入信息（JSON 文件）",
  "教师证书": "教师证书校验失败，已拒绝连接；请向教师索取新的课堂加入信息",
  "Admission retry claims": "课堂加入信息与当前填报身份不一致，请核对学号姓名后重新加入",
  "课堂加入信息已过期": "课堂加入信息已过期，请向教师索取新的加入信息",
  "课堂加入信息版本": "课堂加入信息版本不受支持，请更新学生端",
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
const $ = (id) => document.getElementById(id);
function acceptDroppedFile(target, accept, handler, onError = null) {
  if (!target) return;
  const over = (event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    target.classList.add("drop-active");
  };
  const leave = () => target.classList.remove("drop-active");
  target.addEventListener("dragover", over);
  target.addEventListener("dragenter", over);
  target.addEventListener("dragleave", leave);
  target.addEventListener("drop", (event) => {
    event.preventDefault();
    event.stopPropagation();
    leave();
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    if (!accept(file)) {
      const error = Error("不支持的文件类型：" + (file.name || "未知文件"));
      if (onError) onError(error);
      else $("error").textContent = error.message;
      return;
    }
    Promise.resolve(handler(file)).catch((error) => {
      if (onError) onError(error);
      else $("error").textContent = "读取拖放文件失败：" + error.message;
    });
  });
}
function fileDropZone({title, hint, accept, browse, onFile, onError}) {
  const zone = document.createElement("div");
  zone.className = "file-drop-zone";
  zone.tabIndex = 0;
  zone.setAttribute("role", "button");
  zone.setAttribute("aria-label", title);
  const strong = document.createElement("strong");
  strong.textContent = title;
  const hintNode = document.createElement("span");
  hintNode.textContent = hint;
  const feedback = document.createElement("p");
  feedback.className = "drop-feedback";
  const fail = (error) => {
    feedback.textContent = error.message;
    feedback.classList.add("drop-error");
    if (onError) onError(error);
  };
  zone.onclick = () => browse?.();
  zone.onkeydown = (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      browse?.();
    }
  };
  acceptDroppedFile(zone, accept, async (file) => {
    feedback.classList.remove("drop-error");
    feedback.textContent = "正在读取：" + file.name;
    try {
      const result = await onFile(file);
      if (result !== false) feedback.textContent = "已选择：" + file.name;
    } catch (error) {
      fail(error);
      throw error;
    }
  }, fail);
  zone.append(strong, hintNode, feedback);
  return zone;
}
window.addEventListener("dragover", (event) => event.preventDefault());
window.addEventListener("drop", (event) => {
  if (event.dataTransfer?.files?.length) event.preventDefault();
});
const teacher = new URLSearchParams(location.search).get("role") !== "student";
$("role").textContent = teacher ? "教师端" : "学生端";
document.title = teacher ? "UUU课堂 · 教师端" : "UUU课堂 · 学生端";

// Reuse one in-window image viewer for classroom materials and local images.
const imageViewer = document.createElement("dialog");
imageViewer.id = "imageViewer";
const viewerImage = document.createElement("img");
viewerImage.id = "viewerImage";
viewerImage.alt = "课堂图片";
const viewerTitle = document.createElement("p");
viewerTitle.id = "viewerTitle";
const viewerTools = document.createElement("div");
let viewerScale = 1, viewerRotation = 0;
imageViewer.style.overflow = "auto";
viewerImage.style.transformOrigin = "0 0";
viewerImage.style.maxWidth = "none";
function applyViewer() {
  viewerImage.style.transform = `scale(${viewerScale}) rotate(${viewerRotation}deg)`;
}
function fitViewer() {
  if (!viewerImage.naturalWidth || !viewerImage.naturalHeight) return;
  const maxW = window.innerWidth * 0.78, maxH = window.innerHeight * 0.68;
  viewerScale = Math.min(1, maxW / viewerImage.naturalWidth, maxH / viewerImage.naturalHeight);
  viewerRotation = 0;
  applyViewer();
}
viewerImage.onload = fitViewer;
function openImageViewer(src, name = "课堂图片") {
  if (!src) return;
  viewerImage.src = src;
  viewerTitle.textContent = name;
  viewerScale = 1; viewerRotation = 0; applyViewer(); fitViewer();
  if (!imageViewer.open) imageViewer.showModal();
}
for (const [label, action] of [
  ["放大", () => { viewerScale = Math.min(5, viewerScale + 0.2); applyViewer(); }],
  ["缩小", () => { viewerScale = Math.max(0.2, viewerScale - 0.2); applyViewer(); }],
  ["适应窗口", fitViewer],
  ["实际大小", () => { viewerScale = 1; applyViewer(); }],
  ["旋转", () => { viewerRotation = (viewerRotation + 90) % 360; applyViewer(); }],
]) {
  const b = document.createElement("button"); b.textContent = label; b.onclick = action; viewerTools.append(b);
}
const viewerClose = document.createElement("button"); viewerClose.textContent = "关闭";
viewerClose.onclick = () => imageViewer.close();
imageViewer.append(viewerTitle, viewerTools, viewerImage, viewerClose);
document.body.append(imageViewer);
let submitRequested = false,
  updateRequest = 0,
  appliedRequest = 0;
let revision = 0,
  saving = false,
  correctionSource,
  loadingEditor = false,
  transportInfo = null;
let previewExpanded = teacher,
  legacyPreviewCSS = false;
let state,
  c,
  e,
  id = "",
  identityLabel = "",
  token = sessionStorage.getItem("sessionToken") || crypto.randomUUID(),
  loaded = "",
  dirty = false;
// Ordinary manual local file state (no autosave, no recovery archive).
let localDirty = false,
  classEndPromptedFor = "";
const localDocument = window.LocalDocument.createLocalDocument();
function localSnapshot() {
  return {
    html: h.getValue(),
    css: s.getValue(),
    mode: $("externalCSS").checked ? "external" : "internal",
    name: $("cssFilename").value.trim(),
    path: localDocument.path,
  };
}
sessionStorage.setItem("sessionToken", token);
const h = CodeMirror.fromTextArea($("html"), {
    mode: "xml",
    lineNumbers: true,
  }),
  s = CodeMirror.fromTextArea($("css"), { mode: "css", lineNumbers: true });
function render(frame, html, css) {
  previewFailure = "";
  frame.onerror = () => {
    previewFailure = "预览载入失败：浏览器报告预览文档载入错误。";
    if (teacher && reviewRef) refreshReviewDiagnostics();
  };
  frame.srcdoc = buildPreviewDocument(
    html,
    css,
    legacyPreviewCSS
      ? "legacy"
      : $("externalCSS").checked
        ? "external"
        : "internal",
    $("cssFilename").value.trim(),
  );
}
let reviewRef = null,
  previewFailure = "";
function setReviewDiagnostics(text) {
  const panel = $("reviewDiagnostics");
  if (panel) panel.textContent = text;
}
function clearReview() {
  reviewRef = null;
  previewFailure = "";
  setReviewDiagnostics("");
}
async function refreshReviewDiagnostics() {
  if (!teacher || !$("reviewDiagnostics")) return;
  if (!reviewRef) return setReviewDiagnostics("");
  let result;
  try {
    result = await classroom.review(reviewRef);
  } catch (error) {
    return setReviewDiagnostics(
      "诊断不可用：" +
        (Object.entries(errorMessages).find(([key]) =>
          error.message.includes(key),
        )?.[1] || "无法读取该提交"),
    );
  }
  const items = [...result.diagnostics];
  if (previewFailure)
    items.push({
      level: "error",
      code: "preview-load",
      message: previewFailure,
    });
  const problems = items.filter((item) => item.level === "error"),
    warnings = items.filter((item) => item.level === "warning"),
    notes = items.filter((item) => item.level === "info"),
    parts = [];
  if (problems.length)
    parts.push("问题：" + problems.map((item) => item.message).join("；"));
  if (warnings.length)
    parts.push("提示：" + warnings.map((item) => item.message).join("；"));
  if (notes.length)
    parts.push("说明：" + notes.map((item) => item.message).join("；"));
  if (!problems.length && !warnings.length && !notes.length)
    parts.push("未发现可诊断的问题。");
  parts.push(
    "学生脚本在预览沙箱中被禁用，跨域预览文档内容不可读取，脚本运行期错误不在诊断范围。",
  );
  setReviewDiagnostics(parts.join(" "));
}
function loadStartMode(mode) {
  correctionSource = undefined;
  clearReview();
  if (mode === "blank") {
    h.setValue("");
    s.setValue("");
  }
  if (mode === "builtin") {
    h.setValue(BUILTIN_HTML);
    s.setValue("");
  }
  $("initialContent").value = mode;
  localDocument.load({ ...localSnapshot(), path: "" });
  syncLocalDirty();
  preview();
}

function replacePreviewFrame() {
  const current = $("preview");
  const frame = document.createElement("iframe");
  frame.id = "preview";
  frame.setAttribute("sandbox", "");
  current.replaceWith(frame);
  return frame;
}
function preview(force = false) {
  if (!previewExpanded) return;
  if (force) replacePreviewFrame();
  render(
    $("preview"),
    h.getValue(),
    $("externalCSS").checked ? s.getValue() : "",
  );
}
function applyCSSLayout(changed = false) {
  const policy = teacher
      ? $("cssPolicy")?.value || "choice"
      : e?.cssPolicy || "choice",
    input = $("externalCSS");
  if (policy !== "choice") input.checked = policy === "external";
  $("internalCSS").checked = !input.checked;
  input.disabled =
    policy !== "choice" ||
    (!teacher && (!e || !!e.submissions[id]));
  $("internalCSS").disabled = input.disabled;
  $("cssFilename").disabled =
    !teacher && (!e || !!e.submissions[id]);
  const layoutChanged =
    document.body.classList.contains("external-css") !== input.checked;
  document.body.classList.toggle("external-css", input.checked);
  const filename = $("cssFilename").value.trim();
  $("cssModeNote").textContent = input.checked
    ? filename
      ? `请在 HTML 的 head 中写入 <link rel="stylesheet" href="${filename}">；没有对应引用时不会加载 CSS。`
      : "请先为 CSS 文件命名，再在 HTML 中引用该文件。不会自动引用样式。"
    : "CSS 写在 HTML 的 <style> 中。";
  if (policy !== "choice")
    $("cssModeNote").textContent += " 本练习已由教师锁定写法。";
  if (changed) {
    dirty = true;
    markLocalChanged();
    revision++;
    if (!input.checked && id && e)
      sessionStorage.setItem(
        "cssBuffer:" + c.id + ":" + e.id + ":" + id,
        s.getValue(),
      );
    if (!teacher && id)
      classroom
        .act("activity", { id, token, pendingSave: true })
        .catch(() => {});
  }
  if (changed || layoutChanged) {
    h.refresh();
    s.refresh();
    preview();
  }
}
function requestCSSMode(external) {
  if (
    !external &&
    document.body.classList.contains("external-css") &&
    s.getValue().length
  ) {
    $("externalCSS").checked = true;
    $("internalCSS").checked = false;
    $("error").textContent =
      "独立 CSS 中还有内容，不能收起该框。请先备份并清空内容，或继续使用独立 CSS。";
    return;
  }
  $("externalCSS").checked = external;
  $("internalCSS").checked = !external;
  legacyPreviewCSS = false;
  applyCSSLayout(true);
}
$("externalCSS").onchange = () => requestCSSMode(true);
$("internalCSS").onchange = () => requestCSSMode(false);
$("cssFilename").oninput = () => {
  legacyPreviewCSS = false;
  applyCSSLayout(true);
  markLocalChanged();
};
const togglePreview = $("togglePreview");
$("previewSwitch").hidden = false;
togglePreview.checked = previewExpanded;
document.body.classList.toggle("preview-collapsed", !previewExpanded);
togglePreview.onchange = () => {
  previewExpanded = togglePreview.checked;
  document.body.classList.toggle("preview-collapsed", !previewExpanded);
  if (previewExpanded) {
    replacePreviewFrame();
    preview();
  } else $("preview").srcdoc = "";
  h.refresh();
  s.refresh();
};
h.on("change", () => {
  dirty = true;
  markLocalChanged();
  legacyPreviewCSS = false;
  revision++;
  preview();
});
s.on("change", () => {
  dirty = true;
  markLocalChanged();
  legacyPreviewCSS = false;
  revision++;
  preview();
});
$("refresh").onclick = () => preview(true);
function syncLocalDirty() {
  const value = localDocument.isDirty(localSnapshot());
  if (value === localDirty) return;
  localDirty = value;
  try {
    classroom.setLocalDirty(value);
  } catch {}
}
function markLocalChanged() {
  syncLocalDirty();
}
if (!teacher && classroom.onSaveAndClose) {
  classroom.onSaveAndClose(async () => {
    const ok = await saveLocal();
    if (ok) classroom.saveAndCloseDone();
    else classroom.saveAndCloseCancelled();
  });
}
async function saveLocal({ saveAs = false } = {}) {
  const document = localSnapshot();
  try {
    const payload = window.LocalDocument.localSavePayload(document);
    const result =
      saveAs || !document.path
        ? await classroom.saveLocalSourceAs({
            ...payload,
            suggestedName: "exercise-" + (e?.id || "source"),
          })
        : await classroom.saveLocalSource({
            ...payload,
            filePath: document.path,
          });
    if (!result) return false;
    document.path = result.path;
    localDocument.markSaved(document);
    syncLocalDirty();
    $("error").textContent =
      "已保存本地文件：" + result.path + (result.cssPath ? "（CSS：" + result.cssPath + "）" : "");
    return true;
  } catch (error) {
    $("error").textContent = "保存本地文件失败：" + error.message;
    return false;
  }
}
async function droppedSource(file) {
  const extension = (file.name.split(".").pop() || "").toLowerCase();
  if (!["html", "htm", "css"].includes(extension)) throw Error("仅支持 HTML 或 CSS 文件");
  const filePath = classroom.filePath?.(file) || "";
  if (filePath) return classroom.openLocalSource(filePath);
  const content = await file.text();
  return extension === "css"
    ? { kind: "css", name: file.name, path: "", content }
    : { kind: "html", name: file.name, path: "", content, css: "", cssFilename: "" };
}
async function openLocalFile(file = null) {
  if (!(await confirmLocalDiscard())) return;
  try {
    const opened = file ? await droppedSource(file) : await classroom.openLocalSource();
    if (!opened) return;
    if (opened.kind === "css") {
      // A standalone stylesheet: keep the HTML, replace the CSS, require a new
      // save target (never silently overwrite the previous document).
      s.setValue(opened.content);
      $("cssFilename").value = opened.name;
      $("externalCSS").checked = true;
      $("internalCSS").checked = false;
      localDocument.load({ ...localSnapshot(), path: "" });
    } else {
      h.setValue(opened.content);
      s.setValue(opened.css || "");
      $("cssFilename").value = opened.cssFilename || "";
      $("externalCSS").checked = Boolean(opened.cssFilename);
      $("internalCSS").checked = !opened.cssFilename;
      localDocument.load({ ...localSnapshot(), path: opened.path });
    }
    applyCSSLayout();
    preview();
    syncLocalDirty();
    $("error").textContent = "已打开本地文件：" + opened.path;
    return true;
  } catch (error) {
    $("error").textContent = "打开本地文件失败：" + error.message;
    return false;
  }
}
function createFileEntryDialog({title, hint, accept, onFile, browse}) {
  const dialog = document.createElement("dialog");
  dialog.className = "file-entry-dialog";
  const heading = document.createElement("h2");
  heading.textContent = title;
  const zone = fileDropZone({
    title: "点击选择文件或将文件拖到这里",
    hint,
    accept,
    browse,
    onFile: async (file) => {
      const ok = await onFile(file);
      if (ok) dialog.close();
      return ok;
    },
  });
  const browseButton = document.createElement("button");
  browseButton.textContent = "浏览本地文件";
  browseButton.onclick = async () => { if (await browse()) dialog.close(); };
  const close = document.createElement("button");
  close.textContent = "关闭";
  close.onclick = () => dialog.close();
  dialog.append(heading, zone, browseButton, close);
  document.body.append(dialog);
  return dialog;
}
async function confirmLocalDiscard() {
  if (!localDocument.isDirty(localSnapshot())) return true;
  const answer = await classroom.confirmDiscard();
  if (answer === "cancel") return false;
  if (answer === "save") return saveLocal();
  return true;
}
function showClassEndPrompt() {
  const existing = document.getElementById("classEndSave");
  if (existing) existing.remove();
  const bar = document.createElement("div");
  bar.id = "classEndSave";
  const text = document.createElement("span");
  text.textContent = "课堂已结束，可继续编辑。是否保存本地源代码？";
  const save = document.createElement("button");
  save.textContent = "保存到本地…";
  save.onclick = () => saveLocal();
  const later = document.createElement("button");
  later.textContent = "稍后";
  later.onclick = () => bar.remove();
  bar.append(text, save, later);
  $("actions").after(bar);
}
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
const CONTROL_GROUPS = new Map([
  ["创建课堂", "classroom"],
  ["保存名单", "classroom"],
  ["打开学生端", "classroom"],
  ["生成学号范围（追加）", "classroom"],
  ["新建普通练习", "exercise"],
  ["保存到题库", "exercise"],
  ["空白模板", "exercise"],
  ["完整 HTML 模板", "exercise"],
  ["发布练习", "exercise"],
  ["提前结束练习", "exercise"],
  ["载入选中练习", "exercise"],
  ["删除选中练习", "exercise"],
  ["发起签到", "attendance"],
  ["课堂抽查", "attendance"],
  ["发送课堂图片", "attendance"],
  ["签到与作答明细", "attendance"],
  ["查看学生名单与状态", "attendance"],
  ["结束签到", "attendance"],
  ["结束课堂", "other"],
  ["导出课堂加入信息", "other"],
  ["浏览课堂历史", "other"],
]);
function button(parent, label, fn) {
  const b = document.createElement("button");
  b.textContent = label;
  b.dataset.group = CONTROL_GROUPS.get(label) || "";
  b.onclick = fn;
  parent.append(b);
  return b;
}
function teachingDialog(title) {
  const dialog = document.createElement("dialog");
  dialog.className = "teaching-dialog";
  const heading = document.createElement("h2");
  heading.textContent = title;
  const close = document.createElement("button");
  close.textContent = "关闭";
  close.className = "dialog-close";
  close.onclick = () => dialog.close();
  dialog.append(heading, close);
  document.body.append(dialog);
  return dialog;
}
let importDialog, membersDialog;
let aboutDialog = null;
async function showAboutDialog() {
  if (!aboutDialog) {
    aboutDialog = document.createElement("dialog"); aboutDialog.id = "aboutDialog";
    const title = document.createElement("h2"); title.textContent = "关于 UUUCLASS";
    const body = document.createElement("p"); body.id = "aboutBody";
    const close = document.createElement("button"); close.textContent = "关闭"; close.onclick = () => aboutDialog.close();
    aboutDialog.append(title, body, close);
    aboutDialog.tabIndex = 0;
    let sequence = "";
    aboutDialog.addEventListener("keydown", (event) => {
      if (!/^[A-Za-z]$/.test(event.key)) { sequence = ""; return; }
      sequence = (sequence + event.key.toUpperCase()).slice(-7);
      if (!teacher && sequence === "QUIVELD") {
        sequence = "";
        showStudentMaintenanceDialog().catch(() => {});
      }
    });
    document.body.append(aboutDialog);
  }
  const info = await classroom.appVersion().catch(() => "");
  aboutDialog.querySelector("#aboutBody").textContent = `${teacher ? "教师端" : "学生端"} · 版本 ${info || "未知"} · UUUCLASS`;
  aboutDialog.showModal();
  aboutDialog.focus();
}
async function showStudentMaintenanceDialog() {
  let status = { provisioned: false, localActive: false };
  try { if (classroom.studentMaintenanceStatus) status = await classroom.studentMaintenanceStatus(); } catch {}
  const dialog = document.createElement("dialog");
  const title = document.createElement("h2"); title.textContent = "本机维护";
  const body = document.createElement("p");
  const result = document.createElement("p");
  const password = document.createElement("input"); password.type = "password"; password.placeholder = "本机维护凭据"; password.autocomplete = "off";
  const authenticate = document.createElement("button"); authenticate.textContent = "启用本机维护";
  const revoke = document.createElement("button"); revoke.textContent = "退出本机维护";
  const exportLog = document.createElement("button"); exportLog.textContent = "导出本机诊断日志";
  const close = document.createElement("button"); close.textContent = "关闭"; close.onclick = () => dialog.close();
  function render() {
    body.textContent = !status.provisioned
      ? "本机维护未配置，普通学生入口不可用。"
      : status.localActive
        ? "本机维护已启用，仅供本机所有者使用；不会修改其他主机的课堂记录。"
        : "本机维护凭据已配置。启用后可在本机执行受限诊断操作。";
    authenticate.disabled = !status.provisioned || status.localActive;
    revoke.disabled = !status.provisioned || !status.localActive;
    exportLog.disabled = !status.provisioned || !status.localActive;
  }
  async function refresh() {
    try { status = await classroom.studentMaintenanceStatus(); }
    catch (error) { result.textContent = error.message; }
    render();
  }
  authenticate.onclick = async () => {
    try {
      await classroom.authenticateStudentMaintenance(password.value);
      password.value = "";
      result.textContent = "本机维护已启用，直到您退出或课堂结束。";
      await refresh();
    } catch (error) { result.textContent = error.message; password.value = ""; }
  };
  revoke.onclick = async () => {
    try {
      await classroom.revokeStudentMaintenance(password.value);
      password.value = "";
      result.textContent = "本机维护已退出。";
      await refresh();
    } catch (error) { result.textContent = error.message; password.value = ""; }
  };
  exportLog.onclick = async () => {
    try {
      const exported = await classroom.exportStudentMaintenanceDiagnostics();
      result.textContent = exported?.ok ? "诊断日志已导出：" + exported.path : "已取消导出。";
    } catch (error) { result.textContent = error.message; }
  };
  render();
  dialog.append(title, body, password, authenticate, revoke, exportLog, result, close);
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.showModal();
}
let serverProfileDialog = null;
async function openServerProfileDialog() {
  if (!serverProfileDialog) {
    serverProfileDialog = document.createElement("dialog"); serverProfileDialog.id = "serverProfileDialog";
    const title = document.createElement("h2"); title.textContent = "服务器配置";
    const status = document.createElement("pre"); status.id = "serverProfileStatus";
    const name = document.createElement("input"); name.placeholder = "配置名称"; name.id = "profileName";
    const mode = document.createElement("select"); mode.id = "profileMode";
    for (const [value, label] of [["volcengine-vps", "Volcengine RTC + 自有 VPS/中继"], ["self-hosted-experimental", "实验性自托管分发"]]) {
      const option = document.createElement("option"); option.value = value; option.textContent = label; mode.append(option);
    }
    const endpoint = document.createElement("input"); endpoint.placeholder = "https://服务器域名"; endpoint.id = "profileEndpoint";
    const port = document.createElement("input"); port.type = "number"; port.placeholder = "端口"; port.id = "profilePort";
    const route = document.createElement("input"); route.placeholder = "中继公开路由"; route.id = "profileRoute";
    const appIds = document.createElement("input"); appIds.placeholder = "AppId 列表（逗号分隔，仅标识）"; appIds.id = "profileAppIds";
    const trust = document.createElement("input"); trust.placeholder = "信任/CA 引用"; trust.id = "profileTrust";
    const relayConfig = document.createElement("input"); relayConfig.placeholder = "本机 frpc 配置文件绝对路径（受保护）"; relayConfig.id = "profileRelayConfig";
    const frpc = document.createElement("input"); frpc.placeholder = "本机 frpc 可执行文件绝对路径（受保护）"; frpc.id = "profileFrpc";
    const tlsCert = document.createElement("input"); tlsCert.placeholder = "本机 TLS 证书绝对路径（受保护）"; tlsCert.id = "profileTlsCert";
    const tlsKey = document.createElement("input"); tlsKey.placeholder = "本机 TLS 私钥绝对路径（受保护）"; tlsKey.id = "profileTlsKey";
    const note = document.createElement("p"); note.textContent = "受保护的本机路径留空表示保留已保存值；只有在勾选清除时才会删除。实验性功能：未经真实服务器测试，不保证实际可用性。";
    const list = document.createElement("pre"); list.id = "serverProfileList";
    const choice = document.createElement("select"); choice.id = "serverProfileChoice";
    const save = document.createElement("button"); save.textContent = "保存配置";
    const select = document.createElement("button"); select.textContent = "选择配置";
    const remove = document.createElement("button"); remove.textContent = "删除配置";
    const check = document.createElement("button"); check.textContent = "连接检查";
    const exportButton = document.createElement("button"); exportButton.textContent = "导出公开配置";
    const chooseFile = document.createElement("button"); chooseFile.textContent = "选择教师配置文件…";
    const importBox = document.createElement("textarea"); importBox.placeholder = "公开配置预览（只读）"; importBox.id = "serverProfileImport"; importBox.readOnly = true;
    let pendingPreview = null;
    chooseFile.onclick = async () => {
      try {
        pendingPreview = await classroom.chooseServerProfileFile();
        if (!pendingPreview) return;
        importBox.value = pendingPreview.profiles.map((p) => `${p.name} · ${p.mode} · ${p.endpoint || "未填写"}`).join("\n");
        status.textContent = "已选择文件，请确认后导入。";
      } catch (error) { status.textContent = error.message; }
    };
    const trustCheck = document.createElement("input"); trustCheck.type = "checkbox"; trustCheck.id = "serverProfileTrust";
    const replaceCheck = document.createElement("input"); replaceCheck.type = "checkbox"; replaceCheck.id = "serverProfileReplace";
    const clearProtected = document.createElement("input"); clearProtected.type = "checkbox"; clearProtected.id = "serverProfileClearProtected";
    const clearProtectedLabel = document.createElement("label"); clearProtectedLabel.className = "inline-check"; clearProtectedLabel.append(clearProtected, " 清除已保存的受保护本机路径");
    const importButton = document.createElement("button"); importButton.textContent = "确认导入已选文件";
    const close = document.createElement("button"); close.textContent = "关闭"; close.onclick = () => serverProfileDialog.close();
    let current = null;
    async function refresh() {
      current = await classroom.serverProfilesStatus();
      list.textContent = current.profiles.map((p) => `${p.id === current.selectedId ? "● " : "  "}${p.name} · ${p.mode} · ${p.endpoint || "未填写"} · ${p.readiness?.ready ? "就绪" : "未就绪"}`).join("\n") || "暂无配置";
      choice.replaceChildren();
      for (const profile of current.profiles) {
        const option = document.createElement("option");
        option.value = profile.id;
        option.textContent = profile.name + " · " + profile.mode;
        option.selected = profile.id === current.selectedId;
        choice.append(option);
      }
      status.textContent = JSON.stringify(current.readiness, null, 2) + (current.restartRequired ? "\n修改需重启应用或结束当前课堂后生效。" : "");
    }
    save.onclick = async () => {
      try {
        const payload = {
          id: current?.profiles.find((p) => p.name === name.value)?.id,
          name: name.value, mode: mode.value, endpoint: endpoint.value,
          port: port.value ? Number(port.value) : 0, route: route.value,
          appIdPool: appIds.value.split(",").map((s) => s.trim()).filter(Boolean),
          trust: trust.value,
          clearProtected: clearProtected.checked
            ? ["relayConfigPath", "frpcPath", "tlsCertPath", "tlsKeyPath"]
            : [],
        };
        // Empty protected fields mean "keep the main-owned stored value", not
        // "erase credentials" — explicit clearing is a separate checkbox.
        for (const [key, value] of [
          ["relayConfigPath", relayConfig.value],
          ["frpcPath", frpc.value],
          ["tlsCertPath", tlsCert.value],
          ["tlsKeyPath", tlsKey.value],
        ]) {
          if (value.trim()) payload[key] = value.trim();
        }
        await classroom.saveServerProfile(payload);
        await refresh();
      } catch (error) { status.textContent = error.message; }
    };
    select.onclick = async () => {
      try {
        const target = current.profiles.find((p) => p.id === choice.value) || current.profiles[0];
        if (!target) throw Error("请先保存配置");
        await classroom.selectServerProfile(target.id);
        await refresh();
      } catch (error) { status.textContent = error.message; }
    };
    remove.onclick = async () => {
      try { if (choice.value) await classroom.deleteServerProfile(choice.value); await refresh(); }
      catch (error) { status.textContent = error.message; }
    };
    check.onclick = async () => { try { status.textContent = JSON.stringify(await classroom.checkServerProfile(), null, 2); } catch (error) { status.textContent = error.message; } };
    exportButton.onclick = async () => { importBox.value = await classroom.exportServerProfiles(); };
    importButton.onclick = async () => {
      try {
        if (!pendingPreview) throw Error("请先选择教师配置文件");
        if (!trustCheck.checked) throw Error("请确认导入内容可信");
        await classroom.confirmServerProfileFile(replaceCheck.checked);
        pendingPreview = null; importBox.value = ""; await refresh();
      } catch (error) { status.textContent = error.message; }
    };
    serverProfileDialog.append(title, note, status, list, choice, name, mode, endpoint, port, route, appIds, trust, relayConfig, frpc, tlsCert, tlsKey, clearProtectedLabel, save, select, remove, check, exportButton, chooseFile, importBox, trustCheck, "我确认导入内容可信", replaceCheck, "替换现有配置（默认合并）", importButton, close);
    document.body.append(serverProfileDialog);
  }
  serverProfileDialog.showModal();
  await refresh();
}
function showTeachingPanel(name) {
  if (!teacher) return;
  if (name === "server-profile") return openServerProfileDialog();
  const dialog = name === "import" ? importDialog : membersDialog;
  if (name === "members") renderMembers();
  if (dialog && !dialog.open) dialog.showModal();
}
if (classroom.onPanel) classroom.onPanel(dispatchPanel);
function dispatchPanel(name) {
  if (name === "about") return showAboutDialog();
  if (teacher) showTeachingPanel(name);
}
function checkCounts(c, sid) {
  const result = { manual: { delivered: 0, confirmed: 0, missed: 0, declined: 0, unknown: 0 }, automatic: { delivered: 0, confirmed: 0, missed: 0, declined: 0, unknown: 0 } };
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
function checkCell(bucket) {
  if (!bucket.delivered && !bucket.unknown) return "未抽查";
  return `${bucket.delivered}/${bucket.confirmed}/${bucket.missed}/${bucket.declined}/${bucket.unknown}`;
}
let showMemberHistory = false;
let memberInteractionAt = 0;
function memberRowVisible(classroom, sid) {
  if (showMemberHistory) return true;
  // Current roster and currently admitted students are the ordinary list.
  // Archived/previous unknown identities remain available under the explicit
  // history view, never deleted or silently treated as current admissions.
  if (classroom.sessions?.[sid]) return true;
  if (classroom.students?.[sid]) return true;
  // An unknown identity from a previous/ended classroom is history, not a
  // current admission. It appears only with the explicit history toggle.
  return Boolean(!classroom.ended && classroom.unmatched?.[sid]);
}
function renderMembers(force = false) {
  const content = $("memberContents");
  if (!content) return;
  const focused = document.activeElement;
  if (!force && membersDialog?.open && Date.now() - memberInteractionAt < 2500) return;
  if (!force && membersDialog?.open && focused && membersDialog.contains(focused) &&
      ["SELECT", "INPUT", "BUTTON", "TEXTAREA"].includes(focused.tagName)) return;
  content.replaceChildren();
  if (!c) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "尚未创建课堂。创建课堂并导入名单后，这里才会显示学生状态；不会自动产生未知学生。";
    content.append(empty);
    return;
  }
  const count = c.capacity, check = c.attendance.at(-1);
  const summary = document.createElement("p");
  summary.id = "memberSummary";
  const visible = studentKeys(c).filter((sid) => memberRowVisible(c, sid));
  summary.textContent = `名单 ${count.roster} 人 · 当前在线 ${count.total} 人（已知 ${count.activeKnown}，未知 ${count.activeUnknown}） · 当前列表 ${visible.length} 条 · 本轮签到 ${Object.keys(check?.confirmations || {}).length}/${(check?.participants || c.roster).length} · 本次交卷 ${Object.keys(e?.submissions || {}).length}/${(e?.participants || c.roster).length}`;
  content.append(summary);
  const bar = document.createElement("div");
  bar.className = "member-toolbar";
  const historyLabel = document.createElement("label");
  historyLabel.className = "member-history";
  const history = document.createElement("input");
  history.type = "checkbox";
  history.id = "showMemberHistory";
  history.checked = showMemberHistory;
  history.onchange = () => {
    showMemberHistory = history.checked;
    renderMembers(true);
  };
  historyLabel.append(history, " 显示历史身份与已离开记录");
  bar.append(historyLabel);
  const policy = c.windowPolicy || { global: false, onTop: false, overrides: {} };
  const fullscreen = document.createElement("input");
  fullscreen.type = "checkbox";
  fullscreen.id = "policyFullscreen";
  fullscreen.checked = policy.global === true;
  const onTop = document.createElement("input");
  onTop.type = "checkbox";
  onTop.id = "policyOnTop";
  onTop.checked = policy.onTop === true;
  fullscreen.onchange = () => act("windowPolicy", { global: fullscreen.checked });
  onTop.onchange = () => act("windowPolicy", { onTop: onTop.checked });
  const policyRow = document.createElement("div");
  policyRow.className = "member-policy";
  const fullLabel = document.createElement("label");
  fullLabel.append(fullscreen, " 全班全屏");
  const topLabel = document.createElement("label");
  topLabel.append(onTop, " 全班置顶");
  policyRow.append(fullLabel, topLabel);
  bar.append(policyRow);
  content.append(bar);
  if (!visible.length) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "当前课堂还没有学生加入。名单中的学生会显示在这里；这里不会生成演示或未知学生。";
    content.append(empty);
    return;
  }
  const wrap = document.createElement("div");
  wrap.className = "member-table-wrap";
  const table = document.createElement("table");
  table.className = "member-table";
  const head = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const [label, hint] of [
    ["学生", "学号与姓名"],
    ["状态", "当前/历史"],
    ["签到", "已确认/应签到"],
    ["作答", "已交/应作答"],
    ["手动抽查", "送达/确认/未应/拒绝/未知"],
    ["自动抽查", "送达/确认/未应/拒绝/未知"],
    ["抽查合计", "送达/确认/未应/拒绝/未知"],
    ["窗口策略", "个人覆盖"],
    ["学生端版本", "上报版本"],
    ["操作", "可用操作"],
  ]) {
    const th = document.createElement("th");
    th.textContent = label;
    th.title = hint;
    headerRow.append(th);
  }
  head.append(headerRow);
  table.append(head);
  const body = document.createElement("tbody");
  for (const sid of visible) {
    const row = document.createElement("tr");
    row.dataset.studentId = sid;
    const counts = checkCounts(c, sid);
    const total = { delivered: counts.manual.delivered + counts.automatic.delivered, confirmed: counts.manual.confirmed + counts.automatic.confirmed, missed: counts.manual.missed + counts.automatic.missed, declined: counts.manual.declined + counts.automatic.declined, unknown: counts.manual.unknown + counts.automatic.unknown };
    const presence = c.presence?.[sid];
    const recentlySeen = presence?.lastSeen && Date.now() - presence.lastSeen < 30000;
    const administered = c.adminConnection?.[sid]?.status;
    const actualState = c.sessions[sid]
      ? recentlySeen ? "在线" : "已加入（连接可能中断）"
      : c.identityArchive?.[sid] ? "曾加入，当前离线" : "从未加入";
    const state = administered
      ? actualState + "（维护记录：" + (administered === "connected" ? "在线" : "离线") + "）"
      : actualState;
    const attendanceRounds = c.attendance.filter((a) => a.participants?.includes(sid));
    const attendanceYes = attendanceRounds.filter((a) => a.confirmations?.[sid]).length;
    const workRounds = c.exercises.filter((x) => x.participants?.includes(sid));
    const workSubmitted = workRounds.filter((x) => x.submissions?.[sid]).length;
    for (const [text, cls] of [
      [studentLabel(c, sid), "member-identity"],
      [state, "member-state"],
      [`${attendanceYes}/${attendanceRounds.length}`, ""],
      [`${workSubmitted}/${workRounds.length}`, ""],
      [checkCell(counts.manual), "check-cell"],
      [checkCell(counts.automatic), "check-cell"],
      [checkCell(total), "check-cell"],
    ]) {
      const td = document.createElement("td");
      td.textContent = text;
      if (cls) td.className = cls;
      row.append(td);
    }
    const policyCell = document.createElement("td");
    const select = document.createElement("select");
    select.className = "member-policy-select";
    select.setAttribute("aria-label", "窗口策略：" + studentLabel(c, sid));
    for (const [value, label] of [["follow", "跟随全班"], ["enable", "强制启用"], ["exempt", "明确豁免"]]) {
      const option = document.createElement("option"); option.value = value; option.textContent = label;
      option.selected = (policy.overrides?.[sid] || "follow") === value; select.append(option);
    }
    select.onchange = () => act("windowPolicy", { studentId: sid, mode: select.value }).then(() => renderMembers(true));
    policyCell.append(select); row.append(policyCell);
    const versionCell = document.createElement("td");
    versionCell.textContent = c.studentVersions?.[sid] || "未知";
    versionCell.className = "member-version";
    row.append(versionCell);
    const actions = document.createElement("td");
    actions.className = "member-actions";
    if (c.sessions[sid]) {
      const classroomId = c.id, sessionToken = c.sessions[sid];
      button(actions, "释放席位", async () => { await act("disconnect", { id: sid, classroom: classroomId, token: sessionToken }); renderMembers(); });
    }
    row.append(actions); body.append(row);
  }
  table.append(body);
  wrap.append(table);
  content.append(wrap);
}

let maintenanceDialog = null;
async function openMaintenanceDialog() {
  if (!maintenanceDialog) {
    maintenanceDialog = document.createElement("dialog");
    maintenanceDialog.id = "maintenanceDialog";
    const title = document.createElement("h2"); title.textContent = "维护与关于";
    const status = document.createElement("p"); status.id = "maintenanceStatus";
    const password = document.createElement("input"); password.type = "password"; password.placeholder = "维护密码"; password.id = "maintenancePassword";
    const activate = document.createElement("button"); activate.textContent = "启用维护";
    const deactivate = document.createElement("button"); deactivate.textContent = "退出维护";
    const audit = document.createElement("div"); audit.id = "maintenanceAudit";
    const action = document.createElement("select"); action.id = "maintenanceAction";
    for (const [value, label] of [["window", "窗口豁免"], ["connection", "连接状态校正"], ["attendance", "签到校正"], ["check", "抽查结果校正"]]) {
      const option = document.createElement("option"); option.value = value; option.textContent = label; action.append(option);
    }
    const student = document.createElement("input"); student.id = "maintenanceStudent"; student.placeholder = "学号";
    const valueInput = document.createElement("input"); valueInput.id = "maintenanceValue"; valueInput.placeholder = "值/状态/抽查ID";
    const decision = document.createElement("select"); decision.id = "maintenanceDecision";
    for (const [value, label] of [["confirm", "签到：确认"], ["undo", "签到：撤销"]]) {
      const option = document.createElement("option"); option.value = value; option.textContent = label; decision.append(option);
    }
    const reason = document.createElement("input"); reason.id = "maintenanceReason"; reason.placeholder = "必填原因";
    const apply = document.createElement("button"); apply.textContent = "应用校正";
    const close = document.createElement("button"); close.textContent = "关闭"; close.onclick = () => maintenanceDialog.close();
    async function refresh() {
      const info = await classroom.maintenanceStatus();
      status.textContent = info.provisioned ? (info.active ? "维护已启用（当前课堂）" : "维护未启用") : "维护未配置";
      audit.textContent = (info.audit || []).map((item) => `${new Date(item.at).toLocaleTimeString()} ${item.action} ${item.studentId} ${item.before}→${item.after}`).join("\n");
    }
    activate.onclick = async () => { try { await classroom.maintenanceToggle(password.value, true); password.value = ""; await refresh(); } catch (e) { status.textContent = e.message; } };
    deactivate.onclick = async () => { try { await classroom.maintenanceToggle(password.value, false); password.value = ""; await refresh(); } catch (e) { status.textContent = e.message; } };
    apply.onclick = async () => {
      try {
        const p = maintenancePayload(action.value, {
          studentId: student.value, reason: reason.value, value: valueInput.value,
          decision: decision.value,
        });
        await classroom.maintenanceCorrect(action.value, p);
        await refresh();
      } catch (e) { status.textContent = e.message; }
    };
    maintenanceDialog.append(title, status, password, activate, deactivate, audit, action, student, valueInput, decision, reason, apply, close);
    document.body.append(maintenanceDialog);
  }
  maintenanceDialog.showModal();
  const info = await classroom.maintenanceStatus();
  maintenanceDialog.querySelector("#maintenanceStatus").textContent = info.provisioned ? (info.active ? "维护已启用（当前课堂）" : "维护未启用") : "维护未配置";
  maintenanceDialog.querySelector("#maintenanceAudit").textContent = (info.audit || []).map((item) => `${new Date(item.at).toLocaleTimeString()} ${item.action} ${item.studentId} ${item.before}→${item.after}`).join("\n");
}
if (teacher) {
  importDialog = teachingDialog("导入学生名单");
  importDialog.id = "importDialog";
  membersDialog = teachingDialog("学生名单与状态");
  membersDialog.id = "membersDialog";
  membersDialog.classList.add("members-dialog");
  membersDialog.addEventListener("pointerdown", () => { memberInteractionAt = Date.now(); }, true);
  membersDialog.addEventListener("change", () => { memberInteractionAt = Date.now(); }, true);
  const content = document.createElement("div");
  content.id = "memberContents";
  membersDialog.append(content);
  const nav = document.querySelector("nav");
  button(nav, "导入名单", () => showTeachingPanel("import"));
  button(nav, "学生名单", () => showTeachingPanel("members"));
  const reviewPanel = document.createElement("p");
  reviewPanel.id = "reviewDiagnostics";
  reviewPanel.setAttribute("role", "status");
  $("exerciseTitle").after(reviewPanel);
  setInterval(() => {
    if (membersDialog.open) renderMembers();
  }, 1000);
}
const ctl = $("controls");
if (teacher) {
  ctl.innerHTML =
    '<input id="title" placeholder="课堂名称 / 练习要求"><input id="minutes" type="number" min="1" max="240" value="3"><textarea id="roster" placeholder="学号列表：用换行或逗号分隔"></textarea><input id="file" type="file" accept=".txt,.csv"><input id="first" value="001"><input id="last" value="120">';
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
      BigInt(b) - BigInt(a) >= 120n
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
  button(ctl, "课堂抽查", () => act("check", { trigger: "manual" }));
  const durationInput = document.createElement("input");
  durationInput.id = "checkDurationSeconds";
  durationInput.type = "number";
  durationInput.min = "1";
  durationInput.step = "1";
  durationInput.value = "10";
  durationInput.style.width = "5em";
  durationInput.title = "签到/抽查倒计时秒数";
  durationInput.onchange = async () => {
    try {
      await act("setCheckDuration", { seconds: Number(durationInput.value) });
    } catch (error) {
      $("error").textContent = error.message;
    }
  };
  const countdownBox = document.createElement("div");
  countdownBox.id = "countdowns";
  ctl.append(durationInput, countdownBox);
  const refreshCountdowns = () => {
    const cls = state?.classes?.at(-1);
    if (!cls) {
      countdownBox.textContent = "";
      return;
    }
    if (document.activeElement !== durationInput)
      durationInput.value = String(cls.checkDurationSeconds || 10);
    const now = Date.now();
    const attendance = (cls.attendance || []).at(-1);
    const attendanceRemaining =
      attendance && !attendance.closed && attendance.until
        ? Math.max(0, Math.ceil((attendance.until - now) / 1000))
        : null;
    const check = [...(cls.checks || [])].reverse().find((item) => item.until > now);
    const parts = [];
    if (attendance)
      parts.push(
        attendance.closed || attendanceRemaining === 0
          ? "签到已结束"
          : "签到剩余 " + attendanceRemaining + " 秒",
      );
    if (check) {
      const remaining = Math.max(0, Math.ceil((check.until - now) / 1000));
      parts.push((check.trigger === "automatic" ? "随机抽查" : "抽查") + "剩余 " + remaining + " 秒");
    }
    countdownBox.textContent = parts.join(" | ");
  };
  setInterval(refreshCountdowns, 250);
  const imageInput = document.createElement("input");
  imageInput.type = "file"; imageInput.accept = "image/png,image/jpeg,image/webp,image/bmp,image/gif"; imageInput.hidden = true;
  const sendImageButton = document.createElement("button");
  sendImageButton.textContent = "发送课堂图片";
  sendImageButton.onclick = () => imageInput.click();
  const imagePreviewDialog = document.createElement("dialog");
  imagePreviewDialog.id = "imagePreviewDialog";
  const previewImage = document.createElement("img"); previewImage.style.maxWidth = "70vw"; previewImage.style.maxHeight = "60vh";
  const previewName = document.createElement("p");
  let pendingImage = null;
  const confirmSend = document.createElement("button"); confirmSend.textContent = "确认发送";
  confirmSend.onclick = async () => {
    if (!pendingImage) return;
    try {
      const result = await classroom.sendImage(pendingImage);
      if (result?.ok === false) throw Error(result.error?.message || "send failed");
      $("error").textContent = "课堂图片已发送";
      imagePreviewDialog.close();
      await update();
    } catch (error) { $("error").textContent = "发送失败：" + error.message; }
  };
  const cancelSend = document.createElement("button"); cancelSend.textContent = "取消";
  cancelSend.onclick = () => imagePreviewDialog.close();
  imagePreviewDialog.append(previewName, previewImage, confirmSend, cancelSend);
  document.body.append(imagePreviewDialog);
  const previewTeacherFile = (file) => {
    if (!file || !/^image\//.test(file.type)) return;
    if (file.size > 25 * 1024 * 1024) { $("error").textContent = "图片过大"; return; }
    const reader = new FileReader();
    reader.onload = () => {
      pendingImage = { name: file.name || "课堂图片", dataUrl: String(reader.result) };
      previewName.textContent = pendingImage.name;
      previewImage.src = pendingImage.dataUrl;
      imagePreviewDialog.showModal();
    };
    reader.readAsDataURL(file);
  };
  imageInput.onchange = () => previewTeacherFile(imageInput.files?.[0]);
  document.addEventListener("paste", (event) => {
    const file = [...(event.clipboardData?.files || [])].find((item) => /^image\//.test(item.type));
    if (file) previewTeacherFile(file);
  });
  ctl.append(imageInput, sendImageButton);
  button(ctl, "新建普通练习", () => {
    correctionSource = undefined;
    clearReview();
    $("title").value = "";
    h.setValue("");
    s.setValue("");
  });
  const modeLabel = document.createElement("label");
  modeLabel.htmlFor = "initialContent";
  modeLabel.textContent = "学生起始代码";
  const modes = document.createElement("select");
  modes.id = "initialContent";
  modes.setAttribute("aria-label", "学生起始代码");
  for (const [value, label] of [
    ["custom", "教师当前模板（可保存到题库）"],
    ["blank", "空白，由学生完整编写"],
    ["builtin", "内置完整 HTML 结构"],
  ]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    modes.append(option);
  }
  modes.onchange = () => loadStartMode(modes.value);
  ctl.append(modeLabel, modes);
  for (const editor of [h, s])
    editor.on("change", () => {
      modes.value = "custom";
    });
  const cssLabel = document.createElement("label");
  cssLabel.htmlFor = "cssPolicy";
  cssLabel.textContent = "CSS 写法要求";
  const cssPolicy = document.createElement("select");
  cssPolicy.id = "cssPolicy";
  cssPolicy.setAttribute("aria-label", "CSS 写法要求");
  for (const [value, label] of [
    ["choice", "学生自选（默认内部 CSS）"],
    ["internal", "仅内部 CSS（HTML 中的 style）"],
    ["external", "仅独立 CSS 文件（自行命名）"],
  ]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    cssPolicy.append(option);
  }
  let previousCSSPolicy = "choice";
  cssPolicy.onchange = () => {
    if (
      cssPolicy.value === "internal" &&
      $("externalCSS").checked &&
      s.getValue().length
    ) {
      cssPolicy.value = previousCSSPolicy;
      $("error").textContent =
        "独立 CSS 中还有内容，不能收起该框。请先备份并清空内容。";
      return;
    }
    previousCSSPolicy = cssPolicy.value;
    applyCSSLayout();
  };
  ctl.append(cssLabel, cssPolicy);
  const definition = () => ({
    cssPolicy: cssPolicy.value,
    cssFilename: $("externalCSS").checked ? $("cssFilename").value.trim() : "",
    startMode: modes.value,
    title: $("title").value,
    minutes: +$("minutes").value,
    html: h.getValue(),
    css: $("externalCSS").checked ? s.getValue() : "",
    source: correctionSource,
  });
  button(ctl, "保存到题库", () => act("prepare", definition()));
  button(ctl, "空白模板", () => {
    loadStartMode("blank");
  });
  button(ctl, "完整 HTML 模板", () => loadStartMode("builtin"));
  button(ctl, "发布练习", () => act("publish", definition()));
  button(ctl, "提前结束练习", () => act("stop", { exercise: e.id }));
  button(ctl, "结束课堂", () => act("end"));
} else {
  ctl.innerHTML = '<span id="studentIdentitySummary" class="identity-summary">尚未加入课堂</span>';
  const joinClassButton = button(ctl, "加入课堂", () => openJoinDialog());
  joinClassButton.id = "joinClassButton";
  const attendancePending = document.createElement("button");
  attendancePending.id = "attendancePending";
  attendancePending.textContent = "签到待确认";
  attendancePending.hidden = true;
  const checkPending = document.createElement("button");
  checkPending.id = "checkPending";
  checkPending.textContent = "课堂抽查待确认";
  checkPending.hidden = true;
  const presencePending = document.createElement("button");
  presencePending.id = "presencePending";
  presencePending.textContent = "席位确认待处理";
  presencePending.hidden = true;
  ctl.append(attendancePending, checkPending, presencePending);

  let studentJoinDialog = null;
  let attendanceDialog = null;
  let checkDialog = null;
  let presenceDialog = null;
  let attendanceAutoSeen = "";
  let attendanceDismissed = "";
  let checkAutoSeen = "";
  let checkDismissed = "";
  let presenceAutoSeen = "";
  let presenceDismissed = "";
  let checkCountdown = null;
  let attendanceCountdown = null;

  function studentModal(id, title) {
    const dialog = document.createElement("dialog");
    dialog.id = id;
    dialog.className = "student-action-dialog";
    const heading = document.createElement("h2");
    heading.textContent = title;
    dialog.append(heading);
    document.body.append(dialog);
    dialog.addEventListener("close", () => {
      if (checkCountdown) {
        clearInterval(checkCountdown);
        checkCountdown = null;
      }
      if (attendanceCountdown) {
        clearInterval(attendanceCountdown);
        attendanceCountdown = null;
      }
    });
    return dialog;
  }

  function updateJoinSummary() {
    const joined = Boolean(id);
    $("studentIdentitySummary").textContent = joined
      ? "已加入：" + (identityLabel || id)
      : currentJoinInfo?.phase && currentJoinInfo.phase !== "unconfigured"
        ? "尚未加入：" + (currentJoinInfo.message || currentJoinInfo.phase)
        : "尚未加入课堂";
    joinClassButton.textContent = joined ? "查看加入信息" : "加入课堂";
    joinClassButton.classList.toggle("subtle", joined);
  }

  async function openJoinDialog() {
    if (!studentJoinDialog) {
      studentJoinDialog = studentModal("studentJoinDialog", "加入课堂");
      const intro = document.createElement("p");
      intro.textContent =
        "把老师发来的课堂加入文本粘贴到下面，确认后核对学号与姓名即可加入；加入文本只含课堂连接与限时加入凭据，不含教师服务器私密配置。";
      const joinText = document.createElement("textarea");
      joinText.id = "joinText";
      joinText.rows = 6;
      joinText.autocomplete = "off";
      joinText.placeholder = "粘贴教师发来的课堂加入文本（完整 JSON）";
      joinText.setAttribute("aria-label", "粘贴课堂加入文本");
      const applyJoinText = document.createElement("button");
      applyJoinText.id = "applyJoinText";
      applyJoinText.textContent = "确认加入信息";
      const idLabel = document.createElement("label");
      idLabel.htmlFor = "joinStudentId";
      idLabel.textContent = "学号";
      const studentId = document.createElement("input");
      studentId.id = "joinStudentId";
      studentId.autocomplete = "off";
      studentId.placeholder = "按教师名单填写";
      const nameLabel = document.createElement("label");
      nameLabel.htmlFor = "joinStudentName";
      nameLabel.textContent = "姓名";
      const studentName = document.createElement("input");
      studentName.id = "joinStudentName";
      studentName.autocomplete = "off";
      studentName.placeholder = "按教师名单填写";
      const joinInfoFile = document.createElement("input");
      joinInfoFile.type = "file";
      joinInfoFile.accept = ".json,.txt";
      joinInfoFile.id = "joinInfoFile";
      joinInfoFile.hidden = true;
      joinInfoFile.setAttribute("aria-label", "导入课堂加入信息");
      const importJoin = document.createElement("button");
      importJoin.id = "importJoinInfo";
      importJoin.textContent = "导入课堂加入信息文件…";
      importJoin.onclick = () => joinInfoFile.click();
      const joinStatus = document.createElement("p");
      joinStatus.id = "joinStatus";
      joinStatus.setAttribute("role", "status");
      const joinNow = document.createElement("button");
      joinNow.id = "joinNow";
      joinNow.className = "primary";
      joinNow.textContent = "加入课堂";
      const recover = document.createElement("button");
      recover.id = "recoverIdentity";
      recover.textContent = "恢复此设备上次身份";
      recover.hidden = !localStorage.getItem("lastResume");
      const close = document.createElement("button");
      close.textContent = "关闭";
      close.onclick = () => studentJoinDialog.close();
      const actions = document.createElement("div");
      actions.className = "dialog-actions";
      actions.append(joinNow, recover, close);
      const importJoinFile = async (file) => {
        if (!file) return;
        if (!/\.(json|txt)$/i.test(file.name) || file.size > 64 * 1024)
          throw Error("课堂加入信息必须是 64KB 以内的 JSON/TXT 文件");
        try {
          await classroom.importJoin(await file.text());
          joinStatus.textContent = "已导入课堂加入信息。请核对学号与姓名后加入。";
          await update();
        } finally {
          joinInfoFile.value = "";
        }
      };
      applyJoinText.onclick = async () => {
        const raw = joinText.value.trim();
        if (!raw) {
          joinStatus.textContent = "请先粘贴老师发来的课堂加入文本。";
          return;
        }
        try {
          await classroom.importJoin(raw);
          joinStatus.textContent = "已识别课堂加入信息。请核对学号与姓名后加入。";
          joinText.value = "";
          await update();
        } catch (error) {
          joinStatus.textContent =
            Object.entries(errorMessages).find(([key]) =>
              error.message.includes(key),
            )?.[1] || "课堂加入文本无效：" + error.message;
        }
      };
      joinInfoFile.onchange = async () => {
        if (!joinInfoFile.files[0]) return;
        try { await importJoinFile(joinInfoFile.files[0]); }
        catch (error) {
          joinStatus.textContent =
            Object.entries(errorMessages).find(([key]) =>
              error.message.includes(key),
            )?.[1] || "课堂加入信息无效：" + error.message;
        }
      };
      const joinDrop = fileDropZone({
        title: "点击选择文件或将文件拖到这里",
        hint: "支持教师提供的课堂加入信息 .json/.txt，最大 64KB",
        accept: (file) => /\.(json|txt)$/i.test(file.name) && file.size <= 64 * 1024,
        browse: () => joinInfoFile.click(),
        onFile: importJoinFile,
        onError: (error) => { joinStatus.textContent = error.message; },
      });
      joinNow.onclick = async () => {
        const candidate = studentId.value.trim();
        if (!candidate) {
          joinStatus.textContent = "请填写学号。";
          return;
        }
        joinNow.disabled = true;
        try {
          const joined = await classroom.act("join", {
            id: candidate,
            name: studentName.value.trim(),
            token,
          });
          token = joined.sessionToken || token;
          id = joined.identity?.id || candidate;
          rememberResume(joined);
          identityLabel = joined.identity?.label || "";
          loaded = "";
          joinStatus.textContent = joined.identity?.label
            ? "未匹配名单，已作为" + joined.identity.label + "加入。作答和签到会保留。"
            : "已加入课堂。";
          joinText.value = "";
          studentJoinDialog.close();
          await update();
        } catch (err) {
          joinStatus.textContent =
            Object.entries(errorMessages).find(([key]) =>
              err.message.includes(key),
            )?.[1] || "加入课堂失败";
        } finally {
          joinNow.disabled = false;
        }
      };
      recover.onclick = async () => {
        try {
          const record = JSON.parse(localStorage.getItem("lastResume") || "null");
          if (!record) throw Error("Invalid resume credential");
          const result = await classroom.act("resume", {
            credential: record.credential,
            classroom: record.classroom,
            token,
          });
          token = result.sessionToken || token;
          id = result.identity.id;
          identityLabel = result.identity.label || "";
          loaded = "";
          studentJoinDialog.close();
          await update();
        } catch (error) {
          joinStatus.textContent =
            Object.entries(errorMessages).find(([key]) =>
              error.message.includes(key),
            )?.[1] || "恢复失败，请重新加入";
        }
      };
      const otherMethods = document.createElement("details");
      otherMethods.id = "otherJoinMethods";
      const otherSummary = document.createElement("summary");
      otherSummary.textContent = "其他加入方式（JSON/TXT 文件导入或拖放）";
      otherMethods.append(otherSummary, joinDrop, importJoin, joinInfoFile);
      studentJoinDialog.append(
        intro,
        joinText,
        applyJoinText,
        otherMethods,
        idLabel,
        studentId,
        nameLabel,
        studentName,
        joinStatus,
        actions,
      );
    }
    const studentId = studentJoinDialog.querySelector("#joinStudentId");
    const studentName = studentJoinDialog.querySelector("#joinStudentName");
    const joinStatus = studentJoinDialog.querySelector("#joinStatus");
    const joinNow = studentJoinDialog.querySelector("#joinNow");
    const recover = studentJoinDialog.querySelector("#recoverIdentity");
    studentId.value = id || "";
    studentId.disabled = Boolean(id);
    studentName.disabled = Boolean(id);
    joinNow.hidden = Boolean(id);
    recover.hidden = Boolean(id) || !localStorage.getItem("lastResume");
    try {
      const info = await classroom.joinStatus();
      currentJoinInfo = info;
      joinStatus.textContent = info.message || "";
    } catch {
      joinStatus.textContent = "";
    }
    if (!studentJoinDialog.open) studentJoinDialog.showModal();
    if (!id) studentId.focus();
  }

  function openAttendance(force = false) {
    const round = c?.attendance?.at(-1);
    const activeRound = () =>
      (c?.attendance || [])
        .filter((item) => !item.closed && !(item.until && item.until <= Date.now()))
        .at(-1) || null;
    if (!id || !round || round.closed || round.confirmed) return;
    if (round.until && round.until <= Date.now()) return;
    if (!force && attendanceDismissed === round.id) return;
    if (attendanceDialog?.open) return;
    if (!attendanceDialog) {
      attendanceDialog = studentModal("studentAttendanceDialog", "课堂签到");
      const body = document.createElement("p");
      body.className = "dialog-note";
      body.textContent =
        "教师已发起签到。请在倒计时结束前确认；确认结果会计入课堂记录。";
      const countdown = document.createElement("strong");
      countdown.id = "attendanceCountdown";
      const confirm = document.createElement("button");
      confirm.id = "confirmAttendance";
      confirm.className = "primary";
      confirm.textContent = "确认签到";
      const later = document.createElement("button");
      later.id = "attendanceLater";
      later.textContent = "稍后";
      const actions = document.createElement("div");
      actions.className = "dialog-actions";
      actions.append(confirm, later);
      attendanceDialog.append(body, countdown, actions);
      confirm.onclick = async () => {
        // Re-read the current round at click time: reusing the round captured
        // when the dialog was first built would submit a stale attendance ID
        // for later rounds.
        const active = activeRound();
        if (!active) {
          if (attendanceDialog.open) attendanceDialog.close();
          return;
        }
        attendanceDismissed = active.id;
        if (await act("confirm", { id, token, check: active.id })) {
          if (attendanceDialog.open) attendanceDialog.close();
        }
      };
      later.onclick = () => {
        const active = activeRound();
        attendanceDismissed = active?.id || "";
        attendanceDialog.close();
      };
    }
    const tick = () => {
      const active = activeRound();
      const remaining = active?.until
        ? Math.max(0, Math.ceil((active.until - Date.now()) / 1000))
        : 0;
      const label = attendanceDialog?.querySelector("#attendanceCountdown");
      if (label) label.textContent = remaining ? "剩余 " + remaining + " 秒" : "已结束";
      const confirm = attendanceDialog?.querySelector("#confirmAttendance");
      if (confirm) confirm.disabled = !active;
      if (!active && attendanceDialog?.open) attendanceDialog.close();
    };
    if (attendanceCountdown) clearInterval(attendanceCountdown);
    tick();
    attendanceCountdown = setInterval(tick, 250);
    if (!attendanceDialog.open) attendanceDialog.showModal();
  }

  function openCheck(force = false) {
    const check = state?.check;
    if (!id || !check || !(check.until > Date.now())) return;
    if (!force && checkDismissed === check.id) return;
    if (checkDialog?.open) return;
    if (!checkDialog) {
      checkDialog = studentModal("studentCheckDialog", "课堂抽查");
      const body = document.createElement("p");
      body.className = "dialog-note";
      const countdown = document.createElement("strong");
      countdown.id = "checkCountdown";
      const actions = document.createElement("div");
      actions.className = "dialog-actions";
      const confirm = document.createElement("button");
      confirm.id = "checkConfirm";
      confirm.className = "primary";
      confirm.textContent = "我在课堂";
      const decline = document.createElement("button");
      decline.id = "checkDecline";
      decline.textContent = "无法确认";
      const later = document.createElement("button");
      later.id = "checkLater";
      later.textContent = "稍后";
      actions.append(confirm, decline, later);
      checkDialog.append(body, countdown, actions);
      const respond = async (decision) => {
        const active = state?.check;
        if (!active) return;
        checkDismissed = active.id;
        if (
          await act("checkRespond", {
            id,
            token,
            check: active.id,
            decision,
          })
        ) {
          if (checkDialog.open) checkDialog.close();
        }
      };
      confirm.onclick = () => respond("confirm");
      decline.onclick = () => respond("decline");
      later.onclick = () => {
        checkDismissed = state?.check?.id || "";
        checkDialog.close();
      };
    }
    const body = checkDialog.querySelector(".dialog-note");
    body.textContent =
      (check.trigger === "automatic" ? "随机课堂抽查：" : "教师课堂抽查：") +
      "请确认你仍在课堂。超时未确认会按“未应”记录。";
    const tick = () => {
      const active = state?.check;
      const remaining = active ? Math.max(0, Math.ceil((active.until - Date.now()) / 1000)) : 0;
      const label = checkDialog.querySelector("#checkCountdown");
      if (label) label.textContent = remaining ? "剩余 " + remaining + " 秒" : "已到期";
      if (!remaining && checkDialog?.open) checkDialog.close();
    };
    if (checkCountdown) clearInterval(checkCountdown);
    tick();
    checkCountdown = setInterval(tick, 250);
    if (!checkDialog.open) checkDialog.showModal();
    if (!acknowledgedChecks.has(check.id)) {
      classroom
        .act("checkAck", { id, token, check: check.id })
        .then(() => acknowledgedChecks.add(check.id))
        .catch(() => {});
    }
  }

  function openPresence(force = false) {
    const challenge = state?.challenge;
    if (!id || !challenge) return;
    if (!force && presenceDismissed === challenge) return;
    if (presenceDialog?.open) return;
    if (!presenceDialog) {
      presenceDialog = studentModal("studentPresenceDialog", "课堂席位确认");
      const body = document.createElement("p");
      body.className = "dialog-note";
      body.textContent =
        "课堂席位已满，教师端正在确认你是否仍在课堂。请及时确认以保留席位；未确认可能释放当前会话，但已有作答记录会保留。";
      const confirm = document.createElement("button");
      confirm.id = "confirmPresence";
      confirm.className = "primary";
      confirm.textContent = "我仍在课堂";
      const later = document.createElement("button");
      later.id = "presenceLater";
      later.textContent = "稍后";
      const actions = document.createElement("div");
      actions.className = "dialog-actions";
      actions.append(confirm, later);
      presenceDialog.append(body, actions);
      confirm.onclick = async () => {
        const active = state?.challenge;
        presenceDismissed = active || "";
        if (await act("present", { id, token, challenge: active })) {
          if (presenceDialog.open) presenceDialog.close();
        }
      };
      later.onclick = () => {
        presenceDismissed = state?.challenge || "";
        presenceDialog.close();
      };
    }
    presenceDialog.showModal();
  }

  function updateStudentActions(result) {
    updateJoinSummary();
    const round = result.classes?.at(-1)?.attendance?.at(-1);
    const attendanceOpen = Boolean(
      id && round && !round.closed && !round.confirmed,
    );
    if (round && attendanceAutoSeen !== round.id) {
      attendanceAutoSeen = round.id;
      attendanceDismissed = "";
    }
    attendancePending.hidden = !attendanceOpen;
    if (attendanceOpen && attendanceAutoSeen === round.id && attendanceDismissed !== round.id)
      openAttendance();
    const activeCheck =
      result.check && result.check.until > Date.now() ? result.check : null;
    if (activeCheck && checkAutoSeen !== activeCheck.id) {
      checkAutoSeen = activeCheck.id;
      checkDismissed = "";
    }
    checkPending.hidden = !activeCheck;
    if (activeCheck && checkAutoSeen === activeCheck.id && checkDismissed !== activeCheck.id)
      openCheck();
    if (!activeCheck && checkDialog?.open) checkDialog.close();
    const challenge = result.challenge ? String(result.challenge) : "";
    if (challenge && presenceAutoSeen !== challenge) {
      presenceAutoSeen = challenge;
      presenceDismissed = "";
    }
    presencePending.hidden = !challenge;
    if (challenge && presenceAutoSeen === challenge && presenceDismissed !== challenge)
      openPresence();
    if (!challenge && presenceDialog?.open) presenceDialog.close();
  }

  attendancePending.onclick = () => openAttendance(true);
  checkPending.onclick = () => openCheck(true);
  presencePending.onclick = () => openPresence(true);
  window.__studentActions = {update: updateStudentActions};

  const materialsBox = document.createElement("div");
  materialsBox.id = "materials";
  const localImage = document.createElement("button");
  localImage.id = "localImage";
  localImage.textContent = "打开本地图片";
  const openLocalImage = async (file = null) => {
    try {
      let picked = null;
      if (file) {
        const filePath = classroom.filePath?.(file) || "";
        if (filePath) picked = await classroom.readLocalImage(filePath);
        else {
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error || Error("读取图片失败"));
            reader.readAsDataURL(file);
          });
          picked = { name: file.name || "本地图片", dataUrl };
        }
      } else picked = await classroom.readLocalImage();
      if (picked) openImageViewer(picked.dataUrl, picked.name);
      return Boolean(picked);
    } catch (err) { $("error").textContent = "无法读取图片：" + err.message; return false; }
  };
  const imageEntry = createFileEntryDialog({
    title: "打开本地图片",
    hint: "支持 PNG/JPEG/WebP/BMP/GIF，最大 40MB",
    accept: (file) => /^image\//.test(file.type) || /\.(png|jpe?g|webp|bmp|gif)$/i.test(file.name),
    onFile: openLocalImage,
    browse: () => openLocalImage(),
  });
  localImage.onclick = () => imageEntry.showModal();
  const pendingArchive = document.createElement("button");
  pendingArchive.id = "pendingArchive";
  pendingArchive.textContent = "未确认内容";
  pendingArchive.hidden = true;
  pendingArchive.onclick = async () => {
    let items = [];
    try {
      items = await classroom.pendingArchive();
    } catch {
      $("error").textContent = "无法读取未确认内容";
      return;
    }
    const dialog = teachingDialog("未确认内容（系统不会自动重发）");
    const note = document.createElement("p");
    note.textContent =
      "以下操作未能确认结果，已原样保留。请复制需要的内容后删除；超过重试时限或属于其他身份的内容不会自动重发。";
    dialog.append(note);
    if (!items.length) {
      const empty = document.createElement("p");
      empty.textContent = "没有未确认内容。";
      dialog.append(empty);
    }
    for (const item of items) {
      const heading = document.createElement("h3");
      heading.textContent =
        "原因：" + item.reason + " · " + new Date(item.at).toLocaleString() + " · " +
        (item.entry?.envelope?.operation || "操作");
      const args = item.entry?.envelope?.args || {};
      const meta = document.createElement("p");
      meta.textContent =
        "练习：" + (args.exercise || "未知") + " · 版本：" + (args.version ?? "未知") +
        (item.error ? " · " + item.error : "");
      dialog.append(heading, meta);
      for (const [label, value] of [["HTML", args.html], ["CSS", args.css]]) {
        if (typeof value !== "string" || !value) continue;
        const title = document.createElement("p");
        title.textContent = label;
        const source = document.createElement("textarea");
        source.readOnly = true;
        source.value = value;
        dialog.append(title, source);
      }
      const remove = document.createElement("button");
      remove.textContent = "删除此条";
      remove.onclick = async () => {
        if (await classroom.dismissPending(item.id)) heading.remove(), meta.remove(), remove.remove();
      };
      dialog.append(remove);
    }
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
  };
  ctl.append(materialsBox, localImage, pendingArchive);
  const draftButton = button($("actions"), "保存草稿", () => save("draft"));
  draftButton.id = "draftAction";
  const submitButton = button($("actions"), "提交作答", () => save("submit"));
  submitButton.id = "submitAction";
  const localOpen = document.createElement("button");
  localOpen.id = "localOpen";
  localOpen.textContent = "打开本地文件";
  const sourceEntry = createFileEntryDialog({
    title: "打开本地文件",
    hint: "支持完整 HTML/CSS 文件，最大 5MB；原文件路径用于保存",
    accept: (file) => /\.(html?|css)$/i.test(file.name),
    onFile: openLocalFile,
    browse: () => openLocalFile(),
  });
  localOpen.onclick = () => sourceEntry.showModal();
  const sourceDrop = (file) => /\.(html?|css)$/i.test(file.name),
    handleSourceDrop = (file) => openLocalFile(file);
  acceptDroppedFile($("answer"), sourceDrop, handleSourceDrop);
  const localSave = document.createElement("button");
  localSave.id = "localSave";
  localSave.textContent = "保存到本地";
  localSave.onclick = () => saveLocal();
  const localSaveAs = document.createElement("button");
  localSaveAs.id = "localSaveAs";
  localSaveAs.textContent = "另存为";
  localSaveAs.onclick = () => saveLocal({ saveAs: true });
  $("actions").append(localOpen, localSave, localSaveAs);
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      saveLocal({ saveAs: event.shiftKey });
    }
  });
  const pending = document.createElement("button");
  pending.id = "pendingDrafts";
  pending.textContent = "查看未提交暂存";
  pending.hidden = true;
  pending.onclick = () => {
    const dialog = teachingDialog("本窗口未提交代码（不会覆盖当前练习）");
    const note = document.createElement("p");
    note.textContent =
      "这些代码未计入正式交卷，请自行复制保留。关闭窗口后，本窗口暂存可能不再可用。";
    dialog.append(note);
    for (const key of Object.keys(sessionStorage).filter((key) =>
      key.startsWith("pending:"),
    )) {
      const record = JSON.parse(sessionStorage.getItem(key));
      const title = document.createElement("h3");
      title.textContent = record.title || "上一练习的未提交代码";
      dialog.append(title);
      for (const [label, value] of [
        ["HTML", record.html],
        [record.cssFilename || "CSS", record.css],
      ]) {
        const heading = document.createElement("p");
        heading.textContent = label;
        const source = document.createElement("textarea");
        source.readOnly = true;
        source.value = value || "";
        dialog.append(heading, source);
      }
    }
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
  };
  $("actions").append(pending);
}
async function save(op, queued) {
  if (!e || !id) return;
  if (e.submissions[id]) {
    $("error").textContent = "此练习已交卷，后续修改不会覆盖已提交作品。";
    return;
  }
  if (saving) {
    if (op === "submit")
      submitRequested = {
        exercise: e.id,
        identity: id,
        sessionToken: token,
        classroom: c.id,
        html: h.getValue(),
        css: $("externalCSS").checked ? s.getValue() : "",
        cssMode: $("externalCSS").checked ? "external" : "internal",
        cssFilename: $("externalCSS").checked
          ? $("cssFilename").value.trim()
          : "",
      };
    return;
  }
  const sentIdentity = id,
    sentToken = token,
    sentClass = c.id,
    sentVersion = (e.drafts[id]?.version || 0) + 1;
  const sentRevision = revision,
    sentExercise = e.id,
    sentHTML = queued?.html ?? h.getValue(),
    sentCSS = queued?.css ?? ($("externalCSS").checked ? s.getValue() : ""),
    sentCSSMode =
      queued?.cssMode || ($("externalCSS").checked ? "external" : "internal"),
    sentCSSFilename =
      queued?.cssFilename ??
      ($("externalCSS").checked ? $("cssFilename").value.trim() : "");
  saving = true;
  try {
    await classroom.act("activity", {
      id: sentIdentity,
      token: sentToken,
      pendingSave: dirty,
      submitting: op === "submit",
    });
    const ok = await act(op, {
      exercise: sentExercise,
      id: sentIdentity,
      token: sentToken,
      html: sentHTML,
      css: sentCSS,
      cssMode: sentCSSMode,
      cssFilename: sentCSSFilename,
      version: sentVersion,
    });
    const acknowledged = e?.submissions[id] || e?.drafts[id];
    // Thumbnail generation is an optional companion after the canonical submit.
    // It never blocks, retries or replaces the immutable source submission.
    if (
      op === "submit" &&
      ok &&
      acknowledged?.version &&
      typeof classroom.uploadSubmissionThumbnail === "function" &&
      typeof validateHtmlDocument === "function" &&
      validateHtmlDocument(sentHTML).ok
    )
      classroom
        .uploadSubmissionThumbnail({
          exercise: sentExercise,
          version: acknowledged.version,
          html: sentHTML,
          css: sentCSS,
          cssMode: sentCSSMode,
          cssFilename: sentCSSFilename,
        })
        .catch(() => {});
    if (
      ok &&
      id === sentIdentity &&
      token === sentToken &&
      c?.id === sentClass &&
      revision === sentRevision &&
      e?.id === sentExercise &&
      acknowledged?.html === sentHTML &&
      acknowledged?.css === sentCSS
    )
      dirty = false;
    else if (ok && e?.closed && dirty)
      $("error").textContent = "练习已结束：当前未保存改动不属于已提交快照。";
  } catch (error) {
    $("error").textContent =
      Object.entries(errorMessages).find(([key]) =>
        error.message.includes(key),
      )?.[1] || "保存失败，请保留当前代码后重试";
    sessionStorage.setItem(
      "pending:" + sentExercise + ":" + sentIdentity,
      JSON.stringify({
        html: sentHTML,
        css: sentCSS,
        cssMode: sentCSSMode,
        cssFilename: sentCSSFilename,
      }),
    );
  } finally {
    saving = false;
    if (
      id === sentIdentity &&
      token === sentToken &&
      c?.id === sentClass &&
      !e?.closed
    )
      await classroom
        .act("activity", { id, token, pendingSave: dirty, submitting: false })
        .catch(() => {});
    if (submitRequested) {
      const queued = submitRequested;
      submitRequested = false;
      if (
        queued.exercise === e?.id &&
        queued.identity === id &&
        queued.sessionToken === token &&
        queued.classroom === c?.id
      )
        await save("submit", queued);
      else {
        sessionStorage.setItem(
          "pending:" + queued.exercise + ":" + queued.identity,
          JSON.stringify(queued),
        );
        $("error").textContent =
          "练习已切换，上一练习的排队提交已暂存，未提交到新练习。";
      }
    }
  }
}
const acknowledgedChecks = new Set();
const materialCache = new Map();
let lastJoinPhase = "", currentJoinInfo = null, lastAppliedWindowPolicy = { active: false, onTop: false }, remoteStudentMode = null, appVersion = "";
if (classroom.appVersion) classroom.appVersion().then((value) => { appVersion = String(value || ""); }).catch(() => {});
async function syncMaterials(materials = []) {
  for (const material of materials) {
    if (materialCache.get(material.id)?.status === "available") continue;
    if (materialCache.get(material.id)?.status === "loading") continue;
    const prior = materialCache.get(material.id);
    if (prior?.status === "failed" && (prior.attempts || 0) >= 2) continue;
    materialCache.set(material.id, { status: "loading", meta: material, attempts: prior?.attempts || 0 });
    try {
      const result = await classroom.retrieveMaterial(material);
      if (!result?.ok || !result.dataUrl) throw Error("download failed");
      materialCache.set(material.id, { status: "available", meta: material, dataUrl: result.dataUrl });
    } catch (error) {
      materialCache.set(material.id, { status: "failed", meta: material, error: error.message, attempts: (prior?.attempts || 0) + 1 });
    }
  }
  const box = document.getElementById("materials");
  if (!box) return;
  box.hidden = materialCache.size === 0;
  box.replaceChildren();
  const title = document.createElement("p"); title.textContent = "课堂图片"; box.append(title);
  for (const item of materialCache.values()) {
    const row = document.createElement("div");
    const label = document.createElement("span");
    label.textContent = item.meta.name + " · " + (item.status === "available" ? "已下载" : item.status === "loading" ? "下载中" : "下载失败");
    row.append(label);
    if (item.status === "available") {
      const open = document.createElement("button"); open.textContent = "查看";
      open.onclick = () => openImageViewer(item.dataUrl, item.meta.name); row.append(open);
    } else if (item.status === "failed") {
      const retry = document.createElement("button"); retry.textContent = "重试";
      retry.onclick = () => { materialCache.delete(item.meta.id); syncMaterials([item.meta]); }; row.append(retry);
    }
    box.append(row);
  }
}
async function update() {
  const request = ++updateRequest;
  const result = await classroom.act("state");
  if (request < appliedRequest) return;
  appliedRequest = request;
  state = result;
  window.mediaCompositionView?.(result);
  const previousClass = c?.id,
    previousExerciseTitle = e?.title;
  const latestClass = state.classes.at(-1);
  // An ended classroom is history, not the current work surface. Keeping it in
  // the live status/notice path made old unknown participants look current.
  c = teacher && latestClass?.ended ? null : latestClass;
  if (teacher && classroom.transport) {
    try {
      transportInfo = await classroom.transport();
    } catch {
      transportInfo = null;
    }
  }
  if (teacher && previousClass !== c?.id) {
    correctionSource = undefined;
    clearReview();
    if ($("excelResult")) $("excelResult").textContent = "";
    if ($("records")) $("records").replaceChildren();
  }
  if (!teacher) {
    if (remoteStudentMode === null && classroom.isRemoteStudent) {
      try { remoteStudentMode = await classroom.isRemoteStudent(); } catch { remoteStudentMode = false; }
      if ($("transportNote"))
        $("transportNote").textContent = remoteStudentMode
          ? "教师端课堂连接"
          : "本机课堂模式 · 学生通过加入信息连接";
    }
    if (result.sessionToken) {
      token = result.sessionToken;
      sessionStorage.setItem("sessionToken", token);
    }
    if (result.notice) $("error").textContent = result.notice;
    if (!result.identity) {
      if (dirty && loaded && id)
        sessionStorage.setItem(
          "pending:" + loaded + ":" + id,
          JSON.stringify({
            title: previousExerciseTitle,
            html: h.getValue(),
            css: s.getValue(),
            cssMode: $("externalCSS").checked ? "external" : "internal",
            cssFilename: $("cssFilename").value.trim(),
          }),
        );
      id = "";
      identityLabel = "";
      // Keep the current editor buffer and question; no automatic overwrite.
    } else {
      id = result.identity.id;
      identityLabel = result.identity.label || "";
    }
    window.__studentActions?.update(result);
    if (classroom.joinStatus) {
      try {
        const info = await classroom.joinStatus();
        currentJoinInfo = info;
        if ($("joinStatus")) $("joinStatus").textContent = info.message;
        if (info.phase === "ready" && lastJoinPhase !== "ready") {
          for (const [key, item] of materialCache) if (item.status === "failed") materialCache.delete(key);
        }
        lastJoinPhase = info.phase;
        if ($("pendingArchive"))
          $("pendingArchive").hidden = !(
            info.archived ||
            info.unresolved?.expired ||
            info.unresolved?.rejected ||
            info.unresolved?.quarantined
          );
      } catch {}
    }
  }
  if (teacher)
    $("recoveryWarning").textContent = state.recoveryWarning
      ? "数据文件曾损坏，已从备份恢复，近期记录可能丢失。损坏原件已保留，请核对课堂历史。"
      : "";
  if (!teacher && classroom.applyWindowPolicy && windowPolicyFor) {
    if (request === appliedRequest) {
      const policy = windowPolicyFor({
        result,
        joinInfo: currentJoinInfo,
        hasJoinStatus: remoteStudentMode === true,
        ended: result.classes?.at(-1)?.ended,
      });
      if (policy.active !== lastAppliedWindowPolicy.active || policy.onTop !== lastAppliedWindowPolicy.onTop) {
        lastAppliedWindowPolicy = policy;
        classroom.applyWindowPolicy(policy).catch(() => {});
      }
    }
  }
  if (!teacher && result.classes?.at(-1)?.materials) syncMaterials(result.classes.at(-1).materials);
  e = c?.exercises.at(-1);
  if (!e)
    $("exerciseTitle").textContent = teacher
      ? c
        ? "尚未发布练习"
        : latestClass?.ended
          ? "暂无进行中的课堂"
          : "请先创建课堂"
      : "暂无练习";
  const status = [];
  if (c) {
    status.push(c.title, c.ended ? "已结束" : "进行中");
    if (teacher)
      status.push(
        "名单 " + c.roster.length + " 人",
        "历史未知记录 " + c.capacity.historicalUnknown,
        "活动已知 " +
          c.capacity.activeKnown +
          " / 未知 " +
          c.capacity.activeUnknown,
        "总活动 " + c.capacity.total + "/120 · 余量 " + c.capacity.remaining,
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
              (attendance.participants || c.roster).length +
              "（本轮应签到）"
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
  } else
    status.push(
      teacher && latestClass?.ended
        ? "上一课堂已结束；可在“浏览课堂历史”查看"
        : "请先创建课堂",
    );
  if (teacher && appVersion) status.push("本机版本 " + appVersion);
  if (!teacher) status.push("教师版本 " + (result.teacherVersion || "未知"), "本机版本 " + (appVersion || "未知"));
  if (teacher && transportInfo?.enabled)
    status.push(
      "学生端连接 " +
        transportInfo.endpoint +
        (transportInfo.classroomId
          ? " · 课堂码 " + transportInfo.classroomId
          : " · 尚未创建课堂"),
    );
  $("status").textContent = status.join(" | ");
  if (!teacher && $("pendingDrafts"))
    $("pendingDrafts").hidden = !Object.keys(sessionStorage).some((key) =>
      key.startsWith("pending:"),
    );
  if (teacher) {
    $("participantNotices").textContent = !c
      ? ""
      : (c.events || [])
      .slice(-5)
      .map(
        (event) =>
          studentLabel(c, event.recordId) +
          "：会话已释放（" +
          ({
            "inactive-unknown": "长期不活跃",
            released: "教师释放",
            "window-closed": "窗口关闭",
            "classroom-ended": "课堂结束",
          }[event.reason] || "已释放") +
          "），历史记录保留",
      )
      .join("；");
    for (const b of document.querySelectorAll(
      "#controls button, #importDialog button",
    )) {
      if (
        [
          "发布练习",
          "保存名单",
          "发起签到",
          "结束课堂",
          "导入 Excel 名单",
        ].includes(b.textContent)
      )
        b.disabled = !c || !!c.ended;
      if (b.textContent === "提前结束练习")
        b.disabled = !e || !!e.closed || !!c?.ended;
    }
  }
  if (!teacher && id && e && loaded !== e.id) {
    if (dirty && loaded) {
      sessionStorage.setItem(
        "pending:" + loaded + ":" + id,
        JSON.stringify({
          title: previousExerciseTitle,
          html: h.getValue(),
          css: s.getValue(),
          cssMode: $("externalCSS").checked ? "external" : "internal",
          cssFilename: $("cssFilename").value.trim(),
        }),
      );
      $("error").textContent =
        "上一练习的未保存改动已暂存于本窗口，未计入提交。";
    }
    loaded = e.id;
    const d = e.submissions[id] || e.drafts[id] || e;
    loadingEditor = true;
    try {
      h.setValue(d.html);
      s.setValue(
        d.css ||
          sessionStorage.getItem("cssBuffer:" + c.id + ":" + e.id + ":" + id) ||
          "",
      );
      $("cssFilename").value = d.cssFilename || e.cssFilename || "";
      legacyPreviewCSS = !d.cssMode && d !== e && !!d.css;
      $("externalCSS").checked =
        e.cssPolicy === "external" ||
        ((!e.cssPolicy || e.cssPolicy === "choice") &&
          (d.cssMode === "external" || (!d.cssMode && d !== e && !!d.css)));
    } finally {
      loadingEditor = false;
    }
    dirty = false;
    // A genuine new exercise starts a fresh local document: no stale save
    // target, no stale CSS, and a clean baseline for the dirty decision.
    localDocument.load({ ...localSnapshot(), path: "" });
    syncLocalDirty();
    applyCSSLayout();
    preview();
    $("exerciseTitle").textContent = e.title;
  }
  if (!teacher) {
    applyCSSLayout();
    // After class ends the editor keeps the question and buffer usable
    // (ordinary local editing); an immutable submission stays read-only.
    const submission = e?.submissions?.[id];
    const locked = window.LocalDocument.editorLocked({
      hasExercise: Boolean(e),
      submitted: Boolean(submission),
      submissionAutomatic: submission?.automatic === true,
      exerciseClosed: Boolean(e?.closed),
    });
    h.setOption("readOnly", locked);
    s.setOption("readOnly", locked);
    const canNetwork = window.LocalDocument.networkActionsEnabled({
      classroomEnded: Boolean(c?.ended),
      hasExercise: Boolean(e),
      exerciseClosed: Boolean(e?.closed),
      identity: id,
      submitted: Boolean(e?.submissions?.[id]),
    });
    for (const actionId of ["draftAction", "submitAction"]) {
      const action = document.getElementById(actionId);
      if (action) action.disabled = !canNetwork;
    }
    if (e?.closed && classEndPromptedFor !== e.id) {
      classEndPromptedFor = e.id;
      $("error").textContent =
        "课堂已结束。可继续编辑并保存本地文件，但不能提交；已提交内容保持不变。";
      showClassEndPrompt();
    }
    if (!e?.closed) {
      const bar = document.getElementById("classEndSave");
      if (bar) bar.remove();
      classEndPromptedFor = "";
    }
    if (e?.closed && dirty && id) {
      const key = "pending:" + e.id + ":" + id,
        value = JSON.stringify({
          title: e.title,
          html: h.getValue(),
          css: s.getValue(),
          cssMode: $("externalCSS").checked ? "external" : "internal",
          cssFilename: $("cssFilename").value.trim(),
        });
      if (sessionStorage.getItem(key) !== value)
        sessionStorage.setItem(key, value);
      $("error").textContent =
        "练习已收卷，未保存改动未计入提交；当前窗口暂存了这些改动。";
    }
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
  if (teacher && e) {
    const galleryKey = JSON.stringify([
      e,
      c.roster,
      c.students,
      c.unmatched,
      c.thumbnailRevision || 0,
    ]);
    if ($("gallery").dataset.key !== galleryKey) {
      $("gallery").dataset.key = galleryKey;
      gallery();
    }
  }
}
function studentKeys(classroom) {
  return [
    ...new Set([
      ...classroom.roster,
      ...Object.keys(classroom.unmatched || {}),
      ...Object.keys(classroom.identityArchive || {}),
      ...classroom.exercises.flatMap((e) => [
        ...Object.keys(e.drafts),
        ...Object.keys(e.submissions),
      ]),
      ...classroom.attendance.flatMap((a) => Object.keys(a.confirmations)),
    ]),
  ];
}
function studentLabel(classroom, key, historical = false) {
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
  const record = historical
    ? classroom.identityArchive?.[key] || classroom.students?.[key]
    : classroom.students?.[key] || classroom.identityArchive?.[key];
  const studentId = record ? record.studentId : /^\d+$/.test(key) ? key : null;
  return (
    (studentId ? "学号 " + studentId : "学号未知") +
    " · " +
    (record?.name || "姓名未知")
  );
}
function applySubmissionSnapshot(d, policy) {
  h.setValue(d.html);
  s.setValue(d.css || "");
  $("cssFilename").value = d.cssFilename || "";
  legacyPreviewCSS = !d.cssMode && !!d.css;
  $("cssPolicy").value = policy || "choice";
  $("externalCSS").checked =
    d.cssMode === "external" || (!d.cssMode && !!d.css);
  $("internalCSS").checked = !$("externalCSS").checked;
  $("initialContent").value = "custom";
  applyCSSLayout();
  // Render again with the final mode/filename: CodeMirror change events fired
  // above rendered with the previous selection.
  preview();
}
function showReviewSurface() {
  if (!previewExpanded) {
    previewExpanded = true;
    togglePreview.checked = true;
    document.body.classList.remove("preview-collapsed");
    replacePreviewFrame();
  }
  preview(true);
  h.refresh();
  s.refresh();
  requestAnimationFrame(() => $("answer").scrollIntoView({ block: "start" }));
}
function reviewSubmission(classroom, exercise, sid, d, title) {
  correctionSource = undefined;
  reviewRef = { classroom: classroom.id, exercise: exercise.id, student: sid };
  applySubmissionSnapshot(d, exercise.cssPolicy || "choice");
  $("exerciseTitle").textContent =
    title || "批阅 " + studentLabel(classroom, sid);
  $("error").textContent = "已载入该提交的源码与网页预览，可直接核对或修改。";
  showReviewSurface();
  refreshReviewDiagnostics();
}
function copySubmission(classroom, exercise, sid, d) {
  reviewRef = { classroom: classroom.id, exercise: exercise.id, student: sid };
  applySubmissionSnapshot(
    d,
    d.cssMode === "external"
      ? "external"
      : d.cssMode === "internal"
        ? "internal"
        : exercise.cssPolicy || "choice",
  );
  correctionSource = {
    classroom: classroom.id,
    exercise: exercise.id,
    student: sid,
  };
  $("title").value = "纠错练习";
  $("error").textContent =
    "已创建独立代码副本。请修改要求，在当前练习结束后发布。";
  showReviewSurface();
  refreshReviewDiagnostics();
}
let galleryObserver = null;
function gallery() {
  const g = $("gallery");
  if (galleryObserver) galleryObserver.disconnect();
  galleryObserver = null;
  g.replaceChildren();
  const observer =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries)
              if (entry.isIntersecting) {
                entry.target.__loadThumbnail?.();
                observer.unobserve(entry.target);
              }
          },
          { root: null, rootMargin: "300px" },
        )
      : null;
  g.className = "gallery";
  for (const sid of studentKeys(c)) {
    const card = document.createElement("article"),
      d = e.submissions[sid];
    card.textContent =
      studentLabel(c, sid, true) +
      " · " +
      (d ? "已提交" : e.drafts[sid] ? "草稿" : "缺失 / 无可用内容");
    if (d) {
      const f = document.createElement("img");
      f.alt = "作品网页缩略图";
      f.style.width = "100%";
      f.loading = "lazy";
      f.decoding = "async";
      const rendering = document.createElement("p");
      rendering.textContent = "缩略图等待生成";
      card.append(rendering, f);
      card.__loadThumbnail = () => {
        if (card.dataset.thumbnailRequested === "1") return;
        card.dataset.thumbnailRequested = "1";
        classroom
        .thumbnail({ classroom: c.id, exercise: e.id, student: sid })
        .then((result) => {
          f.src = result.image;
          card.dataset.thumbnailSource = result.status || "rendered";
          card.dataset.thumbnailWidth = String(result.width || f.naturalWidth || "");
          card.dataset.thumbnailHeight = String(result.height || f.naturalHeight || "");
          rendering.textContent = result.status === "uploaded" ? "学生端缩略图已接收" : "网页缩略图已渲染";
        })
        .catch(() => {
          rendering.textContent = "缩略图生成失败；仍可查看源码与网页";
        });
      };
      if (observer) observer.observe(card);
      else card.__loadThumbnail();

      button(card, "查看源码与网页", () => {
        reviewSubmission(c, e, sid, d);
      });
      button(card, "复制为纠错练习", () => {
        copySubmission(c, e, sid, d);
      });
    }
    g.append(card);
  }
  galleryObserver = observer;
}
setInterval(async () => {
  if (!teacher && dirty && e && !e.closed && !e.submissions[id])
    await save("draft");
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
      clearReview();
      correctionSource = d.source ? structuredClone(d.source) : undefined;
      $("title").value = d.title;
      $("minutes").value = d.minutes;
      h.setValue(d.html);
      s.setValue(d.css);
      $("initialContent").value = d.startMode || "custom";
      $("cssFilename").value = d.cssFilename || "";
      legacyPreviewCSS = !d.cssMode && !!d.css;
      $("cssPolicy").value = d.cssPolicy || "choice";
      $("externalCSS").checked = !!d.css;
      applyCSSLayout();
    }
  });
  button(tools, "删除选中练习", () =>
    act("deleteDefinition", { definition: library.value }),
  );
  button(tools, "导出课堂加入信息", async () => {
    try {
      const result = await classroom.exportJoin();
      $("error").textContent = result.saved
        ? "已保存课堂加入信息：" + result.path
        : "";
    } catch (error) {
      $("error").textContent =
        Object.entries(errorMessages).find(([key]) =>
          error.message.includes(key),
        )?.[1] || "导出课堂加入信息失败：" + error.message;
    }
  });
  button(tools, "复制课堂加入文本", async () => {
    try {
      const result = await classroom.copyJoinText();
      $("error").textContent = result?.ok
        ? "已复制课堂加入文本，可直接粘贴到班级群。请只发给本班学生，勿公开发布；课堂结束后邀请即失效。"
        : "复制课堂加入文本失败。";
    } catch (error) {
      $("error").textContent =
        Object.entries(errorMessages).find(([key]) =>
          error.message.includes(key),
        )?.[1] || "复制课堂加入文本失败：" + error.message;
    }
  });
  button(tools, "结束签到", () => {
    const a = c?.attendance.at(-1);
    if (a) act("closeAttendance", { check: a.id });
  });
  const records = document.createElement("section");
  records.id = "records";
  ctl.append(records);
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
  button(tools, "查看学生名单与状态", () => showTeachingPanel("members"));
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
        for (const [sid, d] of Object.entries(exercise.submissions)) {
          button(card, "批阅 " + studentLabel(historic, sid, true), () => {
            reviewSubmission(
              historic,
              exercise,
              sid,
              d,
              historic.title + " / " + exercise.title + " / " + sid,
            );
          });
          button(card, "复制为纠错练习", () => {
            copySubmission(historic, exercise, sid, d);
          });
        }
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
  importDialog.append(roster);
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
    "创建课堂后导入。仅支持 .xlsx：第一行直接填写，不要表头；A 列为学号，B 列为姓名。长学号和带前导零的学号请按文本保存。缺失学号或姓名会明确标记为未知。每次最多导入 120 条记录。";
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
      result.textContent = $("error").textContent;
    }
  };
  section.append(heading, note, importButton, file, result);
  importDialog.append(section);
}

function groupTeacherControls() {
  const definitions = [
    ["classroom", "课堂与名单", "名称、时长、名单、创建与打开学生端"],
    ["exercise", "练习与模板", "题库、起始代码、CSS 要求、发布与结束"],
    ["attendance", "签到、抽查与图片", "签到、课堂抽查、图片和成员状态"],
    ["other", "课堂历史与其他", "课堂历史、加入信息与结束课堂"],
  ];
  const groups = {};
  for (const [key, label, hint] of definitions) {
    const details = document.createElement("details");
    details.className = "control-group";
    details.dataset.group = key;
    details.open = true;
    const summary = document.createElement("summary");
    const strong = document.createElement("strong");
    strong.textContent = label;
    const note = document.createElement("span");
    note.className = "group-hint";
    note.textContent = hint;
    summary.append(strong, note);
    details.append(summary);
    groups[key] = details;
    $("controls").append(details);
  }
  const groupFor = (node) => {
    if (node.dataset?.group) return node.dataset.group;
    const id = node.id || "";
    if (["title", "minutes", "roster", "file", "first", "last"].includes(id)) return "classroom";
    const text = (node.textContent || "").trim();
    if (/练习时长|起始学号|结束学号/.test(text)) return "classroom";
    if (/题库练习|学生起始代码|CSS 写法要求/.test(text)) return "exercise";
    return CONTROL_GROUPS.get(text) || "other";
  };
  const move = (node) => groups[groupFor(node)].append(node);
  for (const child of [...$("controls").children]) {
    if (child.classList.contains("control-group")) continue;
    if (child.id === "records") { groups.other.append(child); continue; }
    if (child.tagName === "SECTION" && !child.id) {
      for (const grandchild of [...child.children]) move(grandchild);
      child.remove();
    } else move(child);
  }
}

function rememberResume(result) {
  if (result.resumeCredential && result.identity) {
    const record = {
      classroom: result.identity.classroom,
      identity: result.identity.id,
      label: result.identity.label,
      credential: result.resumeCredential,
    };
    localStorage.setItem("lastResume", JSON.stringify(record));
  }
}
if (teacher) {
  const warning = document.createElement("p");
  warning.id = "recoveryWarning";
  warning.setAttribute("role", "alert");
  ctl.before(warning);
  const notices = document.createElement("p");
  notices.id = "participantNotices";
  notices.setAttribute("role", "status");
  ctl.before(notices);
} else {
  for (const editor of [h, s])
    editor.on("change", () => {
      if (!loadingEditor && id && loaded && e && !e.closed)
        classroom
          .act("activity", { id, token, pendingSave: true })
          .catch(() => {});
    });
}
if (teacher) groupTeacherControls();
