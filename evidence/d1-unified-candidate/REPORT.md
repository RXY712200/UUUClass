# D1 unified candidate — feasible offline acceptance

Status: complete feasible D1 source composition and offline verification. This is
not actual RTC/provider, installer, GUI or real-device acceptance.

## Provenance

- Branch: `integration/d1-unified-candidate`
- Base: frozen PR22 `f90f7a888b96eabae1b10c58d34c3b35e3f354e0`
- Composed donor PR23 `ad08a8f412be090b458996de502dd653e8836297`
  (common ancestor PR21 `af0291161347493207415bce72da4ee4746366a5`)
- Imported PR24 test/evidence `658ad55e27df5d051b3b8d3c249625a173c46c8f`
- Donor histories unchanged; no PR merge/close.

## Feasible D1 acceptance matrix

| Area | Result | Evidence |
|---|---|---|
| Teacher/student role startup, separate data/userData, remote student role | Source preserved; prior accepted tests | PR22/main sources; GUI not claimed |
| Teacher create/publish/join/end/second classroom | PASS offline | `d3-business-lifecycle.test.mjs` |
| Remote student authenticated proxy, join/state | PASS offline TLS | `d3-business-lifecycle.test.mjs`; prior C2 tests |
| Draft/submit/review/edit preservation | Submit/end boundary PASS; GUI editor not claimed | lifecycle test + existing domain tests |
| Post-end submit rejected, committed content preserved | PASS | lifecycle test |
| No stale identity/capability/session/window policy after second class | PASS | lifecycle test |
| Maintenance grant clears on end/new class; generic admin bypass denied | PASS | maintenance 7/7 |
| Version metadata/teacher-student display | Source/prior focused tests | earlier version tests; GUI not claimed |
| Static images automatic cache/viewer | Source/prior focused tests | materials tests; GUI not claimed |
| Window policy/release | Source/prior focused tests | policy tests; GUI not claimed |
| Checks and unified statistics | Source/prior focused tests | check tests; GUI not claimed |
| Local files/statistics lifecycle | Source/prior accepted PR15/PR21 tests | existing composition tests |
| Media authority vs teaching, no-room default | PASS existing focused | media session 4/4; live grants 21/21 |
| Frozen grant contract/gating/staging | PASS | grants 21/21; staging closure |
| Maintenance and media import closure staged | PASS | `stageApplication` 9 required paths + composition |
| Teacher server profiles: CRUD/select/import/export, role-local persistence, active-class switch refusal, restart status | PASS | `server-profiles.test.cjs` 3/3; Settings menu/dialog source |
| Formal Volcengine + operator VPS profile contract and no live fallback | PASS configuration only; live unavailable | readiness false, no media config invented |
| Experimental self-hosted scaffold | LABELED UNAVAILABLE | explicit Chinese notice; no backend/receiver/cascade |
| Actual staged main/preload selected-profile startup | PASS fixture (not GUI) | `profile-staging.test.mjs` 1/1 |

## Verification run

- `classroom-maintenance.test.cjs`: 7/7
- `composition.test.cjs`: 5/5
- `d3-business-lifecycle.test.mjs`: 1/1 (actual TLS authority/transport, two students)
- `integration/media/readiness-tests/grants.test.mjs`: 21/21
- `integration/media/tests/session.test.mjs`: 4/4
- `server-profiles.test.cjs`: 3/3
- `integration/product/tests/profile-staging.test.mjs`: 1/1
- `integration/product/tests/staging.test.mjs`: teacher + student staged roles
- `stageApplication` temp closure: all required main/preload/maintenance/media/grant
  modules present.
- Raw focused logs are in the imported donor evidence plus the tests above; no
  broad 120/3000 or full-suite repetition.

## Self-review and defects handled

- Maintenance is cleared by direct domain end/class identity change, including
  media/authority shutdown, not only generic IPC.
- Actual vs. corrected status remains separate in statistics.
- Media/grant modules and maintenance IPC/payload are included in staging.
- Media failure/no-room stays independent from teaching; no fixture replaces
  teacher video.

## Remaining external gates

Actual provider/issuer/token/settlement and SDK redistribution rights; approved
AppId/account, class duration/allowance policy, server key custody and VPS
provisioning; actual native RTC/media and Windows GUI trial; installer/update and
real classroom deployment. Student/remote administrator provisioning remains
unapproved. No VPS/RTC/account/secret/expense/deployment/merge/tag/release.
