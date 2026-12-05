# Bounded verification of the delivered role installers (Inno Setup).
#
# These are source/artifact assertions, not a substitute for a real elevated
# install. The elevated install / upgrade / uninstall scenario is executed
# separately on an interactive desktop per PROJECT_ROADMAP §284.

param(
  [string]$Dist = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'native\dist'),
  [string]$Version = '',
  [switch]$AllowPrivateReceiver
)
$ErrorActionPreference = 'Stop'
$failures = New-Object System.Collections.Generic.List[string]

function Assert([bool]$condition, [string]$message) {
  if ($condition) { Write-Output "ok   $message" }
  else { $failures.Add($message); Write-Output "FAIL $message" }
}

$issPath = Join-Path $PSScriptRoot 'inno\uuuclass-setup.iss'
$iss = Get-Content $issPath -Raw -Encoding UTF8

Assert ($iss -match '运行 \{#ProductName\}') 'completion page exposes a Launch option'
Assert ($iss -match 'WizardSilent') 'silent update launch is separated from the interactive checkbox'
Assert ($iss -match 'runasoriginaluser') 'launch action runs as the original unelevated user'
Assert ($iss -match '\{autopf\}\\UUUCLASS\\') 'production default directory is Program Files\UUUCLASS'
Assert ($iss -notmatch 'WebView2RuntimeInstaller') 'WebView2 runtime is not bundled'
Assert ($iss -match 'PrivilegesRequired=admin') 'production installer requests standard UAC'
Assert ($iss -match 'UUU课堂（教师端）') 'teacher Chinese product name present'
Assert ($iss -match 'UUU课堂（学生端）') 'student Chinese product name present'
Assert ($iss -match 'TestMode == "1"') 'fixture builds are isolated from production identity'

$expectedVersion = if ($Version) { $Version } else { '1.0.0' }
$manifestPath = Join-Path $Dist 'setup-manifest.json'
Assert (Test-Path $manifestPath) 'setup manifest exists'
if (Test-Path $manifestPath) {
  $manifest = Get-Content $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
  $expectedVersion = if ($Version) { $Version } elseif ($manifest.version) { [string]$manifest.version } else { $expectedVersion }
  Assert ($manifest.artifacts.Count -eq 2) 'manifest lists both roles'
  foreach ($artifact in $manifest.artifacts) {
    $file = Join-Path $Dist $artifact.file
    Assert (Test-Path $file) "artifact exists: $($artifact.file)"
    if (Test-Path $file) {
      Assert ((Get-Item $file).Length -gt 90MB) "artifact is a full role payload: $($artifact.file)"
      $hash = (Get-FileHash $file -Algorithm SHA256).Hash.ToLowerInvariant()
      Assert ($hash -eq $artifact.sha256) "recorded SHA-256 matches: $($artifact.file)"
      $fileVersion = (Get-Item $file).VersionInfo
      Assert ($fileVersion.ProductName -like '*UUU课堂*') "Setup version info is Chinese: $($artifact.file)"
      Assert ($fileVersion.ProductVersion -like ($expectedVersion + '*')) "Setup version info carries the release version: $($artifact.file)"
    }
  }
  Assert (($manifest.artifacts | ForEach-Object { $_.product }) -contains 'UUU课堂（教师端）') 'teacher product name recorded'
  Assert (($manifest.artifacts | ForEach-Object { $_.product }) -contains 'UUU课堂（学生端）') 'student product name recorded'
}

# The staged core must really load its archive/compression dependency chain.
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$coreApp = Join-Path $repo 'native\core\app'
Assert (Test-Path (Join-Path $coreApp 'node_modules\jszip')) 'staged jszip exists'
Assert (Test-Path (Join-Path $coreApp 'node_modules\setimmediate')) 'staged setimmediate exists'
Assert (Test-Path (Join-Path $coreApp 'node_modules\lazystream\node_modules\readable-stream')) 'nested readable-stream is staged'

# Delivered payload checks (publish tree is exactly what Inno packages).
foreach ($role in @('teacher','student')) {
  $exe = Join-Path $repo "native\publish\$role\UUUClass.Native.exe"
  Assert (Test-Path $exe) "published $role executable exists"
  if (Test-Path $exe) {
    $info = (Get-Item $exe).VersionInfo
    Assert ($info.FileVersion -like ($expectedVersion + '*')) "published $role executable carries version $expectedVersion (got $($info.FileVersion))"
    $roleName = if ($role -eq 'teacher') { 'Teacher' } else { 'Student' }
    Assert ($info.ProductName -like ('*' + $roleName + '*')) "published $role executable carries the $roleName role"
  }
}
$forbiddenNames = @('server-profiles.json','owner.uuuconfig','host.uuuconfig','maintenance.json','classroom.json','id_ed25519','update-keys','owner-local-profile','owner-password.cjs','owner-verifier.cjs')
$forbiddenExtensions = @('.uuuconfig','.pem','.key','.crt','.p12','.pfx','.env','.log','.bin')
foreach ($role in @('teacher','student')) {
  $dir = Join-Path $repo "native\publish\$role"
  if (-not (Test-Path $dir)) { continue }
  $violations = New-Object System.Collections.Generic.List[string]
  foreach ($file in Get-ChildItem $dir -Recurse -File) {
    $rel = $file.FullName.Substring($dir.Length + 1)
    foreach ($name in $forbiddenNames) { if ($rel.IndexOf($name, [StringComparison]::OrdinalIgnoreCase) -ge 0) { $violations.Add("name:$rel"); break } }
    if ($forbiddenExtensions -contains $file.Extension.ToLowerInvariant()) { $violations.Add("ext:$rel"); continue }
    if (($file.Length -le 2MB) -and (@('.js','.cjs','.mjs','.json','.txt','.md','.html','.css','.yml','.yaml','.ps1') -contains $file.Extension.ToLowerInvariant())) {
      $text = Get-Content $file.FullName -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
      if ($text -and ($text -match 'owner\.uuuconfig') -and ($rel -ne 'core\provisioning.cjs')) { $violations.Add("marker:$rel") }
    }
  }
  Assert ($violations.Count -eq 0) ("no owner configuration or test data in $role payload" + $(if ($violations.Count) { ': ' + (($violations | Select-Object -First 3) -join ', ') } else { '' }))
}

# Optional staged media runtime: when the owner builds with -MediaRuntimeRoot the
# publish trees must carry a valid LGPL capture runtime and no private SDK by default.
$runtimeManifest = Join-Path $repo 'native\publish\teacher\media-runtime\runtime-manifest.json'
if (Test-Path $runtimeManifest) {
  $runtime = Get-Content $runtimeManifest -Raw -Encoding UTF8 | ConvertFrom-Json
  Assert ($runtime.profile -eq 'lgpl-mf') 'staged media runtime uses the lgpl-mf profile'
  Assert ($runtime.gpl -ne $true -and $runtime.nonfree -ne $true) 'staged media runtime has no GPL/nonfree parts'
  Assert ($runtime.encoders -contains 'h264_mf_software') 'staged media runtime carries the allowed encoder'
  foreach ($required in @('ffmpeg/bin/ffmpeg.exe','native/surface.exe')) {
    Assert (Test-Path (Join-Path $repo "native\publish\teacher\media-runtime\$required")) "staged media runtime file: $required"
    Assert (Test-Path (Join-Path $repo "native\publish\student\media-runtime\$required")) "staged student media runtime file: $required"
  }
  if (-not $AllowPrivateReceiver) {
    Assert (-not (Test-Path (Join-Path $repo 'native\publish\teacher\media-runtime\sdk'))) 'private SDK is not staged by default'
    Assert (-not (Test-Path (Join-Path $repo 'native\publish\teacher\media-runtime\native\rtc-receiver.exe'))) 'vendor receiver is not staged by default'
  } else {
    foreach ($role in @('teacher','student')) {
      $runtimeRoot = Join-Path $repo "native\publish\$role\media-runtime"
      Assert (Test-Path -LiteralPath (Join-Path $runtimeRoot 'native\rtc-receiver.exe') -PathType Leaf) "$role private receiver is staged"
      $sdkDlls = @(Get-ChildItem -LiteralPath (Join-Path $runtimeRoot 'sdk') -Recurse -File -Filter 'VolcEngineRTC.dll' -ErrorAction SilentlyContinue)
      Assert ($sdkDlls.Count -gt 0) "$role private RTC SDK is staged"
      $roleManifest = Get-Content -LiteralPath (Join-Path $runtimeRoot 'runtime-manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
      Assert ($roleManifest.sdkIncluded -eq $true) "$role manifest records private SDK inclusion"
      foreach ($entry in $roleManifest.files) {
        $payload = Join-Path $runtimeRoot $entry.path
        Assert ((Test-Path -LiteralPath $payload -PathType Leaf) -and
          (Get-FileHash -LiteralPath $payload -Algorithm SHA256).Hash -eq $entry.sha256) "$role runtime hash: $($entry.path)"
      }
    }
  }
}
if ($failures.Count -gt 0) {
  throw ("installer verification failed:`n - " + ($failures -join "`n - "))
}
Write-Output 'all installer assertions passed'
