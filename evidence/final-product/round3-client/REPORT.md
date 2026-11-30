# Round 3 DeepSeek1 client closure — Section 206 corrections

Base: PR36 `4462692c3c4191dbf404f2acaabaa46d3e12e0b5`.

## Corrected deviations

### Visible file drop areas

- Added a reusable always-visible dashed drop region with the required text
  “点击选择文件或将文件拖到这里”, format hints, click-to-browse behavior, drag
  emphasis and inline feedback.
- Join flow: own drop region for teacher-provided `.json/.txt` join information
  (64 KB), with join failures shown inside the join dialog. Native import button
  remains.
- Local HTML/CSS and image flows: the existing open buttons now open practical
  secondary dialogs containing the dashed drop region and a native “浏览本地文件”
  button. The editor is not permanently cluttered.
- Source and image routes share validation through the same drop helper; source
  paths retain native path and Save/Save As behavior. Native image selection now
  has the restored 40 MiB guard in addition to drop validation.

### Maintenance lifetime

- Removed the unrequested 15-minute local activation timer and all `localUntil`
  state/text.
- Local owner maintenance remains active until explicit authenticated exit,
  classroom end/leave or app exit/restart.
- Local class changes and ends clear the local session; remote student loss or
  revocation clears it through the existing join-status lifecycle.
- No teacher-record mutation or remote privilege was added.

### Teacher grouping

- Replaced broad text heuristics with an explicit semantic label-to-group map.
- Four groups remain practical entries with descriptions: classroom/roster,
  exercise/templates, attendance/check/images, and classroom history/other.
  Existing secondary member/import dialogs and inline history remain the
  practical secondary surfaces; no cosmetic redesign.
- Restored the explicit local `const teacher = ...` declaration instead of the
  accidental global assignment.

## Verification

- `desktop-client-round3`: actual Electron passed grouping, visible join/source/
  image drop regions, source/image drops, native path read/save, local maintenance
  authenticate/revoke and class-end clearing, gallery card/key stability.
- `desktop-smoke`: ordinary teacher/student flow passed after semantic grouping.
- `desktop-sidebar-layout`: sidebar height remained 782 px normal / 594 px native
  1000x650.
- `desktop-review-smoke`: accepted review/copy evidence retained.
- `desktop-thumbnail-upload`: accepted 1280x720 auto-upload evidence retained.

Raw logs are in this directory.

## Remaining limitations

- Real remote join-information drop was not separately exercised; the remote
  import IPC and shared join drop handler are wired but the focused local fixture
  verifies the visible flow and source/image native path route.
- Server-profile readiness remains D2-owned; update/staging remains D3-owned.
- `student-maintenance-ipc.cjs` is a new D1 file that D3 staging must include:
  exact path `student-maintenance-ipc.cjs` at app root.
- No generic refresh, live provider/RTC, installer, deployment, full historical
  suite or screenshot campaign was performed.
