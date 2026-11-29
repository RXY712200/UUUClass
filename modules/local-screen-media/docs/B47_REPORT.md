# Section 47.1 completion candidate

Assignment: roadmap `a9ffb949b2b9105b7052b036ba7bd53a2d7386a6`, §47.1.
Starting revision `81ee593db8a553145f87fde8fb07ab41add7bec5`, same independent
`module/local-screen-media` / Draft PR7. All changes remain under this module.
Accepted B.1–B.3/B.4 evidence is retained. No performance matrix, owner-screen
capture, RTC room join, VPS operation, purchase or moving-branch integration.

## Delivered

### Actual SDK-typed Windows receiver bridge

The selected Windows SDK was available in the existing external SDK cache. Its
archive hash matches the reviewed Windows3.60.107.2100 input. The cache was read
only; no Harness configuration/credential or SDK binary was copied into Git.
MSVC x64 compiles and links the minimal helper against actual headers/import
library, with delayed vendor DLL loading. `RTC_RECEIVER.md` documents the exact
supported APIs/metadata and provenance from reviewed S2 observer/room code at
`be8e7b3dc3a2c856f742df7d38baaaf8528176f2`.

The helper owns one selected stream and one bounded AU queue. SDK video callbacks
copy before returning, use try-lock/drop and never write to JS/UI pipes. The
writer computes BCrypt SHA256, serializes stream/generation/local callback order/
timestamp/status, and performs bounded binary IPC. Decoder and presentation reuse
EncodedReceiver/Player/FFmpeg/native surface. Stream-status changes retire old
generations before later AUs; no sender/network AU identity is fabricated.

The real room path is compiled: ordinary create engine, register encoded observer,
room handler/join, expected-stream-only external decoder/manual subscription,
keyframe requests, leave/unregister/destroy. Private session fields travel from
main to helper stdin, not command line/renderers; there is no AppKey field.
Literal host opt-in, native flag, trusted SDK directory and private bounded
configuration gate SDK mode. Both parent and native helper bound the lifetime;
parent forced termination is never counted as graceful SDK leave.

No-room uses the same actual observer interface, queue, framing and native-to-Node
pipe. The fixture overwrites callback memory after return. Normal24 AUs are
copied/written/presented24/24/24. Corrupt/truncated/oversized input after earlier
valid presentation exits10. Stale stream/generation is rejected. Delayed writer
pressure stays at two queue slots, drops dependencies and produces actual native
presentation after decoder recovery. A truly paused stdout pipe terminates
nonzero under its writer bound. Explicit opt-in refusal and cancellation are
also verified. All no-room helpers report SDK initializations0 and SDK DLL
loaded=false. **This is native receiver-boundary proof, not a real SDK room test.**

### Built shipping codec/runtime candidate

The pinned FFmpeg9.0.2 source was downloaded once and built successfully in the
existing isolated MSYS2/UCRT environment. GPL/nonfree/version3/libx264 are disabled;
the actual binary reports LGPL2.1-or-later. The minimal shared-library profile
uses OS Media Foundation hardware preference/software fallback and native H.264
decoding. No system-wide installation or new dependency purchase occurred.

`.local/media-runtime-candidate.zip` contains codec DLLs/executable, owned native
presenter, required winpthread DLL, corresponding FFmpeg source/build inputs and
full notices. Actual PE imports identified winpthread; it was explicitly included
with its MIT/BSD notice. GCC runtime exception/text are retained. Files/hashes
and archive checksum are committed as evidence; binaries/source archive remain
local/ignored, not a GitHub Release. SDK-linked helper/vendor SDK/driver are
excluded pending redistribution review. See SHIPPING_RUNTIME.md.

Package-relative lookup and a shipping allowlist prevent silent fallback to the
external GPL tool/libx264. Clean-PATH tests use only packaged assets plus Windows
system codecs. Actual synthetic encoding, native callback/pipe, live decoding/
presentation and owned-window capture are verified. Runtime consumers use the
existing Electron host's Node; end users need no separate FFmpeg/Node/compiler.
The archive is media assets, not the integrated host or D.2 installer.

This software-MF profile has substantial startup buffering/bursting on the tested
machine, causing bounded drops/IDR recovery in the short source test. The final
raw shipping-results.json gives the actual counts/time; it is not a claim of
NVENC-equivalent latency/bitrate or performance PASS. Low-delay mode is enabled
through FFmpeg's existing MF support. No repeated tuning/matrix was performed.
Optional NVENC is not in this minimal build; existing external NVENC evidence
remains accepted separately. Older hardware and assembly-enabled performance
are not established by the functional candidate.

### Real S.3 startup/cancellation blockers

The five-second READY deadline is replaced by a host-configured **total startup
deadline**, default30000ms, validated100–60000ms. TLS, HELLO, READY and source
startup share its remaining time; TLS/identity verification is retained and
capture still starts only after authenticated READY. The host must reserve time
for media/cleanup inside its separately authorized role budget; a larger B
deadline is not permission to expand RTC/cost scope.

Stop during TLS/READY/source startup cancels both waiters, destroys/awaits the
owned socket/source task and detaches listeners. Begin failure performs cleanup
before rejection; late faults cannot emit a false streaming state. Original
start rejects explicit cancellation while stop settles; real prior failures
remain failures. Focused tests cover a 5.5s delayed READY, cancellation before
TLS completes and while waiting READY, timeout, and bad identity. These are
adapter regressions, **not new native S.4 interoperability evidence**.

## Reproduction and evidence

Prerequisites for building: existing MSVC x64, MSYS2/UCRT GCC/Make, Node24 test
driver and the external pinned Windows SDK. These are developer tools, not user
runtime requirements. The accepted Electron host supplies Node after integration.

```powershell
./scripts/prepare-runtime.ps1 -MaximumBuildSeconds 240
./build.ps1
./scripts/package-runtime.ps1
# Existing ephemeral test TLS files may be reused; no real credentials:
./tests/tls-fixture.ps1 -EvidenceDirectory evidence/b47
./tests/run-b47.ps1 -SdkRoot '<external Windows SDK VolcEngineRTC directory>'
node tests/b47-summary.mjs
```

The initial successful build is not repeated by validation. run-b47 compiles the
receiver, runs units/startup tests, then sets shipping profile and a PATH limited
to Windows system directories for native bridge/runtime tests. It restores its
process environment. Tests use synthetic frames/owned windows only, not a new
capture of the owner's display. Local fixture TLS keys remain ignored.

Evidence is separately under `evidence/b47/`: source/binary/dependency hashes,
SDK provenance, build/config/license/import logs, native IPC/per-frame states,
positive and nonzero negative exits, startup/cancellation traces, cleanup and
summary. Initial software-MF attempts remain visible. Final units include the
targeted literal-opt-in guard (16 tests); the earlier focused-suite aggregate
also remains, rather than rewriting its history.

## Remaining gates / exact blockers

- Actual SDK room admission, Windows remote Annex-B format, SDK teardown under
  network failure and real SDK keyframe recovery were not run; no such join was
  authorized. Compile/link/no-room proof must not be promoted to RTC PASS.
- Native Linux S.4 interoperability cannot run locally: `wsl.exe --list --quiet`
  exits1 and reports WSL is not installed (saved JSON). No local authorized Linux
  runtime/native S4 executable is available in this checkout. No WSL install,
  VPS access or replacement Node harness proof was substituted.
- Full C/S/B main-app composition, embedding the student video surface and
  session issuance remain later S.6/D.1 work on a reviewed integration branch.
  Neither C/A authority nor moving S branch was modified.
- The built codec candidate is LGPL-profile verified, not a legal clearance.
  Proprietary SDK redistribution, project license, installer/EULA/notices, AVC
  patent obligations and code signing remain product gates. Source/notices are
  included for this local candidate. D.2 installer is not delivered here.
- Optional NVENC in the new build, old PCs, sustained performance, higher media
  population and physical scan-out/subjective visual acceptance are unverified.
  Accepted earlier performance evidence is retained without repetition.

Finite delivery is a normal commit/push to existing Draft PR7, not merge/tag/
release. Coordinator independently reviews these component/runtime artifacts.
