"""Local single-account OpenD bridge. The operator authenticates in OpenD."""
import math
import os
import re

from gateway import mark, pending, digest, progress, require, serve


def rows(result):
    status, frame = result
    require(status == 0)
    return frame.to_dict("records")


def one(result):
    data = rows(result)
    require(len(data) == 1)
    return data[0]


def symbol(ticker):
    require(re.fullmatch(r"[A-Z][A-Z0-9-]{0,13}", ticker))
    return "US." + ticker


def tag(client):
    return digest(client)[:32]


class Moomoo:
    def __init__(self, mode, account, instance):
        import moomoo as sdk
        require(instance == os.environ["MOOMOO_INSTANCE"])
        require(re.fullmatch(r"[1-9][0-9]*", account))
        self.sim = mode == "testnet"
        self.target = dict(acc_id=int(account), trd_env="SIMULATE" if self.sim else "REAL")
        self.api = sdk.OpenSecTradeContext(filter_trdmarket=sdk.TrdMarket.US, host="127.0.0.1",
                                           port=int(os.environ["MOOMOO_OPEND_PORT"]),
                                           security_firm=sdk.SecurityFirm.FUTUINC)
        self.check_account()

    def close(self):
        self.api.close()

    def check_account(self):
        accounts = [a for a in rows(self.api.get_acc_list()) if a["acc_id"] == self.target["acc_id"]]
        require(len(accounts) == 1)
        a = accounts[0]
        require(a["trd_env"] == self.target["trd_env"] and a["acc_status"] == "ACTIVE")
        require("US" in a["trdmarket_auth"] and a["acc_type"] == "CASH")
        require(a["sim_acc_type"] == "STOCK" if self.sim else a["security_firm"] == "FUTUINC")

    def snapshot(self):
        self.check_account()
        funds = one(self.api.accinfo_query(currency="USD", refresh_cache=True, **self.target))
        cash = funds.get("us_cash")
        if self.sim and not isinstance(cash, (float, int)):
            require(funds["currency"] == "USD")
            cash = funds["cash"]
        require(math.isfinite(cash))
        positions = []
        for row in rows(self.api.position_list_query(refresh_cache=True, **self.target)):
            ticker = row["code"].removeprefix("US.")
            require(symbol(ticker) == row["code"])
            if self.sim:
                require(row["cost_price_valid"])
            avg = row["cost_price"] if self.sim else row["average_cost"]
            positions.append(dict(ticker=ticker, qty=row["qty"], availableQty=row["can_sell_qty"], avgPrice=avg,
                                  **mark(row["nominal_price"])))
        return dict(cash=cash, positions=positions)

    def open_orders(self):
        self.check_account()
        result = rows(self.api.order_list_query(order_market="US", refresh_cache=True, **self.target))
        require(isinstance(result, list))
        orders = []
        for row in result:
            state = row["order_status"]
            if state in ("FILLED_ALL", "CANCELLED_ALL", "CANCELLED_PART", "FAILED", "SUBMIT_FAILED",
                         "DISABLED", "DELETED"):
                continue
            require(state in ("WAITING_SUBMIT", "SUBMITTING", "SUBMITTED", "FILLED_PART",
                              "CANCELLING_PART", "CANCELLING_ALL"))
            ticker = row["code"].removeprefix("US.")
            require(symbol(ticker) == row["code"] and row["order_type"] == "NORMAL")
            require(isinstance(row["order_id"], str) and row["order_id"].isdigit())
            filled = row["dealt_qty"]
            orders.append(pending(row["order_id"], ticker, row["trd_side"].lower(), row["qty"],
                                  row["price"], filled, filled * row["dealt_avg_price"] if filled else 0))
        return orders

    def place(self, ticket):
        self.check_account()
        result = one(self.api.place_order(ticket["price"], ticket["qty"], symbol(ticket["ticker"]),
                                         ticket["side"].upper(), order_type="NORMAL", time_in_force="DAY",
                                         fill_outside_rth=False, remark=tag(ticket["clientOrderId"]), **self.target))
        require(isinstance(result["order_id"], str) and result["order_id"].isdigit())
        return result["order_id"]

    def lookup(self, ref):
        row = one(self.api.order_list_query(order_id=ref["venueOrderId"], refresh_cache=True, **self.target))
        require(row["order_id"] == ref["venueOrderId"] and row["remark"] == tag(ref["clientOrderId"]))
        return row

    def status(self, ref):
        row = self.lookup(ref)
        states = {"FILLED_ALL": "filled", "CANCELLED_ALL": "canceled", "CANCELLED_PART": "canceled",
                  "SUBMIT_FAILED": "rejected", "FAILED": "rejected", "SUBMITTED": "open",
                  "FILLED_PART": "open", "CANCELLING_PART": "open", "CANCELLING_ALL": "open"}
        return progress(states.get(row["order_status"], "unknown"), row["qty"], row["dealt_qty"], row["dealt_avg_price"])

    def modify(self, args, reserve):
        def checked(price, states):
            self.check_account()
            row = self.lookup(args)
            require(row["order_status"] in states and row["order_type"] == "NORMAL")
            require(row["code"] == symbol(args["ticker"]) and row["trd_side"] == args["side"].upper())
            require(row["price"] == price and row["qty"] == args["qty"])
            return row

        states = ("SUBMITTED", "FILLED_PART")
        before = checked(args["price"], states)["dealt_qty"]
        require(0 <= before < args["qty"])
        reserve()
        reply = one(self.api.modify_order("NORMAL", args["venueOrderId"], args["qty"], args["newPrice"],
                                          adjust_limit=0, **self.target))
        require(reply["order_id"] == args["venueOrderId"] and reply["trd_env"] == self.target["trd_env"])
        after = checked(args["newPrice"], states + ("FILLED_ALL",))
        require(after["dealt_qty"] >= before)
        state = "filled" if after["order_status"] == "FILLED_ALL" else "open"
        return progress(state, after["qty"], after["dealt_qty"], after["dealt_avg_price"])

    def cancel(self, ref, reserve):
        self.check_account()
        row = self.lookup(ref)
        if row["order_status"] not in ("SUBMITTED", "FILLED_PART"):
            return row["order_status"] in ("CANCELLED_ALL", "CANCELLED_PART")
        if not reserve():
            return False
        result, _ = self.api.modify_order("CANCEL", ref["venueOrderId"], 0, 0, **self.target)
        require(result == 0)
        return self.status(ref)["status"] == "canceled"


if __name__ == "__main__":
    serve("moomoo", Moomoo, ("testnet", "live"))
