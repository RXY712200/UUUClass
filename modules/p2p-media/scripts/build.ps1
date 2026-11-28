#requires -Version 5.1
[CmdletBinding()]
param(
    [switch]$SkipNative,
    [switch]$SkipWeb,
    [string]$OutputDirectory = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$upstream = Join-Path $root 'upstream\piik'
$adapter = Join-Path $root 'adapter'
$dist = if ($OutputDirectory) { [IO.Path]::GetFullPath($OutputDirectory) } else { Join-Path $root 'dist' }
$evidenceDir = Join-Path $root 'evidence\build'
New-Item -ItemType Directory -Force -Path $dist,$evidenceDir,(Join-Path $dist 'runtime\native') | Out-Null

function Invoke-Checked([string]$description, [scriptblock]$command) {
    Write-Host "==> $description"
    & $command
    if ($LASTEXITCODE -ne 0) {
        throw "$description failed with exit code $LASTEXITCODE"
    }
}

$go = (Get-Command go -ErrorAction Stop).Source
$node = (Get-Command node -ErrorAction Stop).Source
$npm = (Get-Command npm -ErrorAction Stop).Source
$goVersion = (& $go version).Trim()
$nodeVersion = (& $node --version).Trim()
$npmVersion = (& $npm --version).Trim()
$upstreamRevision = (Get-Content -Raw (Join-Path $root 'UPSTREAM_REVISION')).Trim()
if ($upstreamRevision -ne 'c9dc5b8aa3ad3922a24a8fbbb96f2ec42ef5bb32') {
    throw "unexpected upstream revision: $upstreamRevision"
}

$toolchain = [ordered]@{
    go = $goVersion
    node = $nodeVersion
    npm = $npmVersion
    upstreamRevision = $upstreamRevision
    builtAtUtc = [DateTime]::UtcNow.ToString('o')
}
$toolchain | ConvertTo-Json | Set-Content -Encoding ascii (Join-Path $evidenceDir 'toolchain.json')

if (-not $SkipNative) {
    $captureBuild = Join-Path $root 'build\native'
    New-Item -ItemType Directory -Force -Path $captureBuild | Out-Null
    Invoke-Checked 'Build and check Windows native capture' {
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $upstream 'native\capture\windows\build.ps1') -OutputDirectory $captureBuild -Check
    }
    Copy-Item -Force (Join-Path $captureBuild 'piik-capture.exe') (Join-Path $dist 'runtime\native\piik-capture.exe')
}

if (-not $SkipWeb) {
    Push-Location $upstream
    try {
        if (-not (Test-Path 'node_modules')) {
            Invoke-Checked 'Install pinned browser dependencies' { & $npm ci --ignore-scripts }
        }
        Invoke-Checked 'Build upstream web assets' { & $npm run build:web }
    }
    finally {
        Pop-Location
    }
}

Push-Location $adapter
try {
    $env:GOTOOLCHAIN = 'local'
    Invoke-Checked 'Download adapter dependencies' { & $go mod download }
    $ldflags = "-s -w -X github.com/TNTcraftHIM/Piik/adapters/uuuclass/internal/module.Version=$((Get-Content -Raw (Join-Path $root 'VERSION')).Trim())"
    Invoke-Checked 'Build uuuclass-p2p.exe' {
        & $go build -trimpath -ldflags $ldflags -o (Join-Path $dist 'uuuclass-p2p.exe') ./cmd/uuuclass-p2p
    }
}
finally {
    Pop-Location
}

Copy-Item -Force (Join-Path $root 'LICENSE') (Join-Path $dist 'LICENSE')
Copy-Item -Force (Join-Path $root 'THIRD_PARTY_NOTICES.md') (Join-Path $dist 'THIRD-PARTY-NOTICES.md')
Copy-Item -Force (Join-Path $upstream 'LICENSE') (Join-Path $dist 'UPSTREAM-PIIK-LICENSE')
Copy-Item -Force (Join-Path $root 'UPSTREAM_REVISION') (Join-Path $dist 'UPSTREAM_REVISION')

$packageFiles = New-Object System.Collections.Generic.List[System.IO.FileInfo]
$packageFiles.Add((Get-Item (Join-Path $dist 'uuuclass-p2p.exe')))
$packageFiles.Add((Get-Item (Join-Path $dist 'runtime\native\piik-capture.exe')))
foreach ($name in @('LICENSE', 'THIRD-PARTY-NOTICES.md', 'UPSTREAM-PIIK-LICENSE', 'UPSTREAM_REVISION')) {
    $path = Join-Path $dist $name
    if (Test-Path $path) { $packageFiles.Add((Get-Item $path)) }
}
$packageFiles = $packageFiles | Sort-Object FullName
$lines = foreach ($file in $packageFiles) {
    $hash = (Get-FileHash $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    $relative = $file.FullName.Substring($dist.Length).TrimStart('\')
    "$hash  $relative"
}
$lines | Set-Content -Encoding ascii (Join-Path $dist 'SHA256SUMS.txt')
$packageFiles | Select-Object FullName,Length | ConvertTo-Json | Set-Content -Encoding ascii (Join-Path $evidenceDir 'artifacts.json')
Write-Host "Built $($packageFiles.Count) package files in $dist"
