# D3 blank window: AppContainer ACL differential (negative)

Follow-up to BLANK-WINDOW-DIAGNOSIS.md, testing the Electron #51761/#52098 and
Harness #10983 AppContainer-ACL hypothesis.

## ACL inspection (read-only, before any change)

`icacls` on `D:\`, `D:\UUUClass-D3-SelfTest`, `…\app\teacher`,
`…\electron-min`, `UUUCLASS-Teacher.exe`, `electron.exe` and `app.asar`:
no `S-1-15-2-1` (ALL APPLICATION PACKAGES) and no `S-1-15-2-2`
(ALL RESTRICTED APPLICATION PACKAGES) ACEs at any level; `D:\` root grants
Administrators/System/Authenticated Users/Users only.

By contrast `C:\Program Files` carries inherited `ALL APPLICATION PACKAGES (RX)`
and `ALL RESTRICTED APPLICATION PACKAGES (RX)`; `C:\ProgramData`,
`C:\Users\Public` and `%LOCALAPPDATA%\Programs` do not on this machine.

## Controlled correction trial (reverted)

1. `icacls D:\UUUClass-D3-SelfTest /save` backup saved (ACL-BACKUP-*.txt).
2. Granted `*S-1-15-2-1:(OI)(CI)(RX)` and `*S-1-15-2-2:(OI)(CI)(RX)` on the test tree.
3. Official minimal Electron 45.5.0 under `…\electron-min` re-run with default sandbox:
   still `ready` → `window-created` → `render-process-gone reason:"crashed"` →
   `loadURL ERR_FAILED` → timeout.
4. `D:\` root grant attempt was denied (`Access is denied`, medium-integrity process),
   so root traversal could not be modified — noted as untestable without elevation.
5. Grants removed again: `icacls` shows 0 AppContainer lines on the test tree.

## Actual failing subprocess evidence

Minimal app with `render-process-gone` details: **`exitCode: -2147483645`**
(`0x80000003`, breakpoint exception, SIGTRAP), identical twice. This is a native
fatal exception in the renderer, not `ERROR_ACCESS_DENIED`; adding AppContainer
read/execute did not change it.

## Conclusion

The AppContainer-ACL hypothesis is **not supported** for this host/case: the sandboxed
renderer dies with 0x80000003 both with and without AppContainer ACEs, in the
unmodified official Electron minimal app. The remaining boundary is a host-level
Chromium process-fatal exception under sandbox (identical to the earlier
browser-process 0x80000003), which cannot be corrected by product code or path ACLs
without sandbox weakening. No product change or rebuild was made; delivered
installers are unchanged (see PREVIEW-0.9.0.md).
