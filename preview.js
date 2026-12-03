// Shared preview construction and strict authored-document validation.
// Authored source is never rewritten in storage. The validator is intentionally
// stricter than browser recovery: teaching content must show explicit document
// structure rather than silently repairing a fragment.
const BUILTIN_HTML = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>练习</title>
  </head>

  <body>

  </body>
</html>`;

function validationResult(code, message) {
  return { ok: false, code, message };
}

function validateHtmlDocument(html) {
  if (typeof html !== "string") return validationResult("not-text", "HTML 内容必须是文本。");
  const source = html;
  const tags = [];
  const at = offset => { const lines=source.slice(0,offset).split("\n"); return `第 ${lines.length} 行，第 ${lines.at(-1).length+1} 列`; };
  // A small source tokenizer is enough for the required document skeleton. It
  // deliberately does not use the repaired DOM: only original tags/comments/
  // raw-text boundaries are examined, and attributes are never interpreted.
  let i = 0;
  let firstDoctypeAt = -1;
  let doctypeCount = 0;
  while (i < source.length) {
    const lt = source.indexOf("<", i);
    if (lt < 0) break;
    if (source.startsWith("<!--", lt)) {
      const end = source.indexOf("-->", lt + 4);
      if (end < 0) return validationResult("comment", "HTML 注释未闭合。");
      i = end + 3;
      continue;
    }
    if (/^<!doctype\b/i.test(source.slice(lt))) {
      const end = source.indexOf(">", lt);
      if (end < 0) return validationResult("doctype", "DOCTYPE 未闭合。");
      if (!/^<!doctype\s+html\s*>$/i.test(source.slice(lt, end + 1).trim()))
        return validationResult("doctype", "DOCTYPE 必须是 HTML5：<!DOCTYPE html>。");
      doctypeCount += 1;
      if (firstDoctypeAt < 0) firstDoctypeAt = lt;
      tags.push({ kind: "doctype", at: lt });
      i = end + 1;
      continue;
    }
    if (source.startsWith("<!", lt) || source.startsWith("<?", lt)) {
      const end = source.indexOf(">", lt);
      if (end < 0) return validationResult("declaration", "HTML 声明未闭合。");
      i = end + 1;
      continue;
    }
    const close = /^<\s*\/\s*([a-zA-Z][a-zA-Z0-9:-]*)/.exec(source.slice(lt));
    const open = /^<\s*([a-zA-Z][a-zA-Z0-9:-]*)/.exec(source.slice(lt));
    const match = close || open;
    if (!match) { i = lt + 1; continue; }
    const name = match[1].toLowerCase();
    // Find the real end of this tag while respecting quoted attribute values.
    let j = lt + match[0].length, quote = "";
    while (j < source.length) {
      const ch = source[j];
      if (quote) { if (ch === quote) quote = ""; j++; continue; }
      if (ch === '"' || ch === "'") { quote = ch; j++; continue; }
      if (ch === "<") return validationResult("tag", `${at(lt)}：标签 <${close ? "/" : ""}${name}> 缺少 >。`);
      if (ch === ">") break;
      j++;
    }
    if (j >= source.length) return validationResult("tag", `${at(lt)}：标签 <${name}> 未闭合。`);
    const selfClosing = /\/\s*>$/.test(source.slice(lt, j + 1));
    if (close) tags.push({ kind: "close", name, at: lt });
    else {
      tags.push({ kind: "open", name, at: lt });
      if (!selfClosing && ["script", "style", "title", "textarea"].includes(name)) {
        const endRe = new RegExp(`</\\s*${name}\\s*>`, "ig");
        endRe.lastIndex = j + 1;
        const end = endRe.exec(source);
        if (!end) return validationResult("raw", `原始文本元素 <${name}> 未闭合。`);
        tags.push({ kind: "close", name, at: end.index });
        i = end.index + end[0].length;
        continue;
      }
    }
    i = j + 1;
  }
  // Limited source structure checks; optional HTML end tags remain legal.
  const voids=new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
  const optional=new Set("li dt dd p rt rp optgroup option colgroup thead tbody tfoot tr td th".split(" "));
  const ordinary=[];
  const fail=(t,message)=>validationResult("misnested",`${at(t.at)}：${message}`);
  for(const t of tags){
    if(t.kind==="doctype"||voids.has(t.name))continue;
    if(t.kind==="open"){
      const implied={li:["p","li"],dt:["p","dt","dd"],dd:["p","dt","dd"],option:["option"],optgroup:["option","optgroup"],tr:["td","th","tr"],td:["td","th"],th:["td","th"],tbody:["td","th","tr","thead","tbody","tfoot"],thead:["td","th","tr","tbody","tfoot"],tfoot:["td","th","tr","tbody","thead"]};
      while(implied[t.name]?.includes(ordinary.at(-1)?.name))ordinary.pop();
      if(ordinary.at(-1)?.name==="p" && /^(address|article|aside|blockquote|div|dl|fieldset|footer|form|h[1-6]|header|hr|main|nav|ol|p|pre|section|table|ul)$/.test(t.name))ordinary.pop();
      if(["a","button"].includes(t.name)&&ordinary.some(x=>x.name===t.name))return fail(t,`<${t.name}> 不能嵌套同类元素。`);
      ordinary.push(t);
    }else{
      while(ordinary.length && ordinary.at(-1).name!==t.name && optional.has(ordinary.at(-1).name))ordinary.pop();
      if(ordinary.at(-1)?.name!==t.name)return fail(t,`</${t.name}> 与打开的 <${ordinary.at(-1)?.name||"无"}> 不匹配。`);
      ordinary.pop();
    }
  }
  while(optional.has(ordinary.at(-1)?.name))ordinary.pop();
  if(ordinary.length){const t=ordinary.at(-1);return fail(t,`<${t.name}> 缺少结束标签。`);}
  if (doctypeCount === 0) return validationResult("doctype", "缺少显式的 <!DOCTYPE html>：请在文档最前面写 HTML5 文档类型。");
  if (doctypeCount > 1) return validationResult("doctype", "DOCTYPE 只能出现一次。");
  const beforeDoctype = source.slice(0, firstDoctypeAt)
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
  if (beforeDoctype) return validationResult("doctype", "DOCTYPE 必须是文档的第一个内容（注释和空行除外）。");

  const required = new Set(["html", "head", "body"]);
  const order = ["html", "head", "body"];
  const stack = [];
  const seen = new Set();
  const closed = new Set();
  for (const token of tags) {
    if (token.kind === "doctype") continue;
    if (!required.has(token.name)) continue;
    if (token.kind === "open") {
      if (seen.has(token.name)) return validationResult("duplicate", `<${token.name}> 不能重复。`);
      if (token.name === "html") {
        if (stack.length) return validationResult("order", "<html> 必须是根元素。");
      } else if (token.name === "head") {
        if (stack.length !== 1 || stack[0] !== "html" || closed.has("head"))
          return validationResult("order", "<head> 必须在 <html> 内、<body> 之前且只出现一次。");
        if (closed.has("body")) return validationResult("order", "<head> 不能出现在 <body> 之后。");
      } else if (token.name === "body") {
        if (stack.length !== 1 || stack[0] !== "html" || !closed.has("head") || closed.has("body"))
          return validationResult("order", "<body> 必须在 <html> 内、完整的 <head> 之后且只出现一次。");
      }
      seen.add(token.name); stack.push(token.name);
    } else {
      if (stack.at(-1) !== token.name)
        return validationResult("misnested", `</${token.name}> 与当前打开的元素不匹配。`);
      stack.pop(); closed.add(token.name);
    }
  }
  for (const name of order) {
    if (!seen.has(name)) return validationResult("missing-" + name, `缺少完整的 <${name}>...</${name}> 结构。`);
    if (!closed.has(name)) return validationResult("unclosed-" + name, `缺少 </${name}> 结束标签。`);
  }
  if (stack.length) return validationResult("unclosed", "仍有未闭合的文档结构元素。");
  return { ok: true, code: "ok", message: "" };
}

function previewErrorDocument(message) {
  const safe = String(message || "HTML 文档结构不完整。")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; form-action 'none'; base-uri 'none'"><title>预览不可用</title><style>body{margin:0;padding:28px;font:16px/1.7 system-ui,"Microsoft YaHei UI",sans-serif;color:#7a2e1e;background:#fff8f4}strong{display:block;margin-bottom:8px;font-size:18px}</style></head><body><strong>预览不可用：HTML 文档结构不完整</strong><p>${safe}</p><p>请补全显式的 &lt;!DOCTYPE html&gt;、&lt;html&gt;、&lt;head&gt; 和 &lt;body&gt; 结构后刷新预览。当前源代码不会被自动改写。</p></body></html>`;
}

function buildPreviewDocument(html, css, cssMode = "legacy", cssFilename = "") {
  const validation = validateHtmlDocument(html);
  if (!validation.ok) return previewErrorDocument(validation.message);
  const document = new DOMParser().parseFromString(html, "text/html");
  const policy = document.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content =
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; form-action 'none'; base-uri 'none'";
  document.head.prepend(policy);
  const stylesheets = [
    ...document.querySelectorAll('link[rel~="stylesheet"]'),
  ].filter((link) => {
    let href = link.getAttribute("href")?.trim() || "";
    try {
      href = decodeURIComponent(href);
    } catch {
      return false;
    }
    return !!cssFilename && href.replace(/^\.\//, "") === cssFilename;
  });
  for (const link of stylesheets) {
    const style = document.createElement("style");
    style.textContent = css;
    link.replaceWith(style);
  }
  if (cssMode === "legacy" && !stylesheets.length) {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
  }
  const doctype = document.doctype
    ? new XMLSerializer().serializeToString(document.doctype) + "\n"
    : "<!doctype html>\n";
  return doctype + document.documentElement.outerHTML;
}

const PREVIEW_RUNTIME =
  `${validationResult.toString()}\n${validateHtmlDocument.toString()}\n` +
  `${previewErrorDocument.toString()}\n${buildPreviewDocument.toString()}`;

if (typeof module !== "undefined")
  module.exports = { BUILTIN_HTML, validateHtmlDocument, buildPreviewDocument, PREVIEW_RUNTIME };
