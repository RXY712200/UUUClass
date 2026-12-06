$ErrorActionPreference='Stop'
$b='D:\UUUClass\.local\section318\failing-bootstrap\{tmp}\bootstrap'
$e='D:\UUUClass-Releases\1.0.0\Section318-Repair\Evidence'
$status="$e\cancel.status.ini"; $cancel="$e\cancel.flag"; $cache='D:\UUUClass\.local\section318\cancel-cache'
$args=@("$b\packaging\windows\component-cli.cjs",'--command','prepare','--root','D:\UUUClass-318-CancelProbe','--role','teacher','--channel',"$b\channel.json",'--cache',$cache,'--progress',$status,'--cancel',$cancel,'--diagnostic',"$e\cancel.log")
$started=Get-Date
$p=Start-Process "$b\node.exe" -ArgumentList $args -WorkingDirectory D:\UUUClass -WindowStyle Hidden -PassThru -RedirectStandardOutput .local\section318\cancel.out -RedirectStandardError .local\section318\cancel.err
$seen=$false
while(((Get-Date)-$started).TotalSeconds -lt 30 -and -not $p.HasExited){
 if(Test-Path $status){$text=Get-Content $status -Raw -Encoding Unicode -ErrorAction SilentlyContinue;if($text -match 'phase=download'){$seen=$true;Set-Content $cancel 'cancel';break}}
 Start-Sleep -Milliseconds 100
}
if(-not $seen){Stop-Process -Id $p.Id -ErrorAction SilentlyContinue;throw 'Did not reach real archive download'}
if(-not $p.WaitForExit(20000)){Stop-Process -Id $p.Id;throw 'Cancellation did not finish'}
$partials=@(Get-ChildItem $cache -Recurse -File -Filter '*.partial' -ErrorAction SilentlyContinue).Count
$prepared=@(Get-ChildItem "$cache\prepared" -Directory -ErrorAction SilentlyContinue).Count
if($p.ExitCode -ne 1 -or $partials -ne 0 -or $prepared -ne 0){throw 'Cancellation cleanup failed'}
@{downloadReached=$seen;exitCode=$p.ExitCode;seconds=[math]::Round(((Get-Date)-$started).TotalSeconds,2);partialFiles=$partials;preparedDirectories=$prepared;targetCreated=(Test-Path D:\UUUClass-318-CancelProbe);status=(Get-Content $status -Raw -Encoding Unicode)} | ConvertTo-Json | Set-Content "$e\cancellation.json" -Encoding utf8
Write-Output 'Real archive download cancellation and stage/partial cleanup passed'
