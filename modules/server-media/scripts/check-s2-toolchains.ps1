# Report S.2 toolchain availability without touching credentials or joining a room.

$ErrorActionPreference = "Continue"
$vcVars = "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
$sdkCandidates = @(
    (Join-Path $PSScriptRoot "..\..\..\..\sdk-cache\volcengine-rtc\VolcEngineRTC_Windows_3.60.107.2100_x64\VolcEngineRTC_Windows_3.60.107.2100\VolcEngineRTC")
)

Write-Output "Windows SDK/compiler:"
if (Test-Path $vcVars) {
    cmd /c "`"$vcVars`" >nul && cl 2>&1" | Select-Object -First 1
} else {
    Write-Output "MSVC vcvars64.bat missing: $vcVars"
}

Write-Output "Windows RTC SDK candidates:"
foreach ($candidate in $sdkCandidates) {
    if (Test-Path (Join-Path $candidate "include\bytertc_engine.h")) {
        Write-Output "found: $candidate"
    } else {
        Write-Output "missing: $candidate"
    }
}

Write-Output "FFmpeg:"
$ffmpeg = Get-Command ffmpeg.exe -ErrorAction SilentlyContinue
if ($ffmpeg) { Write-Output $ffmpeg.Source } else { Write-Output "missing" }

Write-Output "Linux:"
if (Get-Command wsl.exe -ErrorAction SilentlyContinue) {
    $wsl = wsl.exe -l -q 2>&1
    if ($LASTEXITCODE -eq 0) { Write-Output $wsl } else { Write-Output "WSL present but no usable distro" }
} else {
    Write-Output "WSL missing"
}
