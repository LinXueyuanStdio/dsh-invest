"""Connect to an already authorized MiniQMT terminal on the same PC."""
import os
from pathlib import Path

from gateway import check_mainland_order, digest, progress, require, serve


class MiniQmt:
    def __init__(self, mode, account, instance):
        from xtquant import xtconstant
        from xtquant.xttrader import XtQuantTrader
        from xtquant.xttype import StockAccount

        require(mode == "live" and instance == os.environ["MINIQMT_INSTANCE"])
        self.constants = xtconstant
        self.account = StockAccount(account, "STOCK")
        self.account_id = account
        path = Path(os.environ["MINIQMT_USERDATA"]).resolve(strict=True)
        require(path.is_dir())
        self.sdk = XtQuantTrader(str(path), int(os.environ["MINIQMT_SESSION"]))
        self.sdk.start()
        try:
            require(self.sdk.connect() == 0 and self.sdk.subscribe(self.account) == 0)
            self.check_account()
        except Exception:
            self.close()
            raise

    def close(self):
        self.sdk.stop()

    def matches(self, row):
        return row.account_id == self.account_id and row.account_type == self.constants.SECURITY_ACCOUNT

    def check_account(self):
        statuses = [s.status for s in self.sdk.query_account_status() if self.matches(s)]
        require(statuses == [self.constants.ACCOUNT_STATUS_OK])

    def snapshot(self):
        self.check_account()
        asset = self.sdk.query_stock_asset(self.account)
        require(asset and self.matches(asset))
        rows = self.sdk.query_stock_positions(self.account)
        require(isinstance(rows, list) and all(self.matches(row) for row in rows))
        positions = [dict(ticker=p.stock_code, qty=p.volume, availableQty=p.can_use_volume, avgPrice=p.avg_price)
                     for p in rows if p.volume != 0]
        return dict(cash=asset.cash + asset.frozen_cash, availableCash=asset.cash,
                    equity=asset.total_asset, positions=positions)

    def place(self, order):
        check_mainland_order(order)
        self.check_account()
        c = self.constants
        side = c.STOCK_BUY if order["side"] == "buy" else c.STOCK_SELL
        oid = self.sdk.order_stock(self.account, order["ticker"], side, order["qty"], c.FIX_PRICE,
                                   order["price"], "dsh-invest", digest(order["clientOrderId"])[:24])
        require(type(oid) is int and oid > 0)
        return str(oid)

    def lookup(self, ref):
        self.check_account()
        row = self.sdk.query_stock_order(self.account, int(ref["venueOrderId"]))
        require(row and self.matches(row) and str(row.order_id) == ref["venueOrderId"])
        require(row.order_remark == digest(ref["clientOrderId"])[:24])
        return row

    def status(self, ref):
        row = self.lookup(ref)
        state = {48: "open", 49: "open", 50: "open", 51: "open", 52: "open",
                 53: "canceled", 54: "canceled", 55: "open", 56: "filled", 57: "rejected"}
        return progress(state.get(row.order_status, "unknown"), row.order_volume,
                        row.traded_volume, row.traded_price)

    def cancel(self, ref, reserve):
        row = self.lookup(ref)
        if row.order_status in (53, 54):
            return True
        if row.order_status not in (50, 55):
            return False
        if reserve():
            require(self.sdk.cancel_order_stock(self.account, row.order_id) == 0)
        return self.status(ref)["status"] == "canceled"


if __name__ == "__main__":
    serve("xtquant", MiniQmt)
