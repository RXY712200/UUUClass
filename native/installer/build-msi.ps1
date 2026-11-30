# Builds the complete role-specific MSI packages from a clean stage:
#   1. stage the authoritative portable modules into native/core/app
#   2. publish the native client as normal multi-file self-contained win-x64
#   3. harvest the actual published file tree into WiX components
#   4. build teacher and student MSI with WiX 5
#
# Usage: pwsh -File native/installer/build-msi.ps1 [-SkipStage] [-DotnetRoot <dir>]
param(
  [switch]$SkipStage,
  # Directory containing dotnet.exe and tools\wix.exe. Defaults to the
  # DOTNET_ROOT environment variable, then the developer-local install path.
  [string]$DotnetRoot = ''
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$native = Split-Path -Parent $here
$repo = Split-Path -Parent $native
if (-not $DotnetRoot) {
  if ($env:UUUCLASS_DOTNET_ROOT) { $DotnetRoot = $env:UUUCLASS_DOTNET_ROOT }
  elseif ($env:DOTNET_ROOT) { $DotnetRoot = $env:DOTNET_ROOT }
  else { $DotnetRoot = 'D:\dotnet10' }
}
$env:Path = "$DotnetRoot;$DotnetRoot\tools;" + $env:Path
$node = if (Test-Path (Join-Path $native 'core\node.exe')) { Join-Path $native 'core\node.exe' } else { 'node' }
$dotnet = Join-Path $DotnetRoot 'dotnet.exe'
$wix = Join-Path $DotnetRoot 'tools\wix.exe'
if (-not (Test-Path $dotnet)) { throw "dotnet not found at $dotnet (set -DotnetRoot)" }
if (-not (Test-Path $wix)) { throw "wix not found at $wix (install the pinned local tool)" }

if (-not $SkipStage) {
  & $node (Join-Path $native 'stage-core.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'core staging failed' }
}

foreach ($role in @('teacher', 'student')) {
  $out = Join-Path $native "publish\$role"
  if (Test-Path $out) { Remove-Item $out -Recurse -Force }
  & $dotnet publish (Join-Path $native 'UUUClass.Native\UUUClass.Native.csproj') -c Release "-p:Role=$role" -o $out -v q --nologo
  if ($LASTEXITCODE -ne 0) { throw "publish failed for $role" }
  $group = "$($role.Substring(0,1).ToUpper())$($role.Substring(1))Files"
  $fragment = Join-Path $here "$role.files.wxs"
  & $node (Join-Path $here 'harvest.mjs') $out $fragment $group
  if ($LASTEXITCODE -ne 0) { throw "harvest failed for $role" }
  $msi = Join-Path $native "dist\UUUCLASS-Native-$role-x64.msi"
  New-Item -ItemType Directory -Path (Split-Path -Parent $msi) -Force | Out-Null
  & $wix build (Join-Path $here "$role.wxs") $fragment -arch x64 -o $msi -bindpath $here -ext WixToolset.UI.wixext -nologo
  if ($LASTEXITCODE -ne 0) { throw "wix build failed for $role" }
  $info = Get-Item $msi
  $hash = (Get-FileHash $msi -Algorithm SHA256).Hash.ToLowerInvariant()
  Write-Output "$role MSI: $($info.FullName) $($info.Length) bytes sha256=$hash"
}


