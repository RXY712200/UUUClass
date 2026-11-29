param([ValidateSet("teacher","student")][string]$Role = "teacher")
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Resolve-Path (Join-Path $here "../..")
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "node is required" }
if (-not (Test-Path (Join-Path $root "node_modules/electron-builder"))) {
  throw "electron-builder is not installed; run npm ci with the pinned packaging lock in an authorized build environment"
}
$env:UUUCLASS_ROLE = $Role
$env:UUUCLASS_PRODUCT = if ($Role -eq "teacher") { "UUUCLASS Teacher" } else { "UUUCLASS Student" }
$env:UUUCLASS_APP_ID = "com.uuuclass.$Role"
$product = if ($Role -eq "teacher") { "UUUCLASS-Teacher" } else { "UUUCLASS-Student" }
node (Join-Path $here "stage-app.cjs")
Push-Location $root
try {
  $args = @("electron-builder","--win","nsis","--x64","--config",(Join-Path $here "electron-builder.yml"),"--config.productName=$product","--config.appId=$env:UUUCLASS_APP_ID")
  if ($env:ELECTRON_DIST) { $args += "--config.electronDist=$env:ELECTRON_DIST" }
  npx @args
} finally { Pop-Location }
