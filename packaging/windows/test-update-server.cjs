"use strict";
// Disposable HTTPS update feed for the Windows packaging verification job.
// Serves latest.json and artifact.bin from one directory; test-only.
const fs = require("node:fs");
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
if (!certPath || !keyPath) {
  console.error("usage: test-update-server.cjs --cert <pem> --key <pem> --dir <dir> [--port 0]");
  process.exit(2);
}

const types = { ".json": "application/json", ".exe": "application/octet-stream", ".bin": "application/octet-stream" };
const server = https.createServer(
  { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) },
  (request, response) => {
    const name = path.basename((request.url || "/").split("?")[0]);
    if (name === "health") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("ok");
      return;
    }
    const file = path.join(dir, name);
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
  },
);
server.listen(port, "127.0.0.1", () => {
  console.log("READY " + server.address().port);
});
process.on("SIGTERM", () => server.close(() => process.exit(0)));
process.on("SIGINT", () => server.close(() => process.exit(0)));
