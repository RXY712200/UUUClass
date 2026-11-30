"use strict";
// Preview and authored-document operations shared by both roles.
//
// The browser used to build the preview document with `DOMParser` and
// `XMLSerializer`. Those APIs do not exist in Node, so `buildPreviewDocument`
// threw inside the headless core and the native preview stayed blank. The same
// document is therefore built here on the parse5 tree (which is the parser the
// original preview already validated with) and serialized back to HTML.
const parse5 = require("parse5");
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

/**
 * Builds exactly the document the original preview produced: strict structure
 * validation first, a restrictive CSP meta as the first head child, the named
 * external stylesheet inlined (the renderer cannot load external styles), and a
 * legacy stylesheet appended for pre-mode answers.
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
  head.childNodes.unshift(element("meta", [
    { name: "http-equiv", value: "Content-Security-Policy" },
    { name: "content", value: CSP },
  ]));

  if (cssMode === "external") {
    const links = find(
      document,
      (node) => node.tagName === "link" && /\bstylesheet\b/.test(attr(node, "rel")),
    );
    const href = String(cssFilename || "").trim();
    let inlined = false;
    if (href) {
      for (const link of links) {
        if (attr(link, "href") !== href) continue;
        link.tagName = "style";
        link.nodeName = "style";
        link.attrs = [];
        link.childNodes = [text(css || "")];
        inlined = true;
      }
    }
    if (!inlined && (css || "").trim()) {
      head.childNodes.push(element("style", [], [text(css)]));
    }
  } else if (cssMode === "legacy" && (css || "").trim()) {
    head.childNodes.push(element("style", [], [text(css)]));
  }

  return ensureDoctype(parse5.serialize(document));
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

function previewOps() {
  return {
    "validate-html": ({ html }) => {
      if (typeof html !== "string" || html.length > 200000)
        return { ok: false, code: "TOO_LARGE", message: "HTML 内容为空或超过大小限制" };
      return validateHtmlDocument(html);
    },
    "preview-build": ({ html, css, cssMode, cssFilename }) => {
      const safeHtml = typeof html === "string" ? html : "";
      const safeCss = typeof css === "string" ? css : "";
      if (safeHtml.length + safeCss.length > 200000)
        return { ok: false, message: "内容超过大小限制" };
      const mode = cssMode === "external" || cssMode === "internal" ? cssMode : "legacy";
      return {
        ok: true,
        document: buildPreviewDocument(safeHtml, safeCss, mode, typeof cssFilename === "string" ? cssFilename : ""),
      };
    },
    "builtin-html": () => ({ html: BUILTIN_HTML }),
  };
}

module.exports = { previewOps, buildPreviewDocument };
