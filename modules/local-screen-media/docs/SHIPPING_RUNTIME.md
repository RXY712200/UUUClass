# Built LGPL media runtime candidate

This replaces the earlier proposed-only profile with an actual local build.
It does not replace the external GPL development tool or authorize a release.

Pinned FFmpeg n9.0.2 source commit:
`946fcce07b6dcd0331c8cc609192aeff5e1924f8`.
Source archive SHA256:
`0aa2b1de2a5698b20a23e93d539a9a8e82ca0117496c5bdf05d198805f42bb3b`.
One archive download was used; the cached RTC SDK did not need downloading.

## Actual build and package

```powershell
./scripts/prepare-runtime.ps1 -MaximumBuildSeconds 240
./build.ps1
./scripts/package-runtime.ps1
```

MSYS2 UCRT64 GCC16.2.0/Make compile the pinned source into shared FFmpeg DLLs
under ignored `.local/shipping-runtime/ffmpeg`. The reproducible wrapper uses
one 60-second/no-retry fetch and an owned 240-second build process-group deadline
with five-second kill grace. No system-wide installation or package purchase.
The initial successful build's raw configure/compiler/install log is retained;
the wrapper is for reproducing the same recipe, not evidence of a second build.

Actual configure/license checks: GPL=0, GPLv3=0, nonfree=0, version3=0,
libx264=0. `ffmpeg -L` reports LGPL2.1-or-later. Encoders are h264_mf, rawvideo,
wrapped_avframe only. H.264 decoding, MF, gdigrab/ddagrab, selected scale/format/
pad filters, Annex-B bitstream filters and pipes/file protocol are included;
network and unrelated devices/codecs are disabled. Assembly was disabled because
the available environment had no nasm; no hardware/older-PC speed claim follows.
Optional NVENC is not included in this minimal candidate. Existing external
NVENC feasibility evidence remains unchanged.

The shipping profile first tries MF hardware, then OS MF software, with explicit
software labeling. It rejects libx264 and external FFmpeg overrides; it never
falls back to a PATH-discovered GPL binary. Package-relative lookup uses
`process.resourcesPath/media-runtime` in a later Electron host, or explicit
`UUUB_MEDIA_RUNTIME_ROOT` for staging tests. Missing assets fail visibly. Node is
provided by the existing Electron host in product composition; end users do not
install a separate Node/FFmpeg/compiler. This ZIP is media assets, not that host
application or a finished installer.

## Contents and closure

Local archive: `.local/media-runtime-candidate.zip`.
Contents: ffmpeg.exe and seven FFmpeg DLLs, libwinpthread-1.dll, owned native
presenter, full corresponding FFmpeg source archive, configure log/build recipe,
native presenter source/build script and notices. No proprietary SDK, SDK-linked
helper, GPU driver, libx264 or development executable is bundled.

PE import scans identify the FFmpeg DLLs, **libwinpthread**, and Windows/UCRT
system DLLs. The unexpected winpthread dependency was included explicitly with
its complete MIT/BSD notice rather than relying on the MSYS2 PATH. Installed
package pin is `mingw-w64-ucrt-x86_64-libwinpthread
14.0.0.r426.g4564ee4b5-1`. GCC runtime GPL text and Runtime Library Exception are
retained for the owned static-runtime presenter/compiler support. FFmpeg LGPL
text, upstream LICENSE.md and the unmodified corresponding-source archive are
included; optional GPL source files in that archive were not compiled.

`runtime-manifest.json` records package file sizes/hashes and source revision.
The evidence copy is under `evidence/b47`. Runtime binary imports, actual license,
encoder list, compiler/configure logs and archive SHA accompany it. The archive
is local and ignored, not a Git/Release binary upload. Full product redistribution
still needs project-license/notice/EULA/patent and code-signing review; no legal
clearance is asserted merely by disabling GPL.

## Functional validation and limits

Tests remove development-tool directories from PATH and run actual packaged
executables. OS MF generates real synthetic H.264 that traverses the SDK-typed
no-room callback/native pipe and existing native decoder/presenter. The normal
24-AU test displays all24. An owned-window GDI capture also encodes/decodes/
presents with package binaries. No owner display was captured in this task.

The MF software backend has material startup buffering/bursting on this machine;
the short owned-window run triggers bounded drops and IDR recovery. Raw counts
and first-presentation time remain in shipping-results.json, not hidden or
presented as equivalent to the accepted NVENC performance. This is a functional
runtime candidate, not a performance/endurance PASS. Windows11 x64 is tested;
intended Windows10/11 requires UCRT and a supported OS MF H.264 codec, including
Media Feature availability on editions that omit it. GPU utilization, older PCs,
assembly-enabled performance, NVENC in this build and installer behavior are
unverified. D.2 and integrated capacity/endurance remain later work.
