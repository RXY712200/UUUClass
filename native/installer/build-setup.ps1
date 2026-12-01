# Builds the two user-facing UUUCLASS role installers (Inno Setup) from source.
#
# Reproducible procedure from a clean checkout:
#   1. npm ci --omit=dev
#   2. powershell -File native/installer/fetch-prereqs.ps1   (Microsoft VC++ only)
#   3. powershell -File native/installer/build-setup.ps1 -Version 0.2.0
#
# The script stages the classroom core with its full production dependency
# closure, verifies that the staged tree really loads (jszip/lazystream), publishes
# both self-contained WPF roles, and compiles both Inno setups with role-specific
# names, AppIds, directories and output file names. It prints the byte size and
# SHA-256 of every artifact and writes native/dist/setup-manifest.json.

param(
  [string]$Version = '0.2.0',
  [string]$IsccPath = '',
  [string]$DotnetPath = 'dotnet',
  [string]$NodePath = 'node',
  [switch]$TestMode,
  [switch]$SkipPublish,
  [string]$MediaRuntimeRoot = '',
  [switch]$IncludePrivateReceiver
)
$ErrorActionPreference = 'Stop'
$native = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent $native
$inno = Join-Path $PSScriptRoot 'inno'
$dist = Join-Path $native 'dist'
$prereq = Join-Path $PSScriptRoot 'prereq'

if (-not $IsccPath) {
  $local = Join-Path $repo '.tools\InnoSetup6\app\ISCC.exe'
  $IsccPath = if (Test-Path $local) { $local } else { 'ISCC.exe' }
}
if (-not (Test-Path $IsccPath) -and -not (Get-Command $IsccPath -ErrorAction SilentlyContinue)) {
  throw "ISCC.exe not found. Pass -IsccPath or install Inno Setup 6."
}
if (-not (Test-Path (Join-Path $prereq 'VC_redist.x64.exe'))) {
  throw 'missing Microsoft VC++ payload; run native/installer/fetch-prereqs.ps1 first'
}

# The shipped core runtime is the official Windows x64 Node.js build. It is not
# committed (87 MB); fetch it deterministically and verify the published hash.
$nodeVersion = '22.23.5'
$nodeExe = Join-Path $native 'core\node.exe'
if (-not (Test-Path $nodeExe)) {
  Write-Output "fetching Node.js $nodeVersion for the packaged core"
  $base = "https://nodejs.org/dist/v$nodeVersion"
  $zip = Join-Path $env:RUNNER_TEMP "node-v$nodeVersion-win-x64.zip"
  if (-not $zip) { $zip = Join-Path ([System.IO.Path]::GetTempPath()) "node-v$nodeVersion-win-x64.zip" }
  Invoke-WebRequest "$base/node-v$nodeVersion-win-x64.zip" -OutFile $zip
  $sums = (Invoke-WebRequest "$base/SHASUMS256.txt").Content
  $line = ($sums -split "`n") | Where-Object { $_ -match "node-v$nodeVersion-win-x64.zip" } | Select-Object -First 1
  if (-not $line) { throw 'Node.js checksum line not found' }
  $expected = ($line.Trim() -split '\s+')[0]
  $actual = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actual -ne $expected) { throw "Node.js archive hash mismatch: $actual != $expected" }
  $extract = Join-Path ([System.IO.Path]::GetTempPath()) "node-v$nodeVersion-win-x64"
  Remove-Item $extract -Recurse -Force -ErrorAction SilentlyContinue
  Expand-Archive $zip -DestinationPath (Split-Path -Parent $extract) -Force
  Copy-Item (Join-Path $extract 'node.exe') $nodeExe -Force
  Remove-Item $extract -Recurse -Force -ErrorAction SilentlyContinue
}
Push-Location $repo
try {
  Write-Output 'staging classroom core with its production dependency closure'
  & $NodePath (Join-Path $native 'stage-core.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'core staging failed' }

  Write-Output 'verifying the staged dependency closure loads'
  & $NodePath -e "require('./native/core/app/node_modules/jszip'); require('./native/core/app/node_modules/lazystream/node_modules/readable-stream/readable.js'); require('./native/core/app/classroom-zip.cjs'); console.log('closure-ok')"
  if ($LASTEXITCODE -ne 0) { throw 'staged dependency closure is incomplete' }

  if (-not $SkipPublish) {
    foreach ($role in @('teacher', 'student')) {
      Write-Output "publishing $role"
      & $DotnetPath publish (Join-Path $native 'UUUClass.Native\UUUClass.Native.csproj') -c Release "-p:Role=$role" -r win-x64 --self-contained true -o (Join-Path $native "publish\$role") -v q --nologo
      if ($LASTEXITCODE -ne 0) { throw "publish failed for $role" }
    }
  }
} finally {
  Pop-Location
}

function Test-PackagedCore([string]$Role) {
  $dir = Join-Path $native "publish\$Role"
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = Join-Path $dir 'core\node.exe'
  $psi.Arguments = 'core\main.cjs --role=' + $Role + ' --data=' + (Join-Path $native ("pkgtest-" + $Role)) + ' --version=0.2.0 --transport=off'
  $psi.WorkingDirectory = $dir
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.UseShellExecute = $false
  $process = [System.Diagnostics.Process]::Start($psi)
  try {
    $deadline = (Get-Date).AddSeconds(25)
    $ready = $false
    $reader = $process.StandardOutput
    while ((Get-Date) -lt $deadline) {
      $line = $reader.ReadLine()
      if ($null -eq $line) { break }
      if ($line -match 'core\.ready|"op":"core\.ready"|"type":"event"') { $ready = $true; break }
    }
    if (-not $ready) {
      throw "published $Role core did not reach core.ready: " + $process.StandardError.ReadToEnd()
    }
    $process.StandardInput.WriteLine('{"id":1,"op":"hello","args":{}}')
    $process.StandardInput.Flush()
    while ((Get-Date) -lt $deadline) {
      $line = $reader.ReadLine()
      if ($null -eq $line) { break }
      if ($line -match '"role"\s*:\s*"' + $Role + '"') { return }
    }
    throw "published $Role core did not answer hello with its role"
  } finally {
    if (-not $process.HasExited) { $process.Kill() }
  }
}
# Optional LGPL capture runtime. The vendor-SDK receiver and sdk/ stay private and
# are excluded unless the owner explicitly confirms redistribution with
# -IncludePrivateReceiver.
if ($MediaRuntimeRoot) {
  $root = (Resolve-Path $MediaRuntimeRoot).Path
  $manifestPath = Join-Path $root 'runtime-manifest.json'
  if (-not (Test-Path $manifestPath)) { throw "media runtime manifest missing: $manifestPath" }
  $manifest = Get-Content $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($manifest.profile -ne 'lgpl-mf' -or $manifest.gpl -eq $true -or $manifest.nonfree -eq $true) {
    throw 'media runtime profile is not the approved lgpl-mf profile'
  }
  if (-not ($manifest.encoders -contains 'h264_mf_software')) { throw 'media runtime lacks the allowed software encoder' }
  foreach ($required in @('ffmpeg/bin/ffmpeg.exe','native/surface.exe')) {
    if (-not (Test-Path (Join-Path $root $required))) { throw "media runtime incomplete: $required" }
  }
  foreach ($role in @('teacher','student')) {
    $target = Join-Path $native "publish\$role\media-runtime"
    Remove-Item $target -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    Copy-Item (Join-Path $root '*') $target -Recurse -Force
    if (-not $IncludePrivateReceiver) {
      Remove-Item (Join-Path $target 'native/rtc-receiver.exe') -Force -ErrorAction SilentlyContinue
      Remove-Item (Join-Path $target 'sdk') -Recurse -Force -ErrorAction SilentlyContinue
    }
    Write-Output "staged media runtime into publish\$role (private receiver: $([bool]$IncludePrivateReceiver))"
  }
} else {
  # Public/generic builds must never inherit a previously staged private runtime.
  foreach ($role in @('teacher','student')) {
    Remove-Item (Join-Path $native "publish\$role\media-runtime") -Recurse -Force -ErrorAction SilentlyContinue
  }
}
New-Item -ItemType Directory -Force -Path $dist | Out-Null
if (-not $SkipPublish) {
  foreach ($role in @('teacher', 'student')) {
    Write-Output "checking the published $role core starts and answers hello"
    Test-PackagedCore $role
  }
}
$artifacts = @()
foreach ($role in @('teacher', 'student')) {
  Push-Location $inno
  try {
    $args = @(
      (Join-Path $inno 'uuuclass-setup.iss'),
      "/DRole=$role",
      "/DAppVersion=$Version",
      "/DPublishDir=..\..\publish\$role"
    )
    if ($TestMode) { $args += '/DTestMode=1' }
    & $IsccPath @args
    if ($LASTEXITCODE -ne 0) { throw "Inno Setup build failed for $role" }
  } finally {
    Pop-Location
  }
  $display = if ($role -eq 'teacher') { 'UUU课堂-教师端' } else { 'UUU课堂-学生端' }
  $suffix = if ($TestMode) { '-test' } else { '' }
  $file = Join-Path $dist "$display-Setup-x64$suffix.exe"
  if (-not (Test-Path $file)) { throw "expected artifact missing: $file" }
  $info = Get-Item $file
  $hash = (Get-FileHash $file -Algorithm SHA256).Hash.ToLowerInvariant()
  Write-Output ("{0} {1} bytes sha256={2}" -f $info.Name, $info.Length, $hash)
  $product = if ($role -eq 'teacher') { 'UUU课堂（教师端）' } else { 'UUU课堂（学生端）' }
  $artifacts += [ordered]@{
    role = $role
    product = $product
    file = $info.Name
    bytes = $info.Length
    sha256 = $hash
    version = $Version
    testMode = [bool]$TestMode
  }
}

$manifest = [ordered]@{
  schema = 'uuuclass.setup-manifest/1'
  version = $Version
  builtAt = (Get-Date).ToUniversalTime().ToString('o')
  artifacts = $artifacts
}
$manifest | ConvertTo-Json -Depth 4 | Set-Content -Path (Join-Path $dist 'setup-manifest.json') -Encoding UTF8
Write-Output ("manifest: {0}" -f (Join-Path $dist 'setup-manifest.json'))
