# Native Windows client migration (early Preview, in progress)

Branch `integration/native-windows-client` from PR #42 baseline `662991e`.

## Implemented

- WPF `net10.0-windows` self-contained app (native menu, toolbar, About dialog, clipboard,
  role argument) + isolated WebView2 preview host; window launches and stays alive on this host.
- Owner sketch converted to multi-size `app.ico` and applied as EXE icon.
- WiX 5 per-machine MSI for teacher/student, separate product identities, Start-menu shortcut,
  MajorUpgrade.
- Headless classroom core extracted (`native/core`): existing `domain.cjs`/`gateway.cjs`
  (plus `css-policy.cjs`, `preview.js`, bundled `parse5`/`entities`) behind a framed stdio
  protocol. Verified by piped requests: create classroom, set duration, attendance
  (authoritative `until`), state, end; `classroom.json` persisted. Roster text format needs
  `ID Name` lines (the `ID,Name` fixture is rejected by the existing validator).
- Bundled official Node LTS v22.23.5 staged at `native/core/node.exe` (untracked; packaging input).

## Current MSI artifacts (with icon)

- `native/dist/UUUCLASS-Native-teacher-x64.msi` — 51,097,600 B — sha256
  `f7bc48a8f9d9551b4bf5cc7ecdb48be5973d3a59d0bcd21c64c1a0f617f6ff6c`
- `native/dist/UUUCLASS-Native-student-x64.msi` — 51,097,600 B — sha256
  `dacd743a0387e999f476b2bd3e79de9c4386584adf752a0ef5257bd59b1171bb`

## Exact continuation point

1. Wire WPF to the core (spawn `core/node.exe core/main.cjs --data <userData> --role <role>`,
   frame requests, bind state to native controls; add the roster/exercise/editor panels and
   all remaining operations from the parity inventory).
2. Include `core` + Node in MSI components; add WebView2/VC++ prerequisite bootstrap per §267.
3. Verify elevated MSI install/launch/shortcuts; produce old-vs-new screenshot parity evidence;
   continue parity matrix (media, maintenance, update, statistics/ZIP).
