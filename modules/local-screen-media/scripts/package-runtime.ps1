$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
  $root=Join-Path (Get-Location) '.local/media-runtime-candidate'
  New-Item -ItemType Directory -Force "$root/ffmpeg/bin","$root/native","$root/notices","$root/source" | Out-Null
  Get-ChildItem .local/shipping-runtime/ffmpeg/bin -File | Where-Object Extension -In '.exe','.dll' | Copy-Item -Destination "$root/ffmpeg/bin"
  Copy-Item 'D:/msys64/ucrt64/bin/libwinpthread-1.dll' "$root/ffmpeg/bin/"
  Copy-Item .local/surface.exe "$root/native/surface.exe"
  Copy-Item .local/runtime-build/source/COPYING.LGPLv2.1 "$root/notices/FFmpeg-LGPL-2.1.txt"
  Copy-Item .local/runtime-build/source/LICENSE.md "$root/notices/FFmpeg-LICENSE.md"
  Copy-Item 'D:/msys64/ucrt64/share/licenses/libwinpthread/COPYING' "$root/notices/libwinpthread-COPYING.txt"
  Copy-Item 'D:/msys64/ucrt64/share/licenses/libgcc/COPYING.RUNTIME' "$root/notices/GCC-RUNTIME-EXCEPTION.txt"
  Copy-Item 'D:/msys64/ucrt64/share/licenses/libgcc/COPYING3' "$root/notices/GCC-GPL-3.txt"
  Copy-Item .local/runtime-build/ffmpeg-source.tar.gz "$root/source/ffmpeg-946fcce07b6dcd0331c8cc609192aeff5e1924f8.tar.gz"
  Copy-Item scripts/build-runtime.sh,scripts/prepare-runtime.ps1,src/native.cpp,build.ps1 "$root/source/"
  Copy-Item .local/runtime-build/build/ffbuild/config.log "$root/source/ffmpeg-config.log"
  $previous=$ErrorActionPreference;$ErrorActionPreference='Continue'
  $license=& "$root/ffmpeg/bin/ffmpeg.exe" -L 2>&1 | Out-String
  $licenseExit=$LASTEXITCODE;$ErrorActionPreference=$previous
  if($licenseExit -ne 0 -or $license -notmatch 'Lesser General Public License' -or $license -match 'under the terms of the GNU General Public License'){throw 'Runtime license validation failed'}
  $manifest=[ordered]@{profile='lgpl-mf';ffmpegVersion='9.0.2';sourceRevision='946fcce07b6dcd0331c8cc609192aeff5e1924f8';gpl=$false;nonfree=$false;encoders=@('h264_mf','h264_mf_software');nvencIncluded=$false;sdkIncluded=$false;runtimeRequirements='Windows 10/11 x64, UCRT and supported Windows Media Foundation H.264 codec; tested Windows 11 only';dependency='libwinpthread 14.0.0.r426.g4564ee4b5-1, MIT/BSD, bundled notice';files=@()}
  foreach($file in Get-ChildItem $root -File -Recurse | Where-Object Name -NotIn 'runtime-manifest.json','README.txt'){$manifest.files+=@{path=$file.FullName.Substring($root.Length+1).Replace([char]92,[char]47);sha256=(Get-FileHash $file.FullName).Hash.ToLowerInvariant();bytes=$file.Length}}
  $manifest | ConvertTo-Json -Depth 5 | Set-Content -Encoding utf8 "$root/runtime-manifest.json"
  $manifestText=[IO.File]::ReadAllText("$root/runtime-manifest.json") -replace "^\uFEFF",""
  [IO.File]::WriteAllText("$root/runtime-manifest.json",$manifestText,(New-Object Text.UTF8Encoding($false)))
  Copy-Item "$root/runtime-manifest.json" evidence/b47/runtime-manifest.json
  $notice='Local media runtime candidate. Includes corresponding FFmpeg source, configure/build recipe, LGPL text and dependent notices. No proprietary RTC SDK/driver, libx264, Node.js or development tool is needed by these executables. Electron supplies Node for the later host integration; an installer is not provided here. SDK-linked receiver helper is excluded pending vendor redistribution review. Source package includes optional upstream GPL files that were not compiled. No legal/patent clearance or project-wide license is asserted.'
  [IO.File]::WriteAllText("$root/README.txt",$notice)
  Compress-Archive -Path "$root/*" -DestinationPath .local/media-runtime-candidate.zip -Force
  Get-FileHash .local/media-runtime-candidate.zip | Format-List | Out-File evidence/b47/runtime-archive-hash.log
  Write-Output 'PASS: local candidate with source/notices prepared; no SDK or driver bundled'
} finally {Pop-Location}
