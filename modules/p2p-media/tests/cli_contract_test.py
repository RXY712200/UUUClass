#!/usr/bin/env python3
"""Verify the module's stdout-only NDJSON contract and core request envelopes."""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", default="dist")
    parser.add_argument("--allow-missing-capture", action="store_true")
    args = parser.parse_args()
    dist = Path(args.dist).resolve()
    executable = dist / "uuuclass-p2p.exe"
    capture = dist / "runtime" / "native" / "piik-capture.exe"
    if not executable.exists():
        print("build first: scripts\\build.ps1", file=sys.stderr)
        return 2
    requests = [
        {"version": 1, "id": "info", "method": "module.info", "params": {}},
        {"version": 1, "id": "sources", "method": "capture.listSources", "params": {}},
        {"version": 1, "id": "bad", "method": "not.a.method", "params": {}},
        {"version": 9, "id": "version", "method": "module.info", "params": {}},
        {"version": 1, "id": "status", "method": "media.getStatus", "params": {}},
        {"version": 1, "id": "relay", "method": "relay.getStatus", "params": {}},
        {"version": 1, "id": "diagnostics", "method": "diagnostics.getSnapshot", "params": {}},
        {"version": 1, "id": "badprofile", "method": "host.start", "params": {
            "classroomId": "bad", "source": {"kind": "display", "sourceId": "1", "title": "bad"},
            "bind": {"address": "127.0.0.1", "port": 0},
            "video": {"width": 1, "height": 1, "framerate": 1, "bitrate": 1000},
            "relay": {"enabled": True, "capacity": 2},
            "nat": {"localStun": False},
        }},
        {"version": 1, "id": "unreachable", "method": "viewer.join", "params": {
            "classroomId": "bad", "endpoint": "http://127.0.0.1:1", "roomId": "1234",
            "viewerGrant": "aaaaaaaaaaaaaaaaaaaaaa", "testOnlyLoopback": True, "relay": {"enabled": True, "capacity": 2},
        }},
        {"version": 1, "id": "remove", "method": "host.removeViewer", "params": {
            "participantId": "student_12345678", "reason": "no host",
        }},
        {"version": 1, "id": "shutdown", "method": "module.shutdown", "params": {}},
    ]
    process = subprocess.run(
        [str(executable), "--capture-process", str(capture)],
        input="\n".join(json.dumps(item) for item in requests) + "\n",
        text=True,
        capture_output=True,
        encoding="utf-8",
        timeout=90,
    )
    lines = [line for line in process.stdout.splitlines() if line.strip()]
    parsed = []
    for line in lines:
        try:
            parsed.append(json.loads(line))
        except json.JSONDecodeError:
            print(f"non-JSON stdout line: {line[:120]!r}", file=sys.stderr)
            return 1
    if len(parsed) < len(requests):
        print(f"responses={len(parsed)} requests={len(requests)} stderr={process.stderr[-500:]}", file=sys.stderr)
        return 1
    by_id = {item.get("id"): item for item in parsed if "id" in item}
    expected = {
        "info": True, "sources": not (args.allow_missing_capture and not capture.exists()), "bad": False, "version": False,
        "status": True, "relay": True, "diagnostics": True,
        "badprofile": False, "unreachable": False, "remove": False, "shutdown": True,
    }
    if args.allow_missing_capture and not capture.exists():
        assert by_id["sources"].get("error", {}).get("code") == "CAPTURE_UNAVAILABLE"
    for request_id, ok in expected.items():
        response = by_id.get(request_id)
        if response is None or response.get("ok") is not ok:
            print(f"unexpected response for {request_id}: {response}", file=sys.stderr)
            return 1
    if by_id["bad"].get("error", {}).get("code") != "UNKNOWN_METHOD":
        print("unknown method did not return UNKNOWN_METHOD", file=sys.stderr)
        return 1
    if by_id["version"].get("error", {}).get("code") != "UNSUPPORTED_VERSION":
        print("unsupported version did not return UNSUPPORTED_VERSION", file=sys.stderr)
        return 1
    if by_id["badprofile"].get("error", {}).get("code") != "INVALID_VIDEO_PROFILE":
        print("bad profile did not return INVALID_VIDEO_PROFILE", file=sys.stderr)
        return 1
    if by_id["unreachable"].get("error", {}).get("code") not in ("SIGNALING_UNAVAILABLE", "SIGNALING_FAILED"):
        print("unreachable endpoint did not return a signaling error", file=sys.stderr)
        return 1
    if by_id["remove"].get("error", {}).get("code") != "CONFLICT":
        print("host.removeViewer without a host did not return CONFLICT", file=sys.stderr)
        return 1
    if process.returncode != 0:
        print(f"module exit={process.returncode}: {process.stderr[-500:]}", file=sys.stderr)
        return 1
    print(json.dumps({
        "ok": True, "requests": len(requests), "responses": len(parsed),
        "stdoutJsonOnly": True, "stderrSeparate": bool(process.stderr.strip()),
    }))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
