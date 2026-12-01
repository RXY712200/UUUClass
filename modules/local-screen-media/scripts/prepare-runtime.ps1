param([int]$MaximumBuildSeconds=240)
$ErrorActionPreference='Stop'
if($MaximumBuildSeconds -lt 30 -or $MaximumBuildSeconds -gt 600){throw 'Build deadline must be 30–600 seconds'}
Push-Location (Join-Path $PSScriptRoot '..')
try {
  New-Item -ItemType Directory -Force .local/runtime-build/source,evidence/b47 | Out-Null
  $archive=Join-Path (Get-Location) '.local/runtime-build/ffmpeg-source.tar.gz'
  if(-not (Test-Path -LiteralPath $archive)){
    # Offline CRL checking is unavailable in this environment; TLS chain validation stays\n    # on, revocation is best-effort. The pinned archive hash below is authoritative.\n    & curl.exe -L --fail --ssl-revoke-best-effort --max-time 300 --retry 0 -o $archive 'https://codeload.github.com/FFmpeg/FFmpeg/tar.gz/946fcce07b6dcd0331c8cc609192aeff5e1924f8'
    if($LASTEXITCODE -ne 0){throw 'Pinned FFmpeg source download failed; no automatic retry'}
  }
  if((Get-FileHash $archive).Hash.ToLowerInvariant() -ne '0aa2b1de2a5698b20a23e93d539a9a8e82ca0117496c5bdf05d198805f42bb3b'){throw 'Pinned FFmpeg archive hash mismatch'}
  if(-not (Test-Path .local/runtime-build/source/configure)){
    & tar.exe -xf $archive -C .local/runtime-build/source --strip-components=1
    if($LASTEXITCODE -ne 0){throw 'Source extraction failed'}
  }
  # timeout creates an owned process group; escalation includes its descendants.
  $boundedCommand="exec /usr/bin/timeout --kill-after=5s ${MaximumBuildSeconds}s bash scripts/build-runtime.sh"
  & 'D:/msys64/usr/bin/bash.exe' -c $boundedCommand
  if($LASTEXITCODE -ne 0){throw 'Bounded media runtime build failed or timed out; inspect raw build log'}
} finally {Pop-Location}
