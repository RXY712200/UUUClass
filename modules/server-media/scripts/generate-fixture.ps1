# Generate the deterministic S.2 H.264 Annex-B fixture and a readable frame.
# Output stays under the ignored .local/ directory.
#
# Requires ffmpeg and ffprobe with libx264. No network or credentials.

param(
    [string]$Ffmpeg = "ffmpeg.exe",
    [string]$Ffprobe = "ffprobe.exe"
)

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$outDir = Join-Path $root ".local\fixture"
New-Item -ItemType Directory -Force $outDir | Out-Null
$mp4 = Join-Path $outDir "s2-code-text.mp4"
$h264 = Join-Path $outDir "s2-code-text.h264"

if (-not (Get-Command $Ffmpeg -ErrorAction SilentlyContinue)) { throw "ffmpeg not found" }
if (-not (Get-Command $Ffprobe -ErrorAction SilentlyContinue)) { throw "ffprobe not found" }

& $Ffmpeg -y -hide_banner -loglevel error `
    -f lavfi -i "testsrc2=size=1920x1080:rate=15" -t 4 `
    -vf "drawtext=fontfile='C\:/Windows/Fonts/arial.ttf':text='UUUCLASS S2 FRAME %{n}':x=80:y=80:fontsize=96:fontcolor=white:box=1:boxcolor=black@0.65" `
    -c:v libx264 -preset veryfast -tune zerolatency `
    -b:v 1500k -maxrate 1500k -bufsize 3000k -pix_fmt yuv420p `
    -g 15 -keyint_min 15 -sc_threshold 0 `
    -x264-params "repeat-headers=1:aud=1" -an -movflags +faststart $mp4
if ($LASTEXITCODE -ne 0) { throw "ffmpeg MP4 generation failed" }

& $Ffmpeg -y -hide_banner -loglevel error -i $mp4 -c copy -bsf:v h264_mp4toannexb -f h264 $h264
if ($LASTEXITCODE -ne 0) { throw "Annex-B extraction failed" }

& $Ffmpeg -y -hide_banner -loglevel error -i $mp4 -vf "select='eq(n,0)'" -frames:v 1 (Join-Path $outDir "frame-000.png")

& $Ffprobe -v error -select_streams v:0 `
    -show_entries stream=codec_name,profile,width,height,pix_fmt,r_frame_rate,nb_frames,duration -of default=noprint_wrappers=1 $h264
Write-Host "fixture: $h264"
Write-Host "SHA256: $((Get-FileHash $h264 -Algorithm SHA256).Hash)"
