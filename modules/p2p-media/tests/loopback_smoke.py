#!/usr/bin/env python3
"""UUUCLASS P2P module loopback smoke test.

This is a real two-process media test: teacher host and viewer use the module's
public NDJSON interface, the upstream room authority allocates the route, and
the viewer reports encoded video receipt. It is not a 120-viewer capacity test.
"""

from __future__ import annotations

import argparse
import os
import json
import queue
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any


class ModuleProcess:
    teacher_trust: dict[str, str] = {}
    def __init__(self, executable: Path, capture: Path, log: Path) -> None:
        self.log = log.open("w", encoding="utf-8")
        self.process = subprocess.Popen(
            [str(executable), "--capture-process", str(capture), "--log-file", str(log)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            encoding="utf-8",
            bufsize=1,
        )
        self.lines: queue.Queue[dict[str, Any]] = queue.Queue()
        self.events: list[dict[str, Any]] = []
        self.responses: dict[str, dict[str, Any]] = {}
        self.lock = threading.Condition()
        self.closed = False
        self.reader = threading.Thread(target=self._read, daemon=True)
        self.reader.start()

    def _read(self) -> None:
        assert self.process.stdout is not None
        for raw in self.process.stdout:
            try:
                value = json.loads(raw)
            except json.JSONDecodeError:
                continue
            with self.lock:
                if "event" in value:
                    self.events.append(value)
                elif "id" in value:
                    self.responses[value["id"]] = value
                self.lock.notify_all()
        with self.lock:
            self.closed = True
            self.lock.notify_all()

    def send(self, request_id: str, method: str, params: dict[str, Any]) -> None:
        if method == "host.start" and params.get("synthetic"):
            params = dict(params, testOnlyLoopback=os.environ.get("UUU_CLASS_TEST_TLS") != "1")
        if method == "viewer.join":
            endpoint = params.get("endpoint", "")
            if endpoint.startswith("http://127.0.0.1:"):
                params = dict(params, testOnlyLoopback=True)
            elif endpoint in self.teacher_trust:
                params = dict(params, teacherCertificatePem=self.teacher_trust[endpoint])
        payload = {"version": 1, "id": request_id, "method": method, "params": params}
        assert self.process.stdin is not None
        self.process.stdin.write(json.dumps(payload, ensure_ascii=False) + "\n")
        self.process.stdin.flush()

    def wait(self, request_id: str, timeout: float = 45.0) -> dict[str, Any]:
        deadline = time.monotonic() + timeout
        with self.lock:
            while request_id not in self.responses:
                remaining = deadline - time.monotonic()
                if remaining <= 0 or self.closed:
                    raise TimeoutError(f"no response for {request_id}; events={self.events[-8:]}")
                self.lock.wait(remaining)
            response = self.responses.pop(request_id)
            join = response.get("result", {}).get("join", {})
            if join.get("teacherCertificatePem"):
                self.teacher_trust[join["endpoint"]] = join["teacherCertificatePem"]
            return response

    def wait_event(self, name: str, timeout: float = 45.0) -> dict[str, Any]:
        deadline = time.monotonic() + timeout
        with self.lock:
            seen = 0
            while True:
                while seen < len(self.events):
                    event = self.events[seen]
                    seen += 1
                    if event.get("event") == name:
                        return event
                remaining = deadline - time.monotonic()
                if remaining <= 0 or self.closed:
                    raise TimeoutError(f"no event {name}; events={self.events[-8:]}")
                self.lock.wait(remaining)

    def close(self) -> None:
        try:
            if self.process.poll() is None:
                self.send("shutdown", "module.shutdown", {})
                self.wait("shutdown", 10)
        except Exception:
            pass
        try:
            self.process.terminate()
            self.process.wait(timeout=5)
        except Exception:
            self.process.kill()
        self.log.close()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", default="dist")
    parser.add_argument("--source-id", default="65537")
    parser.add_argument("--source-kind", default="display")
    parser.add_argument("--source-pid", type=int, default=0)
    parser.add_argument("--source-creation", default="")
    parser.add_argument("--source-title", default="DISPLAY1")
    parser.add_argument("--timeout", type=float, default=45.0)
    parser.add_argument("--presentation", action="store_true")
    parser.add_argument("--synthetic", action="store_true")
    parser.add_argument("--host-capacity", type=int, default=3)
    parser.add_argument("--hold", type=float, default=0.0)
    args = parser.parse_args()
    dist = Path(args.dist).resolve()
    executable = dist / "uuuclass-p2p.exe"
    capture = dist / "runtime" / "native" / "piik-capture.exe"
    if not executable.exists() or (not args.synthetic and not capture.exists()):
        print("build first: scripts\\build.ps1", file=sys.stderr)
        return 2

    host = ModuleProcess(executable, capture, dist / "host-smoke.log")
    viewer = ModuleProcess(executable, capture, dist / "viewer-smoke.log")
    try:
        host.send("host", "host.start", {
            "classroomId": "smoke-classroom",
            "displayName": "teacher",
            "source": {
                "kind": args.source_kind,
                "sourceId": args.source_id,
                "pid": args.source_pid,
                "creationTime": args.source_creation,
                "title": args.source_title,
            },
            "bind": {"address": "127.0.0.1", "port": 0},
            "video": {"width": 1920, "height": 1080, "framerate": 10,
                      "bitrate": 800000, "codec": "auto",
                      "degradationPreference": "maintain-resolution"},
            "relay": {"enabled": True, "capacity": args.host_capacity, "class": "preferred"},
            "nat": {"localStun": False, "stunSurveyUrls": []},
            "presentation": args.presentation,
            "synthetic": args.synthetic,
        })
        started = host.wait("host", args.timeout)
        print(json.dumps({"step": "host.start", "ok": started.get("ok"),
                          "result": started.get("result"), "error": started.get("error")},
                         ensure_ascii=False))
        if not started.get("ok"):
            return 1
        join = started["result"]["join"]
        viewer.send("join", "viewer.join", {
            "classroomId": join["classroomId"],
            "endpoint": join["endpoint"],
            "roomId": join["roomId"],
            "viewerGrant": join["viewerGrant"],
            "displayName": "student-1",
            "relay": {"enabled": True, "capacity": 3, "class": "fallback",
                      "preferredParentPeerIds": []},
            "presentation": args.presentation,
        })
        joined = viewer.wait("join", args.timeout)
        print(json.dumps({"step": "viewer.join", "ok": joined.get("ok"),
                          "result": joined.get("result")}, ensure_ascii=False))
        if not joined.get("ok"):
            return 1
        # The viewer reports encoded RTP receipt to the room controller.
        viewer.wait_event("viewer.state", args.timeout)
        deadline = time.monotonic() + args.timeout
        received = None
        while time.monotonic() < deadline:
            for event in list(viewer.events):
                if event.get("event") == "viewer.state" and event.get("data", {}).get("state") == "media-received":
                    received = event
                    break
            if received:
                break
            time.sleep(0.25)
        print(json.dumps({"step": "media-received", "event": received}, ensure_ascii=False))
        time.sleep(3.0)  # allow the 2 s capability report to settle
        host.send("hm", "media.getStatus", {})
        host_status = host.wait("hm", 10)
        viewer.send("vm", "media.getStatus", {})
        viewer_status = viewer.wait("vm", 10)
        print(json.dumps({"step": "status", "host": host_status, "viewer": viewer_status}, ensure_ascii=False))
        print(json.dumps({"step": "events", "host": host.events[-20:], "viewer": viewer.events[-30:]}, ensure_ascii=False))
        if args.hold > 0:
            time.sleep(args.hold)
        return 0 if received else 1
    finally:
        viewer.close()
        host.close()


if __name__ == "__main__":
    raise SystemExit(main())
