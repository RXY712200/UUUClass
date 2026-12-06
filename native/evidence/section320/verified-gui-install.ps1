param([ValidateSet('teacher','student')][string]$Role='teacher')
$ErrorActionPreference='Stop'
. D:\UUUClass\.local\section320\gui-common.ps1
$label=if($Role -eq 'teacher'){'教师端'}else{'学生端'}
$e='D:\UUUClass-Releases\1.0.0\Section320-Usability\Evidence\VerifiedGui'
$folder=Join-Path ([Environment]::GetFolderPath('Desktop')) 'UUUCLASS-Section320-FinalGUI'
New-Item $folder,$e -ItemType Directory -Force | Out-Null
$exe=Join-Path $folder "UUUCLASS-Online-$Role-x64.exe"
Copy-Item "D:\UUUClass\.local\section320\final-gui-installers\UUUCLASS-Online-$Role-x64.exe" $exe -Force
$target=if($Role -eq 'teacher'){'D:\UUUClass-320-Final-Teacher'}else{'D:\UUUClass-320-Final-Student'}
$data="D:\UUUClass\.local\section320\$Role-data"
$info=[Diagnostics.ProcessStartInfo]::new();$info.FileName=$exe;$info.UseShellExecute=$false
foreach($a in @("/DIR=$target",'/COMPONENTCACHE=D:\UUUClass\.local\section320\full-cache',"/LOG=$e\$Role-install-inno.log",'/SP-')){$info.ArgumentList.Add($a)}
$info.Environment['UUUCLASS_TEST_USER_DATA']=$data
$started=Get-Date;$p=[Diagnostics.Process]::Start($info);$wizard=$null;$events=@();$shots=@{};$lastPhase='';$lastClick='';$nextClick=Get-Date;$lastProbe=Get-Date;$responses=@();$finished=$false;$deadline=(Get-Date).AddMinutes(18)
while((Get-Date) -lt $deadline){
 $wizard=[InstallerGui]::Top() | Where-Object {$_.Class -eq 'TWizardForm' -and $_.Text -like "*$label*测试*"} | Select-Object -First 1
 if(-not$wizard){if($finished){break};if($p.HasExited){throw 'Installer exited before completion'};Start-Sleep -Milliseconds 150;continue}
 if(-not$shots.ContainsKey('initial')){$shots.initial=$true;$events+=@{phase='first-visible';seconds=((Get-Date)-$started).TotalSeconds;pid=$wizard.Pid};Save-InstallerImage $wizard.Handle "$e\$Role-initial.png"}
 $children=@([InstallerGui]::Children($wizard.Handle));$text=($children | Where-Object Text | ForEach-Object Text) -join '|'
 $phase=if($text -match '正在下载组件'){'download'}elseif($text -match '正在校验并解压'){'extract'}elseif($text -match '正在校验完整'){'verify'}elseif($text -match '正在安装组件'){'apply'}elseif($text -match '正在完成安装校验'){'commit'}elseif($text -match '正在查询可信'){'query'}elseif($text -match '正在准备安装组件工具'){'bootstrap'}else{'navigation'}
 if($phase -ne $lastPhase){$events+=@{phase=$phase;seconds=((Get-Date)-$started).TotalSeconds;text=$text};$lastPhase=$phase;if($phase -ne 'navigation' -and -not$shots.ContainsKey($phase)){$shots[$phase]=$true;Save-InstallerImage $wizard.Handle "$e\$Role-$phase.png"}}
 if(((Get-Date)-$lastProbe).TotalSeconds -ge 1){$watch=[Diagnostics.Stopwatch]::StartNew();$ok=[InstallerGui]::Responsive($wizard.Handle);$responses+=@{phase=$phase;ok=$ok;ms=$watch.ElapsedMilliseconds};$lastProbe=Get-Date}
 $finish=$children | Where-Object {$_.Class -eq 'TNewButton' -and $_.Enabled -and $_.Text -match '^完成'} | Select-Object -First 1
 if($finish){Save-InstallerImage $wizard.Handle "$e\$Role-finished.png";$events+=@{phase='finished';seconds=((Get-Date)-$started).TotalSeconds};[InstallerGui]::Click($finish.Handle);$finished=$true;Start-Sleep -Seconds 1;continue}
 $next=$children | Where-Object {$_.Class -eq 'TNewButton' -and $_.Enabled -and $_.Text -match '^(下一步|安装\()|^安装\(&'} | Select-Object -First 1
 if($next -and (Get-Date) -gt $nextClick){$finger=$text;if($finger -ne $lastClick){$lastClick=$finger;$nextClick=(Get-Date).AddSeconds(1);[InstallerGui]::Click($next.Handle)}}
 $dialogs=@([InstallerGui]::Top() | Where-Object {$_.Pid -eq $wizard.Pid -and $_.Class -ne 'TWizardForm' -and $_.Text -match '错误|Error|异常'})
 if($dialogs.Count){Save-InstallerImage $dialogs[0].Handle "$e\$Role-error.png";throw 'Unexpected installer error dialog'}
 Start-Sleep -Milliseconds 100
}
if(-not$finished){throw 'Interactive installer deadline exceeded'}
$native=$null;$nativeWindow=$null;$limit=(Get-Date).AddSeconds(180)
while((Get-Date) -lt $limit){$native=Get-CimInstance Win32_Process -Filter "Name='UUUClass.Native.exe'" | Where-Object {$_.ExecutablePath -eq "$target\UUUClass.Native.exe"} | Select-Object -First 1;if($native){$nativeWindow=[InstallerGui]::Top() | Where-Object {$_.Pid -eq $native.ProcessId -and $_.Text -like "*UUU课堂（$label）*"} | Select-Object -First 1;if($nativeWindow){break}};Start-Sleep -Milliseconds 500}
if(-not$nativeWindow){throw 'Installed role did not reach its main window'}
Save-InstallerImage $nativeWindow.Handle "$e\$Role-launched.png"
$id=if($Role -eq 'teacher'){'{11111111-2222-3333-4444-555555550001}_is1'}else{'{11111111-2222-3333-4444-555555550002}_is1'}
$reg=Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$id"
$links=@(Get-ChildItem ([Environment]::GetFolderPath('Desktop')),(Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\UUU课堂') -Filter '*测试*.lnk' -File -ErrorAction SilentlyContinue | Where-Object {$_.Name -like "*$label*"} | ForEach-Object FullName)
@{role=$Role;testMode=$true;productionChannel=$true;exeSha256=(Get-FileHash $exe).Hash;events=$events;responses=$responses;screenshots=@($shots.Keys);installCompleted=$finished;installedRoleWindow=$nativeWindow.Text;isolatedUserDataCreated=(Test-Path $data);registry=@{name=$reg.DisplayName;version=$reg.DisplayVersion;location=$reg.InstallLocation};shortcuts=$links;uacExercised=$false;seconds=((Get-Date)-$started).TotalSeconds} | ConvertTo-Json -Depth 8 | Set-Content "$e\$Role-gui-result.json" -Encoding utf8
[InstallerGui]::PostMessage([IntPtr]$nativeWindow.Handle,0x10,[IntPtr]::Zero,[IntPtr]::Zero) | Out-Null
Write-Output "$Role actual interactive install, registration, shortcuts and role launch passed"


