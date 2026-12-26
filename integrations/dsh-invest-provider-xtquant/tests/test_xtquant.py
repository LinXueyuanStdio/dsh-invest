import sys
import unittest
from pathlib import Path
from types import SimpleNamespace as Row
from unittest.mock import Mock

package = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(package.parents[1]/"packages/dsh-invest-broker/src/cn"), str(package/"gateway")]
from xtquant_broker import MiniQmt


class TestMiniQmt(unittest.TestCase):
    def setUp(self):
        self.b = MiniQmt.__new__(MiniQmt)
        self.b.account_id = "000012"
        self.b.account = Mock()
        self.b.constants = Row(STOCK_BUY=23, STOCK_SELL=24, FIX_PRICE=11, SECURITY_ACCOUNT=2, ACCOUNT_STATUS_OK=0)
        self.sdk = self.b.sdk = Mock()
        self.identity = dict(account_id="000012", account_type=2)
        self.sdk.query_account_status.return_value = [Row(**self.identity, status=0)]
        self.ticket = dict(side="sell", price=15.3, qty=200, ticker="600009.SH", clientOrderId="client")

    def test_snapshot(self):
        self.sdk.query_stock_asset.return_value = Row(**self.identity, cash=12, frozen_cash=8, total_asset=200)
        self.sdk.query_stock_positions.return_value = [
            Row(**self.identity, volume=100, can_use_volume=20, avg_price=8, market_value=1020, stock_code="600009.SH")]
        snapshot = self.b.snapshot()
        self.assertEqual(snapshot["positions"][0]["availableQty"], 20)
        self.assertEqual(snapshot["positions"][0]["markPrice"], 10.2)
        self.assertEqual(snapshot["frozenCash"], 8)
        self.assertEqual(snapshot["cash"], 20)
        self.assertEqual(snapshot["availableCash"], 12)
        self.sdk.query_stock_positions.return_value = None
        with self.assertRaises(ValueError):
            self.b.snapshot()

    def test_open_orders_rejects_unavailable_and_unowned_rows(self):
        row = Row(**self.identity, order_id=9007199254740995, order_status=52, order_type=24,
                  stock_code="600009.SH", price_type=50, order_volume=200, price=20,
                  traded_volume=100, traded_price=20.2)
        self.sdk.query_stock_orders.return_value = [Row(**self.identity, order_status=56), row]
        self.assertEqual(self.b.open_orders(), [dict(venueOrderId="9007199254740995",
            ticker="600009.SH", price=20, side="sell", qty=200, filledQty=100,
            filledNotional=2020, type="limit")])
        row.account_id = "654"
        with self.assertRaises(ValueError):
            self.b.open_orders()
        self.sdk.query_stock_orders.return_value = None
        with self.assertRaises(ValueError):
            self.b.open_orders()

    def test_cumulative_trades_and_pending_cancel(self):
        self.sdk.order_stock.return_value = 9007199254740995
        ref = dict(venueOrderId=self.b.place(self.ticket), clientOrderId="client")
        self.assertEqual(ref["venueOrderId"], "9007199254740995")
        args = self.sdk.order_stock.call_args.args
        self.assertEqual(args[1:6], ("600009.SH", 24, 200, 11, 15.3))
        row = Row(**self.identity, order_id=9007199254740995, order_status=55, order_remark=args[-1],
                  order_volume=200, traded_volume=100, traded_price=15.4)
        self.sdk.query_stock_order.return_value = row
        self.assertEqual(self.b.status(ref), dict(status="open", filledQty=100, avgPrice=15.4))
        self.sdk.cancel_order_stock.return_value = 0
        self.assertFalse(self.b.cancel(ref, lambda: True))
        row.order_status = 52
        self.assertFalse(self.b.cancel(ref, lambda: True))
        row.order_status = 53
        self.assertTrue(self.b.cancel(ref, lambda: True))
        self.sdk.cancel_order_stock.assert_called_once()
        row.order_remark = "wrong"
        with self.assertRaises(ValueError):
            self.b.cancel(ref, lambda: True)

    def test_wrong_account_or_order_type(self):
        self.sdk.query_account_status.return_value[0].account_type = 3
        with self.assertRaises(ValueError):
            self.b.place(self.ticket)
        with self.assertRaises(ValueError):
            self.b.place(dict(self.ticket, ticker="000001.SH"))
        self.sdk.order_stock.assert_not_called()


if __name__ == "__main__":
    unittest.main()
