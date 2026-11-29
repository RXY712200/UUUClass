# Build the S.2 harness with MSVC against the pinned Windows SDK.
#
# Usage:
#   pwsh -File scripts/build-s2-windows.ps1 -SdkRoot <...\VolcEngineRTC> -Config <...\s2-live.env>
#
# The script does not join a room. It compiles/links and runs the local config
# parser. It fails if the compiler, SDK library, DLL or local config is missing.

param(
    [Parameter(Mandatory = $true)][string]$SdkRoot,
    [Parameter(Mandatory = $true)][string]$Config,
    [string]$VcVars = "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
)

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$include = Join-Path $SdkRoot "include"
$libDir = Join-Path $SdkRoot "lib\x64"
$binDir = Join-Path $SdkRoot "bin\x64"
$source = Join-Path $root "src\s2_rtc_probe.cpp"
$outDir = Join-Path $root "evidence\build"
$out = Join-Path $outDir "s2_rtc_probe.exe"

foreach ($path in @($VcVars, $include, $libDir, $binDir, $source, $Config)) {
    if (-not (Test-Path $path)) { throw "missing required path: $path" }
}
if (-not (Test-Path (Join-Path $libDir "VolcEngineRTC.lib"))) { throw "missing VolcEngineRTC.lib" }
if (-not (Test-Path (Join-Path $binDir "VolcEngineRTC.dll"))) { throw "missing VolcEngineRTC.dll" }

New-Item -ItemType Directory -Force $outDir | Out-Null
$command = "`"$VcVars`" >nul && cl /nologo /DWIN32 /std:c++17 /EHsc /MD /I `"$include`" `"$source`" /link /LIBPATH:`"$libDir`" VolcEngineRTC.lib /OUT:`"$out`""
cmd /c $command
if ($LASTEXITCODE -ne 0) { throw "MSVC build failed with exit $LASTEXITCODE" }

# Loader-only check: the executable imports VolcEngineRTC.dll; --check does not
# create an engine or join a room.
$env:PATH = "$binDir;$env:PATH"
& $out --check --config $Config
if ($LASTEXITCODE -ne 0) { throw "local config check failed with exit $LASTEXITCODE" }
Write-Host "offline build/load/config check passed: $out"
Write-Host "live execution is NOT authorized by this script."
