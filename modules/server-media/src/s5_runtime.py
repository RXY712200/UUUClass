#!/usr/bin/env python3
"""S.5 product control core: memory admission, config, durable ledger, presence
and a private native-worker control client. Standard library only.

This module does not join RTC or read credentials. It drives the native
supervisor through a local control file/ack file and persists allowance state.
"""
from __future__ import annotations
import json, os, sqlite3, threading, time, uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

MiB = 1024 * 1024

@dataclass
class MemorySample:
    total_bytes: int
    available_bytes: int
    monotonic_s: float
    source: str = "proc"

@dataclass
class MemoryDecision:
    expand: bool
    reclaim: bool
    emergency: bool
    state: str
    reason: str = ""

class MemoryPolicy:
    def __init__(self, total_bytes: int, floor_bytes: int = 200 * MiB,
                 startup_reserve_bytes: int = 40 * MiB):
        self.total_bytes = total_bytes
        self.floor_bytes = max(floor_bytes, 200 * MiB)
        self.startup_reserve_bytes = max(startup_reserve_bytes, 40 * MiB)
        self.start_ratio = 0.35
        self.block_ratio = 0.25
        self.emergency_ratio = 0.15
        self.healthy_s = 5.0
        self.pressure_s = 10.0
        self.recovery_s = 30.0
        self._last: Optional[MemorySample] = None
        self._healthy_since: Optional[float] = None
        self._pressure_since: Optional[float] = None
        self._last_pressure_at: Optional[float] = None
        self._low_since: Optional[float] = None
        self._recovered_at: Optional[float] = None
        self.max_age_s = 2.0
        self.max_gap_s = 2.0

    def _valid(self, s: MemorySample) -> bool:
        if s.total_bytes <= 0 or s.available_bytes < 0 or s.available_bytes > s.total_bytes:
            return False
        if not (isinstance(s.monotonic_s, (int, float)) and s.monotonic_s == s.monotonic_s):
            return False
        if self._last is not None:
            gap = s.monotonic_s - self._last.monotonic_s
            if gap <= 0 or gap > self.max_gap_s or s.total_bytes != self._last.total_bytes:
                return False
        return True

    def evaluate(self, s: MemorySample) -> MemoryDecision:
        if not self._valid(s):
            self._healthy_since = None
            return MemoryDecision(False, False, False, "unknown", "stale-or-invalid")
        self._last = s
        ratio = s.available_bytes / s.total_bytes
        if s.available_bytes < self.floor_bytes:
            if self._low_since is None: self._low_since = s.monotonic_s
            self._last_pressure_at = s.monotonic_s
            self._healthy_since = None; self._pressure_since = None; self._recovered_at = None
            return MemoryDecision(False, True, True, "emergency", "floor")
        if ratio < self.emergency_ratio:
            if self._low_since is None: self._low_since = s.monotonic_s
            self._last_pressure_at = s.monotonic_s
            self._healthy_since = None; self._pressure_since = None; self._recovered_at = None
            return MemoryDecision(False, True, True, "emergency", "below-15")
        if ratio < self.block_ratio:
            self._healthy_since = None; self._recovered_at = None
            if self._pressure_since is None: self._pressure_since = s.monotonic_s
            reclaim = s.monotonic_s - self._pressure_since >= self.pressure_s
            if reclaim: self._last_pressure_at = s.monotonic_s
            return MemoryDecision(False, reclaim, False, "pressure", "below-25")
        if ratio <= self.start_ratio:
            self._healthy_since = None
            self._pressure_since = None
            self._recovered_at = s.monotonic_s
            return MemoryDecision(False, False, False, "maintain", "below-35")
        self._pressure_since = None
        if self._recovered_at is None: self._recovered_at = s.monotonic_s
        if self._healthy_since is None: self._healthy_since = s.monotonic_s
        expand = s.monotonic_s - self._healthy_since >= self.healthy_s
        return MemoryDecision(expand, False, False, "healthy", "")

    def can_start(self, s: MemorySample, projected_peak_bytes: int) -> bool:
        d = self.evaluate(s)
        if not d.expand or projected_peak_bytes < self.startup_reserve_bytes:
            return False
        after = s.available_bytes - projected_peak_bytes
        return after >= max(self.floor_bytes,
                            int(self.total_bytes * 0.10),
                            self.startup_reserve_bytes)

    def can_restart(self, now: float) -> bool:
        base = self._last_pressure_at if self._last_pressure_at is not None else self._recovered_at
        return base is None or now - base >= self.recovery_s


class ConfigStore:
    VALID_STATUS = {"provisioned", "disabled", "unknown"}
    def __init__(self, path: str):
        self.path = Path(path)
        self.apps = {}
    def load(self):
        data = json.loads(self.path.read_text(encoding="utf-8-sig"))
        apps = data.get("apps", [])
        if not isinstance(apps, list):
            raise ValueError("apps must be a list")
        seen = set()
        for a in apps:
            for k in ("app_id", "room_id", "publisher_uid", "subscriber_uid",
                      "token_ref", "status", "capacity", "budget_minutes"):
                if k not in a: raise ValueError(f"missing {k}")
            if a["app_id"] in seen: raise ValueError("duplicate app_id")
            seen.add(a["app_id"])
            if a["status"] not in self.VALID_STATUS: raise ValueError("bad status")
            if a["status"] != "provisioned": continue
            if not a["token_ref"] or a["token_ref"].startswith("REPLACE"):
                raise ValueError("token_ref not provisioned")
            if int(a["capacity"]) < 1 or int(a["budget_minutes"]) < 1:
                raise ValueError("capacity/budget must be positive")
            self.apps[a["app_id"]] = a
        return self
    def eligible(self):
        return [a for a in self.apps.values() if a["status"] == "provisioned"]


class UsageLedger:
    """Durable per-app allowance ledger; no cross-app transfer."""
    def __init__(self, path: str):
        self.path = path
        self.db = sqlite3.connect(path, timeout=10, check_same_thread=False, isolation_level=None)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("""CREATE TABLE IF NOT EXISTS reservations(
            op_id TEXT PRIMARY KEY, app_id TEXT, kind TEXT, seconds REAL,
            state TEXT, created REAL)""")
        self.db.execute("""CREATE TABLE IF NOT EXISTS usage(
            app_id TEXT PRIMARY KEY, consumed REAL, uncertain REAL, watermark REAL)""")
        self.db.commit()
        self.lock = threading.Lock()
    def _row(self, app_id):
        self.db.execute("INSERT OR IGNORE INTO usage VALUES(?,0,0,0)", (app_id,))
        return self.db.execute("SELECT consumed,uncertain,watermark FROM usage WHERE app_id=?", (app_id,)).fetchone()
    def remaining(self, app_id, budget_minutes):
        with self.lock:
            consumed, uncertain, _ = self._row(app_id)
            reserved = self.db.execute("SELECT COALESCE(SUM(seconds),0) FROM reservations WHERE app_id=? AND state='reserved'", (app_id,)).fetchone()[0]
            if not (isinstance(budget_minutes, (int,float)) and budget_minutes > 0): return 0.0
            return max(0.0, budget_minutes - (consumed + uncertain + reserved) / 60.0)
    def reserve(self, app_id, op_id, seconds, budget_minutes, kind="publisher"):
        if not isinstance(seconds, (int,float)) or not isinstance(budget_minutes, (int,float)) or seconds < 0 or budget_minutes <= 0:
            return False
        with self.lock:
            row = self.db.execute("SELECT app_id,kind,seconds,state FROM reservations WHERE op_id=?", (op_id,)).fetchone()
            if row:
                return row[0] == app_id and row[1] == kind and abs(row[2] - seconds) < 1e-9 and row[3] in ("reserved", "committed")
            self.db.execute("BEGIN IMMEDIATE")
            consumed, uncertain, _ = self._row(app_id)
            outstanding = self.db.execute("SELECT COALESCE(SUM(seconds),0) FROM reservations WHERE app_id=? AND state='reserved'", (app_id,)).fetchone()[0]
            if consumed + uncertain + outstanding + seconds > budget_minutes * 60:
                self.db.execute("INSERT INTO reservations VALUES(?,?,?,?,?,?)",
                                (op_id, app_id, kind, seconds, "rejected", time.time()))
                self.db.commit(); return False
            self.db.execute("INSERT INTO reservations VALUES(?,?,?,?,?,?)",
                            (op_id, app_id, kind, seconds, "reserved", time.time()))
            self.db.commit(); return True
    def commit(self, app_id, op_id, uncertain=False):
        with self.lock:
            row = self.db.execute("SELECT app_id,seconds,state FROM reservations WHERE op_id=?", (op_id,)).fetchone()
            if not row or row[2] != "reserved" or row[0] != app_id: return False
            self.db.execute("BEGIN IMMEDIATE")
            if uncertain:
                self.db.execute("UPDATE usage SET uncertain=uncertain+? WHERE app_id=?", (row[1], app_id))
            else:
                self.db.execute("UPDATE usage SET consumed=consumed+? WHERE app_id=?", (row[1], app_id))
            self.db.execute("UPDATE reservations SET state='committed' WHERE op_id=?", (op_id,))
            self.db.commit(); return True
    def reconcile(self, app_id, watermark):
        if not isinstance(watermark, (int,float)) or watermark < 0: return False
        with self.lock:
            cur = self._row(app_id)[2]
            if watermark < cur: return False
            self.db.execute("UPDATE usage SET watermark=? WHERE app_id=?", (watermark, app_id))
            self.db.commit(); return True


@dataclass
class Challenge:
    challenge_id: str
    classroom_id: str
    worker_id: str
    viewer_id: str
    generation: int
    issued_at: float
    deadline: float
    delivered: bool = False
    response: str = "pending"

class Presence:
    def __init__(self, challenge_s=10.0):
        self.challenge_s = challenge_s
        self.items = {}
        self.by_viewer = {}
    def issue(self, classroom_id, worker_id, viewer_id, generation, now):
        if viewer_id in self.by_viewer: return None
        cid = uuid.uuid4().hex
        c = Challenge(cid, classroom_id, worker_id, viewer_id, generation, now, now + self.challenge_s)
        self.items[cid] = c; self.by_viewer[viewer_id] = cid
        return cid
    def delivered(self, cid):
        c = self.items.get(cid)
        if not c or c.response != "pending": return False
        c.delivered = True; return True
    def respond(self, cid, generation, answer, now):
        c = self.items.get(cid)
        if not c or c.generation != generation: return "mismatched"
        if c.response != "pending": return c.response
        if not c.delivered: return "undelivered"
        if now > c.deadline: c.response = "timeout"
        elif answer == "yes": c.response = "yes"
        elif answer == "no": c.response = "no"
        else: return "invalid"
        self.by_viewer.pop(c.viewer_id, None); return c.response
    def tick(self, now):
        for c in self.items.values():
            if c.response == "pending" and c.delivered and now > c.deadline:
                c.response = "timeout"; self.by_viewer.pop(c.viewer_id, None)


class WorkerControl:
    """Private file-based request/ACK boundary to the native supervisor."""
    def __init__(self, control_file, ack_file):
        self.control = Path(control_file); self.ack = Path(ack_file)
        self.generation = 0; self.lock = threading.Lock()
    def _append(self, line):
        with open(self.control, "a", encoding="utf-8") as f:
            f.write(line + "\n"); f.flush(); os.fsync(f.fileno())
    def _ack_lines(self):
        if not self.ack.exists(): return []
        return [x.strip() for x in self.ack.read_text(encoding="utf-8").splitlines() if x.strip()]
    def request(self, op, worker_id="", timeout_s=10.0, clock=time.monotonic):
        with self.lock:
            self.generation += 1
            gen = self.generation
            self._append(f"{op} {gen} {worker_id}".strip())
            deadline = clock() + timeout_s
            while clock() < deadline:
                for line in self._ack_lines():
                    parts = line.split()
                    if len(parts) >= 5 and parts[0] == "ACK" and int(parts[1]) == gen:
                        return {"ok": parts[4] in ("READY", "STOPPED", "OK"),
                                "gen": gen, "op": parts[2], "worker": parts[3], "status": parts[4]}
                time.sleep(0.02)
            return {"ok": False, "gen": gen, "status": "TIMEOUT"}
