# Builds the complete role-specific packages from a clean stage:
#   1. stage the authoritative portable modules into native/core/app
#   2. publish the native client as normal multi-file self-contained win-x64
#   3. harvest the actual published file tree into WiX components
#   4. build the teacher and student MSI with WiX 5
#   5. build the complete offline Setup.exe bundle per role when the official
#      prerequisite payloads are present (see fetch-prereqs.ps1)
#
# Usage:
#   pwsh -File native/installer/build-msi.ps1 [-SkipStage] [-SkipBundle]
#        [-DotnetRoot <dir containing dotnet.exe>] [-WixPath <wix.exe>]
#
# Tool resolution: an explicit -DotnetRoot (or UUUCLASS_DOTNET_ROOT / DOTNET_ROOT)
# is used when it contains dotnet.exe; otherwise the dotnet and wix found on PATH
# are used, so CI and owner machines do not need a fixed drive layout.
param(
  [switch]$SkipStage,
  [switch]$SkipBundle,
  [string]$DotnetRoot = '',
  [string]$WixPath = ''
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$native = Split-Path -Parent $here
$repo = Split-Path -Parent $native
if (-not $DotnetRoot) {
  if ($env:UUUCLASS_DOTNET_ROOT) { $DotnetRoot = $env:UUUCLASS_DOTNET_ROOT }
  elseif ($env:DOTNET_ROOT) { $DotnetRoot = $env:DOTNET_ROOT }
  elseif (Test-Path 'D:\dotnet10\dotnet.exe') { $DotnetRoot = 'D:\dotnet10' }
}
$dotnet = if ($DotnetRoot -and (Test-Path (Join-Path $DotnetRoot 'dotnet.exe'))) { Join-Path $DotnetRoot 'dotnet.exe' } else { 'dotnet' }
if (-not $WixPath) {
  $candidate = if ($DotnetRoot) { Join-Path $DotnetRoot 'tools\wix.exe' } else { '' }
  $WixPath = if ($candidate -and (Test-Path $candidate)) { $candidate } else { 'wix' }
}
if ($DotnetRoot) { $env:Path = "$DotnetRoot;$DotnetRoot\tools;" + $env:Path }
$node = if (Test-Path (Join-Path $native 'core\node.exe')) { Join-Path $native 'core\node.exe' } else { 'node' }
try { & $dotnet --version | Out-Null } catch { throw "dotnet is not runnable: $dotnet (set -DotnetRoot or PATH)" }
$wixVersion = & $WixPath --version 2>$null
if (-not $wixVersion) { throw "wix is not runnable: $WixPath (install the pinned local tool)" }
Write-Output "dotnet=$dotnet wix=$WixPath ($wixVersion)"
$wix = $WixPath
if (-not $SkipStage) {
  & $node (Join-Path $native 'stage-core.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'core staging failed' }
}

$prereqDir = Join-Path $here 'prereq'
$vcRedist = Join-Path $prereqDir 'VC_redist.x64.exe'
# WebView2 is deliberately not bundled; only the VC++ runtime payload is required.
$havePrereqs = Test-Path $vcRedist
$baProject = Join-Path $here 'ba\UuuClassSetupBa.csproj'
$baExe = Join-Path $here 'ba\bin\Release\net48\win-x64\UUUClass.Setup.Ba.exe'
if (-not $SkipBundle) {
  & $dotnet build $baProject -c Release -v q --nologo
  if ($LASTEXITCODE -ne 0) { throw 'setup bootstrapper build failed' }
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

  if ($SkipBundle) { continue }
  if (-not $havePrereqs) {
    Write-Output "bundle skipped for ${role}: missing VC++ prerequisite payload (run native/installer/fetch-prereqs.ps1)"
    continue
  }
  $setup = Join-Path $native "dist\UUUCLASS-Native-Setup-$role-x64.exe"
  $bundleUpgrade = if ($role -eq 'teacher') { '{7C4C1F3B-9A21-4B0E-9E7B-1B6C1A0B1001}' } else { '{7C4C1F3B-9A21-4B0E-9E7B-1B6C1A0B1002}' }
  $productName = if ($role -eq 'teacher') { 'UUUCLASS Teacher' } else { 'UUUCLASS Student' }
  $folderName = if ($role -eq 'teacher') { 'UUUCLASS Teacher' } else { 'UUUCLASS Student' }
  $iconFile = Join-Path $here '..\UUUClass.Native\app.ico'
  # Bundle payload paths are relative to the project directory.
  Push-Location $here
  & $wix build (Join-Path $here 'bundle.wxs') `
    -ext WixToolset.Util.wixext -ext WixToolset.BootstrapperApplications.wixext `
    -d "ProductName=$productName" -d "Version=0.2.0" -d "InstallFolderName=$folderName" `
    -d "BundleUpgradeCode=$bundleUpgrade" -d "IconFile=$iconFile" `
    -d "BaExe=$baExe" -d "MsiPath=$msi" -o $setup -nologo
  $bundleExit = $LASTEXITCODE
  Pop-Location
  if ($bundleExit -ne 0) { throw "bundle build failed for $role" }
  $setupInfo = Get-Item $setup
  $setupHash = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLowerInvariant()
  Write-Output "$role Setup: $($setupInfo.FullName) $($setupInfo.Length) bytes sha256=$setupHash"
}
