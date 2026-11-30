# D3 0.9.0 installed-app blank window diagnosis

## Installation (Medium-integrity source)

`D:\UUUClass-D3-SelfTest\installer\UUUCLASS-0.9.0-teacher-x64.exe`
(sha256 `e8dac41f…9aed`) installed silently to
`D:\UUUClass-D3-SelfTest\app\teacher` → exit 0, `resources\app.asar` 40,571,533 B.
This confirms the earlier NSIS temp failure was tied to the Low-integrity workspace
origin; the same SHA from a Medium directory installs normally.

## app.asar content (verified)

6440 entries incl. `index.html`, `ui.js`, `desktop.css`, `preload.cjs`, `entry.cjs`,
`main.original.cjs`, `update-window.html`, `update-window.cjs`, update modules.
No missing document assets.

## Runtime observation (installed teacher, Playwright attached)

- After 6 s: only the update window `UUUCLASS 更新`, `webContents.getURL()` empty.
- After 15 s: main window `UUU课堂 · 教师端`, URL empty, `webContents.isCrashed() === true`;
  stdout: `Renderer process crashed` (twice). No DOM, no console, no did-finish-load.

## Differential

- Official unmodified Electron 45.5.0 copied to `D:\UUUClass-D3-SelfTest\electron-min`
  running the minimal probe app:
  `main-start` → `ready` → `window-created` → `loadURL(data:)` rejected `ERR_FAILED`
  → `render-process-gone reason:"crashed"`.
- Product with `--disable-gpu`: still crashed.
- Product with diagnostic `--no-sandbox`: URL
  `file:///D:/UUUClass-D3-SelfTest/app/teacher/resources/app.asar/index.html?role=teacher`,
  not crashed, DOM renders (source-mode UI previously rendered fully this way).

## Conclusion

The blank windows are caused by the **Chromium sandboxed renderer process crashing on
this host**, not by missing packaging assets or page code: the official minimal
Electron fails identically, while only `--no-sandbox` renders. No product change can
fix this without weakening the sandbox, which is prohibited. An ordinary Windows host
is required for PASS and for the owner-visible HTML/controls acceptance.

SmartScreen: both delivered EXEs remain `NotSigned`; the warning is expected and is
not a packaging defect.
