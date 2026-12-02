param([string]$OutputDirectory = '')
$ErrorActionPreference='Stop'
$repo=Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
$temporary=if($OutputDirectory){[IO.Path]::GetFullPath($OutputDirectory)}else{Join-Path ([IO.Path]::GetTempPath()) ('uuu-handoff-fixture-'+[Guid]::NewGuid().ToString('N'))}
New-Item -ItemType Directory -Path $temporary -Force | Out-Null
$helper=Join-Path $temporary 'fixture-handoff.exe'
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $compiler /nologo /target:exe /platform:x64 /define:HANDOFF_FIXTURE /reference:System.Web.Extensions.dll "/out:$helper" (Join-Path $repo 'native\installer\UpdateHandoff.cs')
if($LASTEXITCODE -ne 0){throw 'Fixture helper compilation failed'}
$installer=Join-Path $temporary 'fixture-never-executed.exe'
[IO.File]::WriteAllBytes($installer,[Text.Encoding]::UTF8.GetBytes('MZ fixture; never executed'))
$sha=[Convert]::ToBase64String([Security.Cryptography.SHA512]::Create().ComputeHash([IO.File]::ReadAllBytes($installer)))
$checks=@()
foreach($case in @('refused','unknown','tampered')){
 $data=Join-Path $temporary $case;New-Item -ItemType Directory -Path $data | Out-Null
 $start=[Diagnostics.ProcessStartInfo]::new($helper)
 $start.UseShellExecute=$false;$start.CreateNoWindow=$true;$start.RedirectStandardOutput=$true
 $start.Environment['UUUCLASS_HANDOFF_FIXTURE']=if($case -eq 'unknown'){'unknown'}else{'refused'}
 $hash=if($case -eq 'tampered'){'invalid'}else{$sha}
 foreach($arg in @([string]$PID,$installer,'setup','1.0.1',$helper,$data,$hash,[string](Get-Item $installer).Length,'teacher','')){$start.ArgumentList.Add($arg)}
 $process=[Diagnostics.Process]::Start($start)
 if(-not $process.WaitForExit(5000)){throw 'Fixture helper did not stop'}
 $state=Get-Content (Join-Path $data 'update-state.json') -Raw | ConvertFrom-Json
 $expected=if($case -eq 'refused'){1223}elseif($case -eq 'unknown'){1460}else{-1}
 if($state.exitCode -ne $expected -or [bool]$state.pending -ne ($case -eq 'unknown') -or $state.success){throw "Incorrect handoff state: $case"}
 $checks+=@{case=$case;exitCode=$state.exitCode;pending=$state.pending;success=$state.success;actualUAC=$false}
}
$checks | ConvertTo-Json | Set-Content (Join-Path $temporary 'results.json') -Encoding UTF8
Write-Output 'PASS actual compiled helper: UAC refusal, unknown outcome and substituted installer; no installer/UAC launched'
