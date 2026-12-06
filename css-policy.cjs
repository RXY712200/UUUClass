const { parse } = require("parse5");
function validateCSSPolicy(policy, html, css, mode) {
  policy ||= "choice";
  if (!["choice", "internal", "external"].includes(policy))
    throw Error("Invalid CSS policy");
  mode ||= policy === "external" || css ? "external" : "internal";
  if (!["internal", "external"].includes(mode)) throw Error("Invalid CSS mode");
  if (policy !== "choice" && mode !== policy)
    throw Error("CSS mode required by teacher");
  if (mode === "internal" && css) throw Error("CSS mode required by teacher");
  if (policy !== "choice") {
    const visit = (node) => {
      const attrs = Object.fromEntries(
        (node.attrs || []).map((a) => [a.name, a.value]),
      );
      if (Object.hasOwn(attrs, "style"))
        throw Error("CSS mode required by teacher");
      if (
        policy === "external" &&
        (node.tagName === "style" || Object.hasOwn(attrs, "style"))
      )
        throw Error("CSS mode required by teacher");
      if (
        policy === "internal" &&
        node.tagName === "link" &&
        (attrs.rel || "").toLowerCase().split(/\s+/).includes("stylesheet")
      )
        throw Error("CSS mode required by teacher");
      for (const child of node.childNodes || []) visit(child);
      if (node.content) visit(node.content);
    };
    visit(parse(html));
  }
  return mode;
}
function validateCSSFilename(filename) {
  if (typeof filename !== "string" || !filename)
    throw Error("CSS filename required");
  if (!/^[\p{L}\p{N}_-][\p{L}\p{N}_. -]{0,195}\.css$/iu.test(filename))
    throw Error("Invalid CSS filename");
  return filename;
}
module.exports = { validateCSSPolicy, validateCSSFilename };
