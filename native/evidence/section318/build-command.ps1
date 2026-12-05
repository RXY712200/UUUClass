$ErrorActionPreference='Stop'
$repo='D:\UUUClass'
$old='D:\UUUClass-Releases\1.0.0\Section315-Corrected\AtomGit-Upload'
$out='D:\UUUClass-Releases\1.0.0\Section318-Repair'
$upload=Join-Path $out 'AtomGit-Upload'
$offline=Join-Path $out 'Offline-Backup'
$bootstrap=Join-Path $repo '.local\section318\bootstrap'
$channel=Join-Path $repo 'native\core\update-defaults.json'
$key='D:\UUUClass-ReleaseKeys\release-private.pem'
$iscc=Join-Path $repo '.local\section303-recovery\inno\tools\ISCC.exe'
New-Item $upload,$offline,(Join-Path $out 'Evidence') -ItemType Directory -Force | Out-Null
& node -e 'const fs=require("fs"),c=require("crypto"),key=c.createPrivateKey(fs.readFileSync(process.argv[1])),pub=c.createPublicKey(JSON.parse(fs.readFileSync(process.argv[2])).publicKeyPem);if(!c.createPublicKey(key).export({type:"spki",format:"der"}).equals(pub.export({type:"spki",format:"der"})))throw Error("Signing identity mismatch");' $key $channel
if($LASTEXITCODE -ne 0){throw 'Key match failed'}
# Preserve the complete original upload and offline delivery in their existing paths.
Copy-Item (Join-Path $old '*components.json') $upload
Copy-Item (Join-Path $old '*shared-*.zip') $upload
& node (Join-Path $repo 'packaging\windows\build-bootstrap.cjs') $repo $bootstrap $channel
if($LASTEXITCODE -ne 0){throw 'Bootstrap preparation failed'}
foreach($role in @('teacher','student')){
 & $iscc (Join-Path $repo 'native\installer\inno\uuuclass-setup.iss') "/O$upload" '/DOnline=1' "/DRole=$role" '/DAppVersion=1.0.0' "/DBootstrapDir=$bootstrap"
 if($LASTEXITCODE -ne 0){throw "Bootstrap compile failed: $role"}
 $tree=Join-Path $repo "native\publish\$role"
 $inventory=Join-Path $tree '.uuuclass-components.json'
 Copy-Item $inventory (Join-Path $repo ".local\section318\previous-$role.components.json") -Force
 Remove-Item -LiteralPath $inventory
 Copy-Item $channel (Join-Path $tree 'core\update-defaults.json') -Force
}
& node (Join-Path $repo 'packaging\windows\build-components.cjs') (Join-Path $repo 'native\publish\teacher') (Join-Path $repo 'native\publish\student') $upload '1.0.0' $key $upload
if($LASTEXITCODE -ne 0){throw 'Component generation failed'}
foreach($role in @('teacher','student')){
 Copy-Item (Join-Path $upload "UUUCLASS-1.0.0-$role-x64.components.json") (Join-Path $repo "native\publish\$role\.uuuclass-components.json") -Force
 & $iscc (Join-Path $repo 'native\installer\inno\uuuclass-setup.iss') "/O$offline" "/DRole=$role" '/DAppVersion=1.0.0' "/DPublishDir=$(Join-Path $repo "native\publish\$role")"
 if($LASTEXITCODE -ne 0){throw "Offline compile failed: $role"}
}
Write-Output 'Corrected production set built; original delivery preserved; no publication.'

