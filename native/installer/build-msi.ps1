# Builds the complete role-specific packages from a clean stage:
#   1. stage the authoritative portable modules into native/core/app
#   2. publish the native client as normal multi-file self-contained win-x64
#   3. harvest the actual published file tree into WiX components
#   4. build the teacher and student MSI with WiX 5
#   5. build the complete offline Setup.exe bundle per role when the official
#      prerequisite payloads are present (see fetch-prereqs.ps1)
#
# Usage: pwsh -File native/installer/build-msi.ps1 [-SkipStage] [-SkipBundle] [-DotnetRoot <dir>]
param(
  [switch]$SkipStage,
  [switch]$SkipBundle,
  # Directory containing dotnet.exe and tools\wix.exe. Defaults to
  # UUUCLASS_DOTNET_ROOT, then DOTNET_ROOT, then the developer-local path.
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

$prereqDir = Join-Path $here 'prereq'
$vcRedist = Join-Path $prereqDir 'VC_redist.x64.exe'
$webView2 = Join-Path $prereqDir 'MicrosoftEdgeWebView2RuntimeInstallerX64.exe'
$havePrereqs = (Test-Path $vcRedist) -and (Test-Path $webView2)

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
    Write-Output "bundle skipped for ${role}: missing official prerequisite payloads (run native/installer/fetch-prereqs.ps1)"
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
    -d "MsiPath=$msi" -o $setup -nologo
  $bundleExit = $LASTEXITCODE
  Pop-Location
  if ($bundleExit -ne 0) { throw "bundle build failed for $role" }
  $setupInfo = Get-Item $setup
  $setupHash = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLowerInvariant()
  Write-Output "$role Setup: $($setupInfo.FullName) $($setupInfo.Length) bytes sha256=$setupHash"
}
