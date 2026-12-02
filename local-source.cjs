// Ordinary local HTML/CSS source files for the student editor.
// Explicit user actions only: no autosave, no recovery archive.
const fs = require("node:fs");
const path = require("node:path");
const {
  createLocalDocument,
  localSavePayload,
  editorLocked,
  networkActionsEnabled,
} = require("./local-document.cjs");

const HTML_EXTENSIONS = [".html", ".htm"];
const { validateCSSFilename } = require("./css-policy.cjs");

function validCssFilename(filename) {
  try { return !!validateCSSFilename(filename); }
  catch { return false; }
}

function ensureHtmlPath(filePath) {
  const target = path.resolve(filePath);
  return HTML_EXTENSIONS.includes(path.extname(target).toLowerCase())
    ? target
    : target + ".html";
}

function readSourceFile(filePath) {
  const target = path.resolve(filePath);
  const content = fs.readFileSync(target, "utf8");
  const extension = path.extname(target).toLowerCase();
  if (extension === ".css") {
    return {
      path: target,
      name: path.basename(target),
      kind: "css",
      content,
    };
  }
  // A saved HTML page may reference a sibling stylesheet by its relative name.
  const link = /<link\b[^>]*\brel\s*=\s*["']?stylesheet["']?[^>]*\bhref\s*=\s*["']([^"']+)["']/i.exec(
    content,
  );
  let css = "";
  let cssFilename = "";
  if (link) {
    const href = link[1].trim();
    if (validCssFilename(href)) {
      const sibling = path.join(path.dirname(target), href);
      if (fs.existsSync(sibling) && fs.statSync(sibling).isFile()) {
        css = fs.readFileSync(sibling, "utf8");
        cssFilename = href;
      }
    }
  }
  return {
    path: target,
    name: path.basename(target),
    kind: "html",
    content,
    css,
    cssFilename,
    cssMode: cssFilename ? "external" : "",
  };
}

// Ordinary source semantics: external CSS is a real sibling stylesheet, while
// internal CSS already lives inside the HTML (<style>), so no extra file is
// manufactured for internal mode. A standalone CSS file is written when the
// caller saves an external document.
function writeSourceFile(filePath, { html, css, cssMode, cssFilename } = {}) {
  const target = ensureHtmlPath(filePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, typeof html === "string" ? html : "", "utf8");
  let cssPath = "";
  if (cssMode === "external" && typeof css === "string" && css.length) {
    const base = path.basename(target, path.extname(target));
    const name = validCssFilename(cssFilename) ? cssFilename : base + ".css";
    cssPath = path.join(path.dirname(target), name);
    fs.writeFileSync(cssPath, css, "utf8");
  }
  return { path: target, cssPath };
}

module.exports = {
  ensureHtmlPath,
  readSourceFile,
  writeSourceFile,
  createLocalDocument,
  localSavePayload,
  editorLocked,
  networkActionsEnabled,
};
