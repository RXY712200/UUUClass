param([Parameter(Mandatory=$true)][string]$SdkRoot)
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '..')
$nodeExe=(Get-Command node).Source
function Check-Step {if($LASTEXITCODE -ne 0){throw 'Focused B47 validation failed; inspect the named raw log'}}
try {
  New-Item -ItemType Directory -Force evidence/b47 | Out-Null
  & ./scripts/build-receiver.ps1 -SdkRoot $SdkRoot > evidence/b47/receiver-build.log 2>&1
  Check-Step
  & $nodeExe --test tests/*.test.mjs > evidence/b47/unit-final.log 2>&1
  Check-Step
  & $nodeExe tests/s3-startup-regression.mjs > evidence/b47/startup-test.log 2> evidence/b47/startup-test-error.log
  Check-Step
  $previousPath=$env:PATH;$previousMode=$env:UUUB_RUNTIME_MODE;$previousRoot=$env:UUUB_MEDIA_RUNTIME_ROOT;$previousOverride=$env:UUUB_FFMPEG
  try {
    $env:UUUB_RUNTIME_MODE='shipping';$env:UUUB_MEDIA_RUNTIME_ROOT=Join-Path (Get-Location) '.local/media-runtime-candidate';$env:PATH="$env:SystemRoot/System32;$env:SystemRoot"
    Remove-Item Env:UUUB_FFMPEG -ErrorAction SilentlyContinue
    & $nodeExe tests/rtc-native-regression.mjs > evidence/b47/rtc-test.log 2> evidence/b47/rtc-test-error.log
    Check-Step
    & $nodeExe tests/shipping-runtime.mjs > evidence/b47/shipping-test.log 2> evidence/b47/shipping-test-error.log
    Check-Step
  } finally {$env:PATH=$previousPath;$env:UUUB_RUNTIME_MODE=$previousMode;$env:UUUB_MEDIA_RUNTIME_ROOT=$previousRoot;$env:UUUB_FFMPEG=$previousOverride}
  Write-Output 'PASS: focused B47 build/unit/startup/native receiver/shipping runtime checks; no room join or owner-display capture'
} finally {Pop-Location}
