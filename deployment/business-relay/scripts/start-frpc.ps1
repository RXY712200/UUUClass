param(
  [Parameter(Mandatory=$true)][string]$Config,
  [string]$Frpc = "frpc.exe"
)
$ErrorActionPreference = "Stop"
if (-not (Test-Path -LiteralPath $Config)) { throw "frpc config missing" }
if (-not (Get-Command $Frpc -ErrorAction SilentlyContinue)) { throw "frpc executable missing" }
$proc = Start-Process -FilePath $Frpc -ArgumentList @("-c", (Resolve-Path $Config)) -PassThru -NoNewWindow
try {
  Wait-Process -Id $proc.Id
  exit $proc.ExitCode
} finally {
  if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
}
