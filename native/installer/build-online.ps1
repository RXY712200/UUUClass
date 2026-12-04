param(
 [string]$Version='1.0.0',
 [string]$NextFixtureVersion='1.0.1',
 [string]$IsccPath='D:\UUUClass\.local\section303-recovery\inno\tools\ISCC.exe',
 [string]$DotnetPath='D:\dotnet10\dotnet.exe',
 [string]$MediaRuntimeRoot='',
 [string]$MaintenanceFile='',
 [Parameter(Mandatory=$true)][string]$ChannelFile,
 [Parameter(Mandatory=$true)][string]$SigningKeyFile,
 [Parameter(Mandatory=$true)][string]$OutputDirectory,
 [switch]$FixtureOnly,
 [switch]$IncludePrivateReceiver
)
$ErrorActionPreference='Stop'
$repo=Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$out=[IO.Path]::GetFullPath($OutputDirectory)
$channel=Get-Content -LiteralPath $ChannelFile -Raw | ConvertFrom-Json
if ([bool]$channel.fixtureOnly -ne [bool]$FixtureOnly) { throw 'Fixture channel/build identity mismatch' }
if ($IncludePrivateReceiver -and (-not $FixtureOnly -or -not $channel.privateTrial)) { throw 'Restricted trial assets require an explicit isolated private trial channel' }
if (-not $channel.publicKeyPem) { throw 'An authorized publisher key or isolated fixture key is required for a signed payload build' }
& node -e 'const fs=require("fs"),c=require("crypto");const channel=JSON.parse(fs.readFileSync(process.argv[1]));const key=c.createPrivateKey(fs.readFileSync(process.argv[2]));const pub=c.createPublicKey(channel.publicKeyPem);if(key.asymmetricKeyType!=="ed25519"||pub.asymmetricKeyType!=="ed25519"||!c.createPublicKey(key).export({type:"spki",format:"der"}).equals(pub.export({type:"spki",format:"der"})))throw Error("Signing key does not match the authorized channel");' ([IO.Path]::GetFullPath($ChannelFile)) ([IO.Path]::GetFullPath($SigningKeyFile))
if($LASTEXITCODE -ne 0){throw 'Signing trust preflight failed'}

New-Item -ItemType Directory -Path $out -Force | Out-Null
$bootstrap=Join-Path $out 'bootstrap-runtime'
& node (Join-Path $repo 'packaging\windows\build-bootstrap.cjs') $repo $bootstrap ([IO.Path]::GetFullPath($ChannelFile))
if($LASTEXITCODE -ne 0){throw 'Bootstrap preparation failed'}
$setups=Join-Path $out 'online-installers'
New-Item -ItemType Directory -Path $setups -Force | Out-Null
foreach($role in @('teacher','student')){
 $compilerArgs=@((Join-Path $PSScriptRoot 'inno\uuuclass-setup.iss'),"/O$setups",'/DOnline=1',"/DRole=$role","/DAppVersion=$Version","/DBootstrapDir=$bootstrap")
 if($FixtureOnly){$compilerArgs+='/DTestMode=1'}
 & $IsccPath @compilerArgs
 if($LASTEXITCODE -ne 0){throw "Online bootstrap compilation failed: $role"}
}
$versions=@($Version)
if($FixtureOnly -and $NextFixtureVersion){$versions+=,$NextFixtureVersion}
foreach($v in $versions){
 $params=@{Version=$v;IsccPath=$IsccPath;DotnetPath=$DotnetPath;PrepareOnly=$true;MediaRuntimeRoot=$MediaRuntimeRoot;OutputDirectory=(Join-Path $out 'not-used-offline')}
 if($IncludePrivateReceiver){$params.IncludePrivateReceiver=$true}
 if($FixtureOnly){$params.TestMode=$true}
 & (Join-Path $PSScriptRoot 'build-setup.ps1') @params
 if(-not $?){throw 'Role publication failed'}
 # Inject only the public channel into build output, never a private key or owner profile.
 foreach($role in @('teacher','student')){Copy-Item -LiteralPath $ChannelFile -Destination (Join-Path $repo "native\publish\$role\core\update-defaults.json") -Force}
 if($MaintenanceFile){
  foreach($role in @('teacher','student')){
   $assets=Join-Path $repo "native\publish\$role\core\runtime-assets"
   New-Item -ItemType Directory -Force -Path $assets | Out-Null
   Copy-Item -LiteralPath $MaintenanceFile -Destination (Join-Path $assets 'maintenance-init.json') -Force
  }
 }
 $release=Join-Path $out "releases\v$v"
 $env:UUUCLASS_COMPONENT_TEST=if($FixtureOnly){'1'}else{'0'}
 $env:UUUCLASS_PRIVATE_TRIAL=if($IncludePrivateReceiver){'1'}else{'0'}
 & node (Join-Path $repo 'packaging\windows\build-components.cjs') (Join-Path $repo 'native\publish\teacher') (Join-Path $repo 'native\publish\student') $release $v ([IO.Path]::GetFullPath($SigningKeyFile)) $setups
 if($LASTEXITCODE -ne 0){throw 'Signed component generation failed'}
}
Write-Output "Online installers and signed component releases prepared locally: $out"
