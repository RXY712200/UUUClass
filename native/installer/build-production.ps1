param(
 [string]$Version='1.4.3',
 [string]$OutputRoot='D:\UUUClass-Releases\1.4.3',
 [string]$SigningKeyFile='D:\UUUClass-ReleaseKeys\release-private.pem',
 [string]$MediaRuntimeRoot='D:\Teacher\media-runtime',
 [string]$IsccPath='D:\UUUClass\.local\section303-recovery\inno\tools\ISCC.exe',
 [string]$DotnetPath='D:\dotnet10\dotnet.exe',
 [string]$PrivateRuntimeBundle='',
 [string]$PrivateOwnerPasswordFile='D:\UUUClass-Private\owner-password.cjs'
)
$ErrorActionPreference='Stop'
$repo=Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$out=[IO.Path]::GetFullPath($OutputRoot)
$work=Join-Path $repo ".local\production-$Version"
$channel=Join-Path $repo 'native\core\update-defaults.json'
# One publication of each role is shared by online payloads and offline setups.
& (Join-Path $PSScriptRoot 'build-online.ps1') -Version $Version -ChannelFile $channel -SigningKeyFile $SigningKeyFile -OutputDirectory $work -MediaRuntimeRoot $MediaRuntimeRoot -IsccPath $IsccPath -DotnetPath $DotnetPath
if(-not $?){throw 'Production preparation failed'}
$upload=Join-Path $out 'AtomGit-Upload'
$offline=Join-Path $out 'Offline-Backup'
New-Item -ItemType Directory -Force -Path $upload,$offline,(Join-Path $out 'Evidence') | Out-Null
Copy-Item -Path (Join-Path $work "releases\v$Version\*") -Destination $upload -Force
foreach($role in @('teacher','student')){
 $manifest=Join-Path $upload "UUUCLASS-$Version-$role-x64.components.json"
 Copy-Item -LiteralPath $manifest -Destination (Join-Path $repo "native\publish\$role\.uuuclass-components.json") -Force
 & $IsccPath (Join-Path $PSScriptRoot 'inno\uuuclass-setup.iss') "/O$offline" "/DRole=$role" "/DAppVersion=$Version" "/DPublishDir=$(Join-Path $repo "native\publish\$role")"
 if($LASTEXITCODE -ne 0){throw "Offline compilation failed: $role"}
}
if($PrivateOwnerPasswordFile){
 if(-not (Test-Path -LiteralPath $PrivateOwnerPasswordFile -PathType Leaf)){throw 'Private owner password missing'}
 & node -e 'const value=require(process.argv[1]);if(typeof value!=="string"||!value.length)throw Error("Private owner password module must export a nonempty string")' ([IO.Path]::GetFullPath($PrivateOwnerPasswordFile))
 if($LASTEXITCODE -ne 0){throw 'Private owner password module invalid'}
 $privateOut=Join-Path $out 'Private-Offline'
 New-Item -ItemType Directory -Force -Path $privateOut | Out-Null
 foreach($role in @('teacher','student')){
  $assets=Join-Path $repo "native\publish\$role\core\runtime-assets"
  $bundle=Join-Path $assets 'offline.uuuruntime'
  if($PrivateRuntimeBundle){Copy-Item -LiteralPath $PrivateRuntimeBundle -Destination $bundle}
  $ownerPassword=Join-Path $repo "native\publish\$role\core\app\owner-password.cjs"
  Copy-Item -LiteralPath $PrivateOwnerPasswordFile -Destination $ownerPassword -Force
  try {
   & $IsccPath (Join-Path $PSScriptRoot 'inno\uuuclass-setup.iss') "/O$privateOut" "/DRole=$role" "/DAppVersion=$Version" "/DPublishDir=$(Join-Path $repo "native\publish\$role")"
   if($LASTEXITCODE -ne 0){throw "Private offline compilation failed: $role"}
  } finally {if($PrivateRuntimeBundle){Remove-Item -LiteralPath $bundle -Force};Remove-Item -LiteralPath $ownerPassword -Force}
 }
}
$source=& git -C $repo rev-parse HEAD
$inventory=Get-ChildItem -LiteralPath $out -Recurse -File | Where-Object {$_.DirectoryName -notlike '*\Evidence*'} | ForEach-Object {
 @{file=$_.FullName.Substring($out.Length+1);bytes=$_.Length;sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()}
}
@{sourceRevision=$source;version=$Version;privateKeyIncluded=$false;files=@($inventory)} | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $out 'Evidence\delivery.json') -Encoding utf8
Write-Output "Production assets prepared, not published: $out"
