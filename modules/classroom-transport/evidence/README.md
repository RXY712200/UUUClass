# Evidence

`tests.log` records the focused `npm test` run over real loopback Socket.IO
server/client. It covers 25 passing cases, including durable acknowledgements,
120 logical admissions and 121st rejection/release, resume, duplicate token,
revocation, student isolation, malformed/oversize payloads, dedup/conflict,
participant and cross-classroom isolation, unconfirmed mutation and readOnly
override, idempotent/concurrent join, classroom-switch rejection, lost admission
ACK, lost mutation ACK recovery without a second mutation, session replacement,
stale context, reconnect sync, resume readiness ordering, pending requestId
exclusion, restart dedup and trusted/untrusted TLS.

These are Node `node:test` fixtures, not physical devices or a real classroom
authority.
