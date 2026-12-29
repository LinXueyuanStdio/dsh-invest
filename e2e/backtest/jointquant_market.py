"""Public data via the linked JointQuant Executor client, including the original panel column order."""
import json


class SessionMarket:
    def __init__(self, executor):
        self.executor = executor

    def read(self, kind, **fields):
        query = json.dumps({"kind": kind, **fields}, separators=(",", ":"))
        page = self.executor.call("/market", accountId=self.executor.account_id, query=query)
        if page["kind"] != kind:
            raise ValueError("unexpected executor market response")
        return page["time"] if kind == "time" else page["items"]

    def instruments(self, symbols):
        tradable = {row["ticker"]: row for row in self.read("instruments")
                    if row["tradable"] and row["perpetual"] and row["quoteAsset"] == "USDT"}
        return {symbol: tradable[symbol] for symbol in symbols if symbol in tradable}

    def bars(self, ticker, timeframe, start, limit):
        rows = self.read("bars", ticker=ticker, timeframe=timeframe, limit=limit, **{"from": start})
        return [[row[field] for field in (
            "time", "open", "high", "low", "close", "volume", "closeTime", "quoteVolume",
            "trades", "takerBuyVolume", "takerBuyQuoteVolume",
        )] for row in rows]

    def funding(self, ticker, start, limit):
        rows = self.read("funding", ticker=ticker, limit=limit, **{"from": start})
        return [{"fundingTime": row["time"], "fundingRate": row["rate"]} for row in rows]
