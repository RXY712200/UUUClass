#!/usr/bin/env python3
"""Lifecycle smoke test: repeated viewer join/leave and teacher stop/restart."""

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


def host_start(host: ModuleProcess, request_id: str) -> dict:
    host.send(request_id, "host.start", {
        "classroomId": "lifecycle",
        "source": {"kind": "display", "sourceId": "1", "title": "synthetic-verification"},
        "bind": {"address": "127.0.0.1", "port": 0},
        "video": {"width": 640, "height": 360, "framerate": 10, "bitrate": 500000,
                  "codec": "vp8", "degradationPreference": "maintain-resolution"},
        "relay": {"enabled": True, "capacity": 2, "class": "preferred"},
        "nat": {"localStun": False, "stunSurveyUrls": []},
        "presentation": False, "synthetic": True,
    })
    return host.wait(request_id, 45)


def join(viewer: ModuleProcess, join_info: dict, request_id: str) -> dict:
    viewer.send(request_id, "viewer.join", {
        "classroomId": join_info["classroomId"], "endpoint": join_info["endpoint"],
        "roomId": join_info["roomId"], "viewerGrant": join_info["viewerGrant"],
        "relay": {"enabled": True, "capacity": 3, "class": "fallback"},
        "presentation": False,
    })
    return viewer.wait(request_id, 30)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", default="dist")
    parser.add_argument("--timeout", type=float, default=45)
    args = parser.parse_args()
    dist = Path(args.dist).resolve()
    executable = dist / "uuuclass-p2p.exe"
    capture = dist / "runtime" / "native" / "piik-capture.exe"
    host = ModuleProcess(executable, capture, dist / "lifecycle-host.log")
    viewer = ModuleProcess(executable, capture, dist / "lifecycle-viewer.log")
    try:
        first = host_start(host, "h1")
        if not first.get("ok"):
            print(json.dumps({"step": "host1", "ok": False, "error": first.get("error")}))
            return 1
        for cycle in range(2):
            joined = join(viewer, first["result"]["join"], f"j{cycle}")
            if not joined.get("ok") or not wait_media(viewer, args.timeout):
                print(json.dumps({"step": f"join{cycle}", "ok": False, "error": joined.get("error")}))
                return 1
            viewer.send(f"leave{cycle}", "viewer.leave", {})
            if not viewer.wait(f"leave{cycle}", 20).get("ok"):
                return 1
            print(json.dumps({"step": f"cycle{cycle}", "join": True, "leave": True}))

        host.send("stop1", "host.stop", {})
        if not host.wait("stop1", 20).get("ok"):
            return 1
        second = host_start(host, "h2")
        if not second.get("ok"):
            print(json.dumps({"step": "host2", "ok": False, "error": second.get("error")}))
            return 1
        joined = join(viewer, second["result"]["join"], "j3")
        if not joined.get("ok") or not wait_media(viewer, args.timeout):
            print(json.dumps({"step": "join3", "ok": False, "error": joined.get("error")}))
            return 1
        print(json.dumps({"step": "restart", "ok": True, "room": second["result"]["roomId"]}))
        return 0
    finally:
        viewer.close()
        host.close()


if __name__ == "__main__":
    raise SystemExit(main())
