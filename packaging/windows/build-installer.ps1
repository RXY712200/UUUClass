param([ValidateSet("teacher","student")][string]$Role = "teacher")
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Resolve-Path (Join-Path $here "../..")
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "node is required" }
if (-not (Test-Path (Join-Path $root "node_modules/electron-builder"))) {
  throw "electron-builder is not installed; run npm ci with the pinned packaging lock in an authorized build environment"
}
$env:UUUCLASS_ROLE = $Role
node (Join-Path $here "stage-app.cjs")
Push-Location $root
try {
  npx electron-builder --win nsis --x64 --config (Join-Path $here "electron-builder.yml")
} finally { Pop-Location }
