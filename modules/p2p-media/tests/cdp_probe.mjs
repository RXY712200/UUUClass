#!/usr/bin/env node
// Minimal CDP probe used to verify the isolated presentation view. It prints
// only page state and console/exception text, never media contents.

const port = process.argv[2] || "9222";
const targetFilter = process.argv[3] || "127.0.0.1";
const screenshotPath = process.argv[4] || "";

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const target = list.find((item) => item.type === "page" && item.url.includes(targetFilter));
if (!target) {
  console.error("no matching page target", list.map((item) => ({ type: item.type, url: item.url })));
  process.exit(2);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
let nextId = 1;
const pending = new Map();
ws.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
    return;
  }
  if (message.method === "Runtime.consoleAPICalled") {
    console.log("console", message.params.type, message.params.args.map((arg) => arg.value ?? arg.description).join(" "));
  }
  if (message.method === "Runtime.exceptionThrown") {
    console.log("exception", message.params.exceptionDetails.text, message.params.exceptionDetails.exception?.description || "");
  }
  if (message.method === "Log.entryAdded") {
    console.log("log", message.params.entry.level, message.params.entry.text);
  }
};
function command(method, params = {}) {
  return new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});
await command("Runtime.enable");
await command("Log.enable");
await command("Runtime.evaluate", { expression: "location.href", returnByValue: true });
await new Promise((resolve) => setTimeout(resolve, 12000));
const result = await command("Runtime.evaluate", {
  expression: `JSON.stringify({
    connection: document.getElementById('connection-value')?.textContent,
    playback: document.getElementById('playback-value')?.textContent,
    badge: document.getElementById('live-text')?.textContent,
    videoReady: document.getElementById('screen')?.readyState,
    videoWidth: document.getElementById('screen')?.videoWidth,
    videoHeight: document.getElementById('screen')?.videoHeight,
    hasStream: !!document.getElementById('screen')?.srcObject,
    innerWidth: window.innerWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyWidth: document.body.getBoundingClientRect().width,
    shellWidth: document.querySelector('.shell')?.getBoundingClientRect().width,
    headerWidth: document.querySelector('.topbar')?.getBoundingClientRect().width,
    stageWidth: document.getElementById('stage')?.getBoundingClientRect().width
  })`,
  returnByValue: true,
});
console.log("state", result.result?.result?.value);
if (screenshotPath) {
  const shot = await command("Page.captureScreenshot", { format: "png", fromSurface: true });
  const fs = await import("node:fs");
  fs.writeFileSync(screenshotPath, Buffer.from(shot.result.data, "base64"));
  console.log("screenshot", screenshotPath);
}
ws.close();
