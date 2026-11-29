"use strict";
// Disposable update feed for the Windows packaging verification job.
// HTTPS when --cert/--key are given, otherwise loopback HTTP (test-only gate
// flag UUUCLASS_TEST_UPDATE_HTTP=1). Serves latest.json and artifact.bin.
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");

function arg(name, fallback = "") {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const port = Number(arg("port", "0"));
const certPath = arg("cert");
const keyPath = arg("key");
const dir = path.resolve(arg("dir", "."));
if (!dir) {
  console.error("usage: update-feed-server.cjs --dir <dir> [--cert <pem> --key <pem>] [--port 0]");
  process.exit(2);
}

const types = {
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".exe": "application/octet-stream",
  ".bin": "application/octet-stream",
};
const handler = (request, response) => {
    const requestPath = decodeURIComponent((request.url || "/").split("?")[0]);
    if (requestPath === "/health") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("ok");
      return;
    }
    const relative = requestPath.replace(/^\/+/, "").replace(/\/download$/, "");
    if (!relative || relative.includes("..") || relative.includes("\\") || path.isAbsolute(relative)) {
      response.writeHead(404);
      response.end("not found");
      return;
    }
    const file = path.join(dir, relative);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      response.writeHead(404);
      response.end("not found");
      return;
    }
    const stat = fs.statSync(file);
    response.writeHead(200, {
      "content-type": types[path.extname(file)] || "application/octet-stream",
      "content-length": stat.size,
    });
    fs.createReadStream(file).pipe(response);
  };
const server =
  certPath && keyPath && fs.existsSync(certPath) && fs.existsSync(keyPath)
    ? https.createServer({ cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) }, handler)
    : http.createServer(handler);
server.listen(port, "127.0.0.1", () => {
  console.log("READY " + server.address().port);
});
process.on("SIGTERM", () => server.close(() => process.exit(0)));
process.on("SIGINT", () => server.close(() => process.exit(0)));
