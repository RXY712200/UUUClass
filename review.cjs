// Read-only review diagnostics for immutable submissions.
// Uses the existing parse5 dependency and the same named-stylesheet rules as
// preview.js. It never executes student code, never grades a page and never
// invents runtime errors: unsupported checks are stated as limitations.
const { parse } = require("parse5");
const MAX_PARSE_CODES = 3;
const REMOTE      = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

function walk(node, visit) {
  visit(node);
  for (const child of node.childNodes || []) walk(child, visit);
  if (node.content) walk(node.content, visit);
}
function attr(node, name) {
  const found = (node.attrs || []).find((item) => item.name === name);
  return found ? found.value : "";
}
function isStylesheetLink(node) {
  if (node.tagName !== "link") return false;
  return attr(node, "rel")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .includes("stylesheet");
}
function normalizeReference(value) {
  let href = (value || "").trim();
  try {
    href = decodeURIComponent(href);
  } catch {
    return "";
  }
  return href.replace(/^\.\//, "");
}
function modeOf(answer) {
  if (answer.cssMode === "external" || answer.cssMode === "internal")
    return answer.cssMode;
  // Stored answers from before the named-file feature have no mode: their CSS
  // is appended to the preview document, which is the legacy rendering rule.
  return "legacy";
}
function inspectSubmission(answer) {
  if (
    !answer ||
    typeof answer.html !== "string" ||
    typeof answer.css !== "string"
  )
    return {
      ok: false,
      cssMode: "unknown",
      cssFilename: "",
      diagnostics: [
        {
          level: "error",
          code: "submission-unreadable",
          message: "提交快照缺少可读取的 HTML/CSS 内容，无法预览或诊断。",
        },
      ],
    };
  const diagnostics = [];
  const add = (level, code, message) => diagnostics.push({ level, code, message });
  const mode = modeOf(answer),
    filename = typeof answer.cssFilename === "string" ? answer.cssFilename : "",
    css = answer.css;
  const parseErrors = [];
  const document = parse(answer.html, {
    onParseError: (error) => parseErrors.push(error),
  });
  const links = [];
  walk(document, (node) => {
    if (isStylesheetLink(node)) links.push(attr(node, "href"));
  });
  const references = links.map(normalizeReference).filter(Boolean);
  const matching = filename ? references.filter((href) => href === filename) : [];
  const unmatched = filename
    ? references.filter((href) => href !== filename && !REMOTE.test(href))
    : references.filter((href) => !REMOTE.test(href));
  const remote = links.filter((href) => REMOTE.test((href || "").trim()));
  if (mode === "external") {
    if (css && !filename)
      add(
        "warning",
        "css-filename-missing",
        "独立 CSS 已有内容但没有文件名，引用无法匹配，样式不会生效。",
      );
    else if (css && !matching.length)
      add(
        "warning",
        "css-missing-reference",
        `HTML 中没有引用 ${filename}，独立 CSS 不会生效。`,
      );
    if (unmatched.length)
      add(
        "warning",
        "css-unmatched-reference",
        `HTML 引用了未提供的样式表：${unmatched.slice(0, 3).join("、")}。`,
      );
  } else if (mode === "legacy" && css)
    add(
      "info",
      "css-legacy-inlined",
      "旧格式作答：CSS 由预览直接注入，不需要 HTML 引用。",
    );
  else if (mode === "internal" && css)
    add(
      "warning",
      "css-unused-content",
      "内部 CSS 模式下仍保存了独立 CSS 内容，预览不会使用它。",
    );
  if (remote.length)
    add(
      "warning",
      "css-remote-blocked",
      `外部样式表不会加载（预览沙箱只允许内联样式）：${remote.slice(0, 3).join("、")}。`,
    );
  if (parseErrors.length)
    add(
      "warning",
      "html-parse",
      `HTML 解析提示 ${parseErrors.length} 处（${[
        ...new Set(parseErrors.map((error) => error.code)),
      ]
        .slice(0, MAX_PARSE_CODES)
        .join("、")}）；浏览器会自动纠正，通常仍可正常显示，不代表页面失败。`,
    );
  return {
    ok: !diagnostics.some((item) => item.level === "error"),
    cssMode: mode,
    cssFilename: filename,
    diagnostics,
  };
}
function diagnose(domain, classroomId, exerciseId, studentId) {
  const classroom = domain.s.classes.find((item) => item.id === classroomId),
    exercise = classroom?.exercises.find((item) => item.id === exerciseId),
    answer = exercise?.submissions[studentId];
  if (!answer) throw Error("Submission unavailable");
  const result = inspectSubmission(answer);
  return {
    classroom: classroom.id,
    exercise: exercise.id,
    student: typeof studentId === "string" ? studentId : null,
    ...result,
  };
}
module.exports = { inspectSubmission, diagnose };
