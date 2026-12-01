# Bounded verification of the delivered role installers (Inno Setup).
#
# These are source/artifact assertions, not a substitute for a real elevated
# install. The elevated install / upgrade / uninstall scenario is executed
# separately on an interactive desktop per PROJECT_ROADMAP §284.

param(
  [string]$Dist = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'native\dist')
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

$manifestPath = Join-Path $Dist 'setup-manifest.json'
Assert (Test-Path $manifestPath) 'setup manifest exists'
if (Test-Path $manifestPath) {
  $manifest = Get-Content $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
  Assert ($manifest.artifacts.Count -eq 2) 'manifest lists both roles'
  foreach ($artifact in $manifest.artifacts) {
    $file = Join-Path $Dist $artifact.file
    Assert (Test-Path $file) "artifact exists: $($artifact.file)"
    if (Test-Path $file) {
      Assert ((Get-Item $file).Length -gt 90MB) "artifact is a full role payload: $($artifact.file)"
      $hash = (Get-FileHash $file -Algorithm SHA256).Hash.ToLowerInvariant()
      Assert ($hash -eq $artifact.sha256) "recorded SHA-256 matches: $($artifact.file)"
      $version = (Get-Item $file).VersionInfo
      Assert ($version.ProductName -like '*UUU课堂*') "Setup version info is Chinese: $($artifact.file)"
      Assert ($version.ProductVersion -like '0.2*') "Setup version info carries the release version: $($artifact.file)"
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

if ($failures.Count -gt 0) {
  throw ("installer verification failed:`n - " + ($failures -join "`n - "))
}
Write-Output 'all installer assertions passed'
