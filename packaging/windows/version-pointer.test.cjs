"use strict";
// QUIVELD plain-text pointer validation and resolver URL building.
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseVersionPointer,
  fetchVersionPointer,
  manifestUrlsFor,
} = require("./version-pointer.cjs");

function response(status, body, type = "text/plain; charset=utf-8") {
  return {
    status,
    type: status >= 300 && status < 400 ? "opaqueredirect" : "basic",
    headers: { get: (name) => (name === "content-type" ? type : null) },
    text: async () => body,
  };
}

test("the pointer grammar is exact and conservative", () => {
  assert.equal(parseVersionPointer("1.2.3"), "1.2.3");
  assert.equal(parseVersionPointer("0.0.0"), "0.0.0");
  assert.equal(parseVersionPointer("1.2.3\n"), "1.2.3");
  assert.equal(parseVersionPointer("1.2.3\r\n"), "1.2.3");
  for (const bad of [
    "1.2",
    "01.2.3",
    "1.2.3\n\n",
    "1.2.3 ",
    " v1.2.3",
    "\uFEFF1.2.3",
    "1.2.3-rc1",
    "2147483648.0.0",
    "1.2.3".padEnd(70, "0"),
  ])
    assert.equal(parseVersionPointer(bad), null, JSON.stringify(bad));
});

test("pointer fetch rejects redirects, wrong types, errors and oversize bodies", async () => {
  const base = {
    url: "http://127.0.0.1:1/version.txt",
    allowedHosts: ["127.0.0.1"],
    allowInsecureHttp: true,
  };
  assert.equal(
    await fetchVersionPointer({ ...base, fetchImpl: async () => response(200, "1.2.3\n") }),
    "1.2.3",
  );
  await assert.rejects(
    fetchVersionPointer({ ...base, fetchImpl: async () => response(302, "", "text/plain") }),
    /http 302|redirect/,
  );
  await assert.rejects(
    fetchVersionPointer({ ...base, fetchImpl: async () => response(500, "1.2.3") }),
    /http 500/,
  );
  await assert.rejects(
    fetchVersionPointer({ ...base, fetchImpl: async () => response(200, "1.2.3", "application/json") }),
    /content-type/,
  );
  await assert.rejects(
    fetchVersionPointer({ ...base, fetchImpl: async () => response(200, "x".repeat(65)) }),
    /oversize|malformed/,
  );
  await assert.rejects(
    fetchVersionPointer({ ...base, fetchImpl: async () => response(200, "\uFEFF1.2.3") }),
    /malformed/,
  );
});

test("manifest templates are version/role/arch selected in order", () => {
  assert.deepEqual(
    manifestUrlsFor({
      templates: [
        "https://cnb.example/{version}/{role}/{arch}/manifest.json",
        "https://atomgit.example/{version}/{role}/manifest.json",
      ],
      version: "0.1.1",
      role: "teacher",
      arch: "x64",
    }),
    [
      "https://cnb.example/0.1.1/teacher/x64/manifest.json",
      "https://atomgit.example/0.1.1/teacher/manifest.json",
    ],
  );
  assert.deepEqual(manifestUrlsFor({ templates: [], version: "1.0.0", role: "student", arch: "x64" }), []);
});
