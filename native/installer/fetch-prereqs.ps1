<#
.SYNOPSIS
  Fetch the official Microsoft Visual C++ x64 redistributable used by the UUUCLASS
  role setup.

.DESCRIPTION
  Downloads the Visual C++ 2015-2022 x64 redistributable from Microsoft's official
  redirect endpoint, verifies the Authenticode signer is Microsoft, records its
  SHA-256 and writes prereq/manifest.json.

  WebView2 is deliberately NOT fetched or bundled: UUUCLASS only detects the
  runtime and points the user at the official Microsoft page (PROJECT_ROADMAP
  §280–§285). The VC++ runtime is required by the native components.

  The payload is intentionally NOT committed: it is a Microsoft redistributable
  fetched at build time.
#>
param(
  [string]$OutDir = (Join-Path $PSScriptRoot 'prereq'),
  [switch]$Force
)
$ErrorActionPreference = 'Stop'

$payloads = @(
  @{
    Name = 'VC_redist.x64.exe'
    Url  = 'https://aka.ms/vs/17/release/vc_redist.x64.exe'
    Kind = 'vcredist'
  }
)

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$manifest = @{ fetchedAt = (Get-Date).ToUniversalTime().ToString('o'); source = 'official-microsoft'; files = @() }

foreach ($payload in $payloads) {
  $target = Join-Path $OutDir $payload.Name
  if ((Test-Path $target) -and -not $Force) {
    Write-Host "present: $($payload.Name)"
  } else {
    Write-Host "downloading: $($payload.Url)"
    Invoke-WebRequest -Uri $payload.Url -OutFile $target -MaximumRedirection 10 -UseBasicParsing
  }
  $file = Get-Item $target
  if ($file.Length -le 0) { throw "empty payload: $($payload.Name)" }
  $signature = Get-AuthenticodeSignature $target
  if ($signature.Status -ne 'Valid') { throw "invalid Authenticode signature: $($payload.Name) $($signature.Status)" }
  $subject = $signature.SignerCertificate.Subject
  if ($subject -notmatch 'O=Microsoft Corporation') { throw "unexpected publisher for $($payload.Name): $subject" }
  $hash = (Get-FileHash $target -Algorithm SHA256).Hash.ToLowerInvariant()
  $version = $null
  try { $version = $file.VersionInfo.FileVersion } catch {}
  $manifest.files += @{
    kind = $payload.Kind
    name = $payload.Name
    bytes = $file.Length
    sha256 = $hash
    publisher = $subject
    version = $version
  }
  Write-Host ("verified: {0} {1} bytes sha256={2}" -f $payload.Name, $file.Length, $hash)
}

$manifest | ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 (Join-Path $OutDir 'manifest.json')
Write-Host "prerequisite manifest: $(Join-Path $OutDir 'manifest.json')"
