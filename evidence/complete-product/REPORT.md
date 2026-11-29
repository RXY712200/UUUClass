# Unified complete-product candidate — evidence

Branch `integration/complete-product-candidate` from frozen PR29 exact
`3369534212488718ec04ad0de236c121bed2f125`.

## Composition ancestry

- Merged frozen PR30 `79eae89bc4bf886d53f9b128c63e78bdcb6f5a02` (formal server
  runtime; overlap `integration/media/live-grants.mjs` resolved with configurable
  capMs + normal 3600 s default, no 60 s heartbeat).
- Merged frozen PR31 `0debb097e8faf0d09772dab186b92209ee5cf4bb` (C.6 capacity).
- Merged frozen PR32 `e146d72e5e7e9c792469db3503eef98301c71007` (D.5 readiness).
- PR26 `39c5b2db640a86514c63203f6914e31eab50a678` verified ancestor of PR29.
- Donor PRs were not modified, merged into remote, or closed.

## Integrated fixes

- Gallery/thumbnails: stable immutable-submission cache key (removed
  classroom-wide revision), lazy visible-card thumbnail retrieval via
  IntersectionObserver, avoiding 120 serial fallback renders/page pressure.
- Domain: actual PNG/JPEG magic + IHDR/SOF raster dimensions checked against
  declared width/height/type before accepting an uploaded thumbnail; public
  state snapshot omits embedded thumbnails, avoiding repeated full-image clones
  in frequent state responses.
- Media deadline: D1 coordinator fallback uses Date.now epoch and passes an
  explicit normal broadcast duration separately from the 6 s liveness lease;
  formal runtime uses that duration; grants remain bounded by the authoritative
  broadcast/scheduler/publisher cap. Heartbeat renew remains 6 s.
- Automatic remote thumbnail path already exists (student `submit-thumbnail` ->
  bounded sandbox render -> `studentProxy.command("student",...,"thumbnailUpload")`
  -> domain version check); invalid/oversize/mismatched upload is optional and
  fails closed without replacing canonical submission.

## Actual verification

- `npm test`: **299 tests, 299 pass, 0 fail** (`evidence/complete-product/focused-npm.log`).
- Python merged formal/S5/C.6: **44 tests, 42 pass, 2 platform skips**
  (`evidence/complete-product/python.log`), including S5_RENEWAL charges3,
  S5_FORMAL15 actual demand/assignment/reservation/advance clock and
  C6_CAPACITY 120 viewers/15 workers/121st refused/cleanup0.
- Thumbnail unit tests 2/2; formal runtime + readiness 11/11.
- No actual RTC/SDK/provider, native Windows remote receiver first-frame, or
  human 120-card visual page-closure proof in this environment. Gallery lazy
  retrieval and cache/raster/state fixes are source- and test-verified, not a
  measured visual benchmark.

## Remaining genuine gates

Real vendor SDK publisher/receiver identity and first frame/ACK, provider-backed
RTC capacity, owner 15-slot provisioning/rights/allowance, authorized VPS,
installer/update publication and physical 3–5 computers remain external. The
generic app was refreshed from this candidate with private data preserved; no
new installer/trial bundle was produced.
- Generic app `UUUClass-final-product` fast-forwarded to candidate `79df340`; its
  private config/user data and untracked `.smoke-temp` were preserved. `npm ci`
  dependencies available. `node desktop-smoke.cjs` was attempted and failed before
  application assertions with Playwright `Process failed to launch!` (Electron
  binary present); no UI screenshot/120-card visual run could be completed in
  this session. This is an environment/runtime launch blocker, not a passing
  visual claim.
