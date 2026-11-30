param([ValidateSet("teacher","student")][string]$Role = "teacher", [string]$Version = "", [switch]$StageOnly, [switch]$Wrap)
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Resolve-Path (Join-Path $here "../..")
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "node is required" }
$tooling = Join-Path $here "tooling"
$builder = Join-Path $tooling "node_modules/electron-builder/out/cli/cli.js"
if (-not (Test-Path $builder)) {
  throw "electron-builder is not installed; run npm ci in packaging/windows/tooling"
}
if (-not $Version) { $Version = (Get-Content (Join-Path $root "package.json") -Raw | ConvertFrom-Json).version }
$env:UUUCLASS_VERSION = $Version
$env:UUUCLASS_ROLE = $Role
$env:UUUCLASS_PRODUCT = if ($Role -eq "teacher") { "UUUCLASS Teacher" } else { "UUUCLASS Student" }
$env:UUUCLASS_APP_ID = "com.uuuclass.$Role"
$product = if ($Role -eq "teacher") { "UUUCLASS-Teacher" } else { "UUUCLASS-Student" }
node (Join-Path $here "stage-app.cjs")
if ($LASTEXITCODE -ne 0) { throw "application staging failed with exit code $LASTEXITCODE" }
if ($StageOnly) { exit 0 }
Push-Location $root
try {
  $electronDist = Join-Path $tooling "node_modules/electron/dist"
  $args = @($builder,"--win","nsis","--x64","--config",(Join-Path $here "electron-builder.yml"),"--config.productName=$product","--config.appId=$env:UUUCLASS_APP_ID","--config.electronDist=$electronDist","--publish","never")
  & node @args
  if ($LASTEXITCODE -ne 0) { throw "electron-builder failed with exit code $LASTEXITCODE" }
  # Standard electron-builder NSIS is the normal product artifact. The outer
  # native bootstrap is retained only as an explicit fallback (-Wrap): it was
  # introduced for one observed GetTempFileNameW failure and adds a real runtime
  # layer, so it is not part of the standard build.
  if ($Wrap) {
    node (Join-Path $here "wrap-installer.cjs") (Join-Path $root "dist/windows/UUUCLASS-$Version-$Role-x64.exe")
    if ($LASTEXITCODE -ne 0) { throw "installer bootstrap failed with exit code $LASTEXITCODE" }
  }
} finally { Pop-Location }
