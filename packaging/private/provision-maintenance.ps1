param(
 [ValidateSet('teacher','student')][string]$Role='student',
 [string]$UserData='',
 [string]$NodePath='node'
)
# Run locally by the computer owner. Only a salted Scrypt verifier is persisted.
$ErrorActionPreference='Stop'
if(-not $UserData){$UserData=Join-Path ([Environment]::GetFolderPath('ApplicationData')) "UUUCLASS\$Role"}
if(Test-Path -LiteralPath (Join-Path $UserData 'maintenance.json')){Write-Output "已有维护凭据，保留原文件：$UserData";return}
$password=Read-Host '设置本机维护密码（不用于学生登录）' -AsSecureString
$confirm=Read-Host '再次输入密码' -AsSecureString
$plain=[Net.NetworkCredential]::new('', $password).Password
if(-not $plain -or $plain -ne [Net.NetworkCredential]::new('', $confirm).Password){throw '密码为空或两次输入不一致'}
$script=@'
const fs=require('fs'),path=require('path'),crypto=require('crypto');let input='';
process.stdin.setEncoding('utf8');process.stdin.on('data',v=>input+=v);process.stdin.on('end',()=>{
 const {password,userData}=JSON.parse(input),salt=crypto.randomBytes(32),N=16384,r=8,p=1;
 const hash=crypto.scryptSync(password,salt,32,{N,r,p,maxmem:128*1024*1024});
 fs.mkdirSync(userData,{recursive:true});fs.writeFileSync(path.join(userData,'maintenance.json'),JSON.stringify({enabled:true,salt:salt.toString('base64'),hash:hash.toString('base64'),N,r,p}),{mode:0o600});
});
'@
$start=[Diagnostics.ProcessStartInfo]::new()
$start.FileName=$NodePath
$start.UseShellExecute=$false
$start.CreateNoWindow=$true
$start.RedirectStandardInput=$true
$start.Arguments='-e "'+$script.Replace('"','\"')+'"'
$process=[Diagnostics.Process]::Start($start)
try{
 $process.StandardInput.WriteLine((@{password=$plain;userData=[IO.Path]::GetFullPath($UserData)}|ConvertTo-Json -Compress))
 $process.StandardInput.Close();$process.WaitForExit()
 if($process.ExitCode -ne 0){throw '维护凭据保存失败'}
}finally{$plain=$null;$password.Dispose();$confirm.Dispose();$process.Dispose()}
Write-Output "维护凭据已保存到 $UserData。通过“关于”的 QUIVELD 入口使用；不会改变教师课堂记录。"
