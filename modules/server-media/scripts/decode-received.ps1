# Decode the receiver's captured Annex-B file into fresh still images for visual proof.
# This is the post-run decode check, not the SDK's internal renderer.
#
#   pwsh -File scripts/decode-received.ps1 -InputFile .local\evidence\received.h264
#
# Fails if the bitstream has fewer than 10 decodable frames or no still is produced.

param(
    [Parameter(Mandatory = $true)][string]$InputFile,
    [string]$OutDir = "",
    [string]$Ffmpeg = "ffmpeg.exe",
    [string]$Ffprobe = "ffprobe.exe"
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path $InputFile)) { throw "missing input: $InputFile" }
if (-not $OutDir) { $OutDir = Join-Path (Split-Path $InputFile -Parent) "decoded" }
if (-not (Get-Command $Ffmpeg -ErrorAction SilentlyContinue)) { throw "ffmpeg not found" }
if (-not (Get-Command $Ffprobe -ErrorAction SilentlyContinue)) { throw "ffprobe not found" }

$runDir = Join-Path $OutDir ("run-" + (Get-Date -Format "yyyyMMddTHHmmssfff"))
New-Item -ItemType Directory -Force $runDir | Out-Null

$streamInfo = & $Ffprobe -v error -select_streams v:0 `
    -show_entries stream=codec_name,profile,width,height,pix_fmt,r_frame_rate -of default=noprint_wrappers=1 $InputFile
$streamInfo | Write-Output
$countText = (& $Ffprobe -v error -count_frames -select_streams v:0 `
    -show_entries stream=nb_read_frames -of csv=p=0 $InputFile).Trim()
$frameCount = 0
if (-not [int]::TryParse($countText, [ref]$frameCount)) {
    throw "ffprobe did not report a frame count: '$countText'"
}
if ($frameCount -lt 10) {
    throw "received bitstream has only $frameCount decodable frames; expected at least 10"
}

$frameA = Join-Path $runDir "received-frame-000.png"
$frameB = Join-Path $runDir "received-frame-030.png"
& $Ffmpeg -y -hide_banner -loglevel error -i $InputFile -vf "select='eq(n,0)'" -frames:v 1 -fps_mode passthrough $frameA
& $Ffmpeg -y -hide_banner -loglevel error -i $InputFile -vf "select='eq(n,30)'" -frames:v 1 -fps_mode passthrough $frameB
if (-not (Test-Path $frameA) -or (Get-Item $frameA).Length -le 0) { throw "frame 0 did not decode to a nonempty PNG" }
if ($frameCount -gt 30 -and (-not (Test-Path $frameB) -or (Get-Item $frameB).Length -le 0)) {
    throw "frame 30 did not decode to a nonempty PNG"
}

Write-Output "decoded_frames=$frameCount"
Get-ChildItem $runDir -Filter *.png | Select-Object Name,Length
Write-Host "fresh decoded stills are under $runDir"
