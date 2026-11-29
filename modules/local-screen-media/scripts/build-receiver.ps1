param([Parameter(Mandatory=$true)][string]$SdkRoot)
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
  $sdk=(Resolve-Path -LiteralPath $SdkRoot).Path
  if(-not (Test-Path -LiteralPath "$sdk/include/bytertc_engine.h")){throw 'External Windows SDK headers not found'}
  New-Item -ItemType Directory -Force .local/receiver | Out-Null
  $vswhere='C:/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe'
  $vs=& $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
  if(-not $vs){throw 'MSVC x64 toolchain unavailable'}
  $batch=Join-Path (Get-Location) '.local/receiver/build.cmd'
  $command=@"
@echo off
call "$vs\VC\Auxiliary\Build\vcvars64.bat"
if errorlevel 1 exit /b 1
cl /nologo /std:c++20 /EHsc /W4 /utf-8 /MT /O2 /I"$sdk\include" src\rtc_receiver.cpp /Fo.local\receiver\rtc_receiver.obj /Fe.local\receiver\rtc-receiver.exe /link /LIBPATH:"$sdk\lib\x64" VolcEngineRTC.lib bcrypt.lib delayimp.lib /DELAYLOAD:VolcEngineRTC.dll
"@
  [IO.File]::WriteAllText($batch,$command)
  & cmd.exe /c $batch
  if($LASTEXITCODE -ne 0){throw 'Native RTC receiver compile/link failed'}
} finally {Pop-Location}
