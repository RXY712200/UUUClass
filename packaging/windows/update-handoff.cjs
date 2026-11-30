"use strict";
// Bounded installer handoff for the packaged updater.
// The app writes a small system-PowerShell helper and a JSON config into the
// user temp directory (never into the installation being replaced), waits for
// the helper to report ready, commits the handoff and exits. The helper then
// waits for the app process to exit, runs the NSIS installer without a shell,
// observes the real exit code, checks the installed version and relaunches the
// app with a clean environment (no ELECTRON_RUN_AS_NODE leak).
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");

const HANDOFF_SCRIPT = String.raw`
param([string]$ConfigPath)
$ErrorActionPreference = "Stop"
$config = Get-Content -Path $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
# Paths may be configured through Windows 8.3 short names (for example
# C:\Users\RUNNER~1\...). PowerShell reports long names, so comparing or slicing
# the configured strings can silently break cleanup and operator-runtime
# restore. Normalize every configured path once, keeping non-existent leaf names
# as an absolute long parent plus leaf.
function Get-LongPath([string]$value) {
  if (-not $value) { return $value }
  try { return (Get-Item -LiteralPath $value -Force -ErrorAction Stop).FullName } catch { }
  $parent = Split-Path -Parent $value
  $leaf = Split-Path -Leaf $value
  if ($parent -and (Test-Path -LiteralPath $parent)) {
    try { return (Join-Path (Get-Item -LiteralPath $parent -Force).FullName $leaf) } catch { }
  }
  return $value
}
foreach ($name in @('installerPath','installDir','appExe','userDataDir','attemptDir','stateFile','readyFile','goFile','cancelFile','logFile','configFile')) {
  if ($config.PSObject.Properties.Name -contains $name) { $config.$name = Get-LongPath $config.$name }
}
function Write-HandoffLog([string]$text) {
  try {
  $logDir = Split-Path -Parent $config.logFile
  if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }
  if ((Test-Path -LiteralPath $config.logFile) -and (Get-Item -LiteralPath $config.logFile).Length -gt 524288) {
    Remove-Item -LiteralPath ($config.logFile + ".3") -Force -ErrorAction SilentlyContinue
    foreach ($index in @(2,1)) { if (Test-Path -LiteralPath ($config.logFile + "." + $index)) { Move-Item -LiteralPath ($config.logFile + "." + $index) -Destination ($config.logFile + "." + ($index + 1)) -Force } }
    Move-Item -LiteralPath $config.logFile -Destination ($config.logFile + ".1") -Force
  }
  Add-Content -Path $config.logFile -Value ((Get-Date).ToString("o") + " [attempt " + $config.attemptId + "] " + $text) -ErrorAction SilentlyContinue
  } catch {} # Diagnostic I/O never blocks an ordinary update.
}
function Quote-WindowsArgument([string]$value) {
  if ($value -eq "") { return '""' }
  if ($value -notmatch '[\s"]') { return $value }
  $builder = New-Object System.Text.StringBuilder
  [void]$builder.Append('"')
  $slashes = 0
  foreach ($character in $value.ToCharArray()) {
    if ($character -eq '\') { $slashes += 1; continue }
    if ($character -eq '"') {
      [void]$builder.Append('\', ($slashes * 2 + 1))
      [void]$builder.Append('"')
      $slashes = 0
      continue
    }
    if ($slashes -gt 0) { [void]$builder.Append('\', $slashes); $slashes = 0 }
    [void]$builder.Append($character)
  }
  if ($slashes -gt 0) { [void]$builder.Append('\', ($slashes * 2)) }
  [void]$builder.Append('"')
  return $builder.ToString()
}
# A post-handoff failure is recorded for the app and the app is relaunched, so a
# broken installer never leaves the user without a working window and the same
# package is not re-installed on every later automatic startup.
function Write-FailureState([string]$code, [string]$detail) {
  try {
    $failures = 1
    if (Test-Path -LiteralPath $config.stateFile) {
      try {
        $previous = Get-Content -LiteralPath $config.stateFile -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($previous.failedVersion -eq $config.expectedVersion -and $null -ne $previous.failures) {
          $failures = [int]$previous.failures + 1
        }
      } catch { $failures = 1 }
    }
    $state = [ordered]@{
      failedVersion = [string]$config.expectedVersion
      failures = $failures
      lastError = ([string]$code + " " + [string]$detail)
      at = (Get-Date).ToUniversalTime().ToString("o")
      attemptId = [string]$config.attemptId
    }
    $stateDir = Split-Path -Parent $config.stateFile
    if (-not (Test-Path -LiteralPath $stateDir)) { New-Item -ItemType Directory -Force -Path $stateDir | Out-Null }
    [System.IO.File]::WriteAllText($config.stateFile, ($state | ConvertTo-Json -Compress), (New-Object System.Text.UTF8Encoding($false)))
    Write-HandoffLog ("failure-state=" + $code + " attempts=" + $failures)
  } catch { Write-HandoffLog ("failure-state-error: " + $_.Exception.Message) }
}
function Start-AppRelaunch() {
  $relaunchArgs = @("--user-data-dir=" + $config.userDataDir)
  foreach ($extra in $config.extraArgs) {
    if ($extra -is [string] -and $extra.StartsWith("--")) { $relaunchArgs += $extra }
  }
  $argumentString = (($relaunchArgs | ForEach-Object { Quote-WindowsArgument $_ }) -join ' ')
  $relaunch = New-Object System.Diagnostics.ProcessStartInfo
  $relaunch.FileName = $config.appExe
  $relaunch.Arguments = $argumentString
  $relaunch.UseShellExecute = $false
  $relaunch.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE")
  $relaunch.EnvironmentVariables.Remove("ELECTRON_NO_ATTACH_CONSOLE")
  $appProcess = [System.Diagnostics.Process]::Start($relaunch)
  Write-HandoffLog ("relaunched=" + $appProcess.Id)
}
function Stop-WithFailure([string]$code, [string]$detail, [int]$exitCode) {
  Write-FailureState $code $detail
  Write-HandoffLog ("failed=" + $code)
  try { Start-AppRelaunch } catch { Write-HandoffLog ("relaunch-error: " + $_.Exception.Message) }
  exit $exitCode
}
$cleanupSafe = $true
$runtimeDir = Join-Path $config.installDir "resources\media-runtime"
$runtimeBackup = Join-Path $config.attemptDir "runtime-backup"
function Restore-OperatorRuntime() {
  if (-not (Test-Path -LiteralPath $runtimeBackup)) { return }
  # Resolve the backup root from its real FullName: the configured paths may use
  # Windows 8.3 short names (for example C:\Users\RUNNER~1\...), while
  # Get-ChildItem reports long names. Slicing by the configured string length
  # would corrupt the relative path and the operator runtime would not be
  # restored.
  $runtimeBackupRoot = (Get-Item -LiteralPath $runtimeBackup).FullName.TrimEnd('\')
  foreach ($file in Get-ChildItem -LiteralPath $runtimeBackupRoot -File -Recurse) {
    if (-not $file.FullName.StartsWith($runtimeBackupRoot, [System.StringComparison]::OrdinalIgnoreCase)) { continue }
    $relative = $file.FullName.Substring($runtimeBackupRoot.Length).TrimStart('\')
    if (-not $relative) { continue }
    $destination = Join-Path $runtimeDir $relative
    if (-not (Test-Path -LiteralPath $destination)) {
      New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
      Copy-Item -LiteralPath $file.FullName -Destination $destination
    }
  }
}
try {
  if (-not (Test-Path -LiteralPath $config.installerPath)) { throw "installer missing" }
  # Ready only after the helper can actually proceed; the app commits the
  # handoff after this file appears and then exits.
  Set-Content -LiteralPath $config.readyFile -Value "ready" -Encoding ASCII
  $go = $false
  $handoffDeadline = (Get-Date).AddSeconds(60)
  while ((Get-Date) -lt $handoffDeadline) {
    if (Test-Path -LiteralPath $config.cancelFile) { Write-HandoffLog "cancelled-before-handoff"; exit 10 }
    if (Test-Path -LiteralPath $config.goFile) { $go = $true; break }
    Start-Sleep -Milliseconds 100
  }
  if (-not $go) { Write-HandoffLog "handoff-timeout"; exit 11 }
  # Installation must not begin before the original application exit.
  $exitDeadline = (Get-Date).AddSeconds(60)
  while ((Get-Date) -lt $exitDeadline) {
    if (-not (Get-Process -Id $config.parentPid -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 200
  }
  if (Get-Process -Id $config.parentPid -ErrorAction SilentlyContinue) {
    Write-HandoffLog "parent-still-running"
    exit 12
  }
  if (Test-Path -LiteralPath $config.cancelFile) { Write-HandoffLog "cancelled-after-exit"; exit 13 }
  # Preserve only the separately provisioned profile from runtime-layout.json.
  # Generic package files must be replaced/retired by the installer normally.
  foreach ($relative in @('sdk','native\rtc-receiver.exe','runtime-rtc-manifest.json','RTC-RUNTIME-NOTICE.txt')) {
    $source = Join-Path $runtimeDir $relative
    if (Test-Path -LiteralPath $source) {
      $target = Join-Path $runtimeBackup $relative
      New-Item -ItemType Directory -Force -Path (Split-Path -Parent $target) | Out-Null
      Copy-Item -LiteralPath $source -Destination $target -Recurse
    }
  }
  # Native NSIS command line: no shell, installer path quoted by the OS, /D last
  # and unquoted so ordinary spaces and non-ASCII paths survive.
  $installer = New-Object System.Diagnostics.ProcessStartInfo
  $installer.FileName = $config.installerPath
  $installer.Arguments = '/S --updated /D=' + $config.installDir
  $installer.UseShellExecute = $false
  $installer.CreateNoWindow = $true
  $process = [System.Diagnostics.Process]::Start($installer)
  Write-HandoffLog ("installer-started=" + $process.Id)
  if (-not $process.WaitForExit(300000)) {
    $cleanupSafe = $false
    try { $process.Kill() } catch {}
    $stopped = $process.WaitForExit(5000)
    Write-HandoffLog ("installer-timeout stopped=" + $stopped)
    Write-FailureState "installer-timeout" ([string]$stopped)
    exit 20 # Child installer outcome may be unknown; retain its files, do not relaunch into replacement.
  }
  Write-HandoffLog ("installer-exit=" + $process.ExitCode)
  Restore-OperatorRuntime
  if ($process.ExitCode -ne 0) { Stop-WithFailure "installer-exit" ([string]$process.ExitCode) 21 }
  $versionFile = Join-Path (Split-Path -Parent $config.appExe) "resources\version.txt"
  $installed = if (Test-Path -LiteralPath $versionFile) { (Get-Content -LiteralPath $versionFile -Raw -Encoding UTF8).Trim() } else { "" }
  Write-HandoffLog ("installed-version=" + $installed)
  if ($installed -ne $config.expectedVersion) { Stop-WithFailure "version-mismatch" $installed 22 }
  Start-AppRelaunch
  exit 0
} catch {
  $message = $_.Exception.Message
  Write-HandoffLog ("error: " + $message)
  # Before the committed handoff the application is still running; only record a
  # failure and relaunch when the install had actually been handed off.
  if (Test-Path -LiteralPath $config.goFile) { Stop-WithFailure "handoff-error" $message 30 }
  exit 30
} finally {
  # Only this helper's exact attempt and downloaded artifact are owned here.
  if ($cleanupSafe -and (-not $process -or $process.HasExited)) {
    try { Restore-OperatorRuntime } catch { $cleanupSafe = $false; Write-HandoffLog "runtime-restore-unconfirmed: backup retained" }
  }
  if ($cleanupSafe -and (-not $process -or $process.HasExited)) {
    $artifactName = Split-Path -Leaf $config.installerPath
    if ($artifactName -match '^uuuclass-update-[0-9a-f-]+\.exe$') { Remove-Item -LiteralPath $config.installerPath -Force -ErrorAction SilentlyContinue }
    $ownDir = Split-Path -Parent $PSCommandPath
    if ($ownDir -eq $config.attemptDir -and (Split-Path -Leaf $ownDir) -like 'uuuclass-handoff-*') {
      if (Test-Path -LiteralPath $runtimeBackup) { Remove-Item -LiteralPath $runtimeBackup -Recurse -Force -ErrorAction SilentlyContinue }
      foreach ($name in @('handoff.ready','handoff.go','handoff.cancel','config.json','handoff.ps1')) { Remove-Item -LiteralPath (Join-Path $ownDir $name) -Force -ErrorAction SilentlyContinue }
      Remove-Item -LiteralPath $ownDir -ErrorAction SilentlyContinue
    }
  }
}
`;

function buildHandoffConfig({
  attemptDir,
  attemptId,
  installerPath,
  installDir,
  expectedVersion,
  appExe,
  userDataDir,
  extraArgs,
  parentPid,
  logFile,
}) {
  if (!expectedVersion) throw new Error("manifest version missing");
  if (!attemptDir) throw new Error("attempt directory missing");
  const base = path.join(attemptDir, "handoff");
  return {
    attemptId,
    installerPath,
    installDir,
    expectedVersion,
    appExe,
    userDataDir,
    extraArgs: (extraArgs || []).filter(
      (value) =>
        typeof value === "string" &&
        value.startsWith("--") &&
        !value.startsWith("--user-data-dir="),
    ),
    parentPid,
    attemptDir,
    stateFile: path.join(userDataDir, "update-state.json"),
    readyFile: base + ".ready",
    goFile: base + ".go",
    cancelFile: base + ".cancel",
    logFile,
  };
}

// Cleanup of this helper's own abandoned artifacts. The helper removes its own
// attempt directory on a safe terminal path; this sweeps only attempts that are
// positively safe: no go marker (never handed off, or explicitly cancelled)
// and clearly old. A go-marked attempt may represent an uncertain recovery and
// is always retained; the live attempt and installer processes are never
// touched, and only directories with the exact own prefix are considered.
function pruneHandoffAttempts(tempDir, { fsImpl = fs, now = Date.now, maxAgeMs = 24 * 60 * 60 * 1000, keep = "" } = {}) {
  const removed = [];
  const current = typeof now === "function" ? now() : now;
  let entries = [];
  try {
    entries = fsImpl.readdirSync(tempDir, { withFileTypes: true });
  } catch {
    return removed;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith("uuuclass-handoff-")) continue;
    const full = path.join(tempDir, entry.name);
    if (keep && path.resolve(full) === path.resolve(keep)) continue;
    try {
      if (fsImpl.existsSync(path.join(full, "handoff.go"))) continue;
      const stat = fsImpl.statSync(full);
      if (current - stat.mtimeMs <= maxAgeMs) continue;
      fsImpl.rmSync(full, { recursive: true, force: true });
      removed.push(entry.name);
    } catch {}
  }
  return removed;
}

function waitForReady(child, config, { timeoutMs = 10000, fsImpl = fs } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(poll);
      try {
        child.removeListener("error", onError);
        child.removeListener("exit", onExit);
      } catch {}
      if (error) reject(error);
      else resolve();
    };
    const onError = (error) =>
      finish(new Error("helper launch failed: " + (error.code || error.message)));
    const onExit = (code) =>
      finish(new Error("helper exited before handoff: " + code));
    const poll = setInterval(() => {
      try {
        if (fsImpl.existsSync(config.readyFile)) finish(null);
      } catch {}
    }, 100);
    const timer = setTimeout(
      () => finish(new Error("helper handoff timeout")),
      timeoutMs,
    );
    child.once("error", onError);
    child.once("exit", onExit);
    try {
      if (fsImpl.existsSync(config.readyFile)) finish(null);
    } catch {}
  });
}

// Start the helper, wait for readiness, then commit the handoff. Throws before
// the app exits when the helper cannot be confirmed; the caller keeps running.
async function startInstallHandoff({
  app,
  filePath,
  manifest,
  spawnImpl = spawn,
  fsImpl = fs,
  now = Date.now,
  timeoutMs = 10000,
  parentPid = process.pid,
  extraArgs = process.argv.slice(1),
} = {}) {
  const tempDir = app.getPath("temp");
  const appExe = app.getPath("exe");
  const installDir = path.dirname(appExe);
  const userDataDir = app.getPath("userData");
  if (!manifest || typeof manifest.version !== "string" || !manifest.version)
    throw new Error("manifest version missing");
  // Every attempt owns a private directory: an old or parallel helper can only
  // ever observe its own markers, and a new attempt never removes or reuses
  // another attempt's files.
  const attemptId = crypto.randomUUID();
  const attemptDir = fsImpl.mkdtempSync(path.join(tempDir, "uuuclass-handoff-"));
  const logFile = path.join(userDataDir, "logs", "update-install.log");
  pruneHandoffAttempts(tempDir, { fsImpl, keep: attemptDir });
  const config = buildHandoffConfig({
    attemptDir,
    attemptId,
    installerPath: filePath,
    installDir,
    expectedVersion: manifest.version,
    appExe,
    userDataDir,
    extraArgs,
    parentPid,
    logFile,
  });
  const scriptPath = path.join(attemptDir, "handoff.ps1");
  const configPath = path.join(attemptDir, "config.json");
  fsImpl.writeFileSync(scriptPath, HANDOFF_SCRIPT, "utf8");
  fsImpl.writeFileSync(configPath, JSON.stringify(config), "utf8");
  let child;
  try {
    child = spawnImpl(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        scriptPath,
        "-ConfigPath",
        configPath,
      ],
      { detached: true, stdio: "ignore", windowsHide: true },
    );
  } catch (error) {
    throw new Error("helper launch failed: " + (error.code || error.message));
  }
  try {
    await waitForReady(child, config, { timeoutMs, fsImpl });
  } catch (error) {
    try {
      fsImpl.writeFileSync(config.cancelFile, "cancel", "utf8");
    } catch {}
    throw error;
  }
  let committed = false;
  let cancelled = false;
  const commit = () => {
    if (committed || cancelled) return false;
    fsImpl.writeFileSync(config.goFile, "go", "utf8");
    committed = true;
    return true;
  };
  const cancel = () => {
    if (committed) return false;
    try {
      fsImpl.writeFileSync(config.cancelFile, "cancel", "utf8");
    } catch {}
    cancelled = true;
    return true;
  };
  try {
    child.unref();
  } catch {}
  return { restart: true, handoffFiles: config, commit, cancel };
}

module.exports = {
  HANDOFF_SCRIPT,
  buildHandoffConfig,
  pruneHandoffAttempts,
  waitForReady,
  startInstallHandoff,
};
