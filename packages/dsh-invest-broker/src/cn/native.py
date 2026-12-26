"""Linux C++ cash trader SDK bridge for XTP and EMT."""
import ctypes as c
import json
import os
import re
import time
from ipaddress import IPv4Address
from pathlib import Path

from gateway import check_mainland_order, digest, mainland_day, pending, progress, require


class Cash(c.Structure):
    _fields_ = [("available", c.c_double), ("withheld", c.c_double)]


class Position(c.Structure):
    _fields_ = [("ticker", c.c_char * 16), ("qty", c.c_int64),
                ("sellable", c.c_int64), ("avg", c.c_double)]


class Order(c.Structure):
    _fields_ = [("id", c.c_uint64), ("client", c.c_uint32), ("status", c.c_int32),
                ("quantity", c.c_int64), ("traded", c.c_int64), ("amount", c.c_double)]


class OpenOrder(c.Structure):
    _fields_ = [("id", c.c_uint64), ("ticker", c.c_char * 16), ("quantity", c.c_int64),
                ("traded", c.c_int64), ("amount", c.c_double), ("price", c.c_double), ("is_buy", c.c_int32)]


def load_sdk(provider):
    sdk = c.CDLL(str(Path(__file__).resolve().with_name(provider + ".so")))
    string, integer, oid = c.c_char_p, c.c_int, c.c_uint64
    for name, result, args in [
        ("open", integer, [string, integer, string, string, string, integer, string, string]),
        ("close", None, []),
        ("day", string, []),
        ("owner", string, [oid]),
        ("cash", integer, [c.POINTER(Cash)]),
        ("positions", integer, [c.POINTER(Position), integer]),
        ("page", integer, [c.POINTER(c.c_int64), c.POINTER(OpenOrder), integer]),
        ("order", integer, [oid, c.POINTER(Order)]),
        ("place", oid, [string, integer, c.c_int64, c.c_double, c.c_uint32]),
        ("cancel", oid, [oid]),
    ]:
        fn = getattr(sdk, "broker_" + name)
        fn.restype = result
        fn.argtypes = args
    return sdk


def client_number(order):
    return int(digest(order["clientOrderId"])[:8], 16) or 1


class Trader:
    def __init__(self, provider, mode, account, instance):
        profile = json.loads(Path(os.environ["BROKER_PROFILE"]).read_text(encoding="utf-8"))
        require((profile["provider"], profile["mode"], profile["account"], profile["instance"]) ==
                (provider, mode, account, instance))
        require(provider in ("xtp", "emt") and mode in ("testnet", "live"))
        require(re.fullmatch("[A-Za-z0-9]{1,15}", account))
        address = IPv4Address(profile["ip"])
        local = IPv4Address(profile["localIp"])
        require(0 < profile["port"] < 65536 and 1 <= profile["client"] <= 99)
        directory = Path(profile["logs"]).resolve(strict=True)
        require(directory.is_dir())
        prefix = provider.upper() + "_" + mode.upper()
        password = os.environ.pop(prefix + "_PASSWORD")
        key = os.environ.pop(prefix + "_KEY") if provider == "xtp" else ""
        require(password and "\x00" not in password and (provider != "xtp" or key))
        self.account = account.encode("ascii")
        self.sdk = load_sdk(provider)
        try:
            require(self.sdk.broker_open(str(address).encode(), profile["port"], self.account,
                                         password.encode(), key.encode(), profile["client"],
                                         os.fsencode(directory), str(local).encode()))
            self.cash()
        except Exception:
            self.close()
            raise

    def close(self):
        self.sdk.broker_close()

    def day(self):
        require(self.sdk.broker_day() == mainland_day().encode())

    def cash(self):
        self.day()
        cash = Cash()
        require(self.sdk.broker_cash(c.byref(cash)) == 1)
        return cash

    def snapshot(self):
        cash = self.cash()
        rows = (Position * 10000)()
        count = self.sdk.broker_positions(rows, len(rows))
        require(0 <= count <= len(rows))
        positions = [dict(ticker=p.ticker.decode("ascii"), qty=p.qty, avgPrice=p.avg, availableQty=p.sellable)
                     for p in rows[:count]]
        # total_asset includes a reserved security_asset field, not a reliable equity mark.
        return dict(cash=cash.available + cash.withheld, availableCash=cash.available,
                    frozenCash=cash.withheld, positions=positions)

    def open_orders(self):
        cursor = c.c_int64(0)
        rows = (OpenOrder * 250)()
        seen = set()
        orders = []
        deadline = time.monotonic() + 9
        while True:
            self.day()
            require(cursor.value not in seen and len(seen) < 100 and time.monotonic() < deadline)
            seen.add(cursor.value)
            count = self.sdk.broker_page(c.byref(cursor), rows, len(rows))
            require(0 <= count <= len(rows))
            for row in rows[:count]:
                require(row.id and self.sdk.broker_owner(row.id) == self.account)
                orders.append(pending(str(row.id), row.ticker.decode("ascii"), "buy" if row.is_buy else "sell",
                                      row.quantity, row.price, row.traded, row.amount))
            if not cursor.value:
                self.day()
                return orders

    def place(self, ticket):
        check_mainland_order(ticket)
        self.day()
        oid = self.sdk.broker_place(ticket["ticker"].encode("ascii"), ticket["side"] == "buy",
                                    ticket["qty"], ticket["price"], client_number(ticket))
        require(oid > 0)
        return str(oid)

    def lookup(self, ref):
        self.day()
        order = Order()
        oid = int(ref["venueOrderId"])
        require(0 < oid < 2**64 and self.sdk.broker_order(oid, c.byref(order)) == 1)
        require(order.id == oid and order.client == client_number(ref))
        require(self.sdk.broker_owner(oid) == self.account)
        return order

    def status(self, ref):
        row = self.lookup(ref)
        states = {1: "filled", 2: "open", 3: "canceled", 4: "open", 5: "canceled", 6: "rejected"}
        return progress(states.get(row.status, "unknown"), row.quantity, row.traded,
                        row.amount / row.traded if row.traded else 0)

    def cancel(self, ref, reserve):
        row = self.lookup(ref)
        if row.status in (3, 5):
            return True
        if row.status not in (2, 4):
            return False
        if reserve():
            require(self.sdk.broker_cancel(row.id) != 0)
        return self.status(ref)["status"] == "canceled"
