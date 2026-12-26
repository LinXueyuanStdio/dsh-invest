from pathlib import Path
from types import SimpleNamespace as Obj
import sys
import unittest
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "gateway"))
sys.path.insert(1, str(Path(__file__).resolve().parents[3] / "packages/dsh-invest-broker/src/cn"))
from fubon import Fubon


def ok(data):
    return Obj(is_success=True, data=data)


class TestFubon(unittest.TestCase):
    def setUp(self):
        self.sdk = Mock()
        self.key = dict(branch_no="6460", account="28")
        self.account = Obj(**self.key, account_type="stock")
        self.constants = Obj(OrderType=Obj(Stock=1), MarketType=Obj(Common=2),
                             PriceType=Obj(Limit=3), TimeInForce=Obj(ROD=4), BSAction=Obj(Sell=5, Buy=6))
        self.gateway = Fubon(self.sdk, "6460-28", [self.account], self.constants, Obj)
        self.row = Obj(**self.key, status=10, seq_no="0007", date="2026/11/03", order_no="A23",
                       stock_no="2330", quantity=2000, filled_money=50000, filled_qty=1000,
                       order_type=1, market_type=2, buy_sell=5)
        self.sdk.stock.get_order_results.return_value = ok([self.row])

    def test_account(self):
        with self.assertRaises(ValueError):
            Fubon(self.sdk, "other-28", [self.account], self.constants, Obj)
        accounting = self.sdk.accounting
        accounting.bank_remain.return_value = ok(Obj(**self.key, currency="TWD", balance=12000, available_balance=10000))
        accounting.unrealized_gains_and_loses.return_value = ok([Obj(**self.key, order_type=1, tradable_qty=1000,
                                                                      today_qty=2000, cost_price=43, stock_no="2330")])
        self.assertEqual(self.gateway.snapshot(), dict(cash=12000, availableCash=10000, positions=[
            dict(ticker="2330", qty=2000, avgPrice=43, availableQty=1000)]))
        accounting.bank_remain.return_value.is_success = False
        with self.assertRaises(ValueError):
            self.gateway.snapshot()

    def test_effective_order_values_and_owner(self):
        self.row.after_qty = 1500
        self.row.after_price = 51
        self.row.after_price_type = self.constants.PriceType.Limit
        self.assertEqual(self.gateway.open_orders(), [dict(venueOrderId="2026/11/03:0007",
            ticker="2330", side="sell", qty=1500, price=51, filledQty=1000,
            filledNotional=50000, type="limit")])
        self.row.status = 9
        with self.assertRaises(ValueError):
            self.gateway.open_orders()
        self.row.status = 50
        self.assertEqual(self.gateway.open_orders(), [])
        self.row.account = "29"
        with self.assertRaises(ValueError):
            self.gateway.open_orders()

    def test_order(self):
        self.sdk.stock.place_order.return_value = ok(self.row)
        args = dict(ticker="2330", price=50, qty=2000, side="sell")
        ref = dict(venueOrderId=self.gateway.place(args))
        self.assertEqual(ref["venueOrderId"], "2026/11/03:0007")
        order = self.sdk.stock.place_order.call_args.args[1]
        self.assertEqual((order.quantity, order.buy_sell, order.price, order.time_in_force), (2000, 5, "50", 4))
        self.assertEqual(self.gateway.status(ref), dict(filledQty=1000, avgPrice=50, status="open"))
        self.sdk.stock.cancel_order.return_value = ok(self.row)
        self.assertFalse(self.gateway.cancel(ref, lambda: False))
        self.assertFalse(self.gateway.cancel(ref, lambda: True))
        self.row.status = 40
        self.assertEqual(self.gateway.status(ref)["status"], "canceled")
        self.row.status = 9
        self.assertEqual(self.gateway.status(ref)["status"], "unknown")
        self.row.account = "29"
        with self.assertRaises(ValueError):
            self.gateway.cancel(ref, lambda: True)
        self.sdk.stock.cancel_order.assert_called_once()
        with self.assertRaises(ValueError):
            self.gateway.place(dict(args, qty=1))
        self.sdk.stock.place_order.assert_called_once()

    def test_acknowledgement_must_match_original_side(self):
        self.row.buy_sell = self.constants.BSAction.Buy
        self.sdk.stock.place_order.return_value = ok(self.row)
        with self.assertRaises(ValueError):
            self.gateway.place(dict(ticker="2330", side="sell", price=50, qty=2000))
        self.sdk.stock.place_order.assert_called_once()

    def test_partial_cancellation_needs_an_actual_partial_fill(self):
        self.row.status = 40
        self.row.filled_qty = 0
        self.row.filled_money = 0
        ref = dict(venueOrderId="2026/11/03:0007")
        with self.assertRaises(ValueError):
            self.gateway.cancel(ref, lambda: True)
        self.sdk.stock.cancel_order.assert_not_called()

    def test_native_reprice_rechecks_both_identifiers(self):
        args = dict(ticker="2330", side="sell", venueOrderId="2026/11/03:0007", qty=2000, price=50, newPrice=51)
        row = self.row
        row.time_in_force, row.after_price_type, row.after_qty, row.after_price = 4, 3, 2000, 50
        after = Obj(**dict(vars(row), after_price=51))
        stock = self.sdk.stock
        stock.modify_price.return_value = ok(Obj(**self.key, function_type=15, order_no="A23"))
        stock.get_order_results.side_effect = [ok([row]), ok([after]), ok([row]), ok([after])]
        self.assertEqual(self.gateway.modify(args, Mock()), dict(status="open", filledQty=1000, avgPrice=50))
        stock.make_modify_price_obj.assert_called_once_with(row, "51")
        stock.modify_price.assert_called_once_with(self.account, stock.make_modify_price_obj.return_value)
        after.seq_no = "other"
        with self.assertRaises(ValueError):
            self.gateway.modify(args, Mock())
        stock.cancel_order.assert_not_called()
        stock.place_order.assert_not_called()
