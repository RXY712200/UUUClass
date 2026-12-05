#!/usr/bin/env python3
"""Real multi-viewer P2P smoke test for the UUUCLASS media module.

It starts one synthetic-capture teacher and N independent viewer processes.
Every viewer uses the real signaling, route controller, native receiver and
encoded forwarding pipeline. It asserts that at least one viewer is attached
to a student relay when the teacher fanout is deliberately limited to one.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

from loopback_smoke import ModuleProcess


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", default="dist")
    parser.add_argument("--viewers", type=int, default=3)
    parser.add_argument("--timeout", type=float, default=60.0)
    parser.add_argument("--hold", type=float, default=0.0)
    args = parser.parse_args()
    dist = Path(args.dist).resolve()
    executable = dist / "uuuclass-p2p.exe"
    capture = dist / "runtime" / "native" / "piik-capture.exe"
    if not executable.exists() or not capture.exists():
        print("build first: scripts\\build.ps1", file=sys.stderr)
        return 2

    host = ModuleProcess(executable, capture, dist / "multi-host.log")
    viewers: list[ModuleProcess] = []
    timings: list[dict] = []
    try:
        host.send("host", "host.start", {
            "classroomId": "multi-classroom",
            "source": {"kind": "display", "sourceId": "1", "title": "synthetic-verification"},
            "bind": {"address": "127.0.0.1", "port": 0},
            "video": {"width": 8, "height": 8, "framerate": 10, "bitrate": 100000,
                      "codec": "vp8", "degradationPreference": "maintain-resolution"},
            # Force a student relay for later viewers.
            "relay": {"enabled": True, "capacity": 2, "class": "preferred"},
            "nat": {"localStun": False, "stunSurveyUrls": []},
            "presentation": False,
            "synthetic": True,
        })
        started = host.wait("host", args.timeout)
        print(json.dumps({"step": "host.start", "ok": started.get("ok"), "error": started.get("error")}, ensure_ascii=False))
        if not started.get("ok"):
            return 1
        join = started["result"]["join"]
        for index in range(args.viewers):
            viewer = ModuleProcess(executable, capture, dist / f"multi-viewer-{index + 1}.log")
            viewers.append(viewer)
            join_started = time.monotonic()
            viewer.send(f"join{index}", "viewer.join", {
                "classroomId": join["classroomId"],
                "endpoint": join["endpoint"],
                "roomId": join["roomId"],
                "viewerGrant": join["viewerGrant"],
                "displayName": f"student-{index + 1}",
                "relay": {"enabled": True, "capacity": 3, "class": "fallback",
                          "preferredParentPeerIds": []},
                "presentation": False,
            })
            joined = viewer.wait(f"join{index}", args.timeout)
            print(json.dumps({"step": f"viewer.{index + 1}.join", "ok": joined.get("ok"),
                              "result": joined.get("result"), "error": joined.get("error")},
                             ensure_ascii=False))
            if not joined.get("ok"):
                return 1
            join_ms = round((time.monotonic() - join_started) * 1000, 1)
            # Join in classroom order: an earlier student must have proved its
            # encoded stream and reported a usable class before the next viewer
            # can use it as a relay. This avoids a load-test artifact where every
            # viewer joins before any one of them can forward.
            deadline = time.monotonic() + args.timeout
            while time.monotonic() < deadline:
                if any(event.get("event") == "viewer.state" and
                       event.get("data", {}).get("state") == "media-received"
                       for event in list(viewer.events)):
                    break
                time.sleep(0.2)
            else:
                print(json.dumps({"step": f"viewer.{index + 1}.media", "ok": False}, ensure_ascii=False))
                return 1
            timings.append({
                "viewer": index + 1, "joinMs": join_ms,
                "mediaMs": round((time.monotonic() - join_started) * 1000, 1),
            })
            # Let the 2 s capability ticker publish before the next join. On a
            # loaded CI host the report can lag the join by more than one tick;
            # without this pause the teacher's limited slots can be consumed
            # before the relay becomes eligible.
            time.sleep(5.0)

        received = [True] * len(viewers)
        print(json.dumps({"step": "media", "received": received, "timings": timings, "ok": True}, ensure_ascii=False))
        host.send("hm", "media.getStatus", {})
        host_status = host.wait("hm", 10)["result"]
        viewer_status: list[dict] = []
        for index, viewer in enumerate(viewers):
            viewer.send(f"vm{index}", "media.getStatus", {})
            viewer_status.append(viewer.wait(f"vm{index}", 10)["result"])
        host_children = host_status["host"]["children"]
        child_parents = [item["viewer"]["parentPeerId"] for item in viewer_status]
        peer_ids = [item["viewer"]["peerId"] for item in viewer_status]
        relay_used = any(parent in peer_ids for parent in child_parents)
        print(json.dumps({
            "step": "topology",
            "hostChildren": len(host_children),
            "parents": child_parents,
            "peerIds": peer_ids,
            "relayUsed": relay_used,
            "viewerStatus": [item["state"] for item in viewer_status],
        }, ensure_ascii=False))
        if len(host_children) > 2:
            print("teacher fanout exceeded configured capacity", file=sys.stderr)
            return 1
        if not relay_used:
            print("no student relay was used", file=sys.stderr)
            return 1
        if not all(item.get("viewer", {}).get("encodedMediaReceived") and
                   item.get("state") in ("media-received", "playing")
                   for item in viewer_status):
            print("not every headless viewer received encoded media", file=sys.stderr)
            return 1
        if args.hold > 0:
            time.sleep(args.hold)
        return 0
    finally:
        for viewer in viewers:
            viewer.close()
        host.close()


if __name__ == "__main__":
    raise SystemExit(main())
