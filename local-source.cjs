// Ordinary local HTML/CSS source files for the student editor.
// Explicit user actions only: no autosave, no recovery archive.
const fs = require("node:fs");
const path = require("node:path");
const { parse } = require("parse5");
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

// Associate Save As with a sibling CSS file, preserving the student's markup.
function associateCssFile(filePath, value = {}) {
  if (value.cssMode !== "external") return value;
  const target = ensureHtmlPath(filePath);
  const cssFilename = validateCSSFilename(path.basename(target, path.extname(target)) + ".css");
  const oldName = value.cssFilename || "";
  let html = value.html || "";
  const document = parse(html, { sourceCodeLocationInfo: true }), edits = [];
  function visit(node) {
    if (node.tagName === "link") {
      const attrs = Object.fromEntries(node.attrs.map(a => [a.name, a.value]));
      if ((attrs.rel || "").toLowerCase().split(/\s+/).includes("stylesheet")) {
        const href = attrs.href || "";
        let decoded; try { decoded = decodeURIComponent(href.replace(/^\.\//, "").split(/[?#]/)[0]); } catch {}
        if (oldName && decoded === oldName) {
          const loc = node.sourceCodeLocation?.attrs?.href;
          if (loc) edits.push([loc.startOffset, loc.endOffset, 'href="' + encodeURI(cssFilename).replace(/"/g, "%22") + '"']);
        }
      }
    }
    for (const child of node.childNodes || []) visit(child);
    if (node.content) visit(node.content);
  }
  visit(document);
  for (const [start, end, replacement] of edits.sort((a,b) => b[0]-a[0])) html = html.slice(0,start)+replacement+html.slice(end);
  return { ...value, html, cssFilename };
}

const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
function checkSourceSize(file) {
  if (fs.statSync(file).size > MAX_SOURCE_BYTES) throw Error("Source file exceeds 2 MB");
}

function readSourceFile(filePath) {
  const target = path.resolve(filePath);
  checkSourceSize(target);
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
  // Resolve only named sibling stylesheets. Attribute order and the case of
  // the rel token do not affect the meaning of a stylesheet link.
  let css = "";
  let cssFilename = "";
  const nodes = [parse(content)];
  while (!cssFilename && nodes.length) {
    const node = nodes.pop();
    if (node.childNodes) nodes.push(...node.childNodes.slice().reverse());
    if (node.tagName !== "link") continue;
    const attrs = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
    if (!(attrs.rel || "").toLowerCase().split(/\s+/).includes("stylesheet")) continue;
    let href;
    try { href = decodeURIComponent((attrs.href || "").trim()).replace(/^\.\//, ""); }
    catch { continue; }
    if (!validCssFilename(href)) continue;
    const sibling = path.join(path.dirname(target), href);
    if (fs.existsSync(sibling) && fs.statSync(sibling).isFile()) {
      checkSourceSize(sibling);
      css = fs.readFileSync(sibling, "utf8");
      cssFilename = href;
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
function writeSourceFile(filePath, { html, css, cssMode, cssFilename, resources, resourceStore } = {}) {
  const target = ensureHtmlPath(filePath);
  const cssPath = cssMode === "external"
    ? path.join(path.dirname(target), validateCSSFilename(cssFilename))
    : "";
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const entries = [[target, typeof html === "string" ? html : ""]];
  if(resourceStore)for(const meta of require("./image-resources.cjs").checkMap(resources).entries){
    const image=resourceStore.get(meta);if(!image)throw Error("缺少图片："+meta.ref);
    const destination=path.join(path.dirname(target),meta.ref);
    fs.mkdirSync(path.dirname(destination),{recursive:true});
    const boundary=fs.realpathSync(path.dirname(target)),parent=fs.realpathSync(path.dirname(destination));
    if(path.relative(boundary,parent).startsWith(".."))throw Error("图片目录超出保存位置");
    if(fs.existsSync(destination)){
      if(fs.lstatSync(destination).isSymbolicLink()||require("./image-resources.cjs").hash(fs.readFileSync(destination))!==meta.sha256)throw Error("同名图片内容不同，请选择其他保存目录："+meta.ref);
    }else entries.push([destination,image]);
  }
  if (cssPath) entries.push([cssPath, typeof css === "string" ? css : ""]);
  const staged = [], replaced = [];
  const suffix = ".uuuclass-" + require("node:crypto").randomUUID();
  try {
    for (const [file, content] of entries) {
      if (fs.existsSync(file) && !fs.statSync(file).isFile()) throw Error("目标不是普通文件：" + file);
      const temp = file + suffix;
      fs.writeFileSync(temp, content, { encoding: "utf8", flag: "wx" });
      staged.push({ file, temp, backup: file + suffix + ".bak", existed: fs.existsSync(file) });
    }
    for (const entry of staged) {
      if (entry.existed) fs.renameSync(entry.file, entry.backup);
      replaced.push(entry);
      fs.renameSync(entry.temp, entry.file);
    }
  } catch (error) {
    for (const entry of replaced.reverse()) {
      try { if (fs.existsSync(entry.file)) fs.unlinkSync(entry.file); if (entry.existed) fs.renameSync(entry.backup, entry.file); }
      catch (rollback) { error.message += "；恢复文件失败，备份保留在 " + entry.backup + ": " + rollback.message; }
    }
    throw error;
  } finally {
    for (const entry of staged) { try { fs.rmSync(entry.temp, { force: true }); } catch {} }
  }
  for (const entry of staged) { try { fs.rmSync(entry.backup, { force: true }); } catch {} }
  return { path: target, cssPath, cssFilename: cssMode === "external" ? cssFilename : "", html: typeof html === "string" ? html : "" };
}

module.exports = {
  associateCssFile,
  ensureHtmlPath,
  readSourceFile,
  writeSourceFile,
  createLocalDocument,
  localSavePayload,
  editorLocked,
  networkActionsEnabled,
};
