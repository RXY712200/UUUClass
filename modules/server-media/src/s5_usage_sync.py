#!/usr/bin/env python3
"""Apply provider usage observations to the existing conservative S5 ledger."""
import json
import math
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "modules" / "server-media" / "src"))
from s5_runtime import UsageLedger  # noqa: E402

ledger_path, observations_path = sys.argv[1], sys.argv[2]
period = sys.argv[3] if len(sys.argv) > 3 else time.strftime("%Y-%m", time.gmtime())
ledger = UsageLedger(ledger_path)
applied = 0
duplicates = 0
failed = 0
try:
    observations = json.loads(Path(observations_path).read_text())
    if not isinstance(observations, list):
        raise ValueError("observations array required")
    for item in observations:
        if not isinstance(item, dict):
            failed += 1; continue
        app_id = item.get("appId")
        seconds = item.get("seconds")
        watermark_ms = item.get("watermarkMs")
        if not isinstance(app_id, str) or not app_id or type(seconds) not in (int, float) or not math.isfinite(seconds) or seconds < 0:
            failed += 1; continue
        if type(watermark_ms) is not int or watermark_ms <= 0:
            failed += 1; continue
        watermark = watermark_ms / 1000.0
        with ledger.tx():
            covered = tuple(row[0] for row in ledger.db.execute(
                "SELECT op FROM s5_ops WHERE app=? AND period=? AND state IN ('committed','uncertain') AND deadline<=?",
                (app_id, period, watermark),
            ))
        with ledger.tx():
            prior = ledger.db.execute('SELECT watermark,seconds FROM s5_provider WHERE app=? AND period=?', (app_id, period)).fetchone()
        if prior and prior[0] == watermark and prior[1] == seconds:
            duplicates += 1
            continue
        if ledger.reconcile(app_id, watermark, seconds, period, time.time(), covered):
            applied += 1
        else:
            failed += 1
    print(json.dumps({"applied": applied, "duplicates": duplicates, "failed": failed, "total": len(observations)}))
    if failed:
        raise SystemExit(1)
finally:
    ledger.db.close()
