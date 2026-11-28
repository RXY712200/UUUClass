#!/usr/bin/env python3
"""Real relay-failure and subtree-repair smoke test."""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

from loopback_smoke import ModuleProcess


def wait_media(viewer: ModuleProcess, timeout: float) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if any(event.get("event") == "viewer.state" and
               event.get("data", {}).get("state") == "media-received"
               for event in list(viewer.events)):
            return True
        time.sleep(0.2)
    return False


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", default="dist")
    parser.add_argument("--timeout", type=float, default=60.0)
    args = parser.parse_args()
    dist = Path(args.dist).resolve()
    executable = dist / "uuuclass-p2p.exe"
    capture = dist / "runtime" / "native" / "piik-capture.exe"
    host = ModuleProcess(executable, capture, dist / "failure-host.log")
    viewers: list[ModuleProcess] = []
    try:
        host.send("host", "host.start", {
            "classroomId": "failure-classroom",
            "source": {"kind": "display", "sourceId": "1", "title": "synthetic-verification"},
            "bind": {"address": "127.0.0.1", "port": 0},
            "video": {"width": 640, "height": 360, "framerate": 10, "bitrate": 500000,
                      "codec": "vp8", "degradationPreference": "maintain-resolution"},
            "relay": {"enabled": True, "capacity": 3, "class": "preferred"},
            "nat": {"localStun": False, "stunSurveyUrls": []},
            "presentation": False, "synthetic": True,
        })
        started = host.wait("host", args.timeout)
        if not started.get("ok"):
            print(json.dumps({"step": "host.start", "ok": False, "error": started.get("error")}))
            return 1
        join = started["result"]["join"]
        for index in range(4):
            viewer = ModuleProcess(executable, capture, dist / f"failure-viewer-{index + 1}.log")
            viewers.append(viewer)
            viewer.send(f"join{index}", "viewer.join", {
                "classroomId": join["classroomId"], "endpoint": join["endpoint"],
                "roomId": join["roomId"], "viewerGrant": join["viewerGrant"],
                "relay": {"enabled": True, "capacity": 3, "class": "fallback"},
                "presentation": False,
            })
            if not viewer.wait(f"join{index}", args.timeout).get("ok") or not wait_media(viewer, args.timeout):
                print(json.dumps({"step": f"viewer.{index + 1}", "ok": False}))
                return 1
            time.sleep(2.5)

        host.send("hm", "media.getStatus", {})
        before = host.wait("hm", 10)["result"]
        identities = []
        topology = []
        for index, viewer in enumerate(viewers):
            viewer.send(f"identity{index}", "media.getStatus", {})
            result = viewer.wait(f"identity{index}", 10)["result"]
            identity = result["viewer"]["peerId"]
            identities.append(identity)
            topology.append({
                "peerId": identity,
                "parentPeerId": result["viewer"].get("parentPeerId", ""),
                "children": [child["peerId"] for child in result["viewer"].get("children", [])],
                "encodedMediaReceived": bool(result["viewer"].get("encodedMediaReceived")),
            })
        by_peer = {entry["peerId"]: entry for entry in topology}
        candidates = []
        for entry in topology:
            for child in entry["children"]:
                child_entry = by_peer.get(child)
                if child_entry and child_entry.get("encodedMediaReceived"):
                    candidates.append(entry["peerId"])
                    break
        if not candidates:
            print(json.dumps({"step": "before", "ok": False, "topology": topology,
                              "reason": "no forwarding relay with encoded downstream media"},
                             ensure_ascii=False))
            return 1
        relay_peer = candidates[0]
        relay_index = identities.index(relay_peer)
        print(json.dumps({"step": "before", "hostChildren": len(before["host"]["children"]),
                          "relayPeer": relay_peer, "identities": identities,
                          "killedIndex": relay_index, "topology": topology}, ensure_ascii=False))

        # Abrupt process loss of the actual relay, not a graceful viewer.leave.
        failure_started = time.monotonic()
        viewers[relay_index].process.kill()
        viewers[relay_index].process.wait(timeout=10)
        remaining = [item for index, item in enumerate(viewers) if index != relay_index]
        deadline = time.monotonic() + 45
        recovered = False
        after = None
        while time.monotonic() < deadline:
            time.sleep(3)
            statuses = []
            for index, viewer in enumerate(remaining, start=2):
                viewer.send(f"status{index}", "media.getStatus", {})
                response = viewer.wait(f"status{index}", 10)
                statuses.append(response.get("result", {}))
            after = statuses
            if all(item.get("viewer", {}).get("encodedMediaReceived") and
                   item.get("state") in ("media-received", "playing") and
                   item.get("viewer", {}).get("parentPeerId") != relay_peer
                   for item in statuses):
                recovered = True
                break
        print(json.dumps({"step": "after", "recovered": recovered,
                          "recoveryMs": round((time.monotonic() - failure_started) * 1000, 1),
                          "statuses": after}, ensure_ascii=False))
        return 0 if recovered else 1
    finally:
        for viewer in viewers:
            try:
                viewer.close()
            except Exception:
                pass
        host.close()


if __name__ == "__main__":
    raise SystemExit(main())
