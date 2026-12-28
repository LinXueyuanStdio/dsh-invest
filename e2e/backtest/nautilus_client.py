"""NautilusTrader 2.x sandbox acceptance. All execution facts come from one Paper session."""
import asyncio
import json
import os
import sys
from pathlib import Path
from urllib import parse, request

from nautilus_trader import model as m
from nautilus_trader.common import Environment
from nautilus_trader.config import DataClientConfig, ExecutionClientConfig, LiveNodeConfig
from nautilus_trader.live import LiveNode
from nautilus_trader.live.clients import DataClientFactory, ExecutionClientFactory, ExecutionClient, MarketDataClient
from nautilus_trader.trading import Strategy

VENUE = m.Venue("PAPER")
INSTRUMENT = m.InstrumentId.from_str("BEATUSDT-PERP.PAPER")
USDT = m.Currency.from_str("USDT")
ACCOUNT = m.AccountId("PAPER-001")
SYMBOL = {"venue": "binance", "market": "linear-usdt", "ticker": "BEAT/USDT:USDT"}
TRACE = []


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("executor redirect denied")


def exchange(path, body=None, **params):
    origin = os.environ["DSH_INVEST_URL"]
    if parse.urlsplit(origin).hostname != "127.0.0.1":
        raise ValueError("local fixture only")
    url = origin + "/dsh-invest/executor-sessions/es_nautilus" + path
    if params:
        url += "?" + parse.urlencode(params)
    headers = {"Authorization": "Bearer " + os.environ["EXECUTOR_SESSION_API_KEY"],
               "X-Strategy-Session-Id": "nautilus", "Content-Type": "application/json"}
    req = request.Request(url, json.dumps(body).encode() if body else None, headers)
    with request.build_opener(request.ProxyHandler({}), NoRedirect()).open(req, timeout=5) as response:
        data = json.load(response)
    if data.get("ok") is False:
        raise RuntimeError(data.get("code", "executor error"))
    TRACE.append(dict(path=path, params=params, body=body, result=data))
    return data


class Instruments(MarketDataClient):
    # Independent quote input for Nautilus risk checks only. Paper supplies its own execution price.
    async def _subscribe_quotes(self, command):
        ts = self.clock.timestamp_ns()
        self._handle_data(m.QuoteTick(INSTRUMENT, m.Price.from_str("1.24"), m.Price.from_str("1.26"),
                                      m.Quantity.from_str("100"), m.Quantity.from_str("100"), ts, ts))

    async def _unsubscribe_quotes(self, command):
        pass

    async def _connect(self):
        self._handle_instrument(m.CryptoPerpetual(
            instrument_id=INSTRUMENT, raw_symbol=m.Symbol("BEATUSDT"),
            base_currency=m.Currency.from_str("BEAT"), quote_currency=USDT, settlement_currency=USDT,
            is_inverse=False, price_precision=2, size_precision=0,
            price_increment=m.Price.from_str("0.01"), size_increment=m.Quantity.from_str("1"),
            ts_event=1, ts_init=1,
        ))

    async def _disconnect(self):
        pass


class DataFactory(DataClientFactory):
    @staticmethod
    def create(**kwargs):
        return Instruments(venue=VENUE, **kwargs)


class PaperClient(ExecutionClient):
    async def _connect(self):
        await asyncio.to_thread(exchange, "/link", {"strategy": {
            "kind": "strategy", "strategySessionId": "nautilus", "strategyId": "sandbox",
            "version": "1", "expectedMode": "paper"}})
        view = await asyncio.to_thread(exchange, "", detail="full")
        account, = view["accounts"]
        assert account["mode"] == "paper" and account["currency"] == "USDT"
        assert account["positionsComplete"] and not view.get("positions")
        self.executor_account = account["accountId"]
        self.target = next(row["target"] for row in view["actions"] if row["name"] == "order.place")
        cash, locked, free = [m.Money.from_str(account[field] + " USDT")
                              for field in ("cash", "frozenCash", "availableCash")]
        self.generate_account_state(balances=[m.AccountBalance(cash, locked, free)],
                                    margins=[], reported=True, ts_event=account["observedAt"] * 10**6)

    async def _disconnect(self):
        pass

    async def rows(self, path, **params):
        page = await asyncio.to_thread(exchange, path, accountId=self.executor_account, **params)
        assert not page.get("nextCursor"), "unexpected second page in two-order fixture"
        return page["items"]

    async def _generate_order_status_reports(self, command):
        reports = []
        for row in await self.rows("/orders"):
            assert row["instrument"] == SYMBOL and row["side"] == "buy"
            status = {"ack": m.OrderStatus.ACCEPTED, "filled": m.OrderStatus.FILLED,
                      "canceled": m.OrderStatus.CANCELED}[row["status"]]
            ts = row["time"] * 10**6
            reports.append(m.OrderStatusReport(
                ACCOUNT, INSTRUMENT, m.VenueOrderId(row["clientOrderId"]), m.OrderSide.BUY,
                m.OrderType.LIMIT if row["orderType"] == "limit" else m.OrderType.MARKET,
                m.TimeInForce.GTC, status, m.Quantity.from_str(row["qty"]),
                m.Quantity.from_str(row.get("filledQty", "0")), ts, ts, self.clock.timestamp_ns(),
                client_order_id=m.ClientOrderId(row["clientOrderId"])))
        return reports

    async def _generate_order_status_report(self, command):
        return next((row for row in await self._generate_order_status_reports(command)
                     if row.client_order_id == command.client_order_id), None)

    async def _generate_fill_reports(self, command):
        return [m.FillReport(
            ACCOUNT, INSTRUMENT, m.VenueOrderId(row["orderId"]), m.TradeId(row["fillId"]),
            m.OrderSide.BUY, m.Quantity.from_str(row["qty"]), m.Price.from_str(row["price"]),
            m.Money.from_str(row["fee"] + " " + row["feeCurrency"]), m.LiquiditySide.TAKER,
            row["time"] * 10**6, self.clock.timestamp_ns(),
            client_order_id=m.ClientOrderId(row["clientOrderId"])) for row in await self.rows("/fills")]

    async def _generate_position_status_reports(self, command):
        view = await asyncio.to_thread(exchange, "", detail="full")
        ts = view["accounts"][0]["observedAt"] * 10**6
        return [m.PositionStatusReport(ACCOUNT, INSTRUMENT, m.PositionSide.LONG,
                m.Quantity.from_str(row["qty"]), ts, self.clock.timestamp_ns())
                for row in view.get("positions", []) if row["instrument"] == SYMBOL]

    async def execute(self, name, client_order_id, expected, **params):
        client = str(client_order_id)
        await asyncio.to_thread(exchange, "/actions", {
            "name": "order." + name, "actionId": name + "-" + client, "target": self.target,
            "args": {"clientOrderId": client, **params}})
        for _ in range(60):
            for row in await self.rows("/orders", clientOrderId=client):
                if row["status"] == expected:
                    return m.VenueOrderId(client), row["time"] * 10**6
                if row["status"] == "rejected":
                    raise RuntimeError("Paper rejected order")
            await asyncio.sleep(0.1)
        raise TimeoutError("missing Paper confirmation")

    async def _submit_order(self, command):
        order = command.order
        assert order.instrument_id == INSTRUMENT and order.side == m.OrderSide.BUY
        limit = order.order_type == m.OrderType.LIMIT
        assert limit or order.order_type == m.OrderType.MARKET
        self.generate_order_submitted(order)
        venue_order_id, ts = await self.execute(
            "place", order.client_order_id, "ack" if limit else "filled",
            instrument=SYMBOL, qty=str(order.quantity), side="buy", leverage=1,
            **({"type": "limit", "price": str(order.price)} if limit else {"type": "market", "referencePrice": str(self.cache.quote(INSTRUMENT).ask_price)}))
        self.generate_order_accepted(order, venue_order_id, ts)
        if not limit:
            fill, = await self._generate_fill_reports(None)
            assert fill.client_order_id == order.client_order_id
            position, = await self._generate_position_status_reports(None)
            assert position.quantity == fill.last_qty
            assert len(await self._generate_order_status_reports(None)) == 2
            self.generate_order_filled(order, venue_order_id, None, fill.trade_id, fill.last_qty,
                                       fill.last_px, USDT, fill.commission, fill.liquidity_side, fill.ts_event)

    async def _cancel_order(self, command):
        order = self.cache.order(command.client_order_id)
        venue_order_id, ts = await self.execute("cancel", command.client_order_id, "canceled")
        self.generate_order_canceled(order, venue_order_id, ts)


class ExecutionFactory(ExecutionClientFactory):
    @staticmethod
    def create(**kwargs):
        return PaperClient(venue=VENUE, account_id=ACCOUNT, account_type=m.AccountType.MARGIN,
                           oms_type=m.OmsType.NETTING, **kwargs)


class RoundTrip(Strategy):
    fill = None
    canceled = None

    def on_start(self):
        self.subscribe_quotes(INSTRUMENT)

    def on_quote(self, quote):
        self.resting = self.order_factory.limit(INSTRUMENT, m.OrderSide.BUY,
                                                m.Quantity.from_str("20"), m.Price.from_str("1.00"))
        self.submit_order(self.resting)

    def on_order_accepted(self, event):
        if event.client_order_id == self.resting.client_order_id:
            self.cancel_order(event.client_order_id)

    def on_order_canceled(self, event):
        self.canceled = str(event.client_order_id)
        self.submit_order(self.order_factory.market(INSTRUMENT, m.OrderSide.BUY, m.Quantity.from_str("20")))

    def on_order_filled(self, event):
        self.fill = dict(fillId=str(event.trade_id), price=str(event.last_px), qty=str(event.last_qty),
                         clientOrderId=str(event.client_order_id), fee=str(event.commission))
        self.shutdown_system("Paper fill received")


async def main():
    node = LiveNode.build("EXECUTOR", LiveNodeConfig(
        environment=Environment.SANDBOX, trader_id=m.TraderId("PAPER-001"),
        timeout_connection_secs=5, timeout_reconciliation_secs=5, timeout_portfolio_secs=5,
        timeout_disconnection_secs=1, delay_post_stop_secs=0,
        data_clients={"PAPER": DataClientConfig()}, exec_clients={"PAPER": ExecutionClientConfig()}),
        data_factories={"PAPER": DataFactory}, exec_factories={"PAPER": ExecutionFactory})
    strategy = RoundTrip()
    node.add_strategy(strategy)
    try:
        async with asyncio.timeout(9):
            await node.run_async()
        assert strategy.canceled and strategy.fill
    finally:
        Path(sys.argv[1]).write_text(json.dumps(dict(canceled=strategy.canceled, fill=strategy.fill,
                                                    exchanges=TRACE), indent=2), encoding="utf8")


if __name__ == "__main__":
    asyncio.run(main())
