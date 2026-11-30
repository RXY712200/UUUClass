# Native Windows client migration (early Preview, in progress)

Branch `integration/native-windows-client` from PR #42 baseline `662991e`.

## Implemented

- WPF `net10.0-windows` self-contained app (native menu, toolbar, About dialog, clipboard,
  role argument) + isolated WebView2 preview host; window launches and stays alive on this host.
- Owner sketch converted to a rounded-square multi-size `app.ico` by explicit geometry\n  (`make-icon-rounded.py`): 20% corner radius (256→51,128→26,64→13,48→10,32→6,16→3 px),\n  12% inset safe area, symbol unchanged and centered. Applied as EXE/application icon.
- WiX 5 per-machine MSI for teacher/student, separate product identities, Start-menu shortcut,
  MajorUpgrade.
- Headless classroom core extracted (`native/core`): existing `domain.cjs`/`gateway.cjs`
  (plus `css-policy.cjs`, `preview.js`, bundled `parse5`/`entities`) behind a framed stdio
  protocol. Verified by piped requests: create classroom, set duration, attendance
  (authoritative `until`), state, end; `classroom.json` persisted. Roster text format needs
  `ID Name` lines (the `ID,Name` fixture is rejected by the existing validator).
- Bundled official Node LTS v22.23.5 staged at `native/core/node.exe` (untracked; packaging input).

## Current MSI artifacts (with icon)

- `native/dist/UUUCLASS-Native-teacher-x64.msi` — 51,105,792 B — sha256
  `a0efedd38bebe90b06d6957fb53ae20536db3139f6f60b212b8aba44f3449f29`
- `native/dist/UUUCLASS-Native-student-x64.msi` — 51,105,792 B — sha256
  `c8b833d16a4153f1fa27ac4ad7de0f5c5d4d8c48d7815d94e137b31d9f1c1520`

## Exact continuation point

1. Wire WPF to the core (spawn `core/node.exe core/main.cjs --data <userData> --role <role>`,
   frame requests, bind state to native controls; add the roster/exercise/editor panels and
   all remaining operations from the parity inventory).
2. Include `core` + Node in MSI components; add WebView2/VC++ prerequisite bootstrap per §267.
3. Verify elevated MSI install/launch/shortcuts; produce old-vs-new screenshot parity evidence;
   continue parity matrix (media, maintenance, update, statistics/ZIP).
