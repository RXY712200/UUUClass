// Ordinary local HTML/CSS source files for the student editor.
// Explicit user actions only: no autosave, no recovery archive.
const fs = require("node:fs");
const path = require("node:path");

const HTML_EXTENSIONS = [".html", ".htm"];
const CSS_NAME = /^[A-Za-z0-9._-]{1,64}\.css$/;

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
    if (CSS_NAME.test(href)) {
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

function writeSourceFile(filePath, { html, css, cssMode, cssFilename } = {}) {
  const target = ensureHtmlPath(filePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, typeof html === "string" ? html : "", "utf8");
  let cssPath = "";
  if (typeof css === "string" && css.length) {
    const base = path.basename(target, path.extname(target));
    const name =
      cssMode === "external" && CSS_NAME.test(cssFilename || "")
        ? cssFilename
        : base + ".css";
    cssPath = path.join(path.dirname(target), name);
    fs.writeFileSync(cssPath, css, "utf8");
  }
  return { path: target, cssPath };
}

// Simple VS Code-style dirty state: the document is dirty when the current
// editor buffers differ from the last opened/saved local file.
function createLocalDocument() {
  let saved = null;
  let filePath = "";
  return {
    get path() {
      return filePath;
    },
    load({ html, css, path: loadedPath }) {
      saved = { html: String(html ?? ""), css: String(css ?? "") };
      filePath = loadedPath || "";
    },
    isDirty({ html, css }) {
      if (!saved) return false;
      return String(html ?? "") !== saved.html || String(css ?? "") !== saved.css;
    },
    markSaved({ html, css, path: savedPath }) {
      saved = { html: String(html ?? ""), css: String(css ?? "") };
      if (savedPath) filePath = savedPath;
    },
    reset() {
      saved = null;
      filePath = "";
    },
  };
}

module.exports = {
  ensureHtmlPath,
  readSourceFile,
  writeSourceFile,
  createLocalDocument,
};
