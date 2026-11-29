# S.4 staged N-AppId plan (not authorized)

## Executable form

Offline no-room:
```bash
s4_native_supervisor --worker-binary <s4_worker> --workers 3 \
  --cert <relay.crt> --key <relay.key> --ca <ca.crt> --port 19450 --seconds 25
```

Live form (requires separate authorization and exact allowed list):
```bash
UUUCLASS_S4_LIVE=1 UUUCLASS_S4_ALLOWED_APP_IDS=<id1,id2,id3> \
./scripts/s4-external-guard.sh --soft 50 --hard 55 --floor-kb 204800 -- \
./evidence/build/s4_native_supervisor --allow-live --seconds 55 \
  --ready-file /tmp/s4-live-ready \
  --worker-binary ./evidence/build/s4_worker \
  --worker-configs live-run/pub01.env,live-run/pub02.env,live-run/pub03.env \
  --cert certs/relay.crt --key certs/relay.key --ca certs/ca.crt --port 19450
```

Each live config is publisher-only, protected mode 0600, LF-only, with
`APP_ID`, `ROOM_ID`, `PUBLISHER_USER_ID`, `PUBLISHER_TOKEN`, `MAX_SECONDS`,
`BUDGET_PARTICIPANT_MINUTES`. Receiver configs remain local and include
`SUBSCRIBER_USER_ID`/`SUBSCRIBER_TOKEN`; they are never copied to the VPS.

## Staged proposal

| Stage | Roles | Proposed per-role cap | Aggregate | Status |
|---|---|---:|---:|---|
| 3 AppIds | 3 publishers + 3 receivers | 45 s | 4.5 min | requires separate authorization |
| 5 AppIds | 5 publishers + 5 receivers | 45 s | 7.5 min | requires separate authorization and allowance/cap review |

The 5-AppId live case is near the 8 participant-minute cap after the required
sequential 5 s post-READY observation per publisher plus media/cleanup. Do not
reduce the observation or safety floor to force it. If the owner cap or
allowance cannot cover 7.5 minutes plus startup/settlement uncertainty, stop at
3 AppIds or obtain a new bounded authorization.

## New local paths/fields

For AppIds 03–05, owner would need to supply (not create) tokens locally:

```text
modules/server-media/.local/s4-app03.env
modules/server-media/.local/s4-app04.env
modules/server-media/.local/s4-app05.env
```

with the same eight fields as app01/app02. No app03–05 token exists in this
repository and none is requested here.

## Current offline evidence

N=3 and N=5 no-room runs are in `evidence/s4-nscale-offline.txt`; slow-peer
isolation and memory refusal are recorded there. No live joins are authorized
by this plan.
