// Preview document construction: Node compatibility and exact CSS-mode semantics.
import assert from "node:assert/strict";
import { buildPreviewDocument } from "../preview-ops.cjs";
import { BUILTIN_HTML } from "../app/preview.js";

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  assert.ok(ok, name + " " + detail);
}

const page = (head, body = "<p>正文</p>") =>
  `<!doctype html>\n<html>\n  <head>\n${head}\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>`;

// 1. The shipped built-in template keeps its literal line breaks and indentation.
check("builtin template is multiline", BUILTIN_HTML.split("\n").length === 11, String(BUILTIN_HTML.split("\n").length));
check("builtin template keeps two-space indentation", BUILTIN_HTML.includes("\n  <head>"));
check("builtin template keeps the blank body line", BUILTIN_HTML.includes("<body>\n\n  </body>"));

// 2. External CSS is inlined only when the author links the exercise CSS file.
const linked = page('    <meta charset="utf-8" />\n    <title>练习</title>\n    <link rel="stylesheet" href="./lesson.css" />');
const inlined = buildPreviewDocument(linked, "body{color:red}", "external", "lesson.css");
check("matching link becomes a style element", !/<link/i.test(inlined) && inlined.includes("body{color:red}"), inlined);
check("style sits in the head", /<head>\s*<meta http-equiv="Content-Security-Policy"[\s\S]*<style>body\{color:red\}<\/style>/.test(inlined));

const unlinked = page('    <meta charset="utf-8" />\n    <title>练习</title>');
const externalNoLink = buildPreviewDocument(unlinked, "body{color:red}", "external", "lesson.css");
check("external mode never invents a stylesheet", !externalNoLink.includes("body{color:red}"), externalNoLink);

const otherLink = page('    <link rel="stylesheet" href="other.css" />');
const externalOtherLink = buildPreviewDocument(otherLink, "body{color:red}", "external", "lesson.css");
check("a different stylesheet href is not treated as the exercise CSS", !externalOtherLink.includes("body{color:red}"), externalOtherLink);
check("the author's other stylesheet reference is preserved", externalOtherLink.includes('href="other.css"'));

// 3. Internal mode keeps the CSS inside the authored document only.
const internal = buildPreviewDocument(unlinked, "body{color:red}", "internal", "lesson.css");
check("internal mode does not append editor CSS", !internal.includes("body{color:red}"), internal);

// 4. Legacy records still receive their saved stylesheet.
const legacy = buildPreviewDocument(unlinked, "body{color:red}", "legacy", "");
check("legacy mode appends the saved stylesheet", legacy.includes("body{color:red}"), legacy);

// 5. Authored CSS cannot close the style element and inject markup.
const hostile = buildPreviewDocument(unlinked, "body{color:red}</style><script>alert(1)</script>", "legacy", "");
check("style end tag is escaped", !/<\/style>\s*<script/i.test(hostile), hostile);
check("injected markup stays inside the style text", hostile.includes("\\3c /style><script>"), hostile);

// 6. The CSP meta is the first head child and the doctype is explicit.
check("CSP is emitted", inlined.includes('http-equiv="Content-Security-Policy"'));
check("document keeps one doctype", (inlined.match(/<!doctype/gi) || []).length === 1, inlined.slice(0, 40));

// 7. Structure validation still fails loudly with a visible error document.
const broken = buildPreviewDocument("<p>缺少结构</p>", "", "internal", "");
check("invalid document yields a visible error page", broken.includes("预览不可用") && broken.includes("Content-Security-Policy"), broken.slice(0, 80));

const record = {
  at: new Date().toISOString(),
  core: "native/core/tests/preview-document.mjs",
  checks,
  passed: checks.every((item) => item.ok),
};
console.log(JSON.stringify(record, null, 2));
