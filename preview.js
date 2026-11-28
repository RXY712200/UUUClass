// Shared preview construction; authored source is never rewritten in storage.
const BUILTIN_HTML = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>练习</title>
  </head>

  <body>

  </body>
</html>`;
function buildPreviewDocument(html, css, cssMode = "legacy", cssFilename = "") {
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
    : "";
  return doctype + document.documentElement.outerHTML;
}
if (typeof module !== "undefined")
  module.exports = { BUILTIN_HTML, buildPreviewDocument };
