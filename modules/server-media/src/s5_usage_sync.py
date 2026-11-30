#!/usr/bin/env python3
"""Apply provider usage observations to the existing conservative S5 ledger."""
import json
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
try:
    observations = json.loads(Path(observations_path).read_text())
    if not isinstance(observations, list):
        raise ValueError("observations array required")
    for item in observations:
        app_id = item.get("appId")
        seconds = item.get("seconds")
        watermark_ms = item.get("watermarkMs")
        if not isinstance(app_id, str) or not isinstance(seconds, (int, float)) or seconds < 0:
            continue
        if not isinstance(watermark_ms, int) or watermark_ms <= 0:
            continue
        watermark = watermark_ms / 1000.0
        with ledger.tx():
            covered = tuple(row[0] for row in ledger.db.execute(
                "SELECT op FROM s5_ops WHERE app=? AND period=? AND state IN ('committed','uncertain') AND deadline<=?",
                (app_id, period, watermark),
            ))
        if ledger.reconcile(app_id, watermark, seconds, period, time.time(), covered):
            applied += 1
    print(json.dumps({"applied": applied, "total": len(observations)}))
finally:
    ledger.db.close()
