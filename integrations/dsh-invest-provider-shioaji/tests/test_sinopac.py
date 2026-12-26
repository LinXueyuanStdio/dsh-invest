import datetime
from pathlib import Path
from types import SimpleNamespace as Obj
import sys
import unittest
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "gateway"))
sys.path.insert(1, str(Path(__file__).resolve().parents[3] / "packages/dsh-invest-broker/src/cn"))
from sinopac import Sinopac


class TestSinopac(unittest.TestCase):
    def setUp(self):
        self.account = Obj(account_type="S", broker_id="9A00", account_id="0123", signed=True)
        self.api = Mock()
        self.sj = Obj(StockOrder=Obj, Unit=Obj(Share="Share"), Action=Obj(Buy="Buy"), StockPriceType=Obj(LMT="LMT"),
                      OrderType=Obj(ROD="ROD"), StockOrderLot=Obj(Common="Common"), StockOrderCond=Obj(Cash="Cash"))
        self.adapter = Sinopac(self.api, self.sj, "9A00-0123", [self.account])
        stock = Obj(code="2330", security_type="STK", exchange="TSE")
        self.api.contracts.get.return_value = stock
        self.order = Obj(account=self.account, id="abc", action="Buy", quantity=4, order_lot="Common", order_cond="Cash")
        self.report = Obj(id="abc", order_datetime=datetime.datetime(2026, 10, 5), status="PartFilled", deal_quantity=3,
                          deals=[Obj(seq="a", quantity=1, price=45), Obj(seq="b", quantity=2, price=48)])
        trade = Obj(order=self.order, status=self.report, contract=stock)
        self.api.place_order.return_value = trade
        self.api.list_trades.return_value = [trade]

    def test_cash_position_units(self):
        self.api.account_balance.return_value = Obj(errmsg="", acc_balance=2300)
        self.api.list_positions.return_value = [Obj(cond="Cash", direction="Buy", quantity=1200, price=45, last_price=46.5, code="2330")]
        self.assertEqual(self.adapter.snapshot(), dict(cash=2300, positions=[dict(ticker="2330", qty=1200, avgPrice=45, markPrice=46.5)]))
        self.api.list_positions.assert_called_once_with(account=self.account, unit="Share")
        self.api.account_balance.return_value.errmsg = "unavailable"
        with self.assertRaises(ValueError):
            self.adapter.snapshot()

    def test_open_orders_refresh_health_lots_and_price(self):
        self.order.price_type = "LMT"
        self.report.order_quantity = 4
        self.report.cancel_quantity = 0
        self.report.modified_price = 48
        self.api.trade_cache_health.return_value = Obj(state="Healthy")
        self.assertEqual(self.adapter.open_orders(), [dict(venueOrderId="2026-10-05:abc",
            ticker="2330", side="buy", price=48, qty=4000, filledQty=3000,
            filledNotional=141000, type="limit")])
        self.api.update_status.assert_called_once_with(self.account, timeout=10000)
        self.api.trade_cache_health.return_value.state = "Degraded"
        with self.assertRaises(ValueError):
            self.adapter.open_orders()

    def test_order_lots_and_fills(self):
        args = dict(ticker="2330", side="buy", price=48, qty=4000)
        ref = dict(venueOrderId=self.adapter.place(args))
        self.assertEqual(ref["venueOrderId"], "2026-10-05:abc")
        order = self.api.place_order.call_args.args[1]
        self.assertEqual((order.quantity, order.price_type, order.order_type), (4, "LMT", "ROD"))
        self.assertEqual(self.adapter.status(ref), dict(status="open", filledQty=3000, avgPrice=47))
        self.assertFalse(self.adapter.cancel(ref, lambda: False))
        self.assertFalse(self.adapter.cancel(ref, lambda: True))
        self.report.status = "Cancelled"
        self.assertEqual(self.adapter.status(ref)["status"], "canceled")
        self.report.deal_quantity = 2
        with self.assertRaises(ValueError):
            self.adapter.status(ref)
        self.order.account = Obj(broker_id="other", account_id="0123")
        with self.assertRaises(ValueError):
            self.adapter.cancel(ref, lambda: True)
        self.api.cancel_order.assert_called_once()

    def test_account_and_contract_checks(self):
        with self.assertRaises(ValueError):
            Sinopac(self.api, self.sj, "9A00-0123", [self.account, self.account])
        self.api.contracts.get.return_value.exchange = "OES"
        with self.assertRaises(ValueError):
            self.adapter.place(dict(ticker="2330", side="buy", price=48, qty=1000))
        self.api.place_order.assert_not_called()

    def test_order_receipt_must_match_requested_lots(self):
        self.order.quantity = 4000
        with self.assertRaises(ValueError):
            self.adapter.place(dict(ticker="2330", side="buy", price=48, qty=4000))
        self.api.place_order.assert_called_once()

    def test_fractional_common_lots_do_not_confirm_a_fill_or_cancel(self):
        self.report.deals = [Obj(seq="a", quantity=1.5, price=46)]
        self.report.deal_quantity = 1.5
        ref = dict(venueOrderId="2026-10-05:abc")
        with self.assertRaises(ValueError):
            self.adapter.status(ref)
        with self.assertRaises(ValueError):
            self.adapter.cancel(ref, lambda: True)
        self.api.cancel_order.assert_not_called()

    def test_update_requires_new_modified_price_and_same_account(self):
        self.order.ordno = "N0001"
        self.order.price_type, self.order.order_type, self.order.price = "LMT", "ROD", 48
        self.report.order_quantity, self.report.cancel_quantity, self.report.modified_price = 4, 0, 0
        self.api.trade_cache_health.return_value = Obj(state="Healthy")
        args = dict(ticker="2330", side="buy", venueOrderId="2026-10-05:abc", qty=4000, price=48, newPrice=49)
        reserve = Mock()
        with self.assertRaises(ValueError):
            self.adapter.modify(dict(args, price=47), reserve)
        reserve.assert_not_called()
        self.api.update_order.side_effect = lambda trade, price: setattr(trade.status, "modified_price", price)
        self.assertEqual(self.adapter.modify(args, reserve), dict(status="open", filledQty=3000, avgPrice=47))
        self.api.update_order.assert_called_once_with(trade=self.api.place_order.return_value, price=49)
        self.api.update_order.side_effect = lambda trade, price: setattr(trade.order.account, "account_id", "other")
        with self.assertRaises(ValueError):
            self.adapter.modify(dict(args, price=49, newPrice=50), reserve)
        self.api.cancel_order.assert_not_called()
        self.api.place_order.assert_not_called()
