# Fetch and verify official Volcengine RTC SDK archives.
#
# This downloads vendor binaries into a directory outside the repository by
# default. Do not commit the archives, headers or shared libraries unless the
# vendor's redistribution terms have been reviewed and approved.
#
# Usage:
#   pwsh -File scripts/fetch-sdk.ps1 -OutDir D:\sdk-cache\volcengine-rtc
#
# The SHA256 values below were observed on 2026-11-29 from the official
# portal.volccdn.com links listed in docs/RESEARCH.md.

param(
    [string]$OutDir = "$env:TEMP\uuu-class-volcengine-rtc"
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force $OutDir | Out-Null

$archives = @(
    @{
        Name = "VolcEngineRTC_Linux_3.60.107.700_x86_64_Server.zip"
        Url  = "https://portal.volccdn.com/obj/volcfe/cloud-universal-doc/upload_c75353ba9cc51d73829e232769de3351.zip"
        Sha256 = "5e0a7ada27b517b84fd93a3b096972a3c31853ee4e547115908df7371227f50d"
    },
    @{
        Name = "VolcEngineRTC_Linux_3.60.107.800_x86_64_Desktop.zip"
        Url  = "https://portal.volccdn.com/obj/volcfe/cloud-universal-doc/upload_0d8ee810f3785c400dad7d6fbb229227.zip"
        Sha256 = "5ec59c5e1899a8bc4d69a0141646c5659ce571d3071bdb3a63bbe2d41a51c7b5"
    },
    @{
        Name = "VolcEngineRTC_Windows_3.60.107.2100_x64.zip"
        Url  = "https://portal.volccdn.com/obj/volcfe/cloud-universal-doc/upload_ea0375d4e0a1dba99e6c4adc082da1b3.zip"
        Sha256 = "3c90a7cb0e57a4e6b1f5eda3fa8dbfdb190635360a149cb739098713623463d7"
    }
)

foreach ($archive in $archives) {
    $path = Join-Path $OutDir $archive.Name
    if (-not (Test-Path $path)) {
        Write-Host "download $($archive.Url)"
        curl.exe -L --fail --retry 3 -o $path $archive.Url
    }
    $actual = (Get-FileHash $path -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actual -ne $archive.Sha256) {
        throw "SHA256 mismatch for $($archive.Name): $actual"
    }
    Write-Host "verified $($archive.Name) $actual"
}

Write-Host "Archives are external inputs under $OutDir; they are not part of the repository."
