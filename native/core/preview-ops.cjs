"use strict";
// Preview and authored-document operations shared by both roles.
//
// The browser used to build the preview document with `DOMParser` and
// `XMLSerializer`. Those APIs do not exist in Node, so `buildPreviewDocument`
// threw inside the headless core and the native preview stayed blank. The same
// document is therefore built here on the parse5 tree (which is the parser the
// original preview already validated with) and serialized back to HTML.
// Resolve from the staged dependency tree: the installed product has no
// repository node_modules above the core directory.
const parse5 = require("./app/node_modules/parse5");
const { BUILTIN_HTML, validateHtmlDocument } = require("./app/preview.js");

const CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; form-action 'none'; base-uri 'none'";

function element(nodeName, attrs = [], childNodes = []) {
  return { nodeName, tagName: nodeName, attrs, childNodes, namespaceURI: "http://www.w3.org/1999/xhtml" };
}

function text(value) {
  return { nodeName: "#text", value, childNodes: [] };
}

function hasAttr(node, name) {
  return (node.attrs || []).some((attribute) => attribute.name === name);
}

function attr(node, name) {
  return (node.attrs || []).find((attribute) => attribute.name === name)?.value ?? "";
}

function find(node, predicate, found = []) {
  if (!node) return found;
  if (predicate(node)) found.push(node);
  for (const child of node.childNodes || []) find(child, predicate, found);
  return found;
}

function headOf(document) {
  return find(document, (node) => node.tagName === "head")[0] || null;
}

function serializeDoctype(document) {
  const doctype = (document.childNodes || []).find((node) => node.nodeName === "#documentType");
  if (!doctype) return "<!doctype html>\n";
  const name = doctype.name || "html";
  return `<!DOCTYPE ${name}>\n`;
}

// parse5 decides whether text inside <style> is raw by looking at the text
// node's parentNode, so synthesized nodes have to be linked to their parent.
function attach(parent, node) {
  node.parentNode = parent;
  for (const child of node.childNodes || []) child.parentNode = node;
  return node;
}

function styleElement(css, parent) {
  return attach(parent, element("style", [], [text(styleText(css))]));
}

/**
 * Builds exactly the document the original preview produced: strict structure
 * validation first, a restrictive CSP meta as the first head child, every
 * stylesheet link that names the exercise's CSS file inlined (the renderer cannot
 * load external files), and — only in legacy mode — a fallback stylesheet when the
 * author referenced nothing. External mode never invents a reference: teaching
 * content must link the CSS file explicitly, exactly as in preview.js.
 */
function buildPreviewDocument(html, css, cssMode, cssFilename) {
  const validation = validateHtmlDocument(html);
  if (!validation.ok) {
    const reason = validation.message || "HTML 文档结构不完整";
    return (
      "<!doctype html>\n<html><head><meta charset=\"utf-8\">" +
      `<meta http-equiv="Content-Security-Policy" content="${CSP}">` +
      `<title>预览不可用</title></head><body><h1>预览不可用：${escapeHtml(reason)}</h1>` +
      "<p>请补全显式的 &lt;!DOCTYPE html&gt;、&lt;html&gt;、&lt;head&gt; 和 &lt;body&gt; 结构后刷新预览。当前源代码不会被自动改写。</p>" +
      "</body></html>"
    );
  }
  const document = parse5.parse(html, { sourceCodeLocationInfo: false });
  const head = headOf(document);
  if (!head) return html;

  // CSP meta must be the first head child so it also governs later nodes.
  head.childNodes.unshift(
    attach(head, element("meta", [
      { name: "http-equiv", value: "Content-Security-Policy" },
      { name: "content", value: CSP },
    ])),
  );

  const target = String(cssFilename || "").trim().replace(/^\.\//, "");
  let inlined = false;
  if (target) {
    for (const link of find(document, (node) => node.tagName === "link")) {
      if (!attr(link, "rel").toLowerCase().split(/\s+/).includes("stylesheet")) continue;
      let href = attr(link, "href").trim();
      try {
        href = decodeURIComponent(href);
      } catch {
        continue;
      }
      if (href.replace(/^\.\//, "") !== target) continue;
      link.tagName = "style";
      link.nodeName = "style";
      link.attrs = [];
      link.childNodes = [attach(link, text(styleText(css || "")))];
      inlined = true;
    }
  }

  if (cssMode === "legacy" && !inlined && (css || "").trim()) {
    head.childNodes.push(styleElement(css, head));
  }

  return ensureDoctype(parse5.serialize(document));
}

// Authored CSS is HTML raw text once it is inside <style>. A literal `</style`
// would end the element and inject markup, so it is re-escaped with the CSS
// escape for `<`; the stylesheet means the same thing and the CSP is preserved.
function styleText(css) {
  return String(css).replace(/<\/(style)/gi, "\\3c /$1");
}

// parse5 keeps the source doctype when the author wrote one; otherwise the
// preview needs an explicit standards-mode doctype.
function ensureDoctype(serialized) {
  return /^\s*<!doctype/i.test(serialized) ? serialized : "<!doctype html>\n" + serialized;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function validateSource(html) {
  const validation=validateHtmlDocument(html);if(!validation.ok)return validation;
  let first;
  parse5.parse(html,{sourceCodeLocationInfo:true,onParseError:error=>{
    if(!first&&["eof-in-tag","end-tag-with-attributes","end-tag-with-trailing-solidus","unexpected-character-in-attribute-name","unexpected-character-in-unquoted-attribute-value","missing-attribute-value","duplicate-attribute"].includes(error.code))first=error;
  }});
  return first?{ok:false,code:first.code,message:`第 ${first.startLine} 行，第 ${first.startCol} 列：HTML 标签或属性不完整（${first.code}）`}:validation;
}
function previewOps() {
  return {
    "validate-html": ({ html }) => {
      if (typeof html !== "string" || html.length > 200000)
        return { ok: false, code: "TOO_LARGE", message: "HTML 内容为空或超过大小限制" };
      return validateSource(html);
    },
    "preview-build": ({ html, css, cssMode, cssFilename }) => {
      const safeHtml = typeof html === "string" ? html : "";
      const safeCss = typeof css === "string" ? css : "";
      if (safeHtml.length + safeCss.length > 200000)
        return { ok: false, code: "TOO_LARGE", message: "内容超过大小限制" };
      const validation = validateSource(safeHtml);
      if (!validation.ok)
        return {
          ok: false,
          code: validation.code || "invalid",
          message: validation.message || "HTML 文档结构不完整",
        };
      const mode = cssMode === "external" || cssMode === "internal" ? cssMode : "legacy";
      return {
        ok: true,
        mode,
        document: buildPreviewDocument(safeHtml, safeCss, mode, typeof cssFilename === "string" ? cssFilename : ""),
      };
    },
    "builtin-html": () => ({ html: BUILTIN_HTML }),
  };
}

module.exports = { previewOps, buildPreviewDocument };
