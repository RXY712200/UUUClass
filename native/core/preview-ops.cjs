"use strict";
// Preview and authored-document operations shared by both roles. The strict
// structure validation, CSP preparation and CSS inlining stay in the original
// `preview.js`; the native window only renders the produced document.
const { BUILTIN_HTML, validateHtmlDocument, buildPreviewDocument } = require("./app/preview.js");

function previewOps() {
  return {
    "validate-html": ({ html }) => {
      if (typeof html !== "string" || html.length > 200000)
        return { ok: false, code: "TOO_LARGE", message: "HTML 内容为空或超过大小限制" };
      return validateHtmlDocument(html);
    },
    "preview-build": ({ html, css, cssMode, cssFilename, legacyPreviewCSS }) => {
      const safeHtml = typeof html === "string" ? html : "";
      const safeCss = typeof css === "string" ? css : "";
      if (safeHtml.length + safeCss.length > 200000)
        return { ok: false, message: "内容超过大小限制" };
      const mode = cssMode === "external" || cssMode === "internal" ? cssMode : legacyPreviewCSS ? "legacy" : "legacy";
      return {
        ok: true,
        document: buildPreviewDocument(safeHtml, safeCss, mode, typeof cssFilename === "string" ? cssFilename : ""),
      };
    },
    "builtin-html": () => ({ html: BUILTIN_HTML }),
  };
}

module.exports = { previewOps };
