# S.5/S.6/B.4/D.1 server-product closure — evidence

Status: complete feasible source composition and offline verification. Not a
live RTC/provider, Linux process, installer or real-device acceptance.

## Provenance

- Branch: `integration/server-product-closure`
- Base: frozen PR25 `77622c7abce773cb34fc38bc230c6372a72a7cd7`
- Donor PR27 `73697125e511de02dbf5f7e76d3cebeab74e5ed8`
- Common S5 donor PR23 `ad08a8f412be090b458996de502dd653e8836297`
- Donor histories preserved; no existing PR merged/closed.

## Implemented

- Selected formal `volcengine-vps` profile is loaded before business transport
  startup; if no CLI override, its bare HTTPS endpoint/port and route become the
  teacher business endpoint/route. Explicit CLI values retain precedence.
  Experimental self-hosted profile never drives the business route.
- Profile schema is strict/bounded and rejects unknown fields, URL credentials,
  query/fragment/path, secret-bearing fields and malformed AppId identifiers.
  Profiles are role-userData local, atomic, teacher-only IPC; exports are public
  only. Active-class edit of the selected profile, import, delete and switch are
  refused. No original-owner defaults or silent fallback.
- Formal backend remains fail-closed/unavailable in this offline candidate; local
  teaching is preserved, and no no-room/media config is invented as live.
- Experimental self-hosted mode remains clearly labeled unavailable; no backend,
  receiver or cascade was added.
- PR27 S5 durable allowance/ledger, scheduler/runtime/controller, server agent
  and grant seam retained. Live provider remains disabled; no token/secret.
- Existing media/grant/gating/receiver boundaries and maintenance/window/version/
  image/teaching/statistics behavior preserved.
- Teacher profile import uses a bounded main-process file chooser/preview, not
  renderer file text; strict schema, non-secret export and active-class guard.
- Shared update hook contract is installed at runtime: `__uuuclassCanUpdate`
  requires idle/no media/no relay; `__uuuclassReserveUpdate` is one-shot, blocks
  new classes, prompts normal statistics save, shuts down media/relay/maintenance,
  and releases on cancel/failure. No installer/update execution.

## Focused verification

| Suite | Result |
|---|---|
| Python S5 lifecycle (`test_s5*.py`) | 38 discovered, 36 passed, 2 platform skips, 0 failures |
| S6 policy | 4/4 |
| JS grants + s5 allowance seam | 24/24 |
| Server profiles + main-owned chooser | 5/5 |
| Actual staged teacher selected-profile startup | 1/1 |
| Actual staged both-role main/preload + update hooks | 1/1 |
| Shared update hooks unit | 1/1 |
| Composition/menu/preload/staging | 5/5 |
| D3 business lifecycle | 1/1 |
| Maintenance lifecycle/statistics | 7/7 |
| Media session/no-room | 4/4 |

Raw logs in this directory. Prior accepted native Linux evidence and PR27 raw
logs remain preserved; no native rebuild.

## Remaining genuine gates

Actual Volcengine account/AppIds, official issuer/token/removal permissions,
key custody, allowance/expiry/overage policy, normal class duration and provider
settlement; selected profile's real media-server adapter and secret provisioning
(not in repo); actual Linux exact-head process/controller run; provider delivery/
receiver and real native playback; Windows GUI/installer and real classroom trial.
No VPS, provider call, token generation, paid service, deployment, packaging edit,
manual CI, merge, tag or release.


## Actual local Electron GUI verification

Actual packaged Electron launched on this host through Playwright (no
`ELECTRON_RUN_AS_NODE`):

- Teacher title `UUU课堂 · 教师端`; menus
  `课堂|编辑|查看|设置|诊断|统计|帮助|窗口`; actual About menu opened
  `教师端 · 版本 0.1.0 · UUUCLASS`; no teacher maintenance/password UI.
- Student title `UUU课堂 · 学生端`; menus
  `课堂|编辑|查看|诊断|帮助|窗口` (no Settings); actual About opened
  `学生端 · 版本 0.1.0 · UUUCLASS`.
- About-focused hidden `QUIVELD` opened local maintenance dialog showing that
  no local verifier is configured; no password field or remote privilege.
- Teacher 1024×700 no horizontal/vertical page overflow; student controls wrap,
  page scrollWidth 1009 < viewport, vertical scroll available; CSS label now
  renders `作答状态：`.
- Screenshots and details: `evidence/server-product-closure/gui/`.


## §148.1 follow-up

- Update reservation now remains held after successful prepareQuit until explicit
  terminal `release()`; failed prepare releases. Teacher create and student
  join/import-join are blocked while reserved. `valid()` remains available.
- Selected formal profile can carry protected local absolute references for
  relay config, frpc binary, TLS certificate/key; they are applied before
  transport/relay bootstrap when CLI is absent and never appear in public export.
- Teacher/student role-specific menus and ordinary About preserved; Check Updates
  menu is visible and truthfully reports that this local candidate has no
  packaged update controller.
- Student hidden QUIVELD maintenance dialog uses the existing scrypt verifier,
  bounded to 5 attempts/minute, only when a per-install verifier exists. It does
  not grant remote/host data mutation. Current local file is unprovisioned, so it
  reports unavailable.
- Formal live media adapter/provider issuance remains external; no mode guard was
  flipped or synthetic live path claimed.
