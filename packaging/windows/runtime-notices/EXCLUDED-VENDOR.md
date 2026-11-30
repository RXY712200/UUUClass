# Volcengine RTC runtime: separation, exclusion and the private path

The public generic teacher/student installers exclude the SDK-linked receiver and
every Volcengine DLL. That is the intended product shape, not a hidden
limitation: generic software works for teaching and local screen mode, and RTC
receive is an **operational runtime** provisioned by the operator. Rights basis
and status: [RIGHTS-RTC.md](RIGHTS-RTC.md).

## Separated artifacts

| Artifact | Distribution | Contains |
|---|---|---|
| Public generic installer | public | application, owned LGPL media payload; **no** vendor runtime, no owner server/account/AppId, no `.uuuconfig` |
| Private operator runtime pack | private, operator-controlled | `native/rtc-receiver.exe` + `sdk/*.dll` from the operator's own SDK + `runtime-rtc-manifest.json` + `RTC-RUNTIME-NOTICE.txt` |
| Teacher `.uuuconfig` | private, teacher-local | server endpoints/trust/join data only; never provides client DLLs and is never bundled |

A `.uuuconfig` cannot supply a missing client runtime, and a runtime pack cannot
configure a server. Both are required for a real classroom, and both stay outside
public software distribution.

## Approval record (local only, never committed)

`packaging/windows/vendor-approval.json` is git-ignored. It must name the actual
agreement and scope — a bare flag is refused:

```json
{
  "schema": "uuuclass.windows-vendor-approval/2",
  "volcengineRtc": {
    "mode": "operator-private",
    "operator": "<operator>",
    "agreementReference": "<agreement / order reference>",
    "scope": "private deployment to the operator's own machines",
    "approvedBy": "<owner identity>",
    "at": "<ISO-8601>"
  }
}
```

`mode: "public-approved"` exists only for a later explicit owner decision to
bundle the vendor binaries publicly under a written agreement. It is not
required for the generic software and is not a release gate.

## Path B — private operational runtime (supported today)

The operator holds the Volcengine account and agreement, builds the helper once
from project source, produces **one** pack for its own machines, and installs it
with the same generic software. No per-student SDK setup, no teacher secret, no
downloader.

```powershell
# 1. build the helper against the operator's own SDK (existing script)
modules/local-screen-media/scripts/build-receiver.ps1 -SdkRoot <operator SDK dir>

# 2. record the entitlement locally (git-ignored, never committed)
#    packaging/windows/vendor-approval.json with mode "operator-private"

# 3. produce a validated private pack from the reviewed LGPL payload
node packaging/windows/runtime-pack.cjs `
  --base <reviewed LGPL payload> `
  --sdk-dir <operator SDK>\VolcEngineRTC\bin\x64 `
  --receiver .local\receiver\rtc-receiver.exe `
  --sdk-version 3.60.107.2100 `
  --operator "<operator>" --agreement "<agreement reference>" `
  --out <private dir>

# 4. stage the private operator build (never published)
$env:UUUCLASS_BUILD_MODE = 'operator'
$env:UUUCLASS_MEDIA_RUNTIME_SRC = '<private dir>'
node packaging/windows/runtime-preflight.cjs --mode operator --final --json
./packaging/windows/build-installer.ps1 -Role student -Version <private version>
```

The pack is validated for architecture, imports, sizes, hashes and
record/manifest identity with the same preflight the installer uses.

## Offline checks

- every required vendor DLL and the receiver are x64 PE files;
- the receiver imports `VolcEngineRTC.dll` (normal or delay-load) and no
  non-system import is missing from `sdk/`;
- each file matches the recorded SHA-256 and size in `runtime-rtc-manifest.json`;
- the pack's distribution, operator and agreement reference match the record;
- a `candidate` or `public` build containing vendor assets without a matching
  public record is rejected;
- a `.uuuconfig`, AppKey or provider secret anywhere in the payload is rejected.

No downloader, vendor call, SDK redistribution or invented approval is
implemented. SDK activation, room joins and real playback remain separately
authorized operations.
