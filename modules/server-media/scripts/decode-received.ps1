# Decode the receiver's captured Annex-B file into still images for visual proof.
# This is the offline decode step, not the SDK's internal renderer.
#
#   pwsh -File scripts/decode-received.ps1 -InputFile .local\evidence\received.h264

param(
    [Parameter(Mandatory = $true)][string]$InputFile,
    [string]$OutDir = "",
    [string]$Ffmpeg = "ffmpeg.exe",
    [string]$Ffprobe = "ffprobe.exe"
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path $InputFile)) { throw "missing input: $InputFile" }
if (-not $OutDir) { $OutDir = Join-Path (Split-Path $InputFile -Parent) "decoded" }
New-Item -ItemType Directory -Force $OutDir | Out-Null
if (-not (Get-Command $Ffmpeg -ErrorAction SilentlyContinue)) { throw "ffmpeg not found" }
if (-not (Get-Command $Ffprobe -ErrorAction SilentlyContinue)) { throw "ffprobe not found" }

& $Ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,profile,width,height,pix_fmt,r_frame_rate -of default=noprint_wrappers=1 $InputFile
& $Ffmpeg -y -hide_banner -loglevel error -i $InputFile -vf "select='eq(n,0)'" -frames:v 1 (Join-Path $OutDir "received-frame-000.png")
& $Ffmpeg -y -hide_banner -loglevel error -i $InputFile -vf "select='eq(n,30)'" -frames:v 1 (Join-Path $OutDir "received-frame-030.png")
Get-ChildItem $OutDir -Filter *.png | Select-Object Name,Length
Write-Host "decoded stills are under $OutDir"
