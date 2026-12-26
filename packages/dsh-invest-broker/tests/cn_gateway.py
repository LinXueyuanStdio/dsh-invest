import json
import sqlite3
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src/cn"))
from gateway import Gateway, ledger_path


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

    def test_open_orders_signed_read_only_replay_and_duplicates(self):
        self.g.trading = False
        self.sdk.open_orders.return_value = []
        req = dict(self.g.identity, operation="openOrders", at=int(time.time()*1000), nonce="b"*32)
        raw = json.dumps(req).encode()
        with self.assertRaises(ValueError):
            self.g.handle(raw, "unsigned")
        self.sdk.open_orders.assert_not_called()
        response = json.loads(self.g.handle(raw, self.g.sign(raw)))
        self.assertEqual(response["payload"], "[]")
        with self.assertRaises(sqlite3.IntegrityError):
            self.g.handle(raw, self.g.sign(raw))
        self.sdk.open_orders.assert_called_once()
        self.sdk.open_orders.return_value = [dict(venueOrderId="123")]*2
        with self.assertRaises(ValueError):
            self.g.execute("openOrders", None)

    def test_timeout_reserves_order_across_restarts(self):
        self.sdk.place.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            self.g.execute("place", self.ticket)
        self.restart()
        with self.assertRaises(sqlite3.IntegrityError):
            self.g.execute("place", self.ticket)
        self.sdk.place.assert_called_once()

    def mainland(self, instance="desk", mode="live", account="00123"):
        ledger = ledger_path(Path(self.tmp.name), "xtp", mode, account)
        bridge = Gateway(self.sdk, "xtp", mode, account, instance, "1"*64, True, ledger)
        self.addCleanup(bridge.db.close)
        return bridge

    def test_mainland_account_wide_dedup_and_day_bound_ownership(self):
        self.sdk.place.return_value = "999"
        with patch("gateway.mainland_day", return_value="20260810"):
            bridge = self.mainland()
            ref = dict(venueOrderId=bridge.execute("place", self.ticket), clientOrderId="one")
            other = self.mainland(instance="backup")
            with self.assertRaises(sqlite3.IntegrityError):
                other.execute("place", self.ticket)
            self.sdk.place.assert_called_once()
            for wrong in (other, self.mainland(mode="testnet"), self.mainland(account="other")):
                with self.assertRaises(ValueError):
                    wrong.execute("cancel", ref)
        with patch("gateway.mainland_day", return_value="20260811"):
            with self.assertRaises(ValueError):
                bridge.execute("cancel", ref)
        self.sdk.cancel.assert_not_called()

    def test_mainland_timeout_cancel_can_only_recheck_after_restart(self):
        submitted = Mock(side_effect=TimeoutError())
        def cancel(ref, reserve):
            if reserve():
                submitted()
            return False

        self.sdk.place.return_value = "999"
        self.sdk.cancel.side_effect = cancel
        bridge = self.mainland()
        ref = dict(venueOrderId=bridge.execute("place", self.ticket), clientOrderId="one")
        with self.assertRaises(TimeoutError):
            bridge.execute("cancel", ref)
        self.assertFalse(self.mainland().execute("cancel", ref))
        submitted.assert_called_once()

    def test_signed_wrong_mode_cannot_reach_sdk(self):
        bridge = self.mainland()
        for bad in (dict(mode="testnet"), dict(account="123"), dict(provider="emt"), dict(instance="other")):
            data = {**bridge.identity, **bad, "operation": "place", "args": self.ticket,
                    "nonce": "e"*32, "at": int(time.time()*1000)}
            raw = json.dumps(data).encode()
            with self.assertRaises(ValueError):
                bridge.handle(raw, bridge.sign(raw))
        self.sdk.place.assert_not_called()

    def test_overseas_replay_and_uncertain_cancel_across_sessions(self):
        for provider in ("moomoo", "fubon", "shioaji"):
            with self.subTest(provider=provider):
                def connect(instance):
                    ledger = ledger_path(Path(self.tmp.name), provider, "live", "01")
                    gateway = Gateway(self.sdk, provider, "live", "01", instance, "a"*64, True, ledger)
                    self.addCleanup(gateway.db.close)
                    return gateway
                def cancel(ref, reserve):
                    if reserve():
                        raise TimeoutError()
                    return False
                self.sdk.place.return_value = "01"
                self.sdk.cancel.side_effect = cancel
                original = connect("desk")
                ref = dict(clientOrderId="one", venueOrderId=original.execute("place", self.ticket))
                with self.assertRaises(TimeoutError):
                    original.execute("cancel", ref)
                self.assertFalse(connect("desk").execute("cancel", ref))
                other = connect("backup")
                with self.assertRaises(sqlite3.IntegrityError):
                    other.execute("place", self.ticket)
                with self.assertRaises(ValueError):
                    other.execute("cancel", ref)
                with self.assertRaises(ValueError):
                    other.execute("status", ref)
        self.assertEqual(self.sdk.place.call_count, 3)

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

    def test_signed_edit_reservation_and_uncertain_outcome(self):
        def connect():
            gateway = Gateway(self.sdk, "moomoo", "live", "123", "desk", "1"*64, True, Path(self.tmp.name)/"edit")
            self.addCleanup(gateway.db.close)
            return gateway
        attempts = Mock(side_effect=[dict(status="open", filledQty=0), TimeoutError()])
        def modify(args, reserve):
            reserve()
            return attempts()
        self.sdk.modify.side_effect = modify
        self.sdk.place.return_value = "10"
        gateway = connect()
        ticket = dict(self.ticket, ticker="AB")
        args = dict(ticket, venueOrderId=gateway.execute("place", ticket), newPrice=16)
        raw = json.dumps(dict(gateway.identity, operation="modifyPrice", at=int(time.time()*1000),
                              nonce="c"*32, args=args)).encode()
        gateway.trading = False
        with self.assertRaises(ValueError):
            gateway.execute("modifyPrice", args)
        gateway.trading = True
        with self.assertRaises(ValueError):
            gateway.execute("modifyPrice", dict(args, venueOrderId="11"))
        self.sdk.modify.assert_not_called()
        gateway.handle(raw, gateway.sign(raw))
        with self.assertRaises(sqlite3.IntegrityError):
            gateway.handle(raw, gateway.sign(raw))
        with self.assertRaises(sqlite3.IntegrityError):
            connect().execute("modifyPrice", dict(args, newPrice=16.0))
        with self.assertRaises(TimeoutError):
            connect().execute("modifyPrice", dict(args, price=16, newPrice=17))
        with self.assertRaises(sqlite3.IntegrityError):
            connect().execute("modifyPrice", dict(args, price=16, newPrice=18))
        self.assertEqual(attempts.call_count, 2)


if __name__ == "__main__":
    unittest.main()
