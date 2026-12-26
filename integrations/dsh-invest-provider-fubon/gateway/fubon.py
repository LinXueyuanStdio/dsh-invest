"""Fubon Neo stock accounts. Keep the SDK and certificate on the user's machine."""
import os
import re
from decimal import Decimal
from gateway import pending, progress, require, serve


def result(response):
    require(response.is_success is True and response.data is not None)
    return response.data


def owner(value):
    return f"{value.branch_no}-{value.account}"


def order_id(value):
    require(isinstance(value.seq_no, str) and value.seq_no.strip())
    require(isinstance(value.date, str) and value.date.strip())
    return value.date + ":" + value.seq_no


def stock(code):
    require(re.fullmatch("[1-9][0-9]{3}", code))
    return code


class Fubon:
    def __init__(self, sdk, account, accounts, constants, order):
        self.sdk = sdk
        self.constants = constants
        self.order = order
        matches = [a for a in accounts if a.account_type == "stock" and owner(a) == account]
        require(len(matches) == 1)
        self.account = matches[0]
        self.key = account

    def close(self):
        self.sdk.logout()

    def snapshot(self):
        accounting = self.sdk.accounting
        bank = result(accounting.bank_remain(self.account))
        require(owner(bank) == self.key and bank.currency == "TWD")
        rows = result(accounting.unrealized_gains_and_loses(self.account))
        require(isinstance(rows, list))
        positions = []
        for row in rows:
            require(owner(row) == self.key and row.order_type == self.constants.OrderType.Stock)
            require(0 <= row.tradable_qty <= row.today_qty and row.cost_price >= 0)
            if row.today_qty:
                positions.append(dict(ticker=stock(row.stock_no), qty=row.today_qty,
                                      availableQty=row.tradable_qty, avgPrice=row.cost_price))
        return dict(cash=bank.balance, availableCash=bank.available_balance, positions=positions)

    def open_orders(self):
        rows = result(self.sdk.stock.get_order_results(self.account))
        require(isinstance(rows, list))
        orders = []
        c = self.constants
        for row in rows:
            require(owner(row) == self.key)
            if row.status in (30, 40, 50, 90):
                continue
            require(row.status in (0, 4, 8, 10))
            require(row.market_type == c.MarketType.Common and row.order_type == c.OrderType.Stock)
            effective = row.after_price_type if row.after_price_type is not None else row.price_type
            require(effective == c.PriceType.Limit)
            side = {c.BSAction.Buy: "buy", c.BSAction.Sell: "sell"}[row.buy_sell]
            orders.append(pending(order_id(row), stock(row.stock_no), side, row.after_qty,
                                  row.after_price, row.filled_qty, row.filled_money))
        return orders

    def place(self, args):
        c = self.constants
        require(args["qty"] % 1000 == 0)
        price = Decimal(str(args["price"]))
        require(price % Decimal("0.01") == 0)
        side = c.BSAction.Buy if args["side"] == "buy" else c.BSAction.Sell
        order = self.order(
            symbol=stock(args["ticker"]), price=format(price, "f"), quantity=args["qty"],
            buy_sell=side,
            price_type=c.PriceType.Limit, market_type=c.MarketType.Common,
            time_in_force=c.TimeInForce.ROD, order_type=c.OrderType.Stock,
        )
        row = result(self.sdk.stock.place_order(self.account, order))
        require(owner(row) == self.key and row.stock_no == args["ticker"] and row.status not in (9, 90))
        require(row.buy_sell == side and row.quantity == args["qty"])
        require(row.market_type == c.MarketType.Common and row.order_type == c.OrderType.Stock)
        return order_id(row)

    def lookup(self, args):
        rows = result(self.sdk.stock.get_order_results(self.account))
        require(isinstance(rows, list))
        matches = [r for r in rows if owner(r) == self.key and order_id(r) == args["venueOrderId"]]
        require(len(matches) == 1)
        row = matches[0]
        require(row.order_type == self.constants.OrderType.Stock and row.market_type == self.constants.MarketType.Common)
        return row

    @staticmethod
    def report(row):
        require(type(row.quantity) is int and type(row.filled_qty) is int)
        require((row.filled_qty == 0) == (row.filled_money == 0))
        if row.status == 30:
            require(row.filled_qty == 0)
        elif row.status == 40:
            require(0 < row.filled_qty < row.quantity)
        state = {0: "open", 4: "open", 8: "open", 10: "open", 30: "canceled",
                 40: "canceled", 50: "filled", 90: "rejected"}.get(row.status, "unknown")
        price = row.filled_money / row.filled_qty if row.filled_qty else None
        return progress(state, row.quantity, row.filled_qty, price)

    def status(self, args):
        return self.report(self.lookup(args))

    def modify(self, args, reserve):
        c = self.constants
        side = c.BSAction.Buy if args["side"] == "buy" else c.BSAction.Sell

        def checked(price, states):
            row = self.lookup(args)
            require(row.status in states and row.stock_no == stock(args["ticker"]) and row.buy_sell == side)
            require(row.quantity == row.after_qty == args["qty"] and row.time_in_force == c.TimeInForce.ROD)
            effective = row.after_price_type if row.after_price_type is not None else row.price_type
            require(effective == c.PriceType.Limit and row.after_price == price)
            require(isinstance(row.order_no, str) and row.order_no.strip())
            return row

        row = checked(args["price"], (10,))
        number, filled = row.order_no, self.report(row)["filledQty"]
        require(filled < args["qty"])
        request = self.sdk.stock.make_modify_price_obj(row, format(Decimal(str(args["newPrice"])), "f"))
        reserve()
        reply = result(self.sdk.stock.modify_price(self.account, request))
        require(owner(reply) == self.key and reply.order_no == number and reply.function_type == 15)
        after = checked(args["newPrice"], (10, 50))
        require(after.order_no == number and after.filled_qty >= filled)
        return self.report(after)

    def cancel(self, args, reserve):
        row = self.lookup(args)
        report = self.report(row)
        if row.status not in (0, 10):
            return report["status"] == "canceled"
        if not reserve():
            return False
        reply = result(self.sdk.stock.cancel_order(self.account, row))
        require(owner(reply) == self.key and reply.order_no == row.order_no)
        return self.status(args)["status"] == "canceled"


def connect(mode, account, _instance):
    from fubon_neo import constant
    from fubon_neo.sdk import FubonSDK, Order

    require(mode in ("testnet", "live"))
    # Separate names keep live certificates out of the shared test system.
    if mode == "testnet":
        prefix = "FUBON_TEST_"
        sdk = FubonSDK(url="wss://neoapitest.fbs.com.tw/TASP/XCPXWS")
    else:
        prefix = "FUBON_LIVE_"
        sdk = FubonSDK()
    try:
        accounts = result(sdk.login(*(os.environ[prefix + key] for key in
                                      ("ID", "PASSWORD", "CERT_PATH", "CERT_PASSWORD"))))
        return Fubon(sdk, account, accounts, constant, Order)
    except Exception:
        sdk.logout()
        raise


if __name__ == "__main__":
    serve("fubon", connect, modes=("testnet", "live"))
