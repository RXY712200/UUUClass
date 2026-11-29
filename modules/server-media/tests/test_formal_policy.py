import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from s5_scheduler import Scheduler
from s5_runtime import ConfigStore


class Apps:
    def __init__(self, count=15, budget=120):
        self.apps = {
            f"app-{i:02d}": {"app_id": f"app-{i:02d}", "status": "provisioned", "budget_minutes": budget}
            for i in range(1, count + 1)
        }


class Ledger:
    def recover(self):
        pass

    def blocked(self):
        return set()


class Control:
    pass


def make(lease=2700, count=15, budget=120, formal=True):
    return Scheduler(
        Apps(count, budget),
        Ledger(),
        Control(),
        lambda event: None,
        lease_seconds=lease,
        live=True,
        formal=formal,
    )


class FormalPolicyTest(unittest.TestCase):
    def test_formal_allows_normal_duration_budget_and_15_slots(self):
        scheduler = make()
        self.assertTrue(scheduler._eligible({"app_id": "app-01", "status": "provisioned", "budget_minutes": 120}))
        self.assertEqual(scheduler.formal, True)

    def test_experimental_caps_unchanged(self):
        with self.assertRaises(ValueError):
            make(lease=61, formal=False)
        with self.assertRaises(ValueError):
            make(budget=9, formal=False)
        with self.assertRaises(ValueError):
            make(count=14, formal=True)

    def test_config_accepts_optional_legacy_subscriber_placeholder(self):
        import json, os, tempfile

        data = {
            "apps": [
                {
                    "app_id": f"app-{i:02d}",
                    "room_id": f"room-{i:02d}",
                    "publisher_uid": f"pub-{i:02d}",
                    "subscriber_uid": "",
                    "token_ref": f"secret://publisher/{i:02d}",
                    "status": "provisioned",
                    "capacity": 8,
                    "budget_minutes": 120,
                }
                for i in range(1, 16)
            ]
        }
        fd, path = tempfile.mkstemp(suffix=".json")
        os.close(fd)
        try:
            os.chmod(path, 0o600)
            Path(path).write_text(json.dumps(data), encoding="utf8")
            store = ConfigStore(path).load()
            self.assertEqual(len(store.eligible()), 15)
        finally:
            os.unlink(path)


if __name__ == "__main__":
    unittest.main()
