"use strict";
// Detached helper run by the packaged app through ELECTRON_RUN_AS_NODE.
// It owns the installer child, reports the handoff on stdout, then relaunches
// only after the installer exits 0 and the installed version matches.
const { runInstallerHandoff } = require("./update-handoff.cjs");

function write(line) {
  try {
    process.stdout.write(line + "\n");
  } catch {}
}

let config;
try {
  config = JSON.parse(process.argv[2] || "{}");
} catch {
  write("HANDOFF_ERROR bad-config");
  process.exit(1);
}

runInstallerHandoff({
  ...config,
  onInstallerSpawned: (pid) => write("HANDOFF_OK " + pid),
})
  .then((result) => {
    if (!result.ok) write("HANDOFF_ERROR " + (result.reason || "install-failed"));
    process.exit(result.ok ? 0 : 1);
  })
  .catch((error) => {
    write("HANDOFF_ERROR " + (error && error.message ? error.message : "helper-error"));
    process.exit(1);
  });
