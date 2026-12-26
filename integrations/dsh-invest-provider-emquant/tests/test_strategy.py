import sys
import unittest
from pathlib import Path
from unittest.mock import Mock

package = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(package.parents[1]/"packages/dsh-invest-broker/src/cn"), str(package/"gateway")]
from main import EmQuant


class TestStrategy(unittest.TestCase):
    def setUp(self):
        self.api = Mock(MODE_LIVE=1, PositionSide_Long=1, OrderType_Limit=1,
                        OrderSide_Buy=1, OrderSide_Sell=2, PositionEffect_Close=2)
        self.ctx = Mock(mode=1, strategy_id="strat")
        self.ctx.account.return_value = Mock(id="0012", status={"state": 3})
        self.broker = EmQuant(self.ctx, self.api, "live", "0012", "strat")

    def test_position_and_identity(self):
        self.api.get_cash.return_value = dict(account_id="0012", nav=9000, available=500, order_frozen=100)
        self.api.get_position.return_value = [dict(account_id="0012", side=1, symbol="SHSE.600000",
                                                    volume=200, vwap=15, price=17.2, available_now=100)]
        balance = self.broker.snapshot()
        self.assertEqual(balance["positions"][0]["markPrice"], 17.2)
        self.assertEqual(balance["frozenCash"], 100)
        self.assertEqual(balance["cash"], 600)
        self.assertEqual(balance["positions"][0]["availableQty"], 100)
        self.ctx.mode = 2
        with self.assertRaises(ValueError):
            self.broker.snapshot()
        self.ctx.mode = 1
        self.ctx.account.return_value.id = "unexpected"
        with self.assertRaises(ValueError):
            self.broker.snapshot()

    def test_open_orders_select_account_and_validate_order_state(self):
        row = dict(account_id="0012", cl_ord_id="id", symbol="SZSE.000001", order_type=1,
                   side=1, status=2, volume=300, price=12, filled_volume=100, filled_amount=1150)
        self.api.get_unfinished_orders.return_value = [dict(row, account_id="other"), row]
        self.assertEqual(self.broker.open_orders(), [dict(venueOrderId="id", ticker="000001.SZ",
            type="limit", qty=300, price=12, filledQty=100, filledNotional=1150, side="buy")])
        row["status"] = 0
        with self.assertRaises(ValueError):
            self.broker.open_orders()

    def test_order_status_and_cancel(self):
        row = dict(strategy_id="strat", account_id="0012", cl_ord_id="abc", symbol="SZSE.000001",
                   status=2, volume=200, filled_volume=60, filled_vwap=20)
        self.api.order_volume.return_value = [row]
        oid = self.broker.place(dict(ticker="000001.SZ", qty=200, price=19.95, side="sell"))
        self.api.order_volume.assert_called_once_with(account="0012", symbol="SZSE.000001",
            volume=200, price=19.95, side=2, position_effect=2, order_type=1)
        ref = dict(venueOrderId=oid)
        self.api.get_orders.return_value = [dict(row, strategy_id="wrong")]
        with self.assertRaises(ValueError):
            self.broker.cancel(ref, lambda: True)
        self.api.get_orders.return_value = [row]
        self.assertFalse(self.broker.cancel(ref, lambda: True))
        self.api.order_cancel.assert_called_once_with(wait_cancel_orders=[row])
        row["status"] = 5
        self.assertEqual(self.broker.status(ref), dict(status="canceled", filledQty=60, avgPrice=20))


if __name__ == "__main__":
    unittest.main()
