# Limitations

1. **Physical capture was not available in the automated build session.**
   `piik-capture.exe` built and passed its upstream Windows checks, and the
   capability probe reported WGC video plus H.264/VP8 encoders. Starting a
   display or window capture returned
   `capture-item-display/window hresult=0x80070005`. This is a Windows Graphics
   Capture permission/consent denial in the session, not a compile failure. The
   module therefore provides a verification-only `synthetic` source and records
   its evidence separately. A physical classroom run must grant screen-capture
   permission to the helper and repeat the media gate.
2. **The synthetic source is 640×360 VP8.** It is sufficient to prove the real
   encoder-agnostic forwarding, route and decode composition, not visual
   readability or bitrate behavior.
3. **No 106-device media test.** Route simulation covers 106 logical viewers;
   real media is proven with one teacher and three processes on loopback.
4. **No physical campus NAT matrix.** The environment had no second physical
   network, Linux netns or VM NAT lab. Pion `vnet` tests cover sequential and
   stable endpoint-dependent mappings, delayed/lost authentication, drift and
   cleanup. They do not establish a real success rate. Pure LAN local STUN is
   intentionally not treated as a survey that can observe the teacher's own
   mapping through the campus NAT.
5. **The teacher-hosted signaling endpoint is plain HTTP by default.** This
   matches the classroom-LAN target. WSS/HTTPS is supported at the deployment
   boundary, but this module does not create or install a public certificate.
6. **A one-child native host is rejected.** Piik's native Source reserves one
   transition slot; with only one copy, a second edge transition reports
   "native media source capacity is exhausted". The module requires host fanout
   2–3. Student viewers may still be leaves with lower effective capacity.
7. **The viewer grant is the media authorization factor.** `classroomId` is an
   opaque correlation value supplied to both sides; it is not a second secret.
   UUUCLASS must distribute the grant through its authorized classroom channel
   and keep it out of student-ID fields and logs.
8. **No SFU, TURN, public tunnel or external media fallback.** If no direct path
   exists, the result is an explicit bounded route failure. This is intentional
   for the teacher-hosted P2P-only scope.
9. **No audio, microphone, camera, recording or remote control.** The module path
   does not start those resources. The upstream source is retained with its
   existing tests, but the UUUCLASS adapter does not expose or activate them.
10. **The Electron example is not a production teaching UI.** It demonstrates
    process and isolated-view integration only.
