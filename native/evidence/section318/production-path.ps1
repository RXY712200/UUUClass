$ErrorActionPreference='Stop'
$b='D:\UUUClass\.local\section318\failing-bootstrap\{tmp}\bootstrap'
$e='D:\UUUClass-Releases\1.0.0\Section318-Repair\Evidence'
foreach($role in @('teacher','student')){
 $target=if($role -eq 'teacher'){'D:\UUUClass-318-ProbeTeacher'}else{'D:\UUUClass-318-ProbeStudent'}
 $result="$e\$role-plan.json"
 foreach($command in @('prepare','apply','commit')){
  $args=@("$b\packaging\windows\component-cli.cjs",'--command',$command,'--root',$target,'--role',$role,'--channel',"$b\channel.json",'--cache','D:\UUUClass\.local\section318\cache','--progress',"$e\$role-$command.status.ini",'--diagnostic',"$e\$role-$command.log")
  if($command -eq 'prepare'){$args+=@('--result',$result)}
  if($command -eq 'apply'){$plan=Get-Content $result -Raw | ConvertFrom-Json; $args+=@('--prepared',$plan.prepared)}
  $started=Get-Date
  & "$b\node.exe" @args
  if($LASTEXITCODE -ne 0){throw "$role $command failed"}
  Write-Output "$role $command passed in $([math]::Round(((Get-Date)-$started).TotalSeconds,2)) s"
 }
}
