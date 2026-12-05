# Transport integration notes

## Authority interface

The server injects one authority. The transport never owns roster, attendance,
exercise state or persistence.

```js
{
  // Admit a join/resume claim. studentId and name are claims, not identity.
  // Returns:
  // { ok: true, sessionId, participantId, generation, revision,
  //   resumeCredential?, snapshot? }
  // or { ok: false, error: { code, message } }.
  async admitJoin({ classroomId, admissionId, operationId, resumeCredential, studentId, name, socketId, transportMeta }) {},

  // Execute one logical student mutation. Return readOnly: true or
  // durableCommit: true after an atomic, durable mutation+receipt.
  async command({ session, operationId, operation, args, expectedRevision, requestId }) {},

  // Return current authoritative state for resync.
  async syncSession({ session }) {},

  // Optional subscriptions:
  subscribeChanges(listener),  // { classroomId, revision, reason }
  subscribeRemovals(listener), // { sessionId, participantId, reason, revision }
}
```

All three core methods are required. Deduplication is scoped by the authority
to classroom, authenticated participant and session generation; the transport
does not cache committed results.

## Envelope semantics

- `requestId` identifies an attempt; `operationId` identifies a logical mutation.
- A lost ACK does not mean failure. Retrying the same `operationId` with the same
  payload returns the prior committed result; a different payload conflicts.
- A mutation ACK with `ok:true` is sent only after the authority reports
  `durableCommit: true`; read-only operations report `readOnly: true`.
- An uncertain mutation is `COMMIT_UNCONFIRMED`, distinguishable from rejection.

## Student operation allowlist

`state`, `confirm`, `draft`, `submit`. `join` and resume use the dedicated
`classroom:join` event. Unknown and teacher-only operations are rejected before
the authority is called.

## Mapping to the existing A Gateway (future integration)

`Gateway.command(role, client, op, args)` can later forward an admitted student
command to `transportClient.command` after translating `op`/`args`, while
`studentView()`/`release()` map to the authority admission and removal
subscriptions. This module does not import A's pending source.

## Limits

Defaults are in `defaultLimits` in `src/transport.mjs` and are configurable, not
established performance targets: 8 KiB join, 256 KiB command, 1 MiB Socket.IO
buffer, 128-byte request/operation IDs, 256-byte classroom IDs, 20 s/25 s
ping timeout/interval, 10 s ACK, 64 pending commands, 200 commands/second/window
and 20 admission attempts/window.
