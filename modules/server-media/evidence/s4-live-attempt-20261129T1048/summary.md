# S.4 authorized live attempt — 2026-11-29T10:47+08:00

Result: **FAILED BEFORE PUBLISHER JOIN. No RTC media experiment.**

- Owner authorization: one two-AppId run, max 60s/role, 8 participant-minutes.
- Local owner configs: both SDK parse checks passed (no values recorded).
- Preflight: PASS; 4 planned joins.
- Temporary VPS publisher-only configs: mode 0600, directory 0700.
- Receiver roles: 2 started first, each guarded at 55s; both timed out and were killed.
- Publisher roles: 0 attempted; supervisor never launched.
- Media frames/bytes: 0 / 0.
- Attempted joins: 2 receiver joins; 0 publisher joins.
- Cause: the protected remote allowed-AppId env file was created with a trailing
  CRLF blank line; sourcing it failed with `\$'\\r': command not found` before
  the external guard could start the supervisor. This is an orchestration/shell
  input defect, not an RTC result.
- No retry was performed. No credentials, AppIds, tokens or room IDs are in
  this evidence.
- Cleanup: remote temp publisher configs/allowed env and ready file removed;
  no supervisor, worker or loopback listener remained.

## Receiver guard records (sanitized)

See receiver-01.txt and receiver-02.txt. Both show `timed_out=True`,
`survivors=False`, and 0-byte receiver output files.

## Source at attempt

- PR head before this attempt: 212b3664cf8733007abf8dff22dfdb07028ee811
- Native supervisor SHA256 after necessary publisher-only config correction:
  6E70D6907EBEB6C575122B2D22FEE86E83DDBF0CD8704CD97938C3E600D0DE45
- Worker SHA256: 151E3EB4B306E8C8702D0EF074A2B87EBB6B190C97650212B57C373ECF1AEB68

## Remaining action

A new receiver restart would be a retry of the authorized single attempt and
was not performed. Another live attempt requires fresh owner authorization and
a corrected remote env-file preparation (LF-only, explicit no blank line).
