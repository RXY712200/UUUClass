import os, sys, tempfile, time, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from s5_runtime import UsageLedger

class LedgerRenewalTest(unittest.TestCase):
    def test_actual_sqlite_rotation_commits_old_charge_and_binds_new(self):
        fd, path = tempfile.mkstemp(suffix=".sqlite")
        os.close(fd)
        ledger = UsageLedger(path)
        try:
            wall = time.time()
            binding = {
                "classroomId": "class", "sessionId": "session", "participantId": "participant",
                "broadcastId": "broadcast", "broadcastGeneration": 1,
                "subscriptionGeneration": 1, "workerGeneration": 1,
            }
            self.assertTrue(ledger.reserve("app-01", "charge-1", 120, 120, "viewer", "owner-allocation", wall))
            first = ledger.grant_bind(
                {"operationId": "grant-1", "fromMs": int(wall * 1000), "coverageUntilMs": int((wall + 100) * 1000), "participantSeconds": 100},
                "charge-1", "app-01", "viewer", "worker-1", binding,
            )
            self.assertIsNotNone(first)
            self.assertTrue(ledger.grant_finish("grant-1", "grant-1", confirmed=True))
            self.assertTrue(ledger.reserve("app-01", "charge-2", 120, 120, "viewer", "owner-allocation", wall + 100))
            second = ledger.grant_bind(
                {"operationId": "grant-2", "fromMs": int((wall + 100) * 1000), "coverageUntilMs": int((wall + 200) * 1000), "participantSeconds": 100},
                "charge-2", "app-01", "viewer", "worker-1", binding,
            )
            self.assertIsNotNone(second)
            self.assertNotEqual(first["id"], second["id"])
            self.assertEqual(ledger.grant_state("charge-1"), "retired")
            self.assertEqual(ledger.grant_state("charge-2"), "reserved")
        finally:
            try:
                ledger.db.close()
            except Exception:
                pass
            os.unlink(path)
