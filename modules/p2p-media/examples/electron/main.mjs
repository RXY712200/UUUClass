// Minimal Electron-side invocation of the UUUCLASS P2P media module.
//
// This is integration guidance, not a teaching application. It starts one
// host and one viewer module process, then loads each loopback presentation URL
// in a sandboxed WebContentsView. The teaching UI must never insert media
// objects into the module's NDJSON channel.

import { app, BaseWindow, WebContentsView } from "electron";
import { spawn } from "node:child_process";
import readline from "node:readline";
import path from "node:path";

const moduleExe = path.resolve("dist/uuuclass-p2p.exe");
const captureExe = path.resolve("dist/runtime/native/piik-capture.exe");
const pending = new Map();
let nextId = 1;

function startModule(logName) {
  const child = spawn(moduleExe, ["--capture-process", captureExe, "--log-file", path.resolve(`dist/${logName}.log`), ], {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stderr.on("data", (chunk) => console.error(`[p2p:${logName}]`, String(chunk).trim()));
  const reader = readline.createInterface({ input: child.stdout });
  reader.on("line", (line) => {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    if (message.event) {
      console.log(`[p2p:${logName}] event`, message.event, message.data);
      return;
    }
    const resolve = pending.get(message.id);
    if (resolve) { pending.delete(message.id); resolve(message); }
  });
  return child;
}

function request(child, method, params = {}) {
  const id = `electron-${nextId++}`;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    child.stdin.write(JSON.stringify({ version: 1, id, method, params }) + "\n");
  });
}

function addPresentationView(window, url, bounds) {
  const view = new WebContentsView({
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      preload: undefined,
    },
  });
  window.contentView.addChildView(view);
  view.setBounds(bounds);
  view.webContents.loadURL(url);
  return view;
}

await app.whenReady();

const host = startModule("host");
const viewer = startModule("viewer");
const source = JSON.parse(process.env.UUUCLASS_CAPTURE_SOURCE || "null");
if (!source) {
  throw new Error("Set UUUCLASS_CAPTURE_SOURCE to a capture.listSources entry");
}

const hostStart = await request(host, "host.start", {
  classroomId: "electron-example",
  source,
  bind: { address: "0.0.0.0", port: 0 },
  video: { width: 1920, height: 1080, framerate: 10, bitrate: 1_000_000, codec: "auto", degradationPreference: "maintain-resolution" },
  relay: { enabled: true, capacity: 3 },
  requireParticipantAuthorization: true,
  nat: { localStun: true, localStunPort: 3478, stunSurveyUrls: [], portMapping: false },
  presentation: true,
});
if (!hostStart.ok) throw new Error(hostStart.error.code);

const join = hostStart.result.join;
// This single-process example transfers trust locally. A deployed teaching app
// must provide certificate and participant credentials through authenticated admission.
const participantId = "example_media_participant_01";
const authorized = await request(host, "host.authorizeViewer", { participantId });
if (!authorized.ok) throw new Error(authorized.error.code);
const viewerJoin = await request(viewer, "viewer.join", {
  classroomId: join.classroomId,
  endpoint: join.endpoint,
  roomId: join.roomId,
  viewerGrant: join.viewerGrant,
  teacherCertificatePem: join.teacherCertificatePem,
  participantId,
  participantToken: authorized.result.participantToken,
  relay: { enabled: true, capacity: 3, class: "fallback" },
  presentation: true,
});
if (!viewerJoin.ok) throw new Error(viewerJoin.error.code);

const window = new BaseWindow({ width: 1440, height: 900 });
const hostView = addPresentationView(window, hostStart.result.presentationUrl, { x: 0, y: 0, width: 720, height: 900 });
const viewerView = addPresentationView(window, viewerJoin.result.presentationUrl, { x: 720, y: 0, width: 720, height: 900 });
window.on("closed", () => {
  hostView.webContents.close();
  viewerView.webContents.close();
  request(host, "module.shutdown").finally(() => host.kill());
  request(viewer, "module.shutdown").finally(() => viewer.kill());
});
