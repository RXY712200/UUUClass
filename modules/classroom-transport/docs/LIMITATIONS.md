# Limitations

- Socket.IO ordered delivery and reconnect are not durable application commits.
  Durability and receipt dedup belong to the teaching-domain authority; this
  module's `test/fixture-authority.mjs` is test-only.
- 120 logical network clients, restart dedup and revocation are fixture tests,
  not 120 physical devices or a real classroom authority.
- TLS trust bootstrap and LAN discovery remain explicit B/C/D integration work;
  loopback HTTPS with a test CA does not settle deployment trust.
- The existing A Gateway mapping is documentation only. A's pending F13–F20 are
  not fixed or imported here.
- C.2 discovery, C.3 direct media, P2P media integration, P host.removeViewer
  mapping and full teacher/student integration are out of scope for C.1.
