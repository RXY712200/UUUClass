# Generate local test certificates for the S.3 mutual-TLS ingest.
# TEST ONLY. Keys are written under .local/s3-certs and are ignored by Git.
#
#   pwsh -File scripts/generate-s3-certs.ps1 -RelayHost relay.example.test

param(
    [string]$RelayHost = "relay.example.test",
    [string]$ClientCn = "teacher-test",
    [string]$OutDir = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
if (-not $OutDir) { $OutDir = Join-Path $root ".local\s3-certs" }
New-Item -ItemType Directory -Force $OutDir | Out-Null
$openssl = "openssl"
if (-not (Get-Command $openssl -ErrorAction SilentlyContinue)) { throw "openssl not found" }

$caKey = Join-Path $OutDir "ca.key"
$caCrt = Join-Path $OutDir "ca.crt"
$serverKey = Join-Path $OutDir "relay.key"
$serverCsr = Join-Path $OutDir "relay.csr"
$serverCrt = Join-Path $OutDir "relay.crt"
$clientKey = Join-Path $OutDir "teacher.key"
$clientCsr = Join-Path $OutDir "teacher.csr"
$clientCrt = Join-Path $OutDir "teacher.crt"

if (-not (Test-Path $caKey)) {
    & $openssl req -x509 -newkey rsa:3072 -nodes -keyout $caKey -out $caCrt -days 30 -subj "/CN=uuu-class-s3-test-ca"
}
$isIp = $false
$parsedIp = $null
if ([System.Net.IPAddress]::TryParse($RelayHost, [ref]$parsedIp)) { $isIp = $true }
$san = if ($isIp) { "IP:$RelayHost" } else { "DNS:$RelayHost" }
& $openssl req -newkey rsa:3072 -nodes -keyout $serverKey -out $serverCsr -subj "/CN=$RelayHost" -addext "subjectAltName=$san"
& $openssl x509 -req -in $serverCsr -CA $caCrt -CAkey $caKey -CAcreateserial -out $serverCrt -days 30 -copy_extensions copy
& $openssl req -newkey rsa:3072 -nodes -keyout $clientKey -out $clientCsr -subj "/CN=$ClientCn"
& $openssl x509 -req -in $clientCsr -CA $caCrt -CAkey $caKey -CAcreateserial -out $clientCrt -days 30
Write-Host "test certs written under $OutDir (ignored; never use in production)"
Write-Host "relay CN=$RelayHost client CN=$ClientCn"
