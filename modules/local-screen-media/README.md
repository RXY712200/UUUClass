# Local Windows screen media — B.1–B.3

Latest: [Section 47.1 report](docs/B47_REPORT.md), [Windows RTC bridge](docs/RTC_RECEIVER.md)
and [built shipping runtime](docs/SHIPPING_RUNTIME.md). The native SDK receiver
boundary now compiles/links and passes no-room pipe/playback tests; real RTC
remains gated. A minimal LGPL/MF runtime candidate is actually built under
ignored `.local/media-runtime-candidate`, separate from the GPL development tool.
Follow those current commands rather than rerunning the accepted performance matrix.

Section 37.1 continuation: see [current report](docs/B37_REPORT.md),
[B.4 adapter boundary](docs/B4_INTEGRATION.md) and [packaging options](docs/PACKAGING.md).
The accepted 2527630 feasibility evidence remains in place. The latest focused
evidence is separately recorded under `evidence/b37/`; do not rerun the six-cell
matrix merely to validate these adapters.

Independent Section 31.1 candidate. All changes live in this directory. No A/S/P
branch is merged or modified; no cloud, RTC join, listener, audio, recording,
camera, remote control, installer or Electron integration is implemented.

This demonstrator uses **external FFmpeg** for native capture/H.264/decoding and
a small compiled Win32 surface for actual live presentation. No codec algorithm,
WGC replacement, FFmpeg/OBS source or third-party binary is vendored. See
[reuse and rights](docs/REUSE.md), [component contract](docs/CONTRACT.md) and
[measured results and limits](docs/REPORT.md).

## Build and finite validation

Windows interactive desktop; Node 24+, MinGW-w64 g++ with Windows headers, and
an independently installed FFmpeg with ddagrab, gdigrab, H.264 encoders/decoder.
The tested executable versions and hashes are in `evidence/`. Set
`UUUB_FFMPEG` to an absolute executable path if needed. No npm dependencies.

Run from `modules/local-screen-media`:

```powershell
./build.ps1
npm test
node src/cli.mjs probe
node tests/presentation-regression.mjs
node tests/failure-regression.mjs
node tests/native-validation.mjs
node tests/summarize.mjs
```

The native validation is finite (~one minute). It creates and captures only its
own Win32 text/moving-bar window, at a real 1920x1080 client size before the
resize test. It separately exercises generated FFmpeg synthetic input. It saves
numeric logs, not screen recordings. It opens visible test/playback windows.

`failure-regression.mjs` uses the measured NVENC backend for its short abort
regression; on a different machine change that explicit test backend to the
successful result of `probe` (not a claim of universal NVENC support).

## Explicit owner-selected source

Enumeration alone does not capture. Window entries contain HWND/title/client
size. Display entries are DXGI adapter/output indexes; the current display
adapter supports adapter 0 only. Choose the intended visible source:

```powershell
node src/cli.mjs sources
node src/cli.mjs displays
# Replace the HWND with the chosen current decimal handle:
node src/cli.mjs run --source window --hwnd 123456 --fps 15 --bitrate 1500000 --seconds 10
# Explicit whole-display capture, only when you intend to share display 0:
node src/cli.mjs run --source display --adapter 0 --display 0 --fps 15 --bitrate 1500000 --seconds 5
# No screen capture:
node src/cli.mjs run --source synthetic --seconds 6
```

There is no automatic fallback from a failed source to another window/display.
Close the playback window or press Ctrl+C to stop owned media processes. Each
CLI run has a 2–60 second deadline. A selected window minimize/disappearance
ends that run explicitly; restore/reselect and start a new run. Resize restarts
the single encoder after the old process exits and resumes on SPS/PPS/IDR.

For a noninteractive DXGI failure, preserve the JSON failure and `encoderExit`
stderr, then run the explicit display command above in the owner's logged-in
Windows session. Do not change firewall, desktop security, or capture permissions
to mask an error. On the owner's explicit consent, adapter 0/output 0 was
captured for approximately five seconds in Section 37.1: 78 encoded/decoded/
presented frames, one final AU flushed, no forced stop or tail discard. Other
display/adapter mappings and machines remain unverified. This command captures
the selected whole display; do not run it as an unattended generic test.

## Focused B.4 preparation checks

```powershell
New-Item -ItemType Directory -Force .local/electron | Out-Null
Copy-Item package.json,package-lock.json .local/electron/
npm ci --prefix .local/electron --no-audit --no-fund
./build.ps1
./tests/tls-fixture.ps1
node --test tests/*.test.mjs
node tests/presentation-regression.mjs
node tests/presentation-generation.mjs
node tests/failure-regression.mjs
node tests/lifecycle-regression.mjs
node tests/s3-loopback.mjs
node tests/electron-demo-smoke.cjs
node tests/b37-summary.mjs
```

The mTLS harness binds only 127.0.0.1 with ephemeral test certificates under
ignored `.local/b37-tls`. No real S credential/config is used. Focused native
checks use owned windows or synthetic input only. No room joins, VPS, recording
or screenshots. The full native S.4 Linux ingress is not run by this harness.

Launch the isolated two-window component demo with `npm run demo`. Its native
playback is a separate window; it is not the main teaching application. Source
selection, teacher control and student media status are functional. The approved
A/C layout/colors remain unchanged. A subsequent production composition must
bind the S transport and C.1-authorized lifecycle rather than install another
classroom authority.

## Flicker correction

An owner-observed per-frame flash was attributable to drawing a white background
directly to the playback DC before its image. The source and playback now build
complete frames in a persistent compatible back buffer, suppress background
erasure, and expose only one completed `BitBlt` per new frame. Buffers are
recreated on client resize and all GDI objects are released. The solid red/blue
regression checks 12 actual front-DC color readbacks after presentation. It is
functional evidence, not owner visual acceptance or glass-to-glass measurement.
