// Emits a WiX component group for an actual publish directory. Standard MSI
// components only: one file per component, no custom actions. Components refer
// to directory ids that this fragment also declares, so the installed layout
// matches the published multi-file layout exactly.
//
// Usage: node native/installer/harvest.mjs <publishDir> <outFile> <groupName>
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const [publishDir, outFile, groupName] = process.argv.slice(2);
if (!publishDir || !outFile || !groupName) {
  console.error("usage: harvest.mjs <publishDir> <outFile> <groupName>");
  process.exit(2);
}

const files = [];
function walk(directory, relative) {
  const entries = fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    const rel = relative ? `${relative}\\${entry.name}` : entry.name;
    if (entry.isDirectory()) walk(absolute, rel);
    else files.push({ rel, absolute });
  }
}
walk(publishDir, "");

function guid(seed) {
  const hex = crypto.createHash("sha256").update(seed).digest("hex").toUpperCase();
  return `{${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}}`;
}
const escapeXml = (value) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const sanitize = (value) => value.replace(/[^A-Za-z0-9_]/g, "_");
// Paths that differ only by separators/punctuation (e.g. `socket.io-client` and
// `socket_io_client`) must not collide, so every directory id carries a short
// hash of the real relative path.
const dirId = (relative) =>
  relative === ""
    ? "INSTALLFOLDER"
    : `dir_${sanitize(relative)}_${crypto.createHash("sha1").update(relative).digest("hex").slice(0, 8)}`;

const directories = new Set();
for (const file of files) {
  const parts = file.rel.split("\\");
  for (let index = 1; index < parts.length; index++) directories.add(parts.slice(0, index).join("\\"));
}

const lines = [];
lines.push('<?xml version="1.0" encoding="UTF-8"?>');
lines.push('<Wix xmlns="http://wixtoolset.org/schemas/v4/wxs">');

if (directories.size) {
  lines.push("  <Fragment>");
  lines.push('    <DirectoryRef Id="INSTALLFOLDER">');
  const emit = (relative, depth) => {
    const indent = "  ".repeat(depth);
    const children = [...directories]
      .filter((candidate) => {
        const parent = candidate.split("\\").slice(0, -1).join("\\");
        return parent === relative;
      })
      .sort();
    for (const child of children) {
      lines.push(`${indent}<Directory Id="${dirId(child)}" Name="${escapeXml(child.split("\\").at(-1))}">`);
      emit(child, depth + 1);
      lines.push(`${indent}</Directory>`);
    }
  };
  emit("", 3);
  lines.push("    </DirectoryRef>");
  lines.push("  </Fragment>");
}

lines.push("  <Fragment>");
lines.push(`    <ComponentGroup Id="${groupName}">`);
let index = 0;
for (const file of files) {
  const id = `cmp${String(index).padStart(4, "0")}`;
  const directory = file.rel.split("\\").slice(0, -1).join("\\");
  lines.push(`      <Component Id="${id}" Directory="${dirId(directory)}" Guid="${guid(file.rel)}">`);
  lines.push(`        <File Id="fil${String(index).padStart(4, "0")}" Source="${escapeXml(file.absolute)}" KeyPath="yes" />`);
  lines.push("      </Component>");
  index++;
}
lines.push("    </ComponentGroup>");
lines.push("  </Fragment>");
lines.push("</Wix>");
fs.writeFileSync(outFile, lines.join("\n") + "\n");
console.log(`harvested ${files.length} files, ${directories.size} directories -> ${outFile}`);

