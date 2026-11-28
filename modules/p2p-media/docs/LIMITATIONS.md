# Limitations

1. **Physical capture was not available in the automated build session.**
   `piik-capture.exe` built and passed its upstream Windows checks, and the
   capability probe reported WGC video plus H.264/VP8 encoders. Starting a
   display or window capture returned
   `capture-item-display/window hresult=0x80070005`. This is a Windows Graphics
   Capture permission/consent denial in the session, not a compile failure. The
   module therefore provides a verification-only `synthetic` source and records
   its evidence separately. The adapter invokes the same `piik-capture.exe`
   discovery/list/start path as the pinned upstream; it does not use a separate
   capture API. `capture.listSources --includeCapabilities` succeeded in the
   same session, while `host.start` failed at `capture-item-display`, which
   isolates the failure to WGC item creation/permission rather than source
   selection or an adapter invocation mismatch. A physical classroom run must
   use an interactive desktop with screen-capture permission and repeat the
   media gate; this remains an outstanding manual verification.
2. **The synthetic source is 640×360 VP8.** It is sufficient to prove the real
   encoder-agnostic forwarding, route and decode composition, not visual
   readability or bitrate behavior.
3. **No 120-device media test.** Route simulation covers 120 logical viewers;
   real media is proven with one teacher and three processes on loopback.
4. **No physical campus NAT matrix.** The environment had no second physical
   network, Linux netns or VM NAT lab. Pion `vnet` tests cover sequential and
   stable endpoint-dependent mappings, delayed/lost authentication, drift and
   cleanup. They do not establish a real success rate. Pure LAN local STUN is
   intentionally not treated as a survey that can observe the teacher's own
   mapping through the campus NAT.
5. **The teacher-hosted signaling endpoint is plain HTTP by default.** This
   matches the classroom-LAN target. The module now supports a per-participant
   admission credential (`host.start.requireParticipantAuthorization`), which
   prevents a viewer from bypassing classroom admission with only the shared
   room code/grant. It is opt-in through
   `host.start.requireParticipantAuthorization`; the default remains false for
   existing protocol compatibility, so the teaching application must enable it.
   It does **not** yet implement secure certificate bootstrap:
   a production deployment must either provide an HTTPS/WSS listener with a
   certificate containing the LAN IP and a trusted CA installed on student
   machines, or add a pinned-certificate bootstrap flow. The viewer module's
   default TLS verification must not be disabled. This is an unresolved
   integration requirement, not a claimed security property.
6. **A one-child native host is rejected.** Piik's native Source reserves one
   transition slot; with only one copy, a second edge transition reports
   "native media source capacity is exhausted". The module requires host fanout
   2–3. Student viewers may still be leaves with lower effective capacity.
7. **The shared viewer grant is room-level authorization.** When per-participant
   authorization is enabled, a host-issued token additionally authorizes one
   classroom-scoped participant and can be revoked individually. `classroomId`
   is an opaque correlation value, not a secret. The teaching application owns
   student identity, inactivity detection and eviction policy; the media module
   stores only the opaque participant ID and token digest.
8. **Forced relay removal has a repair boundary.** Leaf removal, duplicate
   removal, capacity reuse, revocation and re-authorization are covered by the
   authorization smoke test. Actual relay process failure triggers full subtree
   repair. A server-forced `host.removeViewer` of a relay whose children still
   depend on it can leave those children in `route exhausted` until the client
   reports the closed edge; the controller has no synthetic media source for
   them. This is recorded as a remaining integration issue, not claimed as fixed.
9. **No SFU, TURN, public tunnel or external media fallback.** If no direct path
   exists, the result is an explicit bounded route failure. This is intentional
   for the teacher-hosted P2P-only scope.
10. **No audio, microphone, camera, recording or remote control.** The module path
   does not start those resources. The upstream source is retained with its
   existing tests, but the UUUCLASS adapter does not expose or activate them.
11. **The Electron example is not a production teaching UI.** It demonstrates
    process and isolated-view integration only.
