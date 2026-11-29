param(
  [string]$Config1 = "$PSScriptRoot\..\.local\s4-app01.env",
  [string]$Config2 = "$PSScriptRoot\..\.local\s4-app02.env",
  [string]$ReceiverExe = "$PSScriptRoot\..\evidence\build\s2_rtc_probe.exe",
  [string]$SenderScript = "$PSScriptRoot\..\src\s3_sender.mjs",
  [string]$OutputDir = "$PSScriptRoot\..\.local\s4-live-output",
  [string]$AllowedAppIds = $env:UUUCLASS_S4_ALLOWED_APP_IDS,
  [string]$SdkBin = $env:VOLCENGINE_RTC_BIN,
  [switch]$SkipSdkCheck
)
$ErrorActionPreference = "Stop"
$required = @("APP_ID","ROOM_ID","PUBLISHER_USER_ID","PUBLISHER_TOKEN",
  "SUBSCRIBER_USER_ID","SUBSCRIBER_TOKEN","MAX_SECONDS","BUDGET_PARTICIPANT_MINUTES")

function Read-Config([string]$path) {
  if (-not (Test-Path -LiteralPath $path)) { throw "missing config: $path" }
  $map = @{}
  foreach ($line in Get-Content -LiteralPath $path) {
    $trim = $line.Trim()
    if ($trim.Length -eq 0 -or $trim.StartsWith("#")) { continue }
    $eq = $trim.IndexOf("=")
    if ($eq -gt 0) {
      $key = $trim.Substring(0,$eq).Trim()
      if ($map.ContainsKey($key)) { throw "$path duplicate field: $key" }
      $map[$key] = $trim.Substring($eq+1).Trim()
    }
  }
  foreach ($key in $required) {
    if (-not $map.ContainsKey($key) -or [string]::IsNullOrWhiteSpace($map[$key])) {
      throw "$path missing field: $key"
    }
  }
  $seconds = [int]$map["MAX_SECONDS"]
  $budget = [int]$map["BUDGET_PARTICIPANT_MINUTES"]
  if ($seconds -lt 1 -or $seconds -gt 60) { throw "$path MAX_SECONDS out of range" }
  if ($budget -lt 1 -or $budget -gt 8) { throw "$path BUDGET_PARTICIPANT_MINUTES out of range" }
  return [pscustomobject]@{ Path=$path; Map=$map; Seconds=$seconds; Budget=$budget }
}

$c1 = Read-Config $Config1
$c2 = Read-Config $Config2
if ($c1.Map["APP_ID"] -eq $c2.Map["APP_ID"]) { throw "AppIds must be distinct" }
if ($c1.Map["PUBLISHER_USER_ID"] -eq $c1.Map["SUBSCRIBER_USER_ID"] -or
    $c2.Map["PUBLISHER_USER_ID"] -eq $c2.Map["SUBSCRIBER_USER_ID"]) {
  throw "publisher and subscriber users must differ per AppId"
}
if (-not (Test-Path -LiteralPath $ReceiverExe)) { throw "receiver binary missing: $ReceiverExe" }
foreach ($pair in @(@("app01",$c1),@("app02",$c2))) {
  $out = Join-Path $OutputDir ($pair[0] + ".h264")
  if (Test-Path -LiteralPath $out) { throw "receiver output already exists: $out" }
}
if (-not (Test-Path -LiteralPath $SenderScript)) { throw "sender script missing: $SenderScript" }
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
if (-not $SkipSdkCheck) {
  if ([string]::IsNullOrWhiteSpace($SdkBin)) { throw "SdkBin is required for --check; pass -SdkBin or -SkipSdkCheck" }
  $env:PATH = "$SdkBin;$env:PATH"
  foreach ($c in @($c1,$c2)) {
    & $ReceiverExe --check --config $c.Path *> $null
    if ($LASTEXITCODE -ne 0) { throw "s2_rtc_probe --check failed for $($c.Path)" }
    Write-Output "sdk_config_check=$($c.Path) pass"
  }
}

$totalBudget = $c1.Budget + $c2.Budget
if ($totalBudget -gt 8) { throw "aggregate budget above 8 participant-minutes" }
foreach ($c in @($c1,$c2)) {
  if ($c.Budget -lt 2) { throw "each AppId budget must cover publisher+receiver (>=2)" }
}
if (-not [string]::IsNullOrWhiteSpace($AllowedAppIds)) {
  $allowed = $AllowedAppIds.Split(",") | ForEach-Object { $_.Trim() }
  if ($allowed -notcontains $c1.Map["APP_ID"] -or $allowed -notcontains $c2.Map["APP_ID"]) {
    throw "one or both AppIds are not in UUUCLASS_S4_ALLOWED_APP_IDS"
  }
} else {
  Write-Warning "UUUCLASS_S4_ALLOWED_APP_IDS is not set; live must set it before supervisor launch"
}
$roles = 4
$participantMinutes = [math]::Ceiling(($roles * [math]::Max($c1.Seconds,$c2.Seconds)) / 60.0)
if ($participantMinutes -gt 8) { throw "four-role run exceeds 8 participant-minutes" }

Write-Output "PREFLIGHT PASS"
Write-Output "config1=$($c1.Path) app_present=yes"
Write-Output "config2=$($c2.Path) app_present=yes"
Write-Output "roles=4 joins=4 participant_minutes=$participantMinutes budget_cap=$totalBudget/8"
Write-Output "receiver_output_dir=$OutputDir"
Write-Output ""
Write-Output "Receiver 1 (start first):"
Write-Output "  `$env:PATH='$SdkBin;' + `$env:PATH"
Write-Output "  `$env:UUUCLASS_S2_LIVE='1'"
Write-Output "  `"$ReceiverExe`" --receiver --allow-live --config `"$($c1.Path)`" --output `"$OutputDir\app01.h264`""
Write-Output ""
Write-Output "Receiver 2 (start first):"
Write-Output "  `$env:UUUCLASS_S2_LIVE='1'"
Write-Output "  `"$ReceiverExe`" --receiver --allow-live --config `"$($c2.Path)`" --output `"$OutputDir\app02.h264`""
Write-Output ""
Write-Output "VPS publisher supervisor (after both receivers are ready, under external guard):"
Write-Output "  cd ~/uuuclass-s3"
Write-Output "  export UUUCLASS_S4_LIVE=1"
Write-Output "  export UUUCLASS_S4_ALLOWED_APP_IDS=`"<APP01>,<APP02>`""
Write-Output "  ./scripts/s4-external-guard.sh --soft 50 --hard 55 --floor-kb 204800 -- \\"
Write-Output "    ./evidence/build/s4_native_supervisor --allow-live --seconds 55 \\"
Write-Output "    --worker1 ./evidence/build/s4_worker --worker1-config <app01.env> \\"
Write-Output "    --worker2 ./evidence/build/s4_worker --worker2-config <app02.env> \\"
Write-Output "    --cert certs/relay.crt --key certs/relay.key --ca certs/ca.crt --port 19450"
Write-Output ""
Write-Output "Windows sender (after supervisor READY):"
Write-Output "  node `"$SenderScript`" --fixture .local/fixture/s2-code-text.h264 --host 127.0.0.1 --port <tunnel> --ca <ca.crt> --cert <teacher.crt> --key <teacher.key> --servername <verified-identity> --seconds 50"
Write-Output ""
Write-Output "Post-run: decode each receiver output with decode-received.ps1; record every attempted join and actual timing; no automatic retry."
