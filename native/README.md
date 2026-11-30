# Native Windows client migration (early Preview)

Branch `integration/native-windows-client`, created from PR #42 baseline
`662991e2936cb4585a90e464f2ae5a39db7f39b3` per roadmap §266.

## Implemented in this increment

- Official toolchain installed locally: .NET SDK 10.0.404 (`D:\dotnet10`), WiX 5.0.2 (`D:\dotnet10\tools`),
  official Node LTS v22.23.5 (`D:\node-lts`) for the upcoming headless core bundling.
- `native/UUUClass.Native`: WPF `net10.0-windows` application, self-contained `win-x64`
  single-file publish (~140 MB exe), native main menu, native toolbar, native About dialog,
  native clipboard action, role argument (`teacher`/`student`), and a WebView2 preview area
  isolated via `SetVirtualHostNameToFolderMapping` (`uuuclass.local` -> `web/`).
- Launch verified on this host: window title `UUU课堂 · 原生教师端`, process stays alive,
  WebView2 child processes spawn. This is the first client that starts normally on this
  machine without sandbox workarounds.
- WiX 5 per-machine MSI sources for both roles with separate ProductName/UpgradeCode,
  ProgramFiles64Folder install, Start-menu shortcut with role argument, MajorUpgrade.

## Built artifacts

| Role | Path | Bytes | SHA-256 |
|---|---|---|---|
| teacher | `native/dist/UUUCLASS-Native-teacher-x64.msi` | 51,048,448 | `2e77d349790e3e259377b66bf5642e2fb5507107bd9d8c7f498932e040c23fcd` |
| student | `native/dist/UUUCLASS-Native-student-x64.msi` | 51,048,448 | `613700b2afd96e90b3e7c504e6299260365f23b7b78f0fe1aeea0225d226ebe4` |

## Known state / continuation

- MSI install self-test returned 1603 in this non-elevated session (per-machine Program Files
  requires UAC); the MSI was not verified installed here. Needs an elevated normal-user
  install and Program Files path verification.
- WebView2 preview currently renders a migration placeholder page; the existing classroom
  authority/transport has not yet been bundled as the headless Node core, and the full parity
  matrix (all menus/operations/shortcuts/media/maintenance/update) is not implemented yet.
- Not parity-complete, not Stable. No Electron runtime in the new app.
