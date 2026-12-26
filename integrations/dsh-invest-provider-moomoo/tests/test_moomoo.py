import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "gateway"))
sys.path.insert(1, str(Path(__file__).resolve().parents[3] / "packages/dsh-invest-broker/src/cn"))
from moomoo_broker import Moomoo, tag


def data(*items):
    frame = Mock()
    frame.to_dict.return_value = list(items)
    return 0, frame


class TestMoomoo(unittest.TestCase):
    def test_account_and_orders(self):
        sdk = Mock()
        api = sdk.OpenSecTradeContext.return_value
        acc = dict(acc_id=123, acc_status="ACTIVE", trd_env="SIMULATE", acc_type="CASH",
                   trdmarket_auth=["US"], sim_acc_type="STOCK")
        api.get_acc_list.return_value = data(acc)
        with patch.dict(sys.modules, moomoo=sdk), patch.dict("os.environ", MOOMOO_INSTANCE="one", MOOMOO_OPEND_PORT="11111"):
            broker = Moomoo("testnet", "123", "one")
            with self.assertRaises(ValueError):
                Moomoo("live", "123", "one")
        api.accinfo_query.return_value = data(dict(us_cash=150))
        api.position_list_query.return_value = data()
        self.assertEqual(broker.snapshot()["cash"], 150)
        api.place_order.return_value = data(dict(order_id="123456789123456789"))
        order_id = broker.place(dict(clientOrderId="x", side="buy", ticker="AB", qty=2, price=10))
        self.assertEqual(api.place_order.call_args.kwargs["trd_env"], "SIMULATE")
        ref = dict(clientOrderId="x", venueOrderId=order_id)
        row = dict(order_id=order_id, remark=tag("x"), qty=2, dealt_qty=1, dealt_avg_price=9)
        working = dict(row, order_status="FILLED_PART", price=10, order_type="NORMAL", trd_side="BUY", code="US.AB")
        api.order_list_query.return_value = data(dict(row, order_status="CANCELLED_PART"), working)
        self.assertEqual(broker.open_orders(), [dict(venueOrderId=order_id, ticker="AB", price=10,
            side="buy", type="limit", qty=2, filledQty=1, filledNotional=9)])
        api.order_list_query.assert_called_once_with(order_market="US", refresh_cache=True, **broker.target)
        api.order_list_query.return_value = data(dict(working, order_status="NONE"))
        with self.assertRaises(ValueError):
            broker.open_orders()
        api.position_list_query.return_value = data(dict(code="US.AB", qty=100, cost_price=12,
            cost_price_valid=True, nominal_price=13, can_sell_qty=80))
        self.assertEqual(broker.snapshot()["positions"][0]["markPrice"], 13)
        api.order_list_query.side_effect = [data(dict(row, order_status=state)) for state in ("CANCELLING_PART", "FILLED_PART", "FILLED_PART", "CANCELLED_PART")]
        api.modify_order.return_value = data()
        self.assertFalse(broker.cancel(ref, lambda: True))
        self.assertFalse(broker.cancel(ref, lambda: False))
        api.modify_order.assert_not_called()
        self.assertTrue(broker.cancel(ref, lambda: True))
        api.modify_order.assert_called_once()
        api.order_list_query.side_effect = None
        api.order_list_query.return_value = data(dict(row, remark="other"))
        with self.assertRaises(ValueError):
            broker.status(ref)


if __name__ == "__main__":
    unittest.main()
