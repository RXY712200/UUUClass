#!/usr/bin/env python3
"""Minimal Chinese demonstration shell for the UUUCLASS P2P media module.

It is intentionally a module verification harness, not a second teaching
application. It starts one teacher module and two independent viewer modules,
then opens the module's isolated presentation pages in the default Browser.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import webbrowser
from pathlib import Path

from loopback_smoke import ModuleProcess


def choose_source(host: ModuleProcess, source_id: str) -> dict:
    host.send("sources", "capture.listSources", {"includeCapabilities": True})
    response = host.wait("sources", 15)
    if not response.get("ok"):
        raise RuntimeError(response.get("error", {}).get("message", "无法枚举采集源"))
    sources = response["result"]["sources"]
    if source_id:
        for source in sources:
            if source["sourceId"] == source_id:
                return source
        raise RuntimeError(f"找不到采集源 {source_id}")
    for source in sources:
        if source["kind"] == "display":
            return source
    if not sources:
        raise RuntimeError("没有可用的屏幕或窗口采集源")
    return sources[0]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", default="dist")
    parser.add_argument("--synthetic", action="store_true")
    parser.add_argument("--source-id", default="")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    dist = Path(args.dist).resolve()
    executable = dist / "uuuclass-p2p.exe"
    capture = dist / "runtime" / "native" / "piik-capture.exe"
    if not executable.exists() or not capture.exists():
        print("请先运行 scripts\\build.ps1 构建模块。", file=sys.stderr)
        return 2

    host = ModuleProcess(executable, capture, dist / "demo-host.log")
    viewers: list[ModuleProcess] = []
    try:
        source = {"kind": "display", "sourceId": "1", "title": "synthetic-verification"}
        if not args.synthetic:
            source = choose_source(host, args.source_id)
        print("UUUCLASS 屏幕分发演示")
        print("教师端正在启动采集与本地信令服务……")
        host.send("host", "host.start", {
            "classroomId": "demo-classroom",
            "displayName": "教师",
            "source": source,
            "bind": {"address": "127.0.0.1" if args.synthetic else "0.0.0.0", "port": 0},
            "video": {"width": 1920, "height": 1080, "framerate": 10, "bitrate": 1_000_000,
                      "codec": "auto", "degradationPreference": "maintain-resolution"},
            "relay": {"enabled": True, "capacity": 3, "class": "preferred"},
            "nat": {"localStun": True, "localStunPort": 3478, "stunSurveyUrls": [], "portMapping": False},
            "presentation": True,
            "synthetic": args.synthetic,
        })
        started = host.wait("host", 45)
        if not started.get("ok"):
            error = started.get("error", {})
            print(f"教师端启动失败：{error.get('code')} {error.get('message')}", file=sys.stderr)
            if error.get("code") == "CAPTURE_UNAVAILABLE":
                print("Windows 未授予 piik-capture.exe 屏幕捕获权限。可先用 --synthetic 验证模块链路。", file=sys.stderr)
            return 1
        print(f"教室房间：{started['result']['roomId']}")
        print(f"教师端预览：{started['result']['presentationUrl']}")
        if not args.no_browser:
            webbrowser.open(started["result"]["presentationUrl"])

        join = started["result"]["join"]
        for index in range(2):
            viewer = ModuleProcess(executable, capture, dist / f"demo-viewer-{index + 1}.log")
            viewers.append(viewer)
            viewer.send(f"join{index}", "viewer.join", {
                "classroomId": join["classroomId"],
                "endpoint": join["endpoint"],
                "roomId": join["roomId"],
                "viewerGrant": join["viewerGrant"],
                "displayName": f"学生 {index + 1}",
                "relay": {"enabled": True, "capacity": 3, "class": "fallback"},
                "presentation": True,
            })
            joined = viewer.wait(f"join{index}", 30)
            if not joined.get("ok"):
                print(f"学生 {index + 1} 加入失败：{joined.get('error')}", file=sys.stderr)
                return 1
            print(f"学生 {index + 1} 播放地址：{joined['result']['presentationUrl']}")
            if not args.no_browser:
                webbrowser.open(joined["result"]["presentationUrl"])
            time.sleep(2.5)

        print("演示运行中。按 Ctrl+C 结束。")
        print("提示：页面显示“画面已接收”才代表解码后的首位帧已到达。")
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        return 0
    finally:
        for viewer in viewers:
            viewer.close()
        host.close()


if __name__ == "__main__":
    raise SystemExit(main())
