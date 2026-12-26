"""Single-account, single-threaded local SDK gateway. No remote endpoints."""
import hashlib
import hmac
import json
import math
import os
import re
import sqlite3
import time
from contextlib import contextmanager
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path


def require(condition):
    if not condition:
        raise ValueError("broker check failed")


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


MAINLAND = {"xtp", "emt", "xtquant", "emquant"}


def mainland_day():
    return time.strftime("%Y%m%d", time.gmtime(time.time() + 8 * 3600))


def ledger_path(folder, provider, mode, account):
    # A second terminal for the same account must not resend an uncertain order.
    scope = [provider, mode, account]
    return folder / (digest(json.dumps(scope)) + ".sqlite")


class Gateway:
    def __init__(self, adapter, provider, mode, account, instance, secret, trading, database):
        self.adapter = adapter
        self.identity = dict(provider=provider, mode=mode, account=account, instance=instance)
        self.secret = bytes.fromhex(secret)
        self.trading = trading
        self.db = sqlite3.connect(database, timeout=1)
        self.db.execute("CREATE TABLE IF NOT EXISTS requests(nonce TEXT PRIMARY KEY, at INTEGER)")
        self.db.execute("CREATE TABLE IF NOT EXISTS orders(client TEXT PRIMARY KEY, venue TEXT)")

        self.mainland = provider in MAINLAND
        self.db.execute("CREATE TABLE IF NOT EXISTS cancellations(client TEXT PRIMARY KEY)")

        self.db.execute("CREATE TABLE IF NOT EXISTS edits(client TEXT, change TEXT, pending INTEGER, "
                        "PRIMARY KEY(client, change))")
        self.db.execute("CREATE UNIQUE INDEX IF NOT EXISTS pending_edit ON edits(client) WHERE pending=1")

    def modify(self, args, client):
        require(self.identity["provider"] in ("moomoo", "fubon", "shioaji"))
        require("timeInForce" not in args and args["side"] in ("buy", "sell"))
        require(type(args["qty"]) is int and args["qty"] > 0)
        require(isinstance(args["ticker"], str) and args["ticker"])
        old, new = args["price"], args["newPrice"]
        for price in (old, new):
            require(type(price) in (float, int) and math.isfinite(price) and price > 0)
            require(Decimal(str(price)) % Decimal("0.01") == 0)
        require(old != new)
        # Keep a pending reservation on any exception, including a stale post-write
        # snapshot. A later nonce must not result in another SDK write.
        change = digest(json.dumps([str(Decimal(str(p)).normalize()) for p in (old, new)]))

        def reserve():
            with self.db:
                self.db.execute("INSERT INTO edits VALUES (?,?,1)", (client, change))
                require(not self.db.execute("SELECT 1 FROM cancellations WHERE client=?", (client,)).fetchone())

        result = self.adapter.modify(args, reserve)
        filled = result["filledQty"]
        require(0 <= filled <= args["qty"] and int(filled) == filled)
        require(result["status"] == ("filled" if filled == args["qty"] else "open"))
        with self.db:
            updated = self.db.execute("UPDATE edits SET pending=0 WHERE client=? AND change=? AND pending=1",
                                      (client, change))
            require(updated.rowcount == 1)
        return result

    def venue_hash(self, venue, day):
        # Some native SDKs recycle venue IDs on subsequent trading days.
        return digest(json.dumps([self.identity, day, venue]))

    def reserve_cancel(self, client, day):
        if self.mainland:
            require(mainland_day() == day)
        with self.db:
            cursor = self.db.execute("INSERT OR IGNORE INTO cancellations VALUES (?)", (client,))
        return cursor.rowcount == 1

    def sign(self, data):
        return hmac.new(self.secret, data, hashlib.sha256).hexdigest()

    def handle(self, body, signature):
        require(hmac.compare_digest(self.sign(body), signature))
        req = json.loads(body)
        require(all(req.get(k) == v for k, v in self.identity.items()))
        now = int(time.time() * 1000)
        require(type(req["at"]) is int and abs(req["at"] - now) <= 5000)
        nonce = req["nonce"]
        require(re.fullmatch("[0-9a-f]{32}", nonce))
        with self.db:
            self.db.execute("DELETE FROM requests WHERE at < ?", (now - 5000,))
            self.db.execute("INSERT INTO requests VALUES (?,?)", (nonce, req["at"]))
        result = self.execute(req["operation"], req.get("args"))
        payload = json.dumps(result, allow_nan=False, separators=(",", ":"))
        signature = self.sign((nonce + "." + payload).encode())
        return json.dumps(dict(payload=payload, signature=signature)).encode()

    def execute(self, operation, args):
        if operation == "openOrders":
            rows = self.adapter.open_orders()
            require(isinstance(rows, list))
            require(len({row["venueOrderId"] for row in rows}) == len(rows))
            return rows
        if operation == "snapshot":
            result = self.adapter.snapshot()
            require(isinstance(result, dict) and isinstance(result.get("positions"), list))
            return dict(result, readOnly=not self.trading or result.get("readOnly", False))
        require(operation in ("place", "status", "cancel", "modifyPrice"))
        client = args["clientOrderId"]
        require(isinstance(client, str) and 0 < len(client) <= 256)
        client_hash = digest(client)
        day = mainland_day() if self.mainland else None
        if operation == "place":
            require("timeInForce" not in args)
            require(self.trading and args["side"] in ("buy", "sell"))
            require(type(args["qty"]) is int and args["qty"] > 0)
            require(type(args["price"]) in (float, int) and math.isfinite(args["price"]) and args["price"] > 0)
            require(isinstance(args["ticker"], str) and args["ticker"])
            # Reserve durably before calling the SDK. An interrupted submission
            # remains reserved until reconciled manually, even across restarts.
            with self.db:
                self.db.execute("INSERT INTO orders(client) VALUES (?)", (client_hash,))
            venue = self.adapter.place(args)
            require(isinstance(venue, str) and venue.strip() and venue != "0")
            with self.db:
                self.db.execute("UPDATE orders SET venue=? WHERE client=?", (self.venue_hash(venue, day), client_hash))
            return venue
        row = self.db.execute("SELECT venue FROM orders WHERE client=?", (client_hash,)).fetchone()
        require(row and row[0] == self.venue_hash(args["venueOrderId"], day))
        if operation == "status":
            return self.adapter.status(args)
        require(self.trading)
        if operation == "modifyPrice":
            return self.modify(args, client_hash)
        return self.adapter.cancel(args, lambda: self.reserve_cancel(client_hash, day))


class Handler(BaseHTTPRequestHandler):
    timeout = 3

    def log_message(self, *args):
        pass

    def do_POST(self):
        try:
            require(self.path == "/broker" and self.headers.get("Host") == "127.0.0.1:%d" % self.server.server_port)
            require("Origin" not in self.headers and "Transfer-Encoding" not in self.headers)
            require(self.headers.get("Content-Type") == "application/json")
            size = int(self.headers["Content-Length"])
            require(0 < size <= 16384)
            body = self.rfile.read(size)
            require(len(body) == size)
            data = self.server.gateway.handle(body, self.headers["X-Broker-Signature"])
        except Exception:
            self.send_response(400)
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


@contextmanager
def local_server(provider, factory, modes=("live",)):
    mode = os.environ["BROKER_MODE"]
    account = os.environ["BROKER_ACCOUNT"]
    instance = os.environ["BROKER_INSTANCE"]
    port = int(os.environ["BROKER_PORT"])
    secret = os.environ.pop("BROKER_SECRET")
    trading = os.environ.get("BROKER_TRADING") == "1"
    require(1024 <= port <= 65535 and re.fullmatch("[0-9a-f]{64}", secret))
    require(mode in modes and mode in ("testnet", "live") and account.strip() and instance.strip())
    folder = Path.home() / ".dsh-invest-broker"
    folder.mkdir(mode=0o700, exist_ok=True)
    database = ledger_path(folder, provider, mode, account)
    with HTTPServer(("127.0.0.1", port), Handler) as server:
        adapter = factory(mode, account, instance)
        try:
            server.gateway = Gateway(adapter, provider, mode, account, instance, secret, trading, database)
            try:
                yield server
            finally:
                server.gateway.db.close()
        finally:
            if hasattr(adapter, "close"):
                adapter.close()


def serve(provider, factory, modes=("live",)):
    with local_server(provider, factory, modes) as server:
        server.serve_forever()


def check_mainland_order(order):
    require(re.fullmatch(r"(?:60[0135][0-9]{3}\.SH|(?:00[0123]|30[01])[0-9]{3}\.SZ)", order["ticker"]))
    require(order["qty"] % 100 == 0 and order["qty"] <= 2**31 - 1)
    require(Decimal(str(order["price"])) % Decimal("0.01") == 0)


def progress(status, quantity, traded, price):
    require(0 <= traded <= quantity and quantity > 0)
    require(status != "filled" or traded == quantity)
    result = dict(status=status, filledQty=traded)
    if traded:
        require(price > 0 and math.isfinite(price))
        result["avgPrice"] = price
    return result

def mark(price):
    if price is None or price == 0:
        return {}
    require(math.isfinite(price) and price > 0)
    return {"markPrice": price}


def pending(oid, ticker, side, qty, price, filled, amount):
    require(isinstance(oid, str) and oid.strip() and oid != "0")
    require(side in ("buy", "sell") and ticker and math.isfinite(price) and price > 0)
    require(0 <= filled < qty and int(qty) == qty and int(filled) == filled)
    require(math.isfinite(amount) and (amount == 0 if filled == 0 else amount > 0))
    return dict(venueOrderId=oid, ticker=ticker, side=side, qty=int(qty), price=price,
                filledQty=int(filled), filledNotional=amount, type="limit")
