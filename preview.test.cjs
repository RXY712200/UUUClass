const test = require("node:test");
const assert = require("node:assert/strict");
const { validateHtmlDocument, PREVIEW_RUNTIME, BUILTIN_HTML } = require("./preview.js");

const removeLast = (text, value) => text.slice(0, text.lastIndexOf(value)) + text.slice(text.lastIndexOf(value) + value.length);

const valid = `<!DOCTYPE html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <title>课程</title>
    <style>h1 { color: #234; }</style>
  </head>
  <body>
    <h1 data-x="<body>">正文</h1>
    <!-- <body> fake </body> -->
    <script>const s = "<head>";</script>
  </body>
</html>`;

test("strict authored HTML structure accepts a complete document", () => {
  assert.equal(validateHtmlDocument(valid).ok, true);
  assert.equal(validateHtmlDocument(BUILTIN_HTML).ok, true);
  assert.equal(validateHtmlDocument(valid.replace("<!DOCTYPE html>", "<!DoCtYpE   html>")).ok, true);
});

test("plain text, fragments and incomplete documents are rejected with actionable codes", () => {
  assert.equal(validateHtmlDocument("plain text only").ok, false);
  assert.equal(validateHtmlDocument("<h1>fragment</h1>").ok, false);
  assert.equal(validateHtmlDocument(removeLast(valid, "</body>")).ok, false);
  assert.equal(validateHtmlDocument(removeLast(valid, "</head>")).ok, false);
  assert.equal(validateHtmlDocument(removeLast(valid, "</html>")).ok, false);
  assert.equal(validateHtmlDocument(valid.replace("<body>", "<body><body>")).ok, false);
  assert.equal(validateHtmlDocument(valid.replace("<head>", "<body><head>").replace("</head>", "</head></body>")).ok, false);
  assert.equal(validateHtmlDocument("text before" + valid).code, "doctype");
});

test("comment, attribute, script and title text cannot fake required tags", () => {
  const fakeOnly = `<!doctype html>
<html><head><title><body></body></title><script>const t="<body></body>";</script></head>
<body><!-- </html> --><p title="</body>">x</p></body></html>`;
  assert.equal(validateHtmlDocument(fakeOnly).ok, true);
});

test("the browser preview runtime contains its validator dependencies", () => {
  assert.match(PREVIEW_RUNTIME, /function validateHtmlDocument/);
  assert.match(PREVIEW_RUNTIME, /function previewErrorDocument/);
  assert.match(PREVIEW_RUNTIME, /function buildPreviewDocument/);
});
