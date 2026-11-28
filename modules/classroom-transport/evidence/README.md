# Evidence

`tests.log` records the focused `npm test` run over real loopback Socket.IO
server/client. It covers 20 passing cases, including durable acknowledgements,
120 logical admissions and 121st rejection/release, resume, duplicate token,
revocation, student isolation, malformed/oversize payloads, dedup/conflict,
two-participant and cross-classroom isolation, unconfirmed mutation,
idempotent/concurrent join, lost admission ACK, lost mutation ACK recovery,
session replacement, stale context, reconnect sync, pending mutation retention,
restart dedup and trusted/untrusted TLS.

These are Node `node:test` fixtures, not physical devices or a real classroom
authority.
