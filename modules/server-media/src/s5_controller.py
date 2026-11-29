#!/usr/bin/env python3
"""Runnable S.5 no-room controller.

Owns one native supervisor process, one bounded private control channel, one
sender and a durable ledger. Never joins RTC in no-room mode.
"""
from __future__ import annotations
import argparse, json, os, platform, signal, subprocess, sys, tempfile, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from s5_runtime import (ConfigStore, UsageLedger, MemoryPolicy, MemorySample,
                        WorkerControl, Presence, MiB)

def read_proc_memory():
    total = avail = None
    for line in Path("/proc/meminfo").read_text().splitlines():
        if line.startswith("MemTotal:"): total = int(line.split()[1]) * 1024
        if line.startswith("MemAvailable:"): avail = int(line.split()[1]) * 1024
    if total is None or avail is None: raise RuntimeError("MemAvailable unavailable")
    return total, avail

def wait_ready(path: Path, timeout=15):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if path.exists(): return True
        time.sleep(0.05)
    return False

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True)
    ap.add_argument("--ledger", default="")
    ap.add_argument("--supervisor", required=True)
    ap.add_argument("--worker-binary", required=True)
    ap.add_argument("--sender", required=True)
    ap.add_argument("--fixture", required=True)
    ap.add_argument("--cert", required=True)
    ap.add_argument("--key", required=True)
    ap.add_argument("--ca", required=True)
    ap.add_argument("--servername", required=True)
    ap.add_argument("--port", type=int, default=19500)
    ap.add_argument("--seconds", type=int, default=20)
    ap.add_argument("--media-seconds", type=int, default=8)
    ap.add_argument("--run-id", default="s5-" + str(int(time.time())))
    ap.add_argument("--trace", default="")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()

    store = ConfigStore(args.config).load()
    eligible = store.eligible()
    if not eligible:
        print("no provisioned eligible AppId", file=sys.stderr); return 2
    app = eligible[0]
    print(f"controller: eligible_apps={len(eligible)} run={args.run_id}")
    if args.check:
        print("controller: CHECK PASS (schema/eligible); no process started")
        return 0
    if platform.system() != "Linux" or not Path("/proc/meminfo").exists():
        print("controller: BLOCKED: native supervisor requires Linux /proc and fork/pipe; "
              "run the documented command on Ubuntu 24.04. No VPS access attempted.",
              file=sys.stderr)
        return 3
    if not all(Path(p).exists() for p in (args.supervisor, args.worker_binary, args.sender, args.fixture)):
        print("controller: BLOCKED: missing native/sender/fixture path", file=sys.stderr); return 3

    work = Path(tempfile.mkdtemp(prefix="s5-" + args.run_id + "-"))
    os.chmod(work, 0o700)
    control, ack, ready = work / "control", work / "ack", work / "ready"
    for p in (control, ack): p.touch(mode=0o600)
    ledger = UsageLedger(args.ledger or str(work / "usage.sqlite"))
    total, avail = read_proc_memory()
    policy = MemoryPolicy(total)
    trace = open(args.trace or str(work / "memory.jsonl"), "a", encoding="utf-8")

    sup_log = open(work / "supervisor.log", "w", encoding="utf-8")
    sender_log = open(work / "sender.log", "w", encoding="utf-8")
    supervisor = subprocess.Popen([
        args.supervisor, "--worker-binary", args.worker_binary, "--workers", "0",
        "--control-file", str(control), "--control-ack", str(ack),
        "--ready-file", str(ready), "--cert", args.cert, "--key", args.key,
        "--ca", args.ca, "--port", str(args.port), "--seconds", str(args.seconds)
    ], stdout=sup_log, stderr=subprocess.STDOUT)
    ctl = WorkerControl(control, ack)
    sender = None
    try:
        if not wait_ready(ready):
            print("controller: supervisor LISTENER_READY timeout", file=sys.stderr); return 4
        sender = subprocess.Popen([
            "node", args.sender, "--fixture", args.fixture, "--host", "127.0.0.1",
            "--port", str(args.port), "--ca", args.ca, "--cert", args.cert,
            "--key", args.key, "--servername", args.servername,
            "--seconds", str(args.seconds), "--media-seconds", str(args.media_seconds),
            "--ready-timeout-ms", "30000"
        ], stdout=sender_log, stderr=subprocess.STDOUT)
        time.sleep(1.0)
        t0 = time.monotonic()
        admitted = False
        for _ in range(10):
            now = time.monotonic()
            s = MemorySample(total, read_proc_memory()[1], now)
            d = policy.evaluate(s)
            trace.write(json.dumps({"ts": now, "total": total, "avail": s.available_bytes,
                                    "state": d.state, "expand": d.expand}) + "\n"); trace.flush()
            if policy.can_start(s, 40 * MiB):
                admitted = True; break
            time.sleep(1.0)
        if not admitted:
            print("controller: memory admission refused", file=sys.stderr); return 5
        op = f"{args.run_id}:start:1"
        if not ledger.reserve(app["app_id"], op, args.seconds, app["budget_minutes"], "publisher"):
            print("controller: allowance reservation refused", file=sys.stderr); return 6
        r = ctl.request("ADD", "slot-1", timeout_s=15)
        print(f"controller: ADD={r}")
        if not r["ok"]:
            ledger.commit(app["app_id"], op, uncertain=True)
            print("controller: worker READY failed", file=sys.stderr); return 7
        time.sleep(2.0)
        drain = ctl.request("DRAIN", "slot-1", timeout_s=10)
        print(f"controller: DRAIN={drain}")
        ledger.commit(app["app_id"], op)
        # Actual slot reuse while ingress continues.
        op2 = f"{args.run_id}:start:2"
        ledger.reserve(app["app_id"], op2, args.seconds, app["budget_minutes"], "publisher")
        reuse = ctl.request("ADD", "slot-1", timeout_s=15)
        print(f"controller: REUSE={reuse}")
        time.sleep(1.0)
        stop = ctl.request("DRAIN", "slot-1", timeout_s=10)
        print(f"controller: FINAL_DRAIN={stop}")
        ledger.commit(app["app_id"], op2)
        ctl.request("STOP", timeout_s=5)
        sender.wait(timeout=args.seconds + 10)
        supervisor.wait(timeout=15)
        print(f"controller: sender_exit={sender.returncode} supervisor_exit={supervisor.returncode}")
        return 0 if sender.returncode == 0 and supervisor.returncode == 0 and drain["ok"] and reuse["ok"] else 8
    finally:
        for p in (sender, supervisor):
            if p and p.poll() is None:
                p.terminate()
                try: p.wait(timeout=5)
                except subprocess.TimeoutExpired: p.kill()
        trace.close(); sup_log.close(); sender_log.close(); ledger.db.close()

if __name__ == "__main__":
    raise SystemExit(main())
