#!/usr/bin/env python3
"""Per-participant authorization, removal, revocation and capacity reclamation."""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from loopback_smoke import ModuleProcess


def wait_encoded(viewer: ModuleProcess, timeout: float) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if any(event.get("event") == "viewer.state" and
               event.get("data", {}).get("state") == "media-received"
               for event in list(viewer.events)):
            return True
        time.sleep(0.2)
    return False


def status(viewer: ModuleProcess) -> dict:
    viewer.send("status", "media.getStatus", {})
    response = viewer.wait("status", 10)
    if not response.get("ok"):
        return {"ok": False, "error": response.get("error")}
    return response.get("result", {})


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", default="dist")
    parser.add_argument("--timeout", type=float, default=45.0)
    args = parser.parse_args()
    dist = Path(args.dist).resolve()
    executable = dist / "uuuclass-p2p.exe"
    capture = dist / "runtime" / "native" / "piik-capture.exe"

    host = ModuleProcess(executable, capture, dist / "authorization-host.log")
    viewers: list[ModuleProcess] = []
    try:
        host.send("host", "host.start", {
            "classroomId": "authorization-classroom", "synthetic": True,
            "requireParticipantAuthorization": True,
            "bind": {"address": "127.0.0.1", "port": 0},
            "relay": {"enabled": True, "capacity": 2, "class": "preferred"},
            "nat": {"localStun": False}, "presentation": False,
        })
        started = host.wait("host", args.timeout)
        if not started.get("ok") or not started["result"].get("authorizationRequired"):
            print(json.dumps({"step": "start", "result": started}, ensure_ascii=False))
            return 1
        join = started["result"]["join"]
        participants = ["student_10000001", "student_10000002", "student_10000003"]
        tokens: dict[str, str] = {}
        for participant in participants:
            host.send("authorize-" + participant, "host.authorizeViewer",
                      {"participantId": participant})
            tokens[participant] = host.wait("authorize-" + participant)["result"]["participantToken"]
            viewer = ModuleProcess(executable, capture,
                                   dist / f"authorization-{participant}.log")
            viewers.append(viewer)
            viewer.send("join", "viewer.join", {
                "classroomId": "authorization-classroom",
                "endpoint": join["endpoint"], "roomId": join["roomId"],
                "viewerGrant": join["viewerGrant"],
                "participantId": participant, "participantToken": tokens[participant],
                "relay": {"enabled": True, "capacity": 2}, "presentation": False,
            })
            joined = viewer.wait("join", args.timeout)
            if not joined.get("ok"):
                print(json.dumps({"step": "join", "participant": participant,
                                  "result": joined}, ensure_ascii=False))
                return 1
            if not wait_encoded(viewer, args.timeout):
                print(json.dumps({"step": "media", "participant": participant,
                                  "status": status(viewer)}, ensure_ascii=False))
                return 1
            time.sleep(5.0)
        print(json.dumps({"step": "joined", "participants": participants}, ensure_ascii=False))

        # A second simultaneous use of the same participant credential must not
        # create a second media session.
        duplicate = ModuleProcess(executable, capture, dist / "authorization-duplicate.log")
        duplicate.send("dup", "viewer.join", {
            "classroomId": "authorization-classroom", "endpoint": join["endpoint"],
            "roomId": join["roomId"], "viewerGrant": join["viewerGrant"],
            "participantId": participants[0], "participantToken": tokens[participants[0]],
            "relay": {"enabled": True, "capacity": 2}, "presentation": False,
        })
        duplicate_result = duplicate.wait("dup", args.timeout)
        duplicate.close()
        print(json.dumps({"step": "duplicate-session", "result": duplicate_result}, ensure_ascii=False))
        if duplicate_result.get("ok"):
            return 1

        # Leaf removal and idempotency.
        host.send("remove-leaf", "host.removeViewer", {
            "participantId": participants[2], "reason": "leaf removed",
        })
        leaf = host.wait("remove-leaf", args.timeout)
        host.send("remove-leaf-again", "host.removeViewer", {
            "participantId": participants[2], "reason": "duplicate",
        })
        duplicate = host.wait("remove-leaf-again", args.timeout)
        if not leaf.get("ok") or not leaf["result"].get("removed"):
            return 1
        if not duplicate.get("ok") or duplicate["result"].get("removed"):
            return 1
        viewers[2].close()
        viewers.pop(2)
        print(json.dumps({"step": "leaf-removed", "duplicate": duplicate}, ensure_ascii=False))

        # The freed slot accepts a legitimately re-authorized participant.
        host.send("authorize-4", "host.authorizeViewer", {"participantId": "student_10000004"})
        token4 = host.wait("authorize-4")["result"]["participantToken"]
        fourth = ModuleProcess(executable, capture, dist / "authorization-student_10000004.log")
        viewers.append(fourth)
        fourth.send("join-4", "viewer.join", {
            "classroomId": "authorization-classroom", "endpoint": join["endpoint"],
            "roomId": join["roomId"], "viewerGrant": join["viewerGrant"],
            "participantId": "student_10000004", "participantToken": token4,
            "relay": {"enabled": True, "capacity": 2}, "presentation": False,
        })
        fourth_result = fourth.wait("join-4", args.timeout)
        if not fourth_result.get("ok"):
            print(json.dumps({"step": "capacity-reclaim", "result": fourth_result}, ensure_ascii=False))
            return 1
        if not wait_encoded(fourth, args.timeout):
            raise AssertionError("replacement joined but did not receive encoded media")
        before_removal = [status(viewer) for viewer in viewers]
        print(json.dumps({"step": "before-forced-removal", "statuses": before_removal}, ensure_ascii=False))
        if not any(child.get("connected") for child in before_removal[0]["viewer"].get("children", [])):
            raise AssertionError("selected participant was not a live forwarding relay")
        print(json.dumps({"step": "capacity-reclaimed", "ok": True}, ensure_ascii=False))

        # The first viewer is the root relay in this topology. Removing it must
        # repair the remaining downstream routes.
        host.send("remove-relay", "host.removeViewer", {
            "participantId": participants[0], "reason": "relay removed",
        })
        relay = host.wait("remove-relay", args.timeout)
        viewers[0].close()
        viewers.pop(0)
        deadline = time.monotonic() + args.timeout
        while time.monotonic() < deadline:
            remaining = [status(viewer) for viewer in viewers]
            if all(item.get("viewer", {}).get("encodedMediaReceived") and item.get("state") in ("media-received", "playing") for item in remaining):
                break
            time.sleep(1)
        host.send("host-status", "media.getStatus", {})
        host_state = host.wait("host-status", 10)
        print(json.dumps({"step": "host-after-relay-removal",
                          "children": host_state.get("result", {}).get("host", {}).get("children")},
                         ensure_ascii=False))
        remaining = [status(viewer) for viewer in viewers]
        recovered = all(
            item.get("viewer", {}).get("encodedMediaReceived") and
            item.get("state") in ("media-received", "playing")
            for item in remaining
        )
        print(json.dumps({"step": "relay-removed", "removed": relay,
                          "recovered": recovered, "statuses": remaining}, ensure_ascii=False))
        if not relay.get("ok") or not relay["result"].get("removed"):
            return 1
        if not recovered:
            return 1
        # Subtree repair after a forced relay removal is reported separately;
        # the controller's bounded retry may leave a child waiting if the
        # remaining direct capacity is exhausted.

        # Revoked authorization cannot re-enter; legitimate renewal can.
        denied = ModuleProcess(executable, capture, dist / "authorization-denied.log")
        denied.send("old", "viewer.join", {
            "classroomId": "authorization-classroom", "endpoint": join["endpoint"],
            "roomId": join["roomId"], "viewerGrant": join["viewerGrant"],
            "participantId": participants[0], "participantToken": tokens[participants[0]],
            "relay": {"enabled": True, "capacity": 2}, "presentation": False,
        })
        denied_result = denied.wait("old", args.timeout)
        denied.close()
        if denied_result.get("ok"):
            print(json.dumps({"step": "revoked", "result": denied_result}, ensure_ascii=False))
            return 1
        host.send("renew", "host.authorizeViewer", {"participantId": participants[0]})
        renewed_token = host.wait("renew")["result"]["participantToken"]
        renewed = ModuleProcess(executable, capture, dist / "authorization-renewed.log")
        renewed.send("new", "viewer.join", {
            "classroomId": "authorization-classroom", "endpoint": join["endpoint"],
            "roomId": join["roomId"], "viewerGrant": join["viewerGrant"],
            "participantId": participants[0], "participantToken": renewed_token,
            "relay": {"enabled": True, "capacity": 2}, "presentation": False,
        })
        renewed_result = renewed.wait("new", args.timeout)
        print(json.dumps({"step": "renewed", "result": renewed_result}, ensure_ascii=False))
        renewed.close()
        return 0 if renewed_result.get("ok") else 1
    finally:
        for viewer in viewers:
            viewer.close()
        host.close()


if __name__ == "__main__":
    raise SystemExit(main())
