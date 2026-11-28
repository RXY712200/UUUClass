# Transport integration notes

## Authority interface

The server injects one authority. The transport never owns roster, attendance,
exercise state or persistence.

```js
{
  // Admit a join/resume claim. Returns:
  // { ok: true, sessionId, participantId, revision, resumeCredential?, snapshot? }
  // or { ok: false, error: { code, message } }.
  async admitJoin({ classroomId, resumeCredential, socketId, transportMeta }) {},

  // Execute one logical student mutation. Return durableCommit: true only after
  // the authority atomically persisted the mutation and receipt.
  async command({ session, operationId, operation, args, expectedRevision }) {},

  // Return current authoritative state for resync.
  async syncSession({ session }) {},

  // Optional subscriptions:
  subscribeChanges(listener),  // { classroomId, revision, reason }
  subscribeRemovals(listener), // { sessionId, participantId, reason, revision }
}
```

## Envelope semantics

- `requestId` identifies an attempt; `operationId` identifies a logical mutation.
- A lost ACK does not mean failure. Retrying the same `operationId` with the
  same payload returns the prior committed result.
- The same `operationId` with different payload returns `OPERATION_CONFLICT`.
- An ACK with `ok:true` for a mutation is sent only after `durableCommit:true`.

## Allowed student operations

`state`, `confirm`, `draft`, `submit`. `join` is a dedicated admission event and
is never a command. Unknown operations, stale revisions, expired exercises and
revoked sessions return bounded explicit errors.

## Mapping to the existing A Gateway (future integration)

`Gateway.command(role, client, op, args)` can later forward an admitted student
command to `transportClient.command` after translating `op`/`args`, while
`studentView()`/`release()` map to the authority admission and removal
subscriptions. This module intentionally does not import A's pending source.

## Limits

Defaults are in `defaultLimits` in `src/transport.mjs` and are configurable, not
established performance targets: 8 KiB join, 256 KiB command, 1 MiB Socket.IO
buffer, 10 s ACK/handshake, 64 pending commands, 200 commands/second/window and
10,000 committed receipts.
