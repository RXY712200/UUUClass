# Verify the extracted SDK layout and the encoded-video API surface.
# Does not load, run or join any RTC room.
#
# Usage:
#   pwsh -File scripts/check-sdk.ps1 -LinuxServerSdk <extracted-server-root> `
#       -WindowsSdk <extracted-windows-root>

param(
    [Parameter(Mandatory = $true)][string]$LinuxServerSdk,
    [string]$WindowsSdk
)

$ErrorActionPreference = "Stop"

$requiredHeaders = @(
    "include\bytertc_engine.h",
    "include\rtc\bytertc_video_defines.h",
    "include\rtc\bytertc_video_frame.h"
)
$requiredApis = @(
    "pushExternalEncodedVideoFrame",
    "setExternalVideoEncoderEventHandler",
    "setVideoSourceType",
    "buildEncodedVideoFrame",
    "kVideoSourceTypeEncodedWithoutAutoSimulcast",
    "onRequestKeyFrame",
    "createRTCEngineMulti"
)

foreach ($header in $requiredHeaders) {
    $path = Join-Path $LinuxServerSdk $header
    if (-not (Test-Path $path)) { throw "missing header: $path" }
    Write-Host "header ok: $header"
}

$headers = Get-ChildItem (Join-Path $LinuxServerSdk "include") -Recurse -Filter *.h
foreach ($api in $requiredApis) {
    $matches = $headers | Select-String -SimpleMatch $api
    if (-not $matches) { throw "missing API token in headers: $api" }
    Write-Host "api ok: $api ($($matches.Count) mentions)"
}

if ($WindowsSdk) {
    $winHeaders = Get-ChildItem (Join-Path $WindowsSdk "include") -Recurse -Filter *.h
    foreach ($api in $requiredApis) {
        if (-not ($winHeaders | Select-String -SimpleMatch $api)) {
            throw "missing Windows API token: $api"
        }
    }
    $dll = Get-ChildItem $WindowsSdk -Recurse -Filter VolcEngineRTC.dll | Select-Object -First 1
    if (-not $dll) { throw "missing Windows VolcEngineRTC.dll" }
    Write-Host "windows dll ok: $($dll.FullName)"
}

Write-Host "SDK layout/API verification passed. This is not a runtime or media-success test."
