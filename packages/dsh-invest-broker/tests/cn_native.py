"""Compile the actual connectors against a local fake trader. No broker SDK or network."""
import ctypes
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

tests = Path(__file__).resolve().parent
common = tests.parent / "src/cn"
sys.path.insert(0, str(common))
import native


class TestNative(unittest.TestCase):
    def test_two_brokers(self):
        for provider in ("xtp", "emt"):
            with self.subTest(provider=provider), tempfile.TemporaryDirectory() as tmp:
                folder = Path(tmp)
                source = tests.parents[2] / ("integrations/dsh-invest-provider-" + provider) / "gateway"
                header = (tests / "cn_sdk.hpp").read_text().replace("PFX", provider.upper()).replace("pfx", provider)
                (folder / (provider + "_trader_api.h")).write_text(header)
                # Compile a clean source copy so the previous build's local header cannot shadow src/cn.
                bridge = folder / (provider + ".cpp")
                bridge.write_bytes((source / bridge.name).read_bytes())
                lib = folder / (provider + ".so")
                subprocess.run(["c++", "-std=c++17", "-shared", "-fPIC", "-pthread",
                                "-DTEST_" + provider.upper(), "-I", tmp,
                                "-I", str(common), str(bridge), "-o", str(lib)], check=True)
                profile = folder / "profile.json"
                profile.write_text(json.dumps(dict(provider=provider, mode="testnet", instance="test",
                    account="00123", client=1, logs=tmp, ip="127.0.0.1", port=1999, localIp="127.0.0.1")))
                env = dict(BROKER_PROFILE=str(profile), XTP_TESTNET_KEY="fake", XTP_TESTNET_PASSWORD="fake",
                           EMT_TESTNET_PASSWORD="fake")
                dll = ctypes.CDLL(str(lib))
                with patch.dict(os.environ, env), patch.object(native.c, "CDLL", return_value=dll):
                    with self.assertRaises(ValueError):
                        native.Trader(provider, "live", "00123", "test")
                    trader = native.Trader(provider, "testnet", "00123", "test")
                    try:
                        self.lifecycle(trader)
                    finally:
                        trader.close()

    def lifecycle(self, trader):
        snapshot = trader.snapshot()
        self.assertEqual(snapshot["cash"], 2380)
        self.assertEqual(snapshot["availableCash"], 2300)
        self.assertEqual([p["ticker"] for p in snapshot["positions"]], ["600000.SH", "000001.SZ"])
        self.assertEqual(snapshot["frozenCash"], 80)
        self.assertEqual(trader.open_orders(), [])
        ticket = dict(ticker="600000.SH", qty=200, side="sell", price=12.35, clientOrderId="abc")
        oid = trader.place(ticket)
        self.assertEqual(oid, str(2**64-3))
        self.assertEqual(trader.open_orders(), [dict(venueOrderId=oid, side="sell", ticker="600000.SH",
            price=12.35, qty=200, filledQty=100, filledNotional=1270, type="limit")])
        cursor = ctypes.c_int64(-1)
        self.assertEqual(trader.sdk.broker_page(ctypes.byref(cursor), (native.OpenOrder * 2)(), 2), -1)
        ref = dict(venueOrderId=oid, clientOrderId="abc")
        self.assertEqual(trader.status(ref), dict(status="open", filledQty=100, avgPrice=12.7))
        with self.assertRaises(ValueError):
            trader.cancel(dict(ref, clientOrderId="mismatch"), lambda: True)
        reserve = Mock(return_value=True)
        with patch.object(trader.sdk, "broker_owner", return_value=b"wrong"):
            with self.assertRaises(ValueError):
                trader.cancel(ref, reserve)
            reserve.assert_not_called()
            with self.assertRaises(ValueError):
                trader.open_orders()
        self.assertFalse(trader.cancel(ref, lambda: False))
        self.assertTrue(trader.cancel(ref, reserve))
        reserve.assert_called_once()
        self.assertEqual(trader.status(ref), dict(status="canceled", filledQty=100, avgPrice=12.7))
        # A disconnect while waiting for a query must disable the session even if
        # the vendor library reconnects before the operator reconciles orders.
        with self.assertRaises(ValueError):
            trader.status(dict(ref, venueOrderId="1"))
        with self.assertRaises(ValueError):
            trader.snapshot()


if __name__ == "__main__":
    unittest.main()
