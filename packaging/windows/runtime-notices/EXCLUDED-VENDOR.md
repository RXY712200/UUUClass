# Excluded vendor assets: Volcengine RTC receiver

Packaging deliberately excludes the SDK-linked receiver and every Volcengine DLL.
This is not a technical limitation being hidden: the shipped build simply does
not contain an RTC receive path.

## Excluded files

`native/rtc-receiver.exe` (303,104 B, MSVC x64 `/MT`,
`/DELAYLOAD:VolcEngineRTC.dll`, imports `bcrypt.dll` and `kernel32.dll` normally)
and the vendor runtime directory:

`VolcEngineRTC.dll`, `RTCFFmpeg.dll`, `bytertc_ffmpeg_audio_extension.dll`,
`bytertc_fdk-aac_extension.dll`, `bytertc_nico_extension.dll`,
`bytertc_vp8codec_extension.dll`, `bdaudioeffect-mt.dll`, `effect.dll`,
`libEGL.dll`, `libGLESv2.dll`, `openh264-4.dll`, `pthreadVC2.dll`.

Source and provenance: `modules/local-screen-media/docs/RTC_RECEIVER.md`,
`evidence/b47/receiver-dependencies.log`,
`modules/server-media/evidence/windows-bin-layout.txt` (SDK 3.60.107.2100).
No vendor header, library, DLL or credential is copied into this repository or
into the runtime payload.

## Why

The vendor's redistribution terms for embedding these binaries in a third-party
installer have not been verified or approved. Redistribution is therefore
refused by default; absence of evidence is not treated as permission.

## Enforcement

- `runtime-layout.json` lists every excluded name; `runtime-preflight.cjs`
  fails if one appears in a runtime source tree or a staged app.
- The only override is a human-recorded approval file
  `packaging/windows/vendor-approval.json`:

  ```json
  {
    "schema": "uuuclass.windows-vendor-approval/1",
    "volcengineRtcRedistribution": "approved",
    "sdkVersion": "3.60.107.2100",
    "approvedBy": "<owner identity>",
    "at": "<ISO-8601>"
  }
  ```

  plus an explicit build with `UUUCLASS_ALLOW_VENDOR_RECEIVER=1`. The file is
  never committed; packaging never infers approval from the presence of a binary.

## Lawful operator-supplied path (no bundling)

An operator who has their own valid vendor entitlement can provision the receiver
outside the installer:

1. Obtain the Windows x64 Volcengine RTC SDK under the vendor's terms.
2. Build the helper from the project source with the existing script:
   `modules/local-screen-media/scripts/build-receiver.ps1 -SdkRoot <sdk dir>`
   (produces `rtc-receiver.exe`, links the real `VolcEngineRTC.lib`).
3. Place `rtc-receiver.exe` at
   `<install dir>/resources/media-runtime/native/rtc-receiver.exe` and make the
   vendor DLL directory available to the helper's explicit SDK-directory load
   path (`--sdk-dir`), never via an untrusted working-directory search.
4. Record the approval file if the same binaries are ever to be bundled.

This path and any real SDK/room use require separate owner authorization; this
branch performs no vendor download, activation, token use or real RTC test.
