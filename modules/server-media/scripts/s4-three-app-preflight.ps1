param(
  [string]$Config1 = "$PSScriptRoot\..\.local\s4-app01.env",
  [string]$Config2 = "$PSScriptRoot\..\.local\s4-app02.env",
  [string]$Config3 = "$PSScriptRoot\..\.local\s4-app03.env",
  [string]$ReceiverExe = "$PSScriptRoot\..\evidence\build\s2_rtc_probe.exe",
  [string]$OutputDir = "$PSScriptRoot\..\.local\s4-live3-output",
  [string]$AllowedAppIds = $env:UUUCLASS_S4_ALLOWED_APP_IDS,
  [string]$SdkBin = $env:VOLCENGINE_RTC_BIN,
  [int]$PlannedBudgetPerApp = 2
)
$ErrorActionPreference = "Stop"
$required = @("APP_ID","ROOM_ID","PUBLISHER_USER_ID","PUBLISHER_TOKEN","SUBSCRIBER_USER_ID","SUBSCRIBER_TOKEN","MAX_SECONDS","BUDGET_PARTICIPANT_MINUTES")
function Read-Config([string]$path) {
  if (-not (Test-Path -LiteralPath $path)) { throw "missing config: $path" }
  $map = @{}
  foreach ($line in Get-Content -LiteralPath $path) {
    $trim=$line.Trim(); if($trim.Length -eq 0 -or $trim.StartsWith("#")){continue}
    $eq=$trim.IndexOf("="); if($eq -gt 0){$k=$trim.Substring(0,$eq).Trim(); if($map.ContainsKey($k)){throw "$path duplicate field: $k"}; $map[$k]=$trim.Substring($eq+1).Trim()}
  }
  foreach($k in $required){ if(-not $map.ContainsKey($k) -or [string]::IsNullOrWhiteSpace($map[$k])){throw "$path missing field: $k"} }
  $s=[int]$map["MAX_SECONDS"]; $b=[int]$map["BUDGET_PARTICIPANT_MINUTES"]
  if($s -lt 1 -or $s -gt 60){throw "$path MAX_SECONDS out of range"}
  if($b -lt 1 -or $b -gt 8){throw "$path budget out of range"}
  return [pscustomobject]@{Path=$path;Map=$map;Seconds=$s;Budget=$b}
}
$configs=@((Read-Config $Config1),(Read-Config $Config2),(Read-Config $Config3))
for($i=0;$i -lt 3;$i++){for($j=$i+1;$j -lt 3;$j++){if($configs[$i].Map["APP_ID"] -eq $configs[$j].Map["APP_ID"]){throw "AppIds must be distinct"}}}
foreach($c in $configs){if($c.Map["PUBLISHER_USER_ID"] -eq $c.Map["SUBSCRIBER_USER_ID"]){throw "publisher/subscriber users must differ"}}
if(-not (Test-Path $ReceiverExe)){throw "receiver missing"}
if(-not (Test-Path $OutputDir)){New-Item -ItemType Directory -Force $OutputDir | Out-Null}
for($i=0;$i -lt 3;$i++){ $out=Join-Path $OutputDir ("app0"+($i+1)+".h264"); if(Test-Path $out){throw "output exists: $out"} }
if([string]::IsNullOrWhiteSpace($SdkBin)){throw "SdkBin required"}
$env:PATH="$SdkBin;$env:PATH"
foreach($c in $configs){ & $ReceiverExe --check --config $c.Path *> $null; if($LASTEXITCODE -ne 0){throw "config check failed: $($c.Path)"}; Write-Output "sdk_config_check=$($c.Path) pass" }
$totalBudget=$PlannedBudgetPerApp*3
if($PlannedBudgetPerApp -lt 2){throw "planned per-app budget must be >=2"}
if($totalBudget -gt 8){throw "aggregate planned budget above 8"}
if(-not [string]::IsNullOrWhiteSpace($AllowedAppIds)){
  $allowed=$AllowedAppIds.Split(",") | ForEach-Object {$_.Trim()}
  foreach($c in $configs){if($allowed -notcontains $c.Map["APP_ID"]){throw "AppId not allowed"}}
} else {Write-Warning "UUUCLASS_S4_ALLOWED_APP_IDS not set; live must set it"}
$roles=6
$pm=[math]::Ceiling(($roles*[math]::Max(45,($configs | Measure-Object -Property Seconds -Maximum).Maximum))/60.0)
if($pm -gt 8){throw "six-role run exceeds 8 participant-minutes"}
Write-Output "PREFLIGHT PASS"
for($i=0;$i -lt 3;$i++){Write-Output "config$($i+1)=$($configs[$i].Path) app_present=yes"}
Write-Output "roles=6 joins=6 participant_minutes=$pm budget_cap=$totalBudget/8"
Write-Output "receiver_output_dir=$OutputDir"
for($i=0;$i -lt 3;$i++){Write-Output "receiver$($i+1): `"$ReceiverExe`" --receiver --allow-live --config `"$($configs[$i].Path)`" --output `"$OutputDir\app0$($i+1).h264`""}
