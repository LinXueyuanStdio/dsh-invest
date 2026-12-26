"""Eastmoney strategy entry. All gm calls run in the SDK event loop."""
import atexit
import os
from functools import partial

from gateway import mark, pending, check_mainland_order, local_server, progress, require


class EmQuant:
    def __init__(self, context, api, mode, account, instance):
        require(mode == "live")
        self.context = context
        self.api = api
        self.account = account
        self.strategy = instance

    def check(self):
        require(self.context.mode == self.api.MODE_LIVE and self.context.strategy_id == self.strategy)
        account = self.context.account(account_id=self.account)
        require(account.id == self.account)
        status = account.status
        require((status["state"] if isinstance(status, dict) else status.state) == 3)

    def snapshot(self):
        self.check()
        cash = self.api.get_cash(account_id=self.account)
        require(cash["account_id"] == self.account)
        rows = self.api.get_position(account_id=self.account)
        require(isinstance(rows, list))
        positions = []
        for row in rows:
            require(row["account_id"] == self.account and row["side"] == self.api.PositionSide_Long)
            market, code = row["symbol"].split(".")
            ticker = code + {"SHSE": ".SH", "SZSE": ".SZ"}[market]
            if row["volume"]:
                positions.append(dict(ticker=ticker, qty=row["volume"], avgPrice=row["vwap"],
                                      availableQty=row["available_now"], **mark(row.get("price"))))
        return dict(cash=cash["available"] + cash["order_frozen"], availableCash=cash["available"],
                    frozenCash=cash["order_frozen"], equity=cash["nav"], positions=positions)

    def owned(self, order):
        return order["account_id"] == self.account and order["strategy_id"] == self.strategy

    def open_orders(self):
        self.check()
        rows = self.api.get_unfinished_orders()
        require(isinstance(rows, list))
        orders = []
        for row in rows:
            require(row["account_id"])
            if row["account_id"] != self.account:
                continue
            require(row["status"] in (1, 2, 10) and row["order_type"] == self.api.OrderType_Limit)
            market, code = row["symbol"].split(".")
            ticker = code + {"SHSE": ".SH", "SZSE": ".SZ"}[market]
            side = {self.api.OrderSide_Buy: "buy", self.api.OrderSide_Sell: "sell"}[row["side"]]
            orders.append(pending(row["cl_ord_id"], ticker, side, row["volume"], row["price"],
                                  row["filled_volume"], row["filled_amount"]))
        return orders

    def place(self, ticket):
        check_mainland_order(ticket)
        self.check()
        code, exchange = ticket["ticker"].split(".")
        symbol = {"SH": "SHSE.", "SZ": "SZSE."}[exchange] + code
        buy = ticket["side"] == "buy"
        orders = self.api.order_volume(
            account=self.account, symbol=symbol, volume=ticket["qty"], price=ticket["price"],
            side=self.api.OrderSide_Buy if buy else self.api.OrderSide_Sell,
            position_effect=self.api.PositionEffect_Open if buy else self.api.PositionEffect_Close,
            order_type=self.api.OrderType_Limit)
        require(isinstance(orders, list) and len(orders) == 1 and self.owned(orders[0]))
        require(orders[0]["symbol"] == symbol)
        return orders[0]["cl_ord_id"]

    def lookup(self, ref):
        self.check()
        orders = self.api.get_orders()
        selected = [row for row in orders if self.owned(row) and row["cl_ord_id"] == ref["venueOrderId"]]
        require(len(selected) == 1)
        return selected[0]

    def status(self, ref):
        order = self.lookup(ref)
        states = {1: "open", 2: "open", 3: "filled", 5: "canceled", 8: "rejected", 10: "open", 12: "expired"}
        return progress(states.get(order["status"], "unknown"), order["volume"],
                        order["filled_volume"], order["filled_vwap"])

    def cancel(self, ref, reserve):
        order = self.lookup(ref)
        if order["status"] == 5:
            return True
        if order["status"] not in (1, 2):
            return False
        if reserve():
            self.api.order_cancel(wait_cancel_orders=[order])
        return self.status(ref)["status"] == "canceled"


def init(context):
    import gm.api as api

    manager = local_server("emquant", partial(EmQuant, context, api))
    server = manager.__enter__()
    atexit.register(manager.__exit__, None, None, None)
    server.timeout = 0

    def poll(_context):
        server.handle_request()

    timer = api.timer(timer_func=poll, period=100, start_delay=0)
    require(timer["timer_status"] == 0)


if __name__ == "__main__":
    import gm.api as gm

    gm.run(strategy_id=os.environ["BROKER_INSTANCE"], filename="main.py",
           mode=gm.MODE_LIVE, token=os.environ.pop("EMQUANT_TOKEN"))
