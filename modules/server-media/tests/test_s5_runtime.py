import json, os, sys, tempfile, threading, time, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from s5_runtime import (MemorySample, MemoryPolicy, ConfigStore, UsageLedger,
                        Presence, WorkerControl, MiB)

class S5Tests(unittest.TestCase):
    def test_memory_fresh_pressure_and_reserve(self):
        p = MemoryPolicy(1000 * MiB)
        for ts in (1,2,3,4,5,6):
            d = p.evaluate(MemorySample(1000*MiB, 900*MiB, ts))
        self.assertTrue(d.expand)
        self.assertTrue(p.can_start(MemorySample(1000*MiB, 900*MiB, 6.2), 40*MiB))
        d = p.evaluate(MemorySample(1000*MiB, 200*MiB, 7))
        self.assertEqual(d.state, "pressure")
        self.assertFalse(d.reclaim)
        for ts in range(8, 18):
            d = p.evaluate(MemorySample(1000*MiB, 200*MiB, ts))
        self.assertTrue(d.reclaim)
        self.assertEqual(p.evaluate(MemorySample(1000*MiB, 100*MiB, 18)).state, "emergency")
        self.assertEqual(p.evaluate(MemorySample(1000*MiB, 900*MiB, 17)).state, "unknown")
        self.assertEqual(p.evaluate(MemorySample(1000*MiB, 900*MiB, 17)).state, "unknown")

    def test_config_schema_and_status(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
            path = Path(d) / "apps.json"
            data = {"apps": [
                {"app_id":"a","room_id":"r","publisher_uid":"p","subscriber_uid":"s",
                 "token_ref":"secret://a","status":"provisioned","capacity":2,"budget_minutes":2},
                {"app_id":"b","room_id":"r","publisher_uid":"p","subscriber_uid":"s",
                 "token_ref":"","status":"disabled","capacity":0,"budget_minutes":0}]}
            path.write_text(json.dumps(data))
            store = ConfigStore(path).load()
            self.assertEqual([a["app_id"] for a in store.eligible()], ["a"])
            data["apps"][0]["token_ref"] = "REPLACE"
            path.write_text(json.dumps(data))
            with self.assertRaises(ValueError): ConfigStore(path).load()

    def test_ledger_idempotent_restart_and_budget(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
            path = os.path.join(d, "ledger.sqlite")
            led = UsageLedger(path)
            self.assertTrue(led.reserve("a", "op1", 60, 2))
            self.assertTrue(led.reserve("a", "op1", 60, 2))  # idempotent replay
            led.commit("a", "op1")
            led.reconcile("a", 120.0)
            led.db.close()
            led2 = UsageLedger(path)
            self.assertEqual(led2.remaining("a", 2), 1.0)
            self.assertTrue(led2.reserve("a", "op2", 60, 2))
            led2.commit("a", "op2", uncertain=True)
            self.assertEqual(led2.remaining("a", 2), 0.0)
            self.assertFalse(led2.reserve("a", "op3", 1, 2))
            led2.db.close()

    def test_presence_delivery_generation_timeout(self):
        p = Presence(10)
        cid = p.issue("c", "w", "v", 7, 0)
        self.assertEqual(p.respond(cid, 7, "yes", 1), "undelivered")
        self.assertTrue(p.delivered(cid))
        self.assertEqual(p.respond(cid, 6, "yes", 2), "mismatched")
        self.assertEqual(p.respond(cid, 7, "yes", 2), "yes")
        self.assertEqual(p.respond(cid, 7, "no", 3), "yes")
        cid2 = p.issue("c", "w", "v2", 9, 20)
        p.delivered(cid2)
        p.tick(31)
        self.assertEqual(p.respond(cid2, 9, "yes", 31), "timeout")

    def test_worker_control_generation_ack_and_slot_reuse(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
            control = Path(d) / "control"; ack = Path(d) / "ack"
            control.touch(); ack.touch()
            ctl = WorkerControl(control, ack)
            def backend():
                seen = 0
                for _ in range(100):
                    lines = control.read_text().splitlines()
                    for line in lines[seen:]:
                        parts = line.split()
                        gen, op, wid = parts[1], parts[0], parts[2] if len(parts) > 2 else ""
                        status = {"ADD":"READY","DRAIN":"STOPPED","STOP":"OK"}[op]
                        with open(ack, "a") as f: f.write(f"ACK {gen} {op} {wid} {status}\n")
                        seen += 1
                    time.sleep(0.01)
            t = threading.Thread(target=backend, daemon=True); t.start()
            self.assertTrue(ctl.request("ADD", "slot-1")["ok"])
            self.assertTrue(ctl.request("DRAIN", "slot-1")["ok"])
            self.assertTrue(ctl.request("ADD", "slot-1")["ok"])
            self.assertEqual([ctl.request("STOP")["gen"]], [4])

if __name__ == "__main__":
    unittest.main()
