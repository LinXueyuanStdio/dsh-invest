import json
import sqlite3
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src/cn"))
from gateway import Gateway


class TestGateway(unittest.TestCase):
    def setUp(self):
        self.sdk = Mock()
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.restart()
        self.ticket = dict(clientOrderId="one", qty=100, price=15.1, ticker="600009.SH", side="buy")

    def restart(self):
        self.g = Gateway(self.sdk, "test", "live", "123", "desk", "1"*64, True, Path(self.tmp.name)/"db")
        self.addCleanup(self.g.db.close)

    def test_signed_identity(self):
        self.sdk.snapshot.return_value = dict(cash=200, positions=[])
        data = dict(self.g.identity, operation="snapshot", nonce="f"*32, at=int(time.time()*1000))
        for field in ("account", "instance", "mode", "provider", "at"):
            raw = json.dumps({**data, field: "wrong"}).encode()
            with self.assertRaises(ValueError):
                self.g.handle(raw, self.g.sign(raw))
        raw = json.dumps(data).encode()
        with self.assertRaises(ValueError):
            self.g.handle(raw, "incorrect")
        self.sdk.snapshot.assert_not_called()
        result = json.loads(self.g.handle(raw, self.g.sign(raw)))
        self.assertEqual(result["signature"], self.g.sign((data["nonce"]+"."+result["payload"]).encode()))
        with self.assertRaises(sqlite3.IntegrityError):
            self.g.handle(raw, self.g.sign(raw))

    def test_timeout_reserves_order_across_restarts(self):
        self.sdk.place.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            self.g.execute("place", self.ticket)
        self.restart()
        with self.assertRaises(sqlite3.IntegrityError):
            self.g.execute("place", self.ticket)
        self.sdk.place.assert_called_once()

    def test_ticket_binding_and_read_only(self):
        self.sdk.place.return_value = "999"
        ref = dict(venueOrderId=self.g.execute("place", self.ticket), clientOrderId="one")
        self.restart()
        self.sdk.status.return_value = dict(status="open", filledQty=0)
        self.assertEqual(self.g.execute("status", ref)["status"], "open")
        with self.assertRaises(ValueError):
            self.g.execute("cancel", dict(ref, venueOrderId="998"))
        self.g.trading = False
        self.sdk.snapshot.return_value = dict(cash=200, positions=[])
        self.assertTrue(self.g.execute("snapshot", None)["readOnly"])
        with self.assertRaises(ValueError):
            self.g.execute("cancel", ref)
        self.sdk.cancel.assert_not_called()


if __name__ == "__main__":
    unittest.main()
