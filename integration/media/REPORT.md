# S6/B4 initial server-media composition — Section 110.1

Roadmap read from remote main `2e6f2f59afa86adfc236aa016d4e74dea0770feb`.
Composition base: frozen PR14 `7199902f998414cca42f2641c43a33a9b85b74d5`.
Branch: `integration/s6-server-media`; target: `integration/d1-window-policy`.
Linux-tested composition: `632bac8979c2d85d1d89ed8a176bbd589794a5d7`.
The final report/evidence commit also preserves six unchanged B demo files that
are otherwise covered by the classroom baseline's generic demo ignore rule.
All new composition code and modified donor sources remain identical to the
successful Linux-tested revision.

## Selection and isolation

| Component | Exact donor | Selection |
|---|---|---|
| Classroom/checks/window policy | PR14 `7199902f998414cca42f2641c43a33a9b85b74d5` | Existing teacher authority, authenticated sessions, check delivery/outcomes and whole-window policy |
| Windows B4 | PR7 `5bd09ce8ab01b2d6c6edb79f5ace1aca924af6f2` | ScreenSource, one encoder, S3SourceAdapter, SDK-typed receiver bridge, EncodedReceiver/Player |
| Linux S5 | PR5 `e3442a5ba0334dd89ce8189ec4353f14d621dba0` | Single scheduler, durable ledger, private native owner, bounded workers, US31 ingress |

All189 B donor files and181 S donor files are retained. B changes one file:
Player accepts an optional presentation-surface factory. S changes three files:
controller S6 option, ledger overdrawn query, scheduler break-before-make and
hard allowance behavior. Existing native worker/supervisor, protocols and all
accepted donor evidence remain unchanged. `evidence/s6/selection-manifest.json`
records exact counts, modified paths, Git identities and executed-source hashes.
No changes to frozen source branches, PR7/5/14, Harness feature branches, main,
classroom statistics/material features, installers or P2P. One dedicated free
public Linux workflow was separately owner-authorized; existing ordinary
Windows CI was not polled. No merge, deployment, tag or release.

## Implemented host/application path

`integration/media/app-main.mjs` installs narrow main-frame/role-checked controls.
Teacher source selection uses the existing B opaque source catalog; the renderer
cannot supply an arbitrary HWND, source configuration, SDK directory or token.
Explicit teacher classroom creation/open and explicit broadcast start are separate
permissions. Recovered unfinished classroom history is ended at main startup;
records remain, but history does not silently reopen live authority or media.
No student command can create a publisher without current teacher broadcast scope.

The teacher source reuses ScreenSource and S3SourceAdapter. Only one source/encoder
is owned. TLS/HELLO/READY gate source start; scoped backend readiness is displayed
as ingress-ready, never as student playback. Stop fences the broadcast first,
requests capture stop, waits actual server worker retirement, writes/drains US31
STOP and verifies controller exit. Failed/unavailable cleanup remains uncertain.
Teaching, editor, attendance, checks, materials and submissions remain independent.

`server-link.mjs` adds a private host namespace to the existing Socket.IO transport,
not a new relay or public control listener. A separate owner-provisioned host
capability authenticates one Linux agent over the existing teacher TLS route. It
is never included in join bundles, student state or preload. Commands/events bind
classroom UUID, broadcast UUID and broadcast generation. Frame/queue/request/ACK
bounds and immutable run receipts fence conflicts; viewer binding is additionally
checked by the existing classroom authority. Media IDs use opaque participant UUIDs,
not student IDs. Stale subscription events cannot retire a renewed assignment.

`server-cli.mjs` / `linux-agent.mjs` are the server-side host adapters. The Linux
Python shim `server_agent.py` alone creates the inherited SOCK_SEQPACKET capability
and launches the actual existing S5 controller. It adds no second scheduler or
classroom data store. Local six-second authority leases, scoped renewal, stop and
optional protected persisted fence state prevent indefinite authority after host
loss. Deployment must configure the fence path and protect both host config files.
Teacher loss ends the local live classroom; the server fences its own generation,
without inventing teacher business records. Student main separately expires stale
teacher contact and closes media/returns the existing proxy to revoked/join state,
preserving pending/archive/editor data. Normal teacher close ends the classroom
without asking students to save first.

## Policy composition

The operational S6 entrypoint always enables break-before-make; the accepted S5
standalone default remains available unchanged for historical evidence.

On automatic pressure retirement: fence affected assignments, emit media-stop
requirement and initiate actual native publisher DRAIN, then issue the automatic
prompt. Delivery and response reuse existing classroom check APIs/outcomes. Only
affirmative current confirmation **and confirmed old worker stop** queue a fresh
higher-generation demand through ordinary safe memory/allowance admission. Yes
does not preserve old playback. Decline/timeout/unknown remains stopped; unaffected
workers and teaching remain. Failed leave keeps liability uncertain. The existing
manual teacher check has no media-stop side effect. Ordinary application main
stops its owned receiver before returning a stop-bearing view to the prompt UI.

Hard quota/unknown observations fence the affected app immediately, never wait for
a ten-second check. Structured trusted usage observations reuse the existing ledger
reconciliation; no provider endpoint/API is invented or contacted. Other eligible
workers can remain. No safe app stops the broadcast with a reason while classroom
business continues. Fully reserved active lease costs are distinguished from new
unreserved headroom; publisher/viewer/leave exposure remains conservatively charged.
No live provider hard cap, token revocation or instant billing stop is asserted.

The Windows host uses Electron powerMonitor.getSystemIdleTime (verified in the
installed pinned API declarations), not focus or screen motion. Injected-clock
checks prove30-second warning, ten-second grace, stop at40 seconds and no
automatic resume. Input/explicit-continue reset is wired but has no separate
Windows UI observation in this task. A native teacher warning dialog plus
in-app status is wired. Actual Windows foreground/dialog behavior is not verified.

## Receiver and whole-window compatibility

The existing WindowsRTCBridge and EncodedReceiver remain the receiver path. An
EmbeddedSurface accepts the same UBF1 BGRA stream from the existing Player/FFmpeg
decoder, bounds one frame/one ACK, and reports presented only after sink ACK.
The Electron adapter draws into a canvas inside the existing student application;
it does not create a separate top-level player that bypasses fullscreen/topmost
or ordinary app exit. Renderer ACKs are main-frame/role checked. Generation reset,
stop and old-key rejection preserve the B decoder boundary. This is a new
presentation sink, not a new media decoder/framework.

No-room assignment is honestly labeled: it does not silently play a synthetic
fixture in place of teacher video. The fixture receiver entrypoint is explicit,
finite and test-only. Real RTC grants/session provisioning are unavailable, so
live receiver start and live server mode are refused. Helper-ready, ingress-ready,
assignment and actual decoded/presented state are separate.

## Executed verification

Focused pass plus one correction pass, then source frozen for the authorized job:

- JavaScript:10/10 pass (four S6 session tests plus existing narrow classroom
  check/window-policy cases). Explicit activation, authenticated/stale denial,
  idle cutoff, teacher lease vs quota behavior, stop/check/fresh-generation order.
  The initial assertion failure is retained separately; it called current() after
  intentionally ending the classroom, where current() correctly refuses access.
- Python S6 policy:4/4 pass with injected clock/telemetry and a labeled policy-only
  control stub: stop-before-prompt, confirmation/confirmed-stop/recovery, unknown
  response, no-safe allowance and provider-unknown cutoff. These are not native
  SDK leave/provider-settlement observations.
- Actual Windows accepted native helper + existing packaged LGPL FFmpeg decoder:
 15 AUs crossed the actual SDK-typed no-room callback/IPC,13 decoded BGRA frames
  reached the embedded-frame ACK sink; retired keys and stop were rejected/fenced.
  No SDK initialized/joined, capture, recording or screenshot. The sink is an
  automated framebuffer ACK fixture, **not an actual Electron canvas or scan-out**.
- One owner-authorized Linux job46239919575/job141274164319 passed in34 seconds
  at exact632bac8. Actual existing classroom authority, TLS Socket.IO host channel,
  B S3 adapter, private Python capability, S5 scheduler and native SDK-free worker.
  Synthetic encoded input only.209 AUs sent; actual worker DRAIN acknowledged118
  during its active interval, STOPPED/exit0; controllerFinal ok/nativeExit0/workers0.
  Zero-worker/start/observation/drain intervals explain different counts; this is
  not an all-frame fanout or remote playback equivalence claim.

Raw logs/results/provenance are under `evidence/s6`. No old standalone S1–5 scale,
120-client/3000-draft, long endurance, GPU matrix or unrelated Electron/NSIS retry.

## Reproduction

On a clean Linux checkout with existing g++, OpenSSL headers/tools, Python3, Node:

```sh
npm ci --ignore-scripts --no-audit --no-fund
bash integration/media/tests/run-linux.sh
```

This builds the same SDK-free worker once, generates disposable distinct mTLS
server/client credentials, uses the existing checked synthetic Annex-B fixture
and executes the focused composition. It does not need FFmpeg, SDK download,
real credentials, provider calls or an external listener. Private files live
under ignored integration/media/.local; native build stays in the S module cache.

Windows receiver fixture uses the accepted local helper and packaged runtime:

```powershell
$env:UUUB_RUNTIME_MODE='shipping'
$env:UUUB_MEDIA_RUNTIME_ROOT='<accepted B candidate directory>'
$env:UUU_S6_RECEIVER_HELPER='<accepted B no-room rtc-receiver.exe>'
node integration/media/tests/windows-no-room.mjs
```

The package/helper remain local; no proprietary SDK, binary runtime or driver is
redistributed in this PR. Actual encoder/capture performance evidence is inherited,
not repeated. Ordinary deployment uses protected --media-config / server CLI config,
existing authenticated teacher route and a provisioned ingress route; see source
constructor fields. No turnkey remote provisioning or installer is claimed.

## Remaining live/deployment boundary

Initial no-room application/controller composition is delivered; **full S6/B4 live
product acceptance remains pending**. Real RTC playback/grants are hard-gated.
There is no approved role-scoped token issuer/renewal/revocation/settlement adapter,
no verification that outstanding provider tokens cannot still join/bill, no new
SDK room/remote playback/leave experiment, and SDK redistribution rights are open.
The frozen experimental SDK/helper duration caps are not extended or represented
as a class-length lease solution. Native ingress remains loopback/ephemeral in the
fixture; real cross-machine authenticated routing/provisioning is an external
host/deployment gate. Teacher Windows capture and student Windows playback were
not connected through a live remote RTC service in this task.

The actual Electron canvas, idle warning visibility, remote student lease-expiry
screen and main application entry/exit need a later authorized Windows trial.
The code is wired and narrow checks pass, not a full desktop/installer claim.
No physical viewer capacity, billing guarantee, actual provider cutoff or complete
failure-space proof follows from this small no-room test. Coordinator selects the
next composition/D1 boundary; this delivery does not start D2/D3 or merge anything.
