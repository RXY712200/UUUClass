# Volcengine RTC runtime: exclusion and the two lawful paths

The public installer excludes the SDK-linked receiver and every Volcengine DLL.
This is not a hidden limitation: the shipped public build simply has no RTC
receive path. The rights basis is in [RIGHTS-RTC.md](RIGHTS-RTC.md).

## Excluded from a public installer

`native/rtc-receiver.exe` (303,104 B, MSVC x64 `/MT`,
`/DELAYLOAD:VolcEngineRTC.dll`) and the vendor runtime (12 DLLs from
`VolcEngineRTC\bin\x64`, SDK 3.60.107.2100): `VolcEngineRTC.dll` (49,897,800 B),
`RTCFFmpeg.dll`, `bytertc_ffmpeg_audio_extension.dll`,
`bytertc_fdk-aac_extension.dll`, `bytertc_nico_extension.dll`,
`bytertc_vp8codec_extension.dll`, `bdaudioeffect-mt.dll`, `effect.dll`,
`libEGL.dll`, `libGLESv2.dll`, `openh264-4.dll`, `pthreadVC2.dll`.

Enforced by `runtime-layout.json` (`rtc-runtime.vendorRequired` + `excluded`) and
`runtime-preflight.cjs`: a `candidate` or unapproved `public` payload that
contains any of them fails before the installer is built.

## Either lawful path, one record

`packaging/windows/vendor-approval.json` (never committed) selects the path:

```json
{
  "schema": "uuuclass.windows-vendor-approval/2",
  "volcengineRtc": {
    "mode": "public-approved",
    "operator": "<owner/school>",
    "agreementReference": "<contract or written permission reference>",
    "scope": "public redistribution of the Windows x64 runtime",
    "approvedBy": "<owner identity>",
    "at": "<ISO-8601>"
  }
}
```

or the same object with `"mode": "operator-private"` and
`"scope": "private deployment to the operator's own machines"`.

### Path A 鈥?approved public bundling (needs written permission)

With a `public-approved` record the complete payload (LGPL media + RTC runtime)
may be staged and a `public` final build claims `complete-rtc`:

```powershell
$env:UUUCLASS_BUILD_MODE = 'public'
$env:UUUCLASS_MEDIA_RUNTIME_SRC = '<complete pack root>'
$env:UUUCLASS_FINAL_BUILD = '1'
node packaging/windows/runtime-preflight.cjs --final --mode public --json
```

### Path B 鈥?private operator deployment (supported today)

The operator holds the Volcengine account and agreement, obtains the SDK itself,
builds the helper from project source and produces **one** pack for its own
machines. No student-by-student setup and no teacher secret is involved:

```powershell
# 1. build the helper against the operator's own SDK (existing script)
modules/local-screen-media/scripts/build-receiver.ps1 -SdkRoot <operator SDK dir>

# 2. record the entitlement (local file, never committed)
#    packaging/windows/vendor-approval.json with mode "operator-private"

# 3. produce a validated private pack
node packaging/windows/runtime-pack.cjs `
  --base <reviewed LGPL payload> `
  --sdk-dir <operator SDK>\VolcEngineRTC\bin\x64 `
  --receiver .local\receiver\rtc-receiver.exe `
  --sdk-version 3.60.107.2100 `
  --operator "<school>" --agreement "<contract reference>" `
  --out <private dir>

# 4. stage the private operator build
$env:UUUCLASS_BUILD_MODE = 'operator'
$env:UUUCLASS_MEDIA_RUNTIME_SRC = '<private dir>'
node packaging/windows/build-installer.ps1 -Role teacher -Version <private version>
```

The pack contents (`native/rtc-receiver.exe`, `sdk/*.dll`,
`runtime-rtc-manifest.json`, `RTC-RUNTIME-NOTICE.txt`) are validated for
architecture, imports, sizes and hashes with the same preflight the installer
uses. It is a private artifact: never uploaded, never attached to a release, and
the staged app records `complete-rtc-operator`.

## What packaging verifies offline

- every required vendor DLL and the receiver are x64 PE files;
- the receiver imports `VolcEngineRTC.dll` (normal or delay-load) and no
  non-system import is missing from `sdk/`;
- each file matches the recorded SHA-256 and size in `runtime-rtc-manifest.json`;
- the approval record matches the build mode (`public` needs `public-approved`,
  `operator` needs `operator-private` with operator and agreement reference);
- a `candidate` build that contains vendor assets is rejected.

No downloader, no vendor call, no SDK redistribution and no fake approval is
implemented. Actual SDK activation, room joins and real RTC remain separately
authorized operations.
