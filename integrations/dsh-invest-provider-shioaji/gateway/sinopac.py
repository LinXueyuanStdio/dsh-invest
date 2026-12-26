"""Shioaji 1.7.6+ local stock adapter. Broker credentials stay with the SDK."""
import os
import re
from decimal import Decimal
from gateway import mark, pending, progress, require, serve


def code(value):
    require(re.fullmatch(r"[1-9][0-9]{3}", value))
    return value


def value(enum):
    return getattr(enum, "value", enum)


def owner(account):
    return f"{account.broker_id}-{account.account_id}"


def order_key(trade):
    require(trade.order.id and trade.status.id == trade.order.id)
    return trade.status.order_datetime.date().isoformat() + ":" + trade.order.id


class Sinopac:
    def __init__(self, api, sj, account, accounts):
        self.api = api
        self.sj = sj
        matches = [a for a in accounts if value(a.account_type) == "S" and owner(a) == account]
        require(len(matches) == 1 and matches[0].signed is True)
        self.account = matches[0]
        self.key = account

    def close(self):
        self.api.logout()

    def snapshot(self):
        bank = self.api.account_balance(account=self.account)
        require(not bank.errmsg)
        rows = self.api.list_positions(account=self.account, unit=self.sj.Unit.Share)
        require(isinstance(rows, list))
        positions = []
        for row in rows:
            require(value(row.cond) == "Cash" and value(row.direction) == "Buy")
            require(row.quantity >= 0 and row.price >= 0)
            positions.append(dict(ticker=code(row.code), qty=row.quantity, avgPrice=row.price,
                                  **mark(row.last_price)))
        return dict(cash=bank.acc_balance, positions=positions)

    def open_orders(self):
        self.api.update_status(self.account, timeout=10000)
        trades = self.api.list_trades()
        require(isinstance(trades, list))
        health = self.api.trade_cache_health(self.account)
        require(value(health.state) == "Healthy")
        orders = []
        for trade in trades:
            order, status = trade.order, trade.status
            if value(trade.contract.security_type) != "STK" or owner(order.account) != self.key:
                continue
            if value(status.status) in ("Filled", "Cancelled", "Failed"):
                continue
            require(value(order.order_lot) == "Common" and value(order.order_cond) == "Cash")
            require(value(order.price_type) == "LMT")
            report = self.report(trade)
            require(report["status"] == "open")
            qty = (status.order_quantity - status.cancel_quantity) * 1000
            price = status.modified_price or order.price
            amount = sum(d.price * d.quantity * 1000 for d in status.deals)
            orders.append(pending(order_key(trade), code(trade.contract.code), value(order.action).lower(),
                                  qty, price, report["filledQty"], amount))
        return orders

    def place(self, args):
        sj = self.sj
        require(args["qty"] % 1000 == 0 and Decimal(str(args["price"])) % Decimal("0.01") == 0)
        symbol = code(args["ticker"])
        contract = self.api.contracts.get(symbol)
        require(contract.code == symbol and value(contract.security_type) == "STK")
        require(value(contract.exchange) in ("TSE", "OTC"))
        action = sj.Action.Buy if args["side"] == "buy" else sj.Action.Sell
        lots = args["qty"] // 1000
        order = sj.StockOrder(
            account=self.account, price=args["price"], quantity=lots, action=action,
            price_type=sj.StockPriceType.LMT, order_type=sj.OrderType.ROD,
            order_lot=sj.StockOrderLot.Common, order_cond=sj.StockOrderCond.Cash,
        )
        trade = self.api.place_order(contract, order)
        require(owner(trade.order.account) == self.key and trade.contract.code == symbol)
        require(value(trade.order.action) == value(action) and trade.order.quantity == lots)
        require(value(trade.status.status) != "Failed")
        return order_key(trade)

    def lookup(self, args):
        # list_trades includes other accounts even after an account-scoped refresh.
        self.api.update_status(self.account)
        trades = self.api.list_trades()
        require(isinstance(trades, list))
        matches = [trade for trade in trades
                   if value(trade.contract.security_type) == "STK"
                   and owner(trade.order.account) == self.key
                   and order_key(trade) == args["venueOrderId"]]
        require(len(matches) == 1)
        trade = matches[0]
        require(value(trade.order.order_lot) == "Common" and value(trade.order.order_cond) == "Cash")
        return trade

    @staticmethod
    def report(trade):
        report = trade.status
        state = {"PendingSubmit": "open", "PreSubmitted": "open", "Submitted": "open",
                 "PartFilled": "open", "Filled": "filled", "Cancelled": "canceled",
                 "Failed": "rejected"}.get(value(report.status), "unknown")
        fills = report.deals
        require(isinstance(fills, list) and len({d.seq for d in fills}) == len(fills))
        # Common orders and each execution are reported in integer lots, unlike the position API.
        require(type(trade.order.quantity) is int)
        require(all(type(d.quantity) is int and d.quantity > 0 and d.price > 0 for d in fills))
        lots = sum(d.quantity for d in fills)
        require(lots == report.deal_quantity)
        if value(report.status) == "PartFilled":
            require(0 < lots < trade.order.quantity)
        price = sum(d.price * d.quantity for d in fills) / lots if lots else None
        return progress(state, trade.order.quantity * 1000, lots * 1000, price)

    def status(self, args):
        return self.report(self.lookup(args))

    def modify(self, args, reserve):
        def checked(price, states):
            trade = self.lookup(args)
            require(value(self.api.trade_cache_health(self.account).state) == "Healthy")
            order, status = trade.order, trade.status
            require(value(status.status) in states and value(order.price_type) == "LMT")
            require(value(order.order_type) == "ROD" and trade.contract.code == code(args["ticker"]))
            require(value(order.action).lower() == args["side"] and order.quantity * 1000 == args["qty"])
            require(status.order_quantity == order.quantity and status.cancel_quantity == 0)
            require((status.modified_price or order.price) == price)
            return trade

        states = ("Submitted", "PartFilled")
        trade = checked(args["price"], states)
        number = trade.order.ordno
        require(isinstance(number, str) and number.strip())
        filled = self.report(trade)["filledQty"]
        require(filled < args["qty"])
        reserve()
        self.api.update_order(trade=trade, price=args["newPrice"])
        after = checked(args["newPrice"], states + ("Filled",))
        require(after.order.ordno == number and after.status.modified_price == args["newPrice"])
        report = self.report(after)
        require(report["filledQty"] >= filled)
        return report

    def cancel(self, args, reserve):
        trade = self.lookup(args)
        report = self.report(trade)
        if value(trade.status.status) not in ("Submitted", "PartFilled", "PreSubmitted"):
            return report["status"] == "canceled"
        if not reserve():
            return False
        self.api.cancel_order(trade)
        return self.status(args)["status"] == "canceled"


def connect(mode, account, _instance):
    import shioaji as sj

    require(mode == "live")
    api = sj.Shioaji(simulation=False)
    try:
        accounts = api.login(api_key=os.environ["SJ_API_KEY"], secret_key=os.environ["SJ_SEC_KEY"],
                             subscribe_trade=True)
        adapter = Sinopac(api, sj, account, accounts)
        if os.environ.get("BROKER_TRADING") == "1":
            require(api.activate_ca(ca_path=os.environ["SJ_CA_PATH"], ca_passwd=os.environ["SJ_CA_PASSWD"],
                                    person_id=adapter.account.person_id) is True)
        return adapter
    except Exception:
        api.logout()
        raise


if __name__ == "__main__":
    serve("shioaji", connect)
