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
  [string]$OutputDirectory = '',
  [switch]$TestMode,
  [switch]$SkipPublish,
  [switch]$PrepareOnly,
  [string]$MediaRuntimeRoot = '',
  [switch]$IncludePrivateReceiver
)
$ErrorActionPreference = 'Stop'
$native = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent $native
$inno = Join-Path $PSScriptRoot 'inno'
$dist = if ($OutputDirectory) { [System.IO.Path]::GetFullPath($OutputDirectory) } else { Join-Path $native 'dist' }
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
  $downloadDir = if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { [System.IO.Path]::GetTempPath() }
  $zip = Join-Path $downloadDir "node-v$nodeVersion-win-x64.zip"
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
  & $NodePath (Join-Path $native 'stage-core.mjs') --check
  if ($LASTEXITCODE -ne 0) { throw 'core staging verification failed' }

  Write-Output 'verifying the staged dependency closure loads'
  & $NodePath -e "require('./native/core/app/node_modules/jszip'); require('./native/core/app/node_modules/lazystream/node_modules/readable-stream/readable.js'); require('./native/core/app/classroom-zip.cjs'); console.log('closure-ok')"
  if ($LASTEXITCODE -ne 0) { throw 'staged dependency closure is incomplete' }

  if (-not $SkipPublish) {
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    $helperDir = Join-Path $native 'UUUClass.Native\obj'
    New-Item -ItemType Directory -Force -Path $helperDir | Out-Null
    $helper = Join-Path $helperDir 'UpdateHandoff.exe'
    & $compiler /nologo /target:exe /platform:x64 /reference:System.Web.Extensions.dll "/out:$helper" (Join-Path $PSScriptRoot 'UpdateHandoff.cs')
    if ($LASTEXITCODE -ne 0) { throw 'update handoff helper compilation failed' }
    foreach ($role in @('teacher', 'student')) {
      Write-Output "publishing $role"
      # A stale publish tree from an earlier build must never leak into the final
      # installer (old media runtime, test data, logs or owner configuration).
      $publishDir = Join-Path $native "publish\$role"
      Remove-Item $publishDir -Recurse -Force -ErrorAction SilentlyContinue
      $testBuild = if ($TestMode) { "true" } else { "false" }
      & $DotnetPath publish (Join-Path $native 'UUUClass.Native\UUUClass.Native.csproj') -c Release "-p:Role=$role" -r win-x64 --self-contained true -o $publishDir -v q --nologo "-p:Version=$Version" "-p:AssemblyVersion=$Version.0" "-p:FileVersion=$Version.0" "-p:InformationalVersion=$Version" "-p:InstallerTestMode=$testBuild"
      if ($LASTEXITCODE -ne 0) { throw "publish failed for $role" }
      Copy-Item -LiteralPath $helper -Destination $publishDir
    }
  }
}
finally {
  Pop-Location
}

function Test-PackagedCore([string]$Role) {
  $dir = Join-Path $native "publish\$Role"
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = Join-Path $dir 'core\node.exe'
  $psi.Arguments = 'core\main.cjs --role=' + $Role + ' --data=' + (Join-Path $native ("pkgtest-" + $Role)) + ' --version=' + $Version + ' --transport=off'
  $psi.WorkingDirectory = $dir
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.UseShellExecute = $false
  $process = [System.Diagnostics.Process]::Start($psi)
  $errorRead = $process.StandardError.ReadToEndAsync()
  try {
    $deadline = (Get-Date).AddSeconds(25)
    $ready = $false
    $reader = $process.StandardOutput
    while ((Get-Date) -lt $deadline) {
      $lineRead = $reader.ReadLineAsync()
      $remaining = [Math]::Max(0, ($deadline - (Get-Date)).TotalMilliseconds)
      if (-not $lineRead.Wait([int]$remaining)) { break }
      $line = $lineRead.Result
      if ($null -eq $line) { break }
      if ($line -match 'core\.ready|"op":"core\.ready"|"type":"event"') { $ready = $true; break }
    }
    if (-not $ready) {
      $details = if ($errorRead.IsCompletedSuccessfully) { $errorRead.Result } else { "startup deadline exceeded" }
      throw "published $Role core did not reach core.ready: $details"
    }
    $process.StandardInput.WriteLine('{"id":1,"op":"hello","args":{}}')
    $process.StandardInput.Flush()
    while ((Get-Date) -lt $deadline) {
      $lineRead = $reader.ReadLineAsync()
      $remaining = [Math]::Max(0, ($deadline - (Get-Date)).TotalMilliseconds)
      if (-not $lineRead.Wait([int]$remaining)) { break }
      $line = $lineRead.Result
      if ($null -eq $line) { break }
      if ($line -match '"role"\s*:\s*"' + $Role + '"') { return }
    }
    throw "published $Role core did not answer hello with its role"
  }
  finally {
    if (-not $process.HasExited) { $process.Kill() }
  }
}
function Test-PublishPrivacy([string]$Role) {
  $dir = Join-Path $native "publish\$Role"
  $forbiddenNames = @('server-profiles.json', 'owner.uuuconfig', 'host.uuuconfig', 'maintenance.json', 'classroom.json', 'id_ed25519', 'update-keys', 'owner-local-profile', 'owner-password.cjs', 'owner-verifier.cjs')
  $forbiddenExtensions = @('.uuuconfig', '.pem', '.key', '.crt', '.p12', '.pfx', '.env', '.log', '.bin')
  $ownerValues = @()
  $ownerConfig = Join-Path $env:USERPROFILE '.uuuclass\owner.uuuconfig'
  if (Test-Path $ownerConfig) {
    try {
      $ownerJson = Get-Content $ownerConfig -Raw -Encoding UTF8 | ConvertFrom-Json
      $ownerProfile = $ownerJson.profiles[0]
      if ($ownerProfile.hostCapability) { $ownerValues += [string]$ownerProfile.hostCapability }
      if ($ownerProfile.appIdPool) { foreach ($id in $ownerProfile.appIdPool) { $ownerValues += [string]$id } }
      if ($ownerProfile.endpoint) { try { $ownerValues += ([uri]$ownerProfile.endpoint).Host } catch {} }
    }
    catch { }
  }
  $violations = New-Object System.Collections.Generic.List[string]
  foreach ($file in Get-ChildItem $dir -Recurse -File) {
    $rel = $file.FullName.Substring($dir.Length + 1)
    foreach ($name in $forbiddenNames) { if ($rel.IndexOf($name, [StringComparison]::OrdinalIgnoreCase) -ge 0) { $violations.Add("name:$rel"); break } }
    if ($forbiddenExtensions -contains $file.Extension.ToLowerInvariant()) { $violations.Add("ext:$rel"); continue }
    if (($file.Length -le 2MB) -and (@('.js', '.cjs', '.mjs', '.json', '.txt', '.md', '.html', '.css', '.yml', '.yaml', '.ps1') -contains $file.Extension.ToLowerInvariant())) {
      $text = Get-Content $file.FullName -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
      if ($text) {
        if (($text -match 'owner\.uuuconfig') -and ($rel -ne 'core\provisioning.cjs')) { $violations.Add("marker:$rel") }
        foreach ($value in $ownerValues) { if ($value.Length -ge 8 -and $text.Contains($value)) { $violations.Add("owner-value:$rel"); break } }
      }
    }
  }
  if ($violations.Count -gt 0) {
    throw ("private data found in publish\{0}: {1}" -f $Role, (($violations | Select-Object -First 5) -join '; '))
  }
  Write-Output "payload privacy check passed for $Role"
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
  if ($manifest.sourceRevision -notmatch '^[a-f0-9]{40}$') { throw 'media runtime source revision is missing or invalid' }
  $sourceFiles = @(
    "source/ffmpeg-$($manifest.sourceRevision).tar.gz",
    'source/build-runtime.sh', 'source/prepare-runtime.ps1', 'source/native.cpp', 'source/build.ps1'
  )
  foreach ($required in (@('ffmpeg/bin/ffmpeg.exe', 'native/surface.exe', 'notices/FFmpeg-LGPL-2.1.txt') + $sourceFiles)) {
    if (-not (Test-Path -LiteralPath (Join-Path $root $required) -PathType Leaf)) { throw "media runtime incomplete: $required" }
  }
  foreach ($relative in $sourceFiles) {
    $record = $manifest.files | Where-Object { $_.path -eq $relative } | Select-Object -First 1
    $actual = (Get-FileHash -LiteralPath (Join-Path $root $relative) -Algorithm SHA256).Hash
    if (-not $record -or $actual -ne $record.sha256) { throw "media source hash mismatch: $relative" }
  }
  foreach ($role in @('teacher', 'student')) {
    $target = Join-Path $native "publish\$role\media-runtime"
    Remove-Item $target -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    # Explicit runtime inventory: never copy an owner config, certificate, key or
    # test data that happens to sit beside the runtime source.
    foreach ($item in @('README.txt', 'notices', 'ffmpeg')) {
      $source = Join-Path $root $item
      if (Test-Path $source) { Copy-Item $source (Join-Path $target $item) -Recurse -Force }
    }
    New-Item -ItemType Directory -Force -Path (Join-Path $target 'source') | Out-Null
    foreach ($relative in $sourceFiles) {
      Copy-Item -LiteralPath (Join-Path $root $relative) -Destination (Join-Path $target $relative)
    }
    New-Item -ItemType Directory -Force -Path (Join-Path $target 'native') | Out-Null
    Copy-Item (Join-Path $root 'native\surface.exe') (Join-Path $target 'native\surface.exe') -Force
    if ($IncludePrivateReceiver) {
      Copy-Item (Join-Path $root 'native\rtc-receiver.exe') (Join-Path $target 'native\rtc-receiver.exe') -Force
      if (Test-Path (Join-Path $root 'sdk')) { Copy-Item (Join-Path $root 'sdk') (Join-Path $target 'sdk') -Recurse -Force }
    }
    $manifest.sdkIncluded = [bool]$IncludePrivateReceiver
    $manifest.files = @(Get-ChildItem -LiteralPath $target -Recurse -File | ForEach-Object {
        @{
          path   = $_.FullName.Substring($target.Length + 1).Replace('\', '/')
          bytes  = $_.Length
          sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        }
      })
    [IO.File]::WriteAllText((Join-Path $target 'runtime-manifest.json'), ($manifest | ConvertTo-Json -Depth 6))
    Write-Output "staged media runtime and matching source into publish\$role (private receiver: $([bool]$IncludePrivateReceiver))"
  }
}
else {
  # Public/generic builds must never inherit a previously staged private runtime.
  foreach ($role in @('teacher', 'student')) {
    Remove-Item (Join-Path $native "publish\$role\media-runtime") -Recurse -Force -ErrorAction SilentlyContinue
  }
}
foreach ($role in @('teacher', 'student')) { Test-PublishPrivacy $role }
New-Item -ItemType Directory -Force -Path $dist | Out-Null
if (-not $SkipPublish) {
  foreach ($role in @('teacher', 'student')) {
    Write-Output "checking the published $role core starts and answers hello"
    Test-PackagedCore $role
  }
}
if ($PrepareOnly) { Write-Output "publish trees prepared; installer compilation deferred"; return }
$artifacts = @()
foreach ($role in @('teacher', 'student')) {
  Push-Location $inno
  try {
    $args = @(
      (Join-Path $inno 'uuuclass-setup.iss'),
      "/O$dist",
      "/DRole=$role",
      "/DAppVersion=$Version",
      "/DPublishDir=..\..\publish\$role"
    )
    if ($TestMode) { $args += '/DTestMode=1' }
    & $IsccPath @args
    if ($LASTEXITCODE -ne 0) { throw "Inno Setup build failed for $role" }
  }
  finally {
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
    role     = $role
    product  = $product
    file     = $info.Name
    bytes    = $info.Length
    sha256   = $hash
    version  = $Version
    testMode = [bool]$TestMode
  }
}

$manifest = [ordered]@{
  schema    = 'uuuclass.setup-manifest/1'
  version   = $Version
  builtAt   = (Get-Date).ToUniversalTime().ToString('o')
  artifacts = $artifacts
}
$manifest | ConvertTo-Json -Depth 4 | Set-Content -Path (Join-Path $dist 'setup-manifest.json') -Encoding UTF8
Write-Output ("manifest: {0}" -f (Join-Path $dist 'setup-manifest.json'))
