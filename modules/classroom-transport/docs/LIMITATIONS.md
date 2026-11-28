# Limitations

- Socket.IO ordered delivery and reconnect are not durable application commits.
  Durability and receipt dedup belong to the teaching-domain authority; the
  module's fixture authority is test-only.
- 120 logical network clients, restart dedup and revocation are fixture tests,
  not 120 physical devices or a real classroom authority.
- TLS trust bootstrap and LAN discovery remain explicit B/C/D integration work;
  loopback HTTPS with a test CA does not settle deployment trust.
- The existing A Gateway mapping is documentation only. A's pending F13–F20 are
  not fixed or imported here.
- C.2 discovery, C.3 direct media, P2P media integration, P host.removeViewer
  mapping and full teacher/student integration are out of scope for C.1.
- The project-wide license is undecided; newly written project code is not
  independently licensed. Third-party Socket.IO MIT notices are preserved.
