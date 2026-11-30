"use strict";
// Minimal offline PE inspection for the Windows media payload.
// Reads the COFF machine type and the (normal + delay-load) import table names
// without loading or executing the binary. Used by the packaging preflight to
// prove architecture and that an SDK-linked helper can only resolve its vendor
// imports from the operator-provided SDK directory.
const fs = require("node:fs");

const MACHINES = {
  0x014c: "x86",
  0x8664: "x64",
  0x01c4: "arm",
  0xaa64: "arm64",
  0x0200: "ia64",
};

function readUInt32(buffer, offset) {
  return buffer.readUInt32LE(offset);
}

function readUInt16(buffer, offset) {
  return buffer.readUInt16LE(offset);
}

function inspectPe(file) {
  const buffer = fs.readFileSync(file);
  if (buffer.length < 0x40 || buffer.toString("ascii", 0, 2) !== "MZ")
    throw new Error("not a PE file: " + file);
  const peOffset = readUInt32(buffer, 0x3c);
  if (buffer.toString("ascii", peOffset, peOffset + 4) !== "PE\0\0")
    throw new Error("missing PE signature: " + file);
  const coff = peOffset + 4;
  const machineValue = readUInt16(buffer, coff);
  const sectionCount = readUInt16(buffer, coff + 2);
  const optionalSize = readUInt16(buffer, coff + 16);
  const optional = coff + 20;
  const magic = readUInt16(buffer, optional);
  const pe32Plus = magic === 0x20b;
  if (!pe32Plus && magic !== 0x10b) throw new Error("unknown optional header: " + file);
  const imageBase = pe32Plus
    ? Number(buffer.readBigUInt64LE(optional + 24))
    : readUInt32(buffer, optional + 28);
  const directoryOffset = optional + (pe32Plus ? 112 : 96);
  const dataDirectory = (index) => ({
    rva: readUInt32(buffer, directoryOffset + index * 8),
    size: readUInt32(buffer, directoryOffset + index * 8 + 4),
  });
  const sections = [];
  const sectionStart = optional + optionalSize;
  for (let index = 0; index < sectionCount; index += 1) {
    const base = sectionStart + index * 40;
    sections.push({
      virtualSize: readUInt32(buffer, base + 8),
      virtualAddress: readUInt32(buffer, base + 12),
      rawSize: readUInt32(buffer, base + 16),
      rawPointer: readUInt32(buffer, base + 20),
    });
  }
  const toOffset = (rva) => {
    for (const section of sections) {
      const size = Math.max(section.virtualSize, section.rawSize);
      if (rva >= section.virtualAddress && rva < section.virtualAddress + size) {
        const delta = rva - section.virtualAddress;
        if (delta >= section.rawSize) return -1;
        return section.rawPointer + delta;
      }
    }
    return -1;
  };
  const readName = (rva) => {
    const offset = toOffset(rva);
    if (offset < 0 || offset >= buffer.length) return "";
    let end = offset;
    while (end < buffer.length && buffer[end] !== 0) end += 1;
    return buffer.toString("ascii", offset, Math.min(end, offset + 260));
  };
  const imports = new Set();
  const importDirectory = dataDirectory(1);
  if (importDirectory.rva && importDirectory.size) {
    let offset = toOffset(importDirectory.rva);
    while (offset >= 0 && offset + 20 <= buffer.length) {
      const nameRva = readUInt32(buffer, offset + 12);
      const originalFirstThunk = readUInt32(buffer, offset);
      const firstThunk = readUInt32(buffer, offset + 16);
      if (!nameRva && !originalFirstThunk && !firstThunk) break;
      const name = readName(nameRva);
      if (name) imports.add(name.toLowerCase());
      offset += 20;
    }
  }
  const delayImports = new Set();
  const delayDirectory = dataDirectory(13);
  if (delayDirectory.rva && delayDirectory.size) {
    let offset = toOffset(delayDirectory.rva);
    while (offset >= 0 && offset + 32 <= buffer.length) {
      const attributes = readUInt32(buffer, offset);
      const nameField = readUInt32(buffer, offset + 4);
      if (!attributes && !nameField) break;
      const nameRva = attributes & 1 ? nameField : nameField - imageBase;
      const name = readName(nameRva);
      if (name) delayImports.add(name.toLowerCase());
      offset += 32;
    }
  }
  return {
    file,
    machine: MACHINES[machineValue] || "0x" + machineValue.toString(16),
    is64: machineValue === 0x8664 || machineValue === 0xaa64,
    bytes: buffer.length,
    imports: [...imports],
    delayImports: [...delayImports],
  };
}

// Windows system/OS DLLs that are expected on every supported machine.
const SYSTEM_DLLS = new Set(
  [
    "kernel32.dll",
    "user32.dll",
    "gdi32.dll",
    "advapi32.dll",
    "shell32.dll",
    "ole32.dll",
    "oleaut32.dll",
    "bcrypt.dll",
    "crypt32.dll",
    "ws2_32.dll",
    "winmm.dll",
    "dwmapi.dll",
    "d3d11.dll",
    "dxgi.dll",
    "psapi.dll",
    "version.dll",
    "iphlpapi.dll",
    "secur32.dll",
    "shlwapi.dll",
    "setupapi.dll",
    "userenv.dll",
    "ntdll.dll",
    "msvcrt.dll",
    "ucrtbase.dll",
    "vcruntime140.dll",
    "msvcp140.dll",
    "api-ms-win-crt-runtime-l1-1-0.dll",
    "dwrite.dll",
    "mfplat.dll",
    "mfuuid.dll",
    "mf.dll",
    "mfreadwrite.dll",
  ].map((name) => name.toLowerCase()),
);

function isSystemDll(name) {
  const lower = String(name || "").toLowerCase();
  return SYSTEM_DLLS.has(lower) || lower.startsWith("api-ms-win-") || lower.startsWith("ext-ms-");
}

module.exports = { inspectPe, isSystemDll, SYSTEM_DLLS, MACHINES };
