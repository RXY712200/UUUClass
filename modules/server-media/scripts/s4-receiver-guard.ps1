param(
  [Parameter(Mandatory=$true)][string]$Config,
  [Parameter(Mandatory=$true)][string]$Output,
  [Parameter(Mandatory=$true)][string]$ReceiverExe,
  [string]$SdkBin = $env:VOLCENGINE_RTC_BIN,
  [int]$Seconds = 55,
  [int]$RunSeconds = 45,
  [switch]$AllowLive
)
$ErrorActionPreference = "Stop"
if (-not $AllowLive -or $env:UUUCLASS_S2_LIVE -ne "1") {
  throw "receiver guard requires -AllowLive and UUUCLASS_S2_LIVE=1"
}
if ($Seconds -lt 1 -or $Seconds -gt 60) { throw "Seconds must be 1..60" }
if ($RunSeconds -lt 5 -or $RunSeconds -ge $Seconds) { throw "RunSeconds must be 5..Seconds-1" }
if (-not (Test-Path -LiteralPath $Config)) { throw "missing config" }
if (-not (Test-Path -LiteralPath $ReceiverExe)) { throw "missing receiver executable" }
if (Test-Path -LiteralPath $Output) { throw "receiver output already exists" }
if ([string]::IsNullOrWhiteSpace($SdkBin)) { throw "SdkBin required" }
$env:PATH = "$SdkBin;$env:PATH"
# Receiver must leave before the external guard deadline. Use a temporary
# config with a shorter MAX_SECONDS; never print or commit its contents.
$tempConfig = Join-Path $env:TEMP ("s4-receiver-" + [guid]::NewGuid().ToString("N") + ".env")
$content = [IO.File]::ReadAllText($Config)
if ($content -match "(?m)^MAX_SECONDS=") {
  $content = [regex]::Replace($content, "(?m)^MAX_SECONDS=.*$", "MAX_SECONDS=$RunSeconds")
} else { $content = $content.TrimEnd() + "`nMAX_SECONDS=$RunSeconds`n" }
[IO.File]::WriteAllText($tempConfig, $content, (New-Object System.Text.UTF8Encoding($false)))
try {
$start = Get-Date
$p = Start-Process -FilePath $ReceiverExe -ArgumentList @(
  "--receiver","--allow-live","--config",$tempConfig,"--output",$Output
) -PassThru -NoNewWindow
$timedOut = $false
if (-not $p.WaitForExit($Seconds * 1000)) {
  $timedOut = $true
  & taskkill.exe /PID $p.Id /T /F | Out-Null
  $p.WaitForExit(10000) | Out-Null
}
$elapsed = [math]::Round(((Get-Date) - $start).TotalSeconds, 2)
$survivors = Get-Process -Id $p.Id -ErrorAction SilentlyContinue
Write-Output "receiver pid=$($p.Id) elapsed=$elapsed timed_out=$timedOut exit=$($p.ExitCode) survivors=$([bool]$survivors) output=$Output"
if ($timedOut -or $survivors -or $p.ExitCode -ne 0) { exit 1 }
} finally { Remove-Item -LiteralPath $tempConfig -Force -ErrorAction SilentlyContinue }
