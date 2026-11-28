# Third-party notices

The uuu-class project has not approved a project-wide license. Newly written
project code in this module is therefore not independently MIT-licensed.

## Socket.IO

- Packages: socket.io@4.8.4 and socket.io-client@4.8.4
- Repository: https://github.com/socketio/socket.io
- Server source tag: c239eb5d8945cee40a696a26e4aca00016f9565f
- Client source tag: 11a6f561a757264c3231c3383c4cdbf37bcf52de
- License: MIT

The upstream MIT license text is included in `node_modules/socket.io/LICENSE`
and `node_modules/socket.io-client/LICENSE` after install. No Socket.IO
networking implementation is copied into this repository; the packages are used
as dependencies.

## Test-only TLS keys

`test/fixtures/tls/` contains publicly generated test keys and certificates.
They are fixtures for loopback TLS tests and must **never** be used in
production.
