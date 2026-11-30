# UUUClass desktop UI inventory (for native WPF parity)

Source of truth: `ui.js` (all renderer DOM/logic), `index.html` (static skeleton), `desktop.css` (layout),
`media-ui.js` (media bar), `window-policy-client.js`, `preload.cjs` (IPC surface), `main.cjs` (windows + menu),
`preview.js` (preview document), `review.cjs` (diagnostics), `local-document.cjs` / `local-source.cjs`
(local file semantics), `statistics.cjs` (statistics viewer), `maintenance-payload.js`.
All Chinese strings below are copied verbatim from source. All state-changing calls go through
`classroom.act(op, args)` → IPC `"command"`; media calls use `classroom.media(op,args)` → IPC `"media-control"`.
`update()` = `act("state")` pull, re-run on every 1 s interval and after every successful `act()`.

Roles: `teacher` unless `?role=student` (`ui.js:141`). Body class `teacher` / `student` (`ui.js:2692`).

---

## 1. Window chrome and layout

### 1.1 Windows

| Fact | Value |
|---|---|
| Window title | `UUU课堂 · 教师端` / `UUU课堂 · 学生端` (`main.cjs:295`); `ui.js:143` sets `document.title` to the same string (`index.html` static `<title>UUU课堂</title>` is replaced at once) |
| Initial size | 1440 × 900 (`main.cjs:296-297`), resizable |
| webPreferences | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, preload `preload.cjs` |
| Load | `loadFile("index.html", { query: { role } })` (`main.cjs:473`); no devtools menu, windows cannot open or navigate (`setWindowOpenHandler` deny, `will-navigate` prevented) |
| Multiple windows | One `BrowserWindow` per `open(role)`; teacher button `打开学生端` spawns a second student window; application menu is replaced by the newest window's menu (`Menu.setApplicationMenu` + `w.setMenu`) |

### 1.2 Header / nav (`index.html:72-75`, `desktop.css:38-65,499-507`)

| Element | Content | Style facts |
|---|---|---|
| `nav` | full-width row, `height:56px`, `padding:0 24px`, `gap:18px`, white background, `border-bottom:3px solid #94b8cb` | `grid-column:1/-1` |
| `h1` | `UUU课堂` | 18 px / weight 650 / letter-spacing 0.4 px |
| `b#role` | `教师端` or `学生端` | 13 px, mint chip `#c9e4d0`, radius 3 px, padding 4px 10px |
| `span#transportNote` | default `本机课堂模式 · 学生通过加入信息连接`; student window changes it **once** to `教师端课堂连接` when IPC `is-remote-student` returns true (first `update()` after start); teacher text never changes | `margin-left:auto`, 12 px, `#445952` |
| nav buttons | teacher only, appended after the span: `导入名单` → `showTeachingPanel("import")`; `学生名单` → `showTeachingPanel("members")` (`ui.js:1059-1060`) | white button, 13 px, border `#dce3df`; hover background `#94b8cb` |

### 1.3 Body grid (`desktop.css:1-37,196-323,651-711,916-939`)

Body is a CSS grid: `grid-template-columns: 292px minmax(0,1fr)` (260 px at ≤1100 px),
`grid-template-rows: 56px auto auto auto`, font `14px/1.5 "Segoe UI","Microsoft YaHei UI",sans-serif`,
canvas `#f7f8f6`, ink `#1d2b27`. Student body is `display:block` (no sidebar).

Vertical order of the right-hand column (DOM auto-placement, col 2):

| Order | Region | Notes |
|---|---|---|
| 1 | `#error` | hidden when empty; `#fff5f3` background, `#a52a2a`, padding `0 24px` |
| 2 | `#recoveryWarning` | teacher only, `role="alert"`, 12 px, hidden when empty |
| 3 | `#participantNotices` | teacher only, `role="status"`, 12 px, hidden when empty |
| 4 | `#status` | 12 px `#525c65`, padding 14px 24px, white, bottom border |
| 5 | `#media-panel` | inserted by `media-ui.js` directly after `#status` |
| 6 | `#answer` | editor/preview grid, margin `20px 24px 24px` |
| 7 | `#gallery` | teacher only, padding `0 24px 24px` |

`#controls` is pinned to column 1, `grid-row: 2 / span 5` (rows 2-6), `height/min-height/max-height: calc(100vh - 56px)`;
each column-2 region consumes one auto row (2, 3, 4, then implicit rows), so they stack next to the fixed-height
sidebar. `#records` is **not** a body child: it lives inside the sidebar (2.4 row 12) even though its CSS says
`grid-column:2; padding:0 24px` — that padding is the only visible effect there.

### 1.4 Sidebar `#controls` (teacher) — `desktop.css:76-117,324-350,926-931`

| Fact | Value |
|---|---|
| Width | 292 px column (260 px at ≤1100 px); `padding:20px 16px`, white, `border-right:1px solid #dce3df` |
| Scroll | `overflow-y:auto`, fixed height `calc(100vh - 56px)` |
| Grouping | four `<details class="control-group">` built by `groupTeacherControls()` (`ui.js:2778-2820`), **all `open = true`** initially; `summary` = `<strong>title</strong><span class="group-hint">hint</span>` |
| Group order / titles | 1 `课堂与名单` — hint `名称、时长、名单、创建与打开学生端`; 2 `练习与模板` — hint `题库、起始代码、CSS 要求、发布与结束`; 3 `签到、抽查与图片` — hint `签到、课堂抽查、图片和成员状态`; 4 `课堂历史与其他` — hint `课堂历史、加入信息与结束课堂` |
| Group style | `.control-group{margin:0 0 14px;padding:0 0 10px;border-bottom:1px solid #dce3df}`, summary weight 600, hint 12 px `#52606d` |
| Control widths | sidebar inputs/textareas/selects 100 % width; `input[type=number]` 76 px (the countdown input overrides to 5 em); buttons `max-width:100%; white-space:normal`, margin `3px 4px 3px 0` |
| Grouping algorithm | `dataset.group` if truthy → else id match `title/minutes/roster/file/first/last` → classroom → else regex `练习时长|起始学号|结束学号` → classroom → else regex `题库练习|学生起始代码|CSS 写法要求` → exercise → else `CONTROL_GROUPS` label map → else `other`. A `<section>` with no id is flattened (its children are moved individually) |

**Observed grouping result (must be reproduced or deliberately fixed).** Because inputs/selects created without
`button()` carry no `dataset.group`, the real final layout is:

| Group | Children in final DOM order |
|---|---|
| 课堂与名单 | `input#title`, label `练习时长（分钟）`, `input#minutes`, button `创建课堂`, button `打开学生端` |
| 练习与模板 | label `学生起始代码`, button `保存到题库`, button `空白模板`, button `完整 HTML 模板`, button `发布练习`, button `提前结束练习`, label `题库练习`, button `载入选中练习`, button `删除选中练习` |
| 签到、抽查与图片 | button `发起签到`, button `课堂抽查`, button `发送课堂图片`, button `结束签到`, button `签到与作答明细`, button `查看学生名单与状态` |
| 课堂历史与其他 | `h2.control-title 课堂与练习`, `input#checkDurationSeconds`, `div#countdowns`, hidden `input#imageInput`, `select#initialContent`, `select#cssPolicy`, button `结束课堂`, `select` (题库 list), button `导出课堂加入信息`, button `复制课堂加入文本`, button `浏览课堂历史`, `section#records` |

Consequence to note for the rebuild: the two `<select>`s (`学生起始代码`, `CSS 写法要求`) end up in
`课堂历史与其他` while their labels stay in `练习与模板`; the roster textarea/`起始学号`/`结束学号`/`保存名单`
were moved into the **import dialog** before grouping and are not in the sidebar at all.

### 1.5 Student top control bar — `desktop.css:351-374,919-924`

`body.student #controls`: `display:flex; flex-wrap:wrap; align-items:center; gap:10px; padding:12px 24px`,
no border except `border-bottom:1px solid #dce3df`, height auto. Inputs in it are
`width:min(200px, calc(50vw - 40px))`, margin 0. The bar sits above `#status` (DOM order unchanged).

### 1.6 Main column: answer/editor grid — `desktop.css:196-269,513-577`

`#answer` is a grid, `gap:12px 18px`, `align-items:start`, `overflow:auto`.

| Condition | Columns | `grid-template-areas` |
|---|---|---|
| ≥1100 px (default) | `minmax(280px,1fr) minmax(300px,1.15fr)` | `"save save" / "title title" / "tools tools" / "note note" / "editors preview" / "editors refresh" / "editors actions"` |
| <1100 px | `minmax(0,1fr)` | `"save" / "title" / "tools" / "note" / "editors" / "preview" / "refresh" / "actions"` |
| `body.preview-collapsed` (any width) | `minmax(0,1fr)` | `"save" / "title" / "tools" / "note" / "editors" / "actions"`; `#preview` and `#refresh` are `display:none` |
| `body.student` | `minmax(320px,1fr) minmax(400px,1.25fr)`, `max-width:1500px`, `margin:20px auto`, `padding:0 24px` | same named areas as the default |

Members of the grid:

| Area | Element | Detail |
|---|---|---|
| save | `#answer::before` | student content `作答状态：` + `attr(data-save-state)`; teacher override `练习编辑与作品预览` (`desktop.css:418-420`); 12 px muted, spans both columns |
| title | `h2#exerciseTitle` | 17 px weight 600, `white-space:pre-wrap`, hidden when empty |
| tools | `div.editor-tools` | flex, wrap, gap 12 px: preview switch label, `内部 CSS` radio, `独立 CSS 文件` radio |
| note | `p#cssModeNote` | 12 px muted |
| editors | `.editors` | `display:block`; `.html-editor` always, `.css-editor` only under `body.external-css` (margin-top 12 px) |
| preview | `iframe#preview` | `sandbox=""`, `width:100%`, `height:auto`, `aspect-ratio:16/9`, white, 1 px border |
| refresh | `#refresh` button | `justify-self:start`, margin 0 |
| actions | `#actions` span | teacher: empty; student: buttons (see 2.9) |

CodeMirror heights: base `.CodeMirror` 220 px (index.html's 230 px is overridden); `.html-editor .CodeMirror`
480 px; under `body.external-css` both editors become 230 px because `body.external-css .CodeMirror` (0,2,1)
outranks `.html-editor .CodeMirror` (0,2,0); the `≤1100 px` `.CodeMirror{height:200px}` rule (0,1,0) never wins
over either, so heights stay 480 px (internal) / 230 px (external) on narrow windows.

`#reviewDiagnostics` (teacher only, `p`, `role="status"`) is inserted after `#exerciseTitle`; it has **no**
`grid-area`, so it is auto-placed into the first free cell, i.e. a new row 8 in column 1.

### 1.7 Status line format (`ui.js:2170-2227`)

`#status.textContent = parts.join(" | ")`.

Teacher parts, in order (each part only when its data exists):

1. `c.title`
2. `已结束` or `进行中`
3. `名单 <n> 人`
4. `历史未知记录 <n>`
5. `活动已知 <n> / 未知 <n>`
6. `总活动 <n>/120 · 余量 <n>`
7. `签到 <confirmed>/<participants>（本轮应签到）` (latest attendance round)
8. exercise: `练习已结束`, else `<n> 秒剩余` (ceil of `deadline - now`)
9. `已提交 <n> 份`
10. `本机版本 <appVersion>` (only once `appVersion` resolved)
11. when transport enabled: `学生端连接 <endpoint> · 课堂码 <classroomId>` or `学生端连接 <endpoint> · 尚未创建课堂`

Student parts: 1) `c.title` 2) `已结束`/`进行中` 3) `身份 <label>` or `学号 <id>` or `学号 尚未加入`
4) `签到 已确认` or `签到 未确认` 5) `练习已结束` or `<n> 秒剩余` 6) `已提交` (only if own submission)
7) `教师版本 <result.teacherVersion or 未知>` 8) `本机版本 <appVersion or 未知>`.

No classroom: teacher + last class ended → `上一课堂已结束；可在“浏览课堂历史”查看`; otherwise `请先创建课堂`.

`#exerciseTitle` when no exercise: teacher `尚未发布练习` if a live class exists, `暂无进行中的课堂` if the last
class ended, else `请先创建课堂`; student `暂无练习`. Note: the teacher view never writes the published exercise
title into `#exerciseTitle`; it only changes on review/copy actions.

### 1.8 Error line, notices

* `#error` is the single error/notice channel. `act()` clears it on success, otherwise shows the mapped Chinese
  error (appendix A) or `操作失败：<msg>`. Student state updates may also push `result.notice` into it.
* `#participantNotices` (teacher): last 5 `c.events`, joined by `；`, each
  `<studentLabel>：会话已释放（<reason>），历史记录保留` with reason map
  `inactive-unknown`→`长期不活跃`, `released`→`教师释放`, `window-closed`→`窗口关闭`,
  `classroom-ended`→`课堂结束`, fallback `已释放`.
* `#recoveryWarning` (teacher): `数据文件曾损坏，已从备份恢复，近期记录可能丢失。损坏原件已保留，请核对课堂历史。`
  when `state.recoveryWarning` is set, else empty.

### 1.9 Media panel (`media-ui.js`) — both roles

`section#media-panel.media-panel`, `aria-label="教师屏幕"`, inserted right after `#status`; flex-wrap row,
white, radius 8 px, padding 12px 16px, margin 12px 24px 0 (student 10px 24px 0, ≤900 px 10px 16px 0).

| Part | Content |
|---|---|
| heading | `<strong>教师屏幕</strong>` + `p#mediaStatus` (`role="status"`, `aria-live="polite"`); initial text `屏幕广播尚未开始` |
| teacher controls | `select#mediaSource` (`aria-label="选择要分享的窗口或显示器"`, min 210 px / max 340 px) prepended, then buttons `选择屏幕来源` (media `sources`), `开始广播` (`start`, `{sourceToken: select.value}`), `停止广播` (`stop`), `继续广播` (`continue`) — action errors are written into `#mediaStatus` |
| student controls | button `观看教师屏幕` (`primary`, disabled until `broadcast` is truthy; label becomes `重新请求观看` once an assignment exists) → `act("mediaDemand", {broadcast, broadcastGeneration})`; `canvas#teacher-screen-canvas` 1920×1080, hidden until frames arrive, `max-height:52vh`, `aspect-ratio:16/9` |
| status labels | `stopped` 屏幕广播已停止 · `starting` 正在连接媒体入口 · `ingress-ready` 入口就绪，等待学生播放 · `idle` 屏幕广播尚未开始 · `idle-warning` 电脑已30秒无操作，10秒后停止广播 · `stopping` 正在停止屏幕广播 · `cleanup-uncertain` 画面已停止，服务器清理结果尚未确认 · `assigned` 已分配媒体接收 · `grant-pending` 正在获取私有接收凭据 · `helper-starting` 正在启动接收组件 · `helper-ready` 接收组件已就绪 · `room-joined` 已连接教师屏幕 · `stream-bound` 正在接收教师屏幕 · `stream-unbound` 教师屏幕流已断开 · `playing` 正在观看教师屏幕 · `playing-synthetic` 合成测试画面（无真实RTC） · `retirement-uncertain` 接收凭据清理结果尚未确认 · `media-failed` 教师屏幕连接失败 |
| status suffix | text = label + (` · ` + `current.reason` when present); `panel.dataset.state` = display state (frame-presented states collapse to `playing`) |
| stop button enable | only for `starting`,`ingress-ready`,`idle-warning`,`playing`,`stream-bound` |

### 1.10 Gallery / records containers

`#gallery` (teacher): `padding:0 24px 24px`; `.gallery` grid `repeat(auto-fit, minmax(230px,1fr))`, gap 16 px.
`#records` (teacher, inside sidebar group 4): `padding:0 24px` (sidebar padding applies), `h3` 15 px weight 600,
`p` `padding:7px 0` with bottom border, hidden when empty.

### 1.11 Type and control tokens (rebuild styling baseline)

| Token | Value |
|---|---|
| canvas / surface / ink / muted / line | `#f7f8f6` / `#fff` / `#1d2b27` / `#445952` / `#dce3df` |
| accent / mint / blue | `#cef7a0` / `#c9e4d0` / `#94b8cb` |
| button | 13 px, line-height 20, padding 6px 10px, radius 4, border `#c9cfd4`, margin `4px 6px 4px 0`; hover `#edf5f0`; active `#bee78e`; `.primary` background `#cef7a0`; `.danger` color `#a12d2d`; `:disabled` opacity .5 |
| input / select / textarea | padding 7px 9px, radius 3, border `#bdc4ca`, margin `4px 0`; textarea 100 % × 84 px, resize vertical; select 100 % width |
| dialog (base) | `max-width:min(960px,100vw-40px)`, `max-height:calc(100vh-40px)`, padding 20, radius 8, `dialog button{margin:8px 8px 8px 0}` |
| `.teaching-dialog` | width `min(960px,92vw)`, max-height 82vh, padding 24, backdrop `rgb(25 32 38/35%)`, `h2` 19 px with 5 px mint left border and `margin:0 90px 20px 0`, `.dialog-close` absolute right 16 / top 12 |
| `.student-action-dialog` | width `min(540px,100vw-48px)`, radius 10, padding 22px 24px, shadow `0 18px 55px rgb(20 35 40/22%)`, `h2` 19 px with 5 px mint left border, `.dialog-note` muted, `#joinStatus` box `#f4f6f4` radius 4, 12 px, `white-space:pre-wrap` |
| `.members-dialog[open]` | flex column, width `min(1400px,100vw-32px)`, height `min(900px,100vh-32px)`, padding 20px 22px, `overflow:hidden`; ≤900 px `100vw-16px` / `100vh-16px`, padding 14 |
| `.member-table` | `min-width:1180px`, `border-collapse:separate`, cells `padding:9px 10px`, 12 px, `white-space:nowrap`, sticky `th` `#eef2ef`, zebra `#fbfcfb`, hover `#f1f7f1` |
| `.file-drop-zone` | `border:2px dashed #7b8794; border-radius:6px; padding:16px; margin:10px 0; background:#f7f9fb; cursor:pointer; display:grid; gap:4px`; `.drop-active` outline 2 px dashed accent / border `#2f6f5e` / background `#eef7f3`; `strong` ink, `span` 13 px `#52606d`, `.drop-error` `#a00020` |
| `.inline-check` | flex, gap 6, 13 px, margin 8px 0 |
| misc | `.empty-state` dashed `#c9d3cd` box, centered, 18 px margin, 22 px padding; `.identity-summary` 13 px muted |

---

## 2. Every control: teacher `#controls` then student `#controls`

Legend: “disabled when …” is recomputed in every `update()` for the buttons matched by text
(`ui.js:2250-2265`): `发布练习`, `保存名单`, `发起签到`, `结束课堂`, `导入 Excel 名单` → disabled when
`!c || c.ended`; `提前结束练习` → disabled when `!e || e.closed || c?.ended`. Other buttons are never disabled.

### 2.1 Group 课堂与名单 (`details.control-group[data-group=classroom]`, open)

| # | Type | Id | Label / placeholder | Default | Visibility | Enabled | Action / operation |
|---|---|---|---|---|---|---|---|
| 1 | text input | `#title` | placeholder `课堂名称 / 练习要求` | empty | always | always | value used by `创建课堂` → `act("create",{title})`; also `definition().title` for `prepare`/`publish` |
| 2 | label | — | `练习时长（分钟）` (`for=minutes`, block, 12 px) | — | always | — | — |
| 3 | number input | `#minutes` | `aria-label="练习时长（分钟）"`, min 1, max 240 | `3` | always | always | `definition().minutes` → `prepare` / `publish` |
| 4 | button | — | `创建课堂` | — | always | always | `act("create", {title: #title.value})` |
| 5 | button | — | `打开学生端` | — | always | always | IPC `classroom.student()` → `open("student")` |

Roster inputs (`#roster` textarea placeholder `学号列表：用换行或逗号分隔`, `#file` file input `accept=".txt,.csv"`
reading text into `#roster`, `#first` default `001`, `#last` default `120`, buttons `生成学号范围（追加）` and
`保存名单`) live in the **import dialog** (3.3), not here.

### 2.2 Group 练习与模板 (`exercise`)

| # | Type | Id | Label / placeholder | Default | Visibility | Enabled | Action |
|---|---|---|---|---|---|---|---|
| 1 | label | — | `学生起始代码` (`for=initialContent`) | — | always | — | — |
| 2 | button | — | `保存到题库` | — | always | always | `act("prepare", definition())` (definition = cssPolicy, cssFilename, startMode, title, minutes, html, css, source) |
| 3 | button | — | `空白模板` | — | always | always | `loadStartMode("blank")`: clears HTML+CSS, sets `#initialContent=blank`, resets local doc, preview |
| 4 | button | — | `完整 HTML 模板` | — | always | always | `loadStartMode("builtin")`: sets `BUILTIN_HTML`, clears CSS |
| 5 | button | — | `发布练习` | — | always | disabled when `!c` or `c.ended` | `act("publish", definition())`; `.primary` |
| 6 | button | — | `提前结束练习` | — | always | disabled when `!e` or `e.closed` or `c?.ended` | `act("stop", {exercise: e.id})`; `.danger` |
| 7 | label | — | `题库练习` (inline `font-size:12px`) | — | always | — | — |
| 8 | button | — | `载入选中练习` | — | always | always | copies `state.library` item into `#title`, `#minutes`, editors, `#initialContent`, `#cssFilename`, `#cssPolicy`, radios; sets `correctionSource`; clears review |
| 9 | button | — | `删除选中练习` | — | always | always | `act("deleteDefinition", {definition: library.value})`; `.danger` |

### 2.3 Group 签到、抽查与图片 (`attendance`)

| # | Type | Id | Label | Default | Enabled | Action |
|---|---|---|---|---|---|---|
| 1 | button | — | `发起签到` | — | disabled when `!c` or `c.ended` | `act("attendance")` (no args) |
| 2 | button | — | `课堂抽查` | — | always | `act("check", {trigger:"manual"})` |
| 3 | button | — | `发送课堂图片` | — | always | clicks hidden `#imageInput` (`accept="image/png,image/jpeg,image/webp,image/bmp,image/gif"`, `hidden`); image ≤ 25 MB (else error `图片过大`) → preview dialog `确认发送` → IPC `sendImage({name,dataUrl})` |
| 4 | button | — | `结束签到` | — | always | `act("closeAttendance", {check: latestAttendance.id})` (no-op when no round) |
| 5 | button | — | `签到与作答明细` | — | always | renders `#records` (5.3) |
| 6 | button | — | `查看学生名单与状态` | — | always | `showTeachingPanel("members")` |

### 2.4 Group 课堂历史与其他 (`other`) — in this exact order

| # | Type | Id | Label / placeholder / title | Default | Enabled | Action |
|---|---|---|---|---|---|---|
| 1 | `h2.control-title` | — | `课堂与练习` (prepended heading, now inside this group) | — | — | — |
| 2 | number input | `#checkDurationSeconds` | `title="签到/抽查倒计时秒数"`, min 1, step 1, inline `width:5em` | `10` (synced from `c.checkDurationSeconds`) | always | `onchange` → `act("setCheckDuration", {seconds:Number(value)})` |
| 3 | div | `#countdowns` | live text, refreshed every 250 ms: parts joined by a space-pipe-space separator — `签到剩余 N 秒` / `签到已结束` and `抽查剩余 N 秒` / `随机抽查剩余 N 秒` | empty | — | read-only |
| 4 | file input | `#imageInput` | hidden, image accept list | — | — | image chosen → preview dialog |
| 5 | select | `#initialContent` | `aria-label="学生起始代码"`; options `custom` `教师当前模板（可保存到题库）` (default), `blank` `空白，由学生完整编写`, `builtin` `内置完整 HTML 结构` | `custom`; any editor change forces `custom` | always | `loadStartMode(value)` |
| 6 | select | `#cssPolicy` | label in other group is absent; options `choice` `学生自选（默认内部 CSS）` (default), `internal` `仅内部 CSS（HTML 中的 style）`, `external` `仅独立 CSS 文件（自行命名）` | `choice` | always | guards: switching to `internal` while external CSS has content → revert + error `独立 CSS 中还有内容，不能收起该框。请先备份并清空内容。`; otherwise `applyCSSLayout()` |
| 7 | button | — | `结束课堂` | — | disabled when `!c` or `c.ended` | `act("end")`; `.danger` |
| 8 | select | — | 题库 selector (options = `state.library[].title`, repopulated every 1 s); no id/label | empty | always | selected id consumed by `载入选中练习` / `删除选中练习` |
| 9 | button | — | `导出课堂加入信息` | — | always | IPC `exportJoin()`; success `已保存课堂加入信息：<path>`, cancel clears error |
| 10 | button | — | `复制课堂加入文本` | — | always | IPC `copyJoinText()`; success `已复制课堂加入文本，可直接粘贴到班级群。请只发给本班学生，勿公开发布；课堂结束后邀请即失效。`; failure `复制课堂加入文本失败。` |
| 11 | button | — | `浏览课堂历史` | — | always | renders `#records` history (5.3) |
| 12 | section | `#records` | record/history container (empty initially) | — | — | — |

### 2.5 Student controls bar (`ui.js:1267-1891`)

`#controls` is a flex row; order:

| # | Type | Id | Label / placeholder | Default | Visibility | Enabled | Action |
|---|---|---|---|---|---|---|---|
| 1 | span | `#studentIdentitySummary` | `尚未加入课堂` → `已加入：<label>` → `尚未加入：<joinStatus.message or phase>` | `尚未加入课堂` | always | — | display only |
| 2 | button | `#joinClassButton` | `加入课堂`, becomes `查看加入信息` when joined (adds class `subtle`, no CSS rule) | `加入课堂` | always | always | opens join dialog (8.1) |
| 3 | button | `#attendancePending` | `签到待确认` | hidden | shown when an open attendance round exists | always | `openAttendance(true)` |
| 4 | button | `#checkPending` | `课堂抽查待确认` | hidden | shown while `result.check.until > now` | always | `openCheck(true)` |
| 5 | button | `#presencePending` | `席位确认待处理` | hidden | shown while `result.challenge` set | always | `openPresence(true)` |
| 6 | div | `#materials` | materials list (8.6), hidden when empty | hidden | — | — | — |
| 7 | button | `#localImage` | `打开本地图片` | — | always | always | opens file-entry dialog (8.5) |
| 8 | button | `#pendingArchive` | `未确认内容` | hidden | shown when `join-status` reports `archived` or any `unresolved.expired/rejected/quarantined` | always | pending-archive dialog (3.9) |

### 2.6 Student `#actions` bar (inside `#answer`, area `actions`)

| # | Type | Id | Label | Visibility | Enabled | Action |
|---|---|---|---|---|---|---|
| 1 | button | `#draftAction` | `保存草稿` | always | disabled unless `networkActionsEnabled` (class live, exercise exists and open, identity set, not submitted) | `save("draft")` → `act("draft", {exercise,id,token,html,css,cssMode,cssFilename,version})`, preceded by `act("activity",{pendingSave,submitting:false})` |
| 2 | button | `#submitAction` | `提交作答` | always | same rule | `save("submit")` → `act("submit", …)` with `submitting:true`; `.primary`; afterwards optional `uploadSubmissionThumbnail` |
| 3 | button | `#localOpen` | `打开本地文件` | always | always | file-entry dialog `打开本地文件` (4.7) |
| 4 | button | `#localSave` | `保存到本地` | always | always | IPC `saveLocalSource` (or `saveLocalSourceAs` when no path) |
| 5 | button | `#localSaveAs` | `另存为` | always | always | IPC `saveLocalSourceAs` |
| 6 | button | `#pendingDrafts` | `查看未提交暂存` | hidden unless a `sessionStorage` key starts with `pending:` | always | dialog 3.11 |

### 2.7 Teacher-only extra UI outside `#controls`

* nav buttons `导入名单`, `学生名单` (1.2).
* `p#reviewDiagnostics` after `#exerciseTitle` (1.6, 5.2).
* Gallery cards and history buttons (5.1, 5.3).
* `div#classEndSave` prompt bar inserted after `#actions` (3.8) — only generated for students.
* Teacher dialogs: About, members, import, server profile, image preview, pending-archive (student only), maintenance (dead).

---

## 3. Dialogs

### 3.1 About (`ui.js:616-639`)

| Part | Text / behaviour |
|---|---|
| Title | `关于 UUUCLASS` |
| Body | `<教师端|学生端> · 版本 <appVersion>` + ` · UUUCLASS`; version fallback `未知` (`IPC app-version`) |
| Button | `关闭` |
| Hidden affordance | dialog is `tabIndex=0` and focused; keydown collects ASCII letters, keeps last 7, and for **student** only, sequence `QUIVELD` opens the student maintenance dialog (3.6) |

### 3.2 Members / roster dialog `#membersDialog` (`ui.js:1047-1067`, `851-996`)

`<dialog class="teaching-dialog members-dialog">`, title `学生名单与状态`, close button `关闭`
(`.dialog-close`), body `div#memberContents`. Auto re-render every 1 s while open, skipped when the user
interacted in the last 2.5 s (`pointerdown`/`change` capture) or while focus is inside a SELECT/INPUT/BUTTON/TEXTAREA.

| Block | Exact content |
|---|---|
| Summary `p#memberSummary` | `名单 <capacity.roster> 人 · 当前在线 <capacity.total> 人（已知 <activeKnown>，未知 <activeUnknown>） · 当前列表 <visible.length> 条 · 本轮签到 <Object.keys(check.confirmations).length>/<(check.participants 或 c.roster).length> · 本次交卷 <Object.keys(e.submissions).length>/<(e.participants 或 c.roster).length>` (`check` = latest attendance round, `e` = current exercise) |
| Toolbar | checkbox `#showMemberHistory` + ` 显示历史身份与已离开记录`; right-aligned `.member-policy`: checkbox `#policyFullscreen` + ` 全班全屏`, checkbox `#policyOnTop` + ` 全班置顶` → `act("windowPolicy",{global})` / `{onTop}` |
| Empty (no classroom) | `.empty-state`: `尚未创建课堂。创建课堂并导入名单后，这里才会显示学生状态；不会自动产生未知学生。` |
| Empty (no rows) | `.empty-state`: `当前课堂还没有学生加入。名单中的学生会显示在这里；这里不会生成演示或未知学生。` |
| Row filter | candidate keys = `studentKeys(c)` (roster, `unmatched`, `identityArchive`, draft/submit ids, attendance confirmations); `memberRowVisible` keeps a key when the history checkbox is on, or when it has a live session, a roster/student record, or (`!c.ended && c.unmatched[key]`) |

Table columns (header text / `title` tooltip):

| # | Header | Tooltip | Cell content |
|---|---|---|---|
| 1 | `学生` | `学号与姓名` | `studentLabel`: unmatched → `<label> · 填报学号：<claimedId or 未知> · 填报姓名：<claimedName or 未知>`; else `学号 <id>` or `学号未知` + ` · ` + `<name>` or `姓名未知`; class `member-identity` |
| 2 | `状态` | `当前/历史` | `在线` / `已加入（连接可能中断）` / `曾加入，当前离线` / `从未加入`, with suffix `（维护记录：在线）` or `（维护记录：离线）` when an admin record exists; class `member-state` |
| 3 | `签到` | `已确认/应签到` | `<confirmedRounds>/<totalRounds>` |
| 4 | `作答` | `已交/应作答` | `<submittedRounds>/<exerciseRounds>` |
| 5 | `手动抽查` | `送达/确认/未应/拒绝/未知` | `checkCell` = `未抽查` or `d/c/m/x/u`, class `check-cell` |
| 6 | `自动抽查` | same | same |
| 7 | `抽查合计` | same | same (manual + automatic) |
| 8 | `窗口策略` | `个人覆盖` | `select.member-policy-select`, `aria-label="窗口策略：<studentLabel>"`, options `follow` `跟随全班` (default), `enable` `强制启用`, `exempt` `明确豁免` → `act("windowPolicy",{studentId, mode})` then re-render |
| 9 | `学生端版本` | `上报版本` | `c.studentVersions[sid]` or `未知`, class `member-version` |
| 10 | `操作` | `可用操作` | `释放席位` button when a session exists → `act("disconnect",{id 或 studentId, classroom, token})`, class `member-actions` |

Student label formatting shared with gallery/records/history (`ui.js:2399-2419`).

### 3.3 Import roster dialog `#importDialog` (`ui.js:1048`, `2699-2776`)

`<dialog class="teaching-dialog">`, title `导入学生名单`, close `关闭`. Two blocks:

`details.control-group` summary `学生名单与学号范围`:

| Control | Placeholder / label | Default | Action |
|---|---|---|---|
| `textarea#roster` | `学号列表：用换行或逗号分隔` | empty | value used by `保存名单` |
| `input#file` file, `accept=".txt,.csv"` | — | — | `onchange` loads text into `#roster` (no size/extension validation besides the accept hint) |
| label `起始学号` + `input#first` | `aria-label="起始学号"` | `001` | range start for `生成学号范围（追加）` |
| label `结束学号` + `input#last` | `aria-label="结束学号"` | `120` | range end |
| button `生成学号范围（追加）` | — | — | validates `/^\d+$/`, `last >= first`, span < 120, else error `学号范围无效`; appends zero-padded ids to `#roster` |
| button `保存名单` | — | — | `act("roster", {text: #roster.value})`; disabled when `!c` or `c.ended` |

`section.excel-import`:

| Part | Text / behaviour |
|---|---|
| Heading | `h2.control-title` `Excel 学生名单` |
| Note | `创建课堂后导入。仅支持 .xlsx：第一行直接填写，不要表头；A 列为学号，B 列为姓名。长学号和带前导零的学号请按文本保存。缺失学号或姓名会明确标记为未知。每次最多导入 120 条记录。` |
| Button | `导入 Excel 名单` → clicks hidden `input#excelRoster` (`accept=".xlsx"`, `aria-label="导入 Excel 学生名单"`); disabled when `!c` or `c.ended` |
| Result | `p#excelResult`: `已导入 <roster.length> 人`, or the mapped error text; cleared when the classroom changes |

### 3.4 Server profile dialog `#serverProfileDialog` (`ui.js:696-807`, opened by menu 设置 → `服务器配置…`)

Title `服务器配置`. Appended in this order:

| Order | Element | Placeholder / option text |
|---|---|---|
| 1 | p note | `受保护的本机路径留空表示保留已保存值；只有在勾选清除时才会删除。实验性功能：未经真实服务器测试，不保证实际可用性。` |
| 2 | `pre#serverProfileStatus` | pretty-printed `readiness` JSON + optional `\n修改需重启应用或结束当前课堂后生效。` |
| 3 | `pre#serverProfileList` | one line per profile: `<● or spaces><name> · <mode> · <endpoint or 未填写> · <就绪|未就绪>`; empty `暂无配置` |
| 4 | `select#serverProfileChoice` | option text `<name> · <mode>`, selected = current |
| 5 | `input#profileName` | `配置名称` |
| 6 | `select#profileMode` | `volcengine-vps` `Volcengine RTC + 自有 VPS/中继`; `self-hosted-experimental` `实验性自托管分发` |
| 7 | `input#profileEndpoint` | `https://服务器域名` |
| 8 | `input#profilePort` (number) | `端口` |
| 9 | `input#profileRoute` | `中继公开路由` |
| 10 | `input#profileAppIds` | `AppId 列表（逗号分隔，仅标识）` |
| 11 | `input#profileTrust` | `信任/CA 引用` |
| 12 | `input#profileRelayConfig` | `本机 frpc 配置文件绝对路径（受保护）` |
| 13 | `input#profileFrpc` | `本机 frpc 可执行文件绝对路径（受保护）` |
| 14 | `input#profileTlsCert` | `本机 TLS 证书绝对路径（受保护）` |
| 15 | `input#profileTlsKey` | `本机 TLS 私钥绝对路径（受保护）` |
| 16 | `label.inline-check` + `input#serverProfileClearProtected` | ` 清除已保存的受保护本机路径` |
| 17 | buttons | `保存配置` (IPCs `saveServerProfile`), `选择配置` (`selectServerProfile`), `删除配置` (`deleteServerProfile`), `连接检查` (`checkServerProfile`, JSON dumped into status), `导出公开配置` (`exportServerProfiles` into the textarea), `选择教师配置文件…` (`chooseServerProfileFile`, preview lines `<name> · <mode> · <endpoint or 未填写>`) |
| 18 | `textarea#serverProfileImport` | read-only preview, placeholder `公开配置预览（只读）` |
| 19 | checkbox `#serverProfileTrust` | `我确认导入内容可信` (required, else error `请确认导入内容可信`) |
| 20 | checkbox `#serverProfileReplace` | `替换现有配置（默认合并）` |
| 21 | button `确认导入已选文件` | `confirmServerProfileFile(replace)`, requires a chosen file (else `请先选择教师配置文件`) |
| 22 | button `关闭` | closes dialog |

Save payload: `id` matched by name, `name`, `mode`, `endpoint`, `port` (Number or 0), `route`, `appIdPool`
(comma split/trim/filter), `trust`, `clearProtected` (all four protected keys when checked), plus non-empty
`relayConfigPath`/`frpcPath`/`tlsCertPath`/`tlsKeyPath`. Select error when list empty: `请先保存配置`.

### 3.5 Maintenance / super-admin dialog `#maintenanceDialog` (`ui.js:998-1046`) — **unreachable in current UI**

`openMaintenanceDialog()` is defined but never called (no menu item, no button; `preload.onPanel` allows only
`import|members|server-profile|about`). Field inventory for completeness: title `维护与关于`; status `p#maintenanceStatus`
with texts `维护已启用（当前课堂）` / `维护未启用` / `维护未配置`; `input[type=password]#maintenancePassword`
placeholder `维护密码`; buttons `启用维护` / `退出维护` (`maintenanceToggle(password,true|false)`);
`div#maintenanceAudit` lines `<toLocaleTimeString> <action> <studentId> <before>→<after>`;
`select#maintenanceAction` options `window` `窗口豁免`, `connection` `连接状态校正`, `attendance` `签到校正`,
`check` `抽查结果校正`; `input#maintenanceStudent` placeholder `学号`; `input#maintenanceValue`
placeholder `值/状态/抽查ID`; `select#maintenanceDecision` options `confirm` `签到：确认`, `undo` `签到：撤销`;
`input#maintenanceReason` placeholder `必填原因`; button `应用校正` → `maintenancePayload(action,{studentId,reason,value,decision})`
then `maintenanceCorrect(action,payload)`; button `关闭`.

### 3.6 Student maintenance dialog (`ui.js:640-694`, secret `QUIVELD` from About)

Title `本机维护`; status paragraph: `本机维护未配置，普通学生入口不可用。` / `本机维护已启用，仅供本机所有者使用；不会修改其他主机的课堂记录。` /
`本机维护凭据已配置。启用后可在本机执行受限诊断操作。`; `input[type=password]` placeholder `本机维护凭据`
(`autocomplete=off`); buttons `启用本机维护` (`authenticateStudentMaintenance(password)`),
`退出本机维护` (`revokeStudentMaintenance(password)`), `导出本机诊断日志`
(`exportStudentMaintenanceDiagnostics()`), `关闭`. Enable disabled when not provisioned or already active; revoke
and export disabled unless active. Result texts: `本机维护已启用，直到您退出或课堂结束。`, `本机维护已退出。`,
`诊断日志已导出：<path>`, `已取消导出。`, otherwise raw error message. Dialog removes itself on close.

### 3.7 Teacher image preview dialog `#imagePreviewDialog` (`ui.js:1149-1180`)

`img` (max 70 vw / 60 vh) + `p` filename + buttons `确认发送` (`sendImage({name,dataUrl})`; success
`课堂图片已发送`, failure `发送失败：<msg>`) and `取消`. Triggered by `发送课堂图片`, by paste of a clipboard
image anywhere in the window, and only for `image/*` ≤ 25 MB.

### 3.8 Class-end prompt bar `#classEndSave` (`ui.js:541-556`, shown by `update()` when the exercise is closed)

Div inserted after `#actions`: span `课堂已结束，可继续编辑。是否保存本地源代码？`, button `保存到本地…`
(note the ellipsis `…`, → `saveLocal()`), button `稍后` (removes bar). Removed automatically when the exercise is
no longer closed. Error line set at the same moment: `课堂已结束。可继续编辑并保存本地文件，但不能提交；已提交内容保持不变。`

### 3.9 Pending-archive dialog (`ui.js:1776-1823`)

Built fresh per click of `未确认内容`. `teaching-dialog` title `未确认内容（系统不会自动重发）`; note
`以下操作未能确认结果，已原样保留。请复制需要的内容后删除；超过重试时限或属于其他身份的内容不会自动重发。`;
empty state `没有未确认内容。`; per item: `h3` `原因：<reason> · <toLocaleString> · <operation or 操作>`,
`p` `练习：<exercise or 未知> · 版本：<version or 未知>` + optional ` · <error>`, then for each non-empty
`HTML` / `CSS` a label `p` + read-only textarea; button `删除此条` → `dismissPending(id)` (removes item nodes).
Read failure: error line `无法读取未确认内容`. Dialog removes itself on close.

### 3.10 Check / attendance countdown displays

* Teacher sidebar `#countdowns` (2.4 row 3) — `签到剩余 N 秒` / `签到已结束`, `抽查剩余 N 秒` / `随机抽查剩余 N 秒`, joined ` | `, 250 ms refresh.
* Student attendance dialog `strong#attendanceCountdown`: `剩余 N 秒` or `已结束`.
* Student check dialog `strong#checkCountdown`: `剩余 N 秒` or `已到期` (`#checkCountdown` styled `color:#8a4b12`, `margin:6px 0 4px`).

### 3.11 Pending-drafts dialog (`ui.js:1858-1890`)

`teaching-dialog`, title `本窗口未提交代码（不会覆盖当前练习）`; note
`这些代码未计入正式交卷，请自行复制保留。关闭窗口后，本窗口暂存可能不再可用。`; for every `sessionStorage`
key starting with `pending:` an `h3` (`record.title` or `上一练习的未提交代码`) plus `HTML` and
`record.cssFilename || "CSS"` read-only textareas.

### 3.12 Unsaved-local-changes prompts (native, `main.cjs:248-259`, `429-448`)

| Trigger | Title | Message | Buttons (default 0, cancel 2) |
|---|---|---|---|
| `confirmDiscard()` IPC `local-discard` (Open local file / Discard path) | `未保存的本地修改` | `当前文档有未保存的本地修改。` | `保存` → save, `不保存` → discard, `取消` → cancel |
| Student window close while `__localDirty` | `未保存的本地修改` | `当前文档有未保存的本地修改。` | `保存` (sends `local-save-and-close`), `不保存`, `取消` |

### 3.13 Statistics save prompt (`main.cjs:148-177`)

Message box: title `保存学生统计`, message `是否保存本次课堂的学生统计文件？`, detail
`统计文件只用于历史查看，不包含可恢复的课堂或练习源码。`, buttons `保存统计文件…` / `不保存` / `取消`.
Follow-ups: save dialog `保存学生统计文件`, default `uuuclass-statistics-<id[0:8]>.json`, filter `学生统计 JSON`
(`json`); failure box title `保存失败`, `统计文件保存失败：<msg>`, button `确定`. Triggered on teacher `end`
command, on teacher window close (when statistics work exists and not yet prompted) and by menu 统计.

### 3.14 Statistics viewer window (`main.cjs:95-119`, `statistics.cjs:322-349`)

`BrowserWindow` 1080×720, title `学生统计（只读）`, no menu, sandboxed, `window.open` denied, content is a data URL.
HTML: `h1` `学生统计（只读历史记录）`; `p` `课堂：<title or id> · 生成时间：<generatedAt> · 结束：<是|否>`;
`p` `在线状态为记录时的历史观察，不代表当前连接。`; table headers `学生`, `记录状态`, `签到（确认/总轮次）`,
`作答（已交/总练习）`, `手动抽查（送达/确认/未应/拒绝/未知）`, `自动抽查（送达/确认/未应/拒绝/未知）`, `抽查合计`;
status labels `维护记录：在线`, `维护记录：离线`, `在线`, `已加入（连接可能中断）`, `曾加入，当前离线`, `从未加入`
(with `（快照实际：<label>）` suffix when a correction differs). Opened by menu 统计 → `打开统计文件（只读）…`
(dialog title `打开学生统计文件（只读）`, filter `学生统计 JSON`); failures title `打开失败`,
`统计文件打开失败：<msg>`, button `确定`.

### 3.15 Update window and prompts

* `帮助 → 检查更新…`: if `globalThis.__uuuclassUpdates.menuItem` exists (packaged `entry.cjs`) it supplies the item
  (label `检查更新…`); otherwise a fallback info box title `检查更新`, message `当前本地通用应用未安装更新控制器。`
* Pre-update dirty confirmation (`main.cjs:120-147`): title `更新前保存`, message `当前学生草稿尚未保存。更新前必须保存或放弃更改。`,
  buttons `保存并继续` / `放弃更改并继续` / `取消更新`; "保存并继续" asks the renderer to save
  (`local-save-and-close`, 60 s timeout).
* Standalone update window (`packaging/windows/update-window.cjs` + `update-window.html`): 420×220, not resizable,
  title `UUUCLASS 更新`, `autoHideMenuBar`, spinner + `#message` (`role=status`), progress bar + percent/MB detail,
  `立即进入` button visible only in the `notice` phase (Escape also clicks it). Phase texts:
  `正在检查更新…`; `正在下载更新 v<version>…` (detail `P%（x / y MB）` or `正在获取安装包大小…`);
  `安装包已下载，正在校验…`; `更新已就绪，正在安全关闭并安装…` (detail `安装完成后将自动重新启动。`);
  notice message or `已进入当前版本。` (detail `窗口将在数秒后自动关闭并进入当前版本。`). Window cannot be closed
  while a check/download/install is in flight.

---

## 4. Editor / preview behaviour

### 4.1 Static editor DOM (`index.html:79-116`)

| Element | Exact text |
|---|---|
| `.html-editor` caption | `HTML 完整文档` (text node before `textarea#html`) |
| `.css-editor` label | `CSS 文件名` (`for=cssFilename`); `input#cssFilename` `maxlength=100`, placeholder `例如 lesson.css（需在 HTML 中引用）` |
| `.css-editor` caption | `CSS 文件内容` (div before `textarea#css`) |
| HTML/CSS textareas | replaced by CodeMirror instances: HTML mode `xml` with line numbers, CSS mode `css` with line numbers (`ui.js:221-225`) |
| `.editor-tools` | `label#previewSwitch.preview-switch[hidden]` → `input#togglePreview[type=checkbox][role=switch]`, `aria-label="显示网页预览"`, `span.preview-track`, text `网页预览`; `label.css-mode-switch` → `input#internalCSS[type=radio][name=cssMode][checked]` + `内部 CSS`; `label.css-mode-switch` → `input#externalCSS[type=radio][name=cssMode]` + `独立 CSS 文件` |
| `#cssModeNote` | see 4.3 |
| `#refresh` | `刷新预览` → `preview(true)` (replace iframe and re-render) |
| `#preview` | `iframe sandbox=""` with `srcdoc` from `buildPreviewDocument` |

### 4.2 Preview toggle — default **collapsed for teacher, expanded for student**

`previewExpanded = teacher` (`ui.js:197`) → teacher starts collapsed, student expanded. At load
`#previewSwitch.hidden = false`, `togglePreview.checked = previewExpanded`, `body.classList.toggle("preview-collapsed", !previewExpanded)`.
Toggling on: replace iframe, `preview()`. Toggling off: `#preview.srcdoc = ""` and both CodeMirror instances refresh.
`preview()` is a no-op while collapsed; `preview(true)` replaces the iframe first.

### 4.3 CSS modes and the “locked by teacher” rule (`ui.js:326-393`, `470-540`)

`applyCSSLayout(changed)` computes `policy = teacher ? #cssPolicy.value : e.cssPolicy` (fallback `choice`):

* `policy !== "choice"` → radio forced to `external` when `external`, else `internal`; `#cssModeNote += " 本练习已由教师锁定写法。"`.
* Radios are disabled when `policy !== "choice"` **or** the viewer is a student with no exercise / an already
  submitted answer; `#cssFilename` is disabled only for a student with no exercise or an already submitted answer
  (never for the teacher, never because of the policy).
* Body class `external-css` toggled from `#externalCSS.checked`; both editors `refresh()` and preview re-render on change.
* Note text: external with filename → `请在 HTML 的 head 中写入 <link rel="stylesheet" href="<name>">；没有对应引用时不会加载 CSS。`;
  external without filename → `请先为 CSS 文件命名，再在 HTML 中引用该文件。不会自动引用样式。`;
  internal → `CSS 写在 HTML 的 <style> 中。`
* `requestCSSMode(external=false)` refuses to hide a non-empty external CSS box: re-checks external, unchecks
  internal, error `独立 CSS 中还有内容，不能收起该框。请先备份并清空内容，或继续使用独立 CSS。`
* Choosing internal mode while a student answer exists caches the CSS under
  `sessionStorage["cssBuffer:" + classroomId + ":" + exerciseId + ":" + identityId]` and pings
  `act("activity",{pendingSave:true})`.
* `legacyPreviewCSS` = true for pre-mode answers with CSS but no `cssMode`: the preview appends the stylesheet to
  `<head>` instead of requiring a `<link>` (preview.js:162-166). Any user edit clears the flag.
* Preview document: strict validation first (`<!DOCTYPE html>`, single `<html>/<head>/<body>`); on failure an error
  document titled `预览不可用` with `预览不可用：HTML 文档结构不完整`, the specific message, and
  `请补全显式的 <!DOCTYPE html>、<html>、<head> 和 <body> 结构后刷新预览。当前源代码不会被自动改写。`
  A CSP meta `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; form-action 'none'; base-uri 'none'`
  is prepended; external `<link rel=stylesheet>` whose href equals `#cssFilename` is replaced by an inline `<style>`.

### 4.4 Server-side CSS policy validation (`css-policy.cjs`) — user-visible errors

`独立 CSS 文件` requires `cssFilename` matching `/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]{0,95}\.css$/u`
(errors `CSS filename required`, `Invalid CSS filename`); `policy` locked answers must match the mode, must not mix
`<style>`/`style=` into a locked external answer or `<link rel=stylesheet>` into a locked internal answer
(`CSS mode required by teacher`); internal mode must not carry a separate CSS body.

### 4.5 Local document operations (student only)

| Action | Trigger | IPC | Notes |
|---|---|---|---|
| Save | `保存到本地`, Ctrl+S, `保存并继续` during update/close, `保存` in discard prompt, class-end `保存到本地…` | `local-save` with `{html,css,cssMode,cssFilename,filePath}`; without a path → `local-save-as` | success writes `已保存本地文件：<path>` + optional `（CSS：<path>）`; failure `保存本地文件失败：<msg>` |
| Save As | `另存为`, Ctrl+Shift+S | `local-save-as` with `suggestedName: "exercise-" + (e?.id 或 "source")`; native dialog title `保存本地源代码`, default `<suggestedName>.html`, filter `网页文件` (`html`) | writes HTML; when `cssMode==="external"` and CSS non-empty also writes a sibling `<base>.css` (or the validated `cssFilename`) |
| Open | `打开本地文件` dialog / drop | `local-open` (no arg → native dialog `打开本地源代码`, filter `网页或样式` `html,htm,css`) | refusal first if local doc dirty (`local-discard`); CSS-only file: replaces CSS buffer, sets filename, forces external mode, **clears the save path**; HTML file: loads HTML, linked sibling CSS if `href` matches the CSS-name rule, sets radios, keeps path; success `已打开本地文件：<path>`; failure `打开本地文件失败：<msg>` |
| Dirty tracking | every editor/input change, mode change, `#cssFilename` input | `local-dirty` (boolean) → `win.__localDirty` | baseline = last loaded/saved snapshot `{html,css,mode,name}`; with no baseline any non-empty content is dirty |
| Dirty (network) | editor changes | `act("activity",{pendingSave:true})`; student autosave every 1 s saves a draft while `dirty && e && !e.closed && !e.submissions[id]` | separate from local dirty |

Read-only rule (`local-document.cjs:73-83`): editors are read-only when there is no exercise, or when the student
has submitted and the submission is not an automatic collection after the exercise closed.

### 4.6 Drop-to-open

`#answer` accepts dropped `.html/.htm/.css` files (5 MB max) → `openLocalFile(file)`; a native path is obtained via
`webUtils.getPathForFile` when available, else the file is read in the renderer. Window-level `dragover` and any
file `drop` are `preventDefault`ed to stop the browser from navigating.

### 4.7 File-entry dialogs (`createFileEntryDialog`, `fileDropZone`)

Generic dialog: `h2` title; drop zone (`role="button"`, `tabIndex=0`, `aria-label=<title>`) containing
`strong` `点击选择文件或将文件拖到这里`, `span` hint, `p.drop-feedback`; buttons `浏览本地文件` and `关闭`.
Feedback strings: `正在读取：<name>`, `已选择：<name>`, error `不支持的文件类型：<name>` / `读取拖放文件失败：<msg>`.
Enter/Space on the zone triggers browse. Instances:

| Dialog title | Hint | Accept | On file |
|---|---|---|---|
| `打开本地图片` (student) | `支持 PNG/JPEG/WebP/BMP/GIF，最大 40MB` | `image/*` or extension `png/jpe?g/webp/bmp/gif` | `readLocalImage(path)` → image viewer |
| `打开本地文件` (student) | `支持完整 HTML/CSS 文件，最大 5MB；原文件路径用于保存` | extension `html?/htm/css` | `openLocalFile(file)` |

### 4.8 Image viewer (`ui.js:146-188`, shared by materials and local images)

Modal `dialog#imageViewer` (no CSS class): `p#viewerTitle` (default name `课堂图片`), tools div with `放大`
(+0.2 up to 5), `缩小` (−0.2 down to 0.2), `适应窗口` (fit to 78 % vw / 68 % vh), `实际大小` (1.0), `旋转`
(+90°), image `#viewerImage` (`transform: scale() rotate()`, origin 0 0, no max-width), button `关闭`.

---

## 5. Gallery and review (teacher)

### 5.1 Gallery cards (`ui.js:2478-2543`)

`#gallery.gallery` grid, card per `studentKeys(c)` (roster ∪ new identities ∪ archive ∪ draft/submit keys ∪
attendance confirmations). Card text = `studentLabel(c, sid, true)` + ` · ` + one of
`已提交` / `草稿` / `缺失 / 无可用内容`.

For submitted work only:

| Part | Content |
|---|---|
| rendering note | `p`: initially `缩略图等待生成`, then `网页缩略图已渲染` or `学生端缩略图已接收`, failure `缩略图生成失败；仍可查看源码与网页` |
| thumbnail | `img` `alt="作品网页缩略图"`, lazy, 16/9 `object-fit:contain`; fetched via IPC `thumbnail({classroom, exercise, student})` only when the card enters the viewport (`IntersectionObserver`, `rootMargin:300px`); dataset records `thumbnailSource/Width/Height` |
| buttons | `查看源码与网页` → `reviewSubmission(...)`; `复制为纠错练习` → `copySubmission(...)` |

Gallery re-renders only when the JSON key of `[e, roster, students, unmatched, thumbnailRevision]` changes.

### 5.2 Review surface (`ui.js:2420-2477`, `254-291`)

* Title becomes `批阅 <studentLabel>` (history uses `<class> / <exercise> / <sid>`); error line
  `已载入该提交的源码与网页预览，可直接核对或修改。`
* Editors receive the submission snapshot; `#cssPolicy` is set to the exercise policy; `#initialContent = custom`;
  preview is force-expanded, iframe replaced, `#answer` scrolled into view.
* `p#reviewDiagnostics` text: `问题：…；` / `提示：…；` / `说明：…；` segments joined by a space, plus the constant
  `学生脚本在预览沙箱中被禁用，跨域预览文档内容不可读取，脚本运行期错误不在诊断范围。` When nothing is found:
  `未发现可诊断的问题。` Preview load error adds `预览载入失败：浏览器报告预览文档载入错误。` Diagnostics
  unavailable → `诊断不可用：<mapped message or 无法读取该提交>`.
* Diagnostic messages come from `review.cjs`: e.g. `独立 CSS 已有内容但没有文件名，引用无法匹配，样式不会生效。`,
  `HTML 中没有引用 <name>，独立 CSS 不会生效。`, `HTML 引用了未提供的样式表：…。`, `旧格式作答：CSS 由预览直接注入，不需要 HTML 引用。`,
  `内部 CSS 模式下仍保存了独立 CSS 内容，预览不会使用它。`, `外部样式表不会加载（预览沙箱只允许内联样式）：…。`,
  `HTML 解析提示 N 处（codes）；浏览器会自动纠正，通常仍可正常显示，不代表页面失败。`, `提交快照缺少可读取的 HTML/CSS 内容，无法预览或诊断。`
* `复制为纠错练习` sets `correctionSource={classroom,exercise,student}`, title `纠错练习`, error
  `已创建独立代码副本。请修改要求，在当前练习结束后发布。` so the next `prepare`/`publish` carries `source`.
* Anonymous correction = the same copy flow: the new exercise's `source` references the reviewed submission
  (identity is not baked into the new title; the teacher names the exercise).

### 5.3 Records / history list (`#records`, `ui.js:2613-2675`)

`签到与作答明细` (clears then fills): per attendance round `h3` `签到 <toLocaleString> · 已结束|进行中`; per student `p`
`<studentLabel> | 已签到 <toLocaleTimeString>|未签到 | 已提交|草稿已保存|无作答记录`.

`浏览课堂历史`: per class an `article` with `h3` `<title> | 已结束|进行中`, per exercise `p`
`<exercise.title> | <n> 份提交`, and for each submission buttons `批阅 <studentLabel(historic,…)>` and
`复制为纠错练习`.

---

## 6. Shortcuts, context menus, drag/drop, other affordances

| Affordance | Detail |
|---|---|
| Ctrl+S / Cmd+S | student only: `saveLocal()` (`ui.js:1852-1857`); no teacher binding |
| Ctrl+Shift+S / Cmd+Shift+S | student only: `saveLocal({saveAs:true})` |
| About dialog keys | letter sequence `QUIVELD` (last 7 letters held) → student maintenance dialog; students only |
| Native menu accelerators | Electron default roles supply Ctrl+Z/Y, Ctrl+X/C/V/A, Ctrl+= / Ctrl+- / Ctrl+0, F11 (see 7) |
| CodeMirror defaults | undo/redo, indentation, selection, search within an editor instance (not overridden) |
| Context menus | none: no `contextmenu` handler anywhere; only the native text-editing menu supplied by Electron's default (none for `<dialog>` content) |
| Window-level drag | `dragover` always `preventDefault`; `drop` with files `preventDefault` |
| Drop targets | `#answer` (HTML/CSS opens a local file), each file-entry drop zone (image / source / join bundle) |
| Paste | teacher: any clipboard `image/*` opens the send-image preview dialog; student: no paste handler |
| Hidden/unreachable | maintenance dialog (3.5); `#showMemberHistory` combines with policy select; `#joinStatus:empty` and `#materials:empty` are hidden |
| Focus | focus-visible outline `2px solid #385c65` with 2 px offset on buttons/inputs/textareas/selects |

---

## 7. Menu bar (exactly as built in `main.cjs:306-424`)

| Menu | Item | Item type / action | Role condition |
|---|---|---|---|
| `课堂` | `导入学生名单` | `panel("import")` → IPC `show-panel` | teacher only |
| | `学生名单与状态` | `panel("members")` | teacher only |
| | separator | — | teacher only |
| | `关闭窗口` | role `close` | both |
| `编辑` | `撤销` / `重做` | roles `undo` / `redo` | both |
| | separator | — | both |
| | `剪切` / `复制` / `粘贴` / `全选` | roles `cut` / `copy` / `paste` / `selectAll` | both |
| `查看` | `放大` / `缩小` / `恢复原始大小` / `全屏` | roles `zoomIn` / `zoomOut` / `resetZoom` / `togglefullscreen` | both |
| `设置` | `服务器配置…` | `panel("server-profile")` | teacher only |
| `诊断` | `打开日志文件夹` | `shell.openPath(diagnostics.folder())` | both |
| | `导出诊断日志` | save dialog title `导出诊断日志`, default `uuuclass-diagnostics.log` | both |
| `统计` | `保存统计文件…` | `saveStatisticsDialog(w)`; failure box `保存失败` / `统计文件保存失败：<msg>` / `确定` | teacher only |
| | `打开统计文件（只读）…` | `openStatisticsDialog(w)`; failure box `打开失败` / `统计文件打开失败：<msg>` / `确定` | teacher only |
| `帮助` | `关于 UUUCLASS` | `panel("about")` → About dialog (both roles; `dispatchPanel` routes `about` before the teacher check) | both |
| | `检查更新…` | updater menu item when `__uuuclassUpdates` exists; else info box `检查更新` + `当前本地通用应用未安装更新控制器。` | both |
| `窗口` | `最小化` / `关闭` | roles `minimize` / `close` | both |

`preload.cjs:57-61` only forwards panel names `import`, `members`, `server-profile`, `about`.

---

## 8. Student-specific flow

### 8.1 Join status panel and join dialog

* Status panel inside the dialog: `p#joinStatus` (`role="status"`), text = `joinStatus().message`; hidden while
  empty (`#joinStatus:empty`).
* `openJoinDialog()` — `student-action-dialog` title `加入课堂`; content in order:
  1. intro `把老师发来的课堂加入文本粘贴到下面，确认后核对学号与姓名即可加入；加入文本只含课堂连接与限时加入凭据，不含教师服务器私密配置。`
  2. `textarea#joinText` (rows 6, `autocomplete=off`), placeholder `粘贴教师发来的课堂加入文本（完整 JSON）`,
     `aria-label="粘贴课堂加入文本"`
  3. button `确认加入信息` → `importJoin(raw)`; empty → `请先粘贴老师发来的课堂加入文本。`;
     success `已识别课堂加入信息。请核对学号与姓名后加入。`; failure mapped error or `课堂加入文本无效：<msg>`
  4. `details#otherJoinMethods`, summary `其他加入方式（JSON/TXT 文件导入或拖放）`, containing the drop zone
     (hint `支持教师提供的课堂加入信息 .json/.txt，最大 64KB`), button `导入课堂加入信息文件…`, hidden
     `input#joinInfoFile` (`accept=".json,.txt"`); file rule `.json/.txt` and ≤ 64 KB, else
     `课堂加入信息必须是 64KB 以内的 JSON/TXT 文件`; success `已导入课堂加入信息。请核对学号与姓名后加入。`
  5. label `学号` + `input#joinStudentId` placeholder `按教师名单填写`; label `姓名` + `input#joinStudentName`
     placeholder `按教师名单填写`
  6. `#joinStatus`
  7. `.dialog-actions`: `加入课堂` (`.primary`, disabled while submitting; empty id → `请填写学号。`) →
     `act("join",{id,name,token})`, then `rememberResume`; success closes the dialog with
     `未匹配名单，已作为<label>加入。作答和签到会保留。` or `已加入课堂。`; failure mapped error or `加入课堂失败`.
     Then `恢复此设备上次身份` (visible only when `localStorage.lastResume` exists; `act("resume",{credential,classroom,token})`;
     failure `恢复失败，请重新加入`) and `关闭`.
  8. Re-opening while joined: id/name disabled, `加入课堂` hidden, join info message refreshed.

### 8.2 Attendance dialog (auto-opened for each new round)

Title `课堂签到`; note `教师已发起签到。请在倒计时结束前确认；确认结果会计入课堂记录。`; countdown; buttons
`确认签到` (`.primary`, disabled without a live round) → `act("confirm",{id,token,check})`, `稍后` (dismisses that
round id). Auto-close when the round disappears.

### 8.3 Check dialog (auto-opened per new check)

Title `课堂抽查`; note `<随机课堂抽查：|教师课堂抽查：>请确认你仍在课堂。超时未确认会按“未应”记录。`; countdown;
buttons `我在课堂` → `act("checkRespond",{id,token,check,decision:"confirm"})`, `无法确认` → `decision:"decline"`,
`稍后`. First open also sends `act("checkAck",{id,token,check})` once per check id.

### 8.4 Presence dialog

Title `课堂席位确认`; note `课堂席位已满，教师端正在确认你是否仍在课堂。请及时确认以保留席位；未确认可能释放当前会话，但已有作答记录会保留。`;
buttons `我仍在课堂` → `act("present",{id,token,challenge})`, `稍后`.

### 8.5 Materials and local image

Materials list (`syncMaterials`, `ui.js:2029-2063`): hidden when no materials; `p` `课堂图片`; per material a row
`<name> · 已下载|下载中|下载失败` with `查看` (opens image viewer) or `重试` (one retry per click, max 2 automatic
attempts); retrieval via `retrieveMaterial(material)` → data URL.

Local image button opens the `打开本地图片` file-entry dialog; `readLocalImage(path)` normalizes to PNG data URL via
`nativeImage` (max 40 MB).

### 8.6 Submit / withdraw

There is **no withdraw button**. Once `e.submissions[id]` exists the student editors become read-only, `保存草稿` /
`提交作答` are disabled, and any further edit attempt reports
`此练习已交卷，后续修改不会覆盖已提交作品。` Only an ordinary local save remains available.

### 8.7 Window policy

`windowPolicyFor({result, joinInfo, hasJoinStatus, ended})` (`window-policy-client.js`): policy is off unless there
is an identity, a current class that has not ended, `joinInfo.phase === "ready"` for remote students, and a
`result.windowPolicy` object; result `{active, onTop}` applied through IPC `apply-window-policy`
(`setFullScreen`, `setAlwaysOnTop`). Server side: `windowPolicy = {global, onTop, overrides{}}`, per-student override
`follow` (delete), `enable`, `exempt`; teacher controls live in the members dialog (3.2).

### 8.8 End of class

When `e.closed`: error `课堂已结束。可继续编辑并保存本地文件，但不能提交；已提交内容保持不变。`, the
`#classEndSave` bar appears once per exercise, editor stays editable, network buttons disabled, and dirty work is
copied into `sessionStorage["pending:"+exerciseId+":"+identityId]` with error
`练习已收卷，未保存改动未计入提交；当前窗口暂存了这些改动。`

---

## Appendix A — localized error map (`ui.js:1-68`, matched by substring, first hit wins; fallback `操作失败：<raw>`)

| Key | Text | Key | Text |
|---|---|---|---|
| `CSS filename required` | `请先为独立 CSS 文件命名（例如 lesson.css）` | `Invalid CSS filename` | `CSS 文件名须以 .css 结尾，可用中文、字母、数字、短横线和下划线，不含路径或空格` |
| `Invalid CSS policy` | `CSS 写法设置无效` | `Invalid CSS mode` | `CSS 写法无效` |
| `CSS mode required by teacher` | `请按教师指定的 CSS 写法作答；锁定独立 CSS 时不能在 HTML 中混入 style 标签或 style 属性。` | `Classroom changed during import` | `导入期间课堂已切换，请在目标课堂重新导入名单` |
| `Roster name unavailable; ask teacher to complete roster` | `名单缺少姓名，请联系教师补全后再加入` | `Student ID and name do not match` | `学号与姓名不匹配，请核对教师名单` |
| `Unsafe numeric student ID; store long IDs as text` | `Excel 中的长学号已失去精度，请将原始学号按文本保存后重新导入` | `Roster cells must contain text or numbers, not formulas` | `名单请填写文字或数字，不使用公式` |
| `Invalid student name` | `姓名内容无效` | `Roster file exceeds 5 MB` | `名单文件不能超过 5 MB` |
| `Roster file is empty` | `名单文件为空` | `Excel workbook has no worksheet` | `Excel 文件中没有工作表` |
| `Classroom title required` | `请填写课堂名称` | `No active classroom` | `当前没有进行中的课堂` |
| `End current classroom first` | `请先结束当前课堂` | `Invalid arguments` | `操作参数无效` |
| `Unknown operation` | `不支持的操作` | `Exercise instructions required` | `请填写练习要求` |
| `Invalid duration` | `时长必须大于 0 且不超过 240 分钟` | `Invalid template` | `模板内容无效或超过大小限制` |
| `Roster must be text` | `名单必须为文本` | `Invalid or duplicate student IDs` | `名单包含无效或重复学号` |
| `Maximum 120` | `名单最多支持 120 名学生` | `Classroom full` | `课堂已满（120 人），暂无可回收席位。请稍后重试或请教师释放会话` |
| `Attendance confirmation pending` | `已向不活跃会话发出在场确认，请稍后重试加入` | `Invalid resume credential` | `恢复凭据已失效，请重新加入；原记录仍保留` |
| `Identity already active` | `此恢复身份正在另一窗口使用，请先关闭原窗口` | `Invalid presence challenge` | `在场确认已过期，请刷新后重试` |
| `Invalid correction source` | `纠错来源必须为真实的已提交作品` | `Invalid session token` | `会话凭据无效` |
| `ID is not on roster` | `学号不在课堂名单中` | `ID already has a session` | `此学号已有会话，请教师先释放原会话` |
| `Invalid session` | `会话已失效，请重新加入课堂` | `请先导入` | `请先导入教师提供的课堂加入信息（JSON 文件）` |
| `教师证书` | `教师证书校验失败，已拒绝连接；请向教师索取新的课堂加入信息` | `Admission retry claims` | `课堂加入信息与当前填报身份不一致，请核对学号姓名后重新加入` |
| `课堂加入信息已过期` | `课堂加入信息已过期，请向教师索取新的加入信息` | `课堂加入信息版本` | `课堂加入信息版本不受支持，请更新学生端` |
| `Unknown attendance check` | `找不到该签到记录` | `No open attendance check` | `当前没有开放的签到` |
| `End active exercise first` | `请先结束当前练习` | `Duration must be 0–240 minutes` | `时长必须大于 0 且不超过 240 分钟` |
| `Exercise unavailable` | `练习不可用` | `Exercise closed; no saved content available` | `练习已结束，没有可收取的已保存内容` |
| `Invalid or oversized answer` | `作答内容无效或超过大小限制` | `Stale draft version` | `草稿版本已过期，请恢复最新草稿后重试` |
| `Teacher operation` | `此操作仅限教师使用` | `Unknown role` | `角色无效` |
| `Leave current identity before switching` | `当前窗口已绑定学号，请关闭窗口后重新加入` | `Session mismatch` | `身份与当前会话不匹配` |
| `Frame access denied` | `预览内容不能访问课堂接口` | `Teacher only` | `此操作仅限教师使用` |
| `Cannot remove IDs with participation records` | `不能删除已有签到或作答记录的学号` | | |

## Appendix B — operation names used by the UI (IPC `"command"`, op → args)

`state` – · `create` `{title}` · `roster` `{text}` · `attendance` – · `check` `{trigger}` ·
`setCheckDuration` `{seconds}` · `closeAttendance` `{check}` · `prepare` definition · `publish` definition ·
`stop` `{exercise}` · `end` – · `deleteDefinition` `{definition}` ·
`windowPolicy` `{global}` / `{onTop}` / `{studentId,mode}` · `disconnect` `{id,classroom,token}` ·
`join` `{id,name,token}` · `resume` `{credential,classroom,token}` · `activity` `{id,token,pendingSave,submitting}` ·
`draft` / `submit` `{exercise,id,token,html,css,cssMode,cssFilename,version}` · `confirm` `{id,token,check}` ·
`checkAck` `{id,token,check}` · `checkRespond` `{id,token,check,decision}` · `present` `{id,token,challenge}` ·
`mediaDemand` `{broadcast,broadcastGeneration}` · `getMaterial` (main-side) · `thumbnailUpload` (main-side) ·
`addMaterial` (main-side) · `importRoster` `{records}`.
Non-`command` IPC: `submit-thumbnail`, `import-roster` (bytes), `thumbnail` `{classroom,exercise,student}`,
`review` `{classroom,exercise,student}`, `transport`, `send-image` `{name,dataUrl}`, `retrieve-material`,
`read-local-image`, `apply-window-policy`, `is-remote-student`, `app-version`, `join-status`, `import-join`,
`pending-archive`, `dismiss-pending`, `join-bundle`, `export-join`, `copy-join-text`, `student`,
`local-open`/`local-save`/`local-save-as`/`local-discard`, `media-control`, `media-frame-ack`,
maintenance/server-profile channels (3.4-3.6).

## Appendix C — state fields the UI reads

`state.classes[]` (`at(-1)` = current; `ended`), `classroom.roster[]`, `.students{}`, `.unmatched{}`,
`.identityArchive{}`, `.sessions{}`, `.presence{}` (`lastSeen`), `.adminConnection{}`, `.studentVersions{}`,
`.capacity{roster,total,activeKnown,activeUnknown,remaining,limit,historicalUnknown}`, `.windowPolicy{global,onTop,overrides}`,
`.checkDurationSeconds`, `.attendance[]` (`started,closed,until,id,participants[],confirmations{}`),
`.checks[]` (`id,trigger,until,delivered{},outcomes{},participants[]`), `.events[]` (`recordId,reason`),
`.exercises[]` (`id,title,deadline,closed,cssPolicy,cssFilename,startMode,html,css,participants[],drafts{},submissions{},version`),
`.materials[]` (`id,name,type`); `state.library[]`, `state.check` (`id,until,trigger`),
`state.challenge`, `state.notice`, `state.recoveryWarning`, `state.teacherVersion`, `result.sessionToken`,
`result.identity{id,label,classroom}`. Student answer objects: `{html,css,cssMode,cssFilename,version,automatic}`.

## Appendix D — not determinable from source / needs a product decision

1. Native control styling (scrollbars, focus rings, DPI scaling, CodeMirror caret/scroll behaviour) has no CSS
   definition; only the listed font stack and sizes are authoritative.
2. The sidebar grouping bug in 1.4 and the misplaced `#reviewDiagnostics` grid item (1.6) are current behaviour;
   fixing or reproducing them is a product decision.
3. The teacher never sees the published exercise title in `#exerciseTitle` (only placeholders or a review title) —
   likely unintended; confirm before replicating.
4. `维护与关于` dialog (3.5) is unreachable; it cannot be validated by any UI path.
5. Server-profile `readiness` and the audit/`连接检查` payloads are rendered as raw pretty-printed JSON; their exact
   field sets come from `server-profiles.cjs` / `maintenance.cjs` and are not UI-defined.
6. The packaged updater menu item and update window live outside `main.cjs`/`ui.js`
   (`packaging/windows/*`); the label is `检查更新…` but the download/failure flows depend on the release server.
7. `.subtle` class on `#joinClassButton` and `.preview-switch` hover states have no visual rule (no-op today).
8. Image viewer has no dedicated CSS; it uses browser default `<dialog>` rendering.
