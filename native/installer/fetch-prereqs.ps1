<#
.SYNOPSIS
  Fetch the official Microsoft prerequisite installers used by the offline
  UUUCLASS setup bundle.

.DESCRIPTION
  Downloads the WebView2 Evergreen Standalone Installer (x64) and the Visual C++
  2015-2022 x64 redistributable from Microsoft's official redirect endpoints,
  verifies the Authenticode signer is Microsoft, records the SHA-256 of each
  payload and writes prereq/manifest.json.

  The payloads are intentionally NOT committed: they are Microsoft redistributables
  and are fetched at build time. The bundle is only built when both payloads are
  present, so an offline user never has to download a runtime separately.

  WebView2 is only required for the HTML/CSS preview; the classroom works without
  it. The VC++ runtime is required by the native .NET/WebView2 loader components.
#>
param(
  [string]$OutDir = (Join-Path $PSScriptRoot 'prereq'),
  [switch]$Force
)
$ErrorActionPreference = 'Stop'

$payloads = @(
  @{
    Name = 'MicrosoftEdgeWebView2RuntimeInstallerX64.exe'
    Url  = 'https://go.microsoft.com/fwlink/?linkid=2124701'
    Kind = 'webview2'
  },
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
