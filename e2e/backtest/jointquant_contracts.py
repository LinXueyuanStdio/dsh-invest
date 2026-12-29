"""Exercise the adjacent project's actual client with one changed executor fact per case."""
import hashlib
import json
import runpy
import sys
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import requests

script = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(script.parent))
if sys.argv[2] == "drop":
    # A client-side transport fault after admission, before reading even one byte of the reply.
    send = requests.adapters.HTTPAdapter.send

    def interrupt(self, request, **options):
        response = send(self, request, **options)
        if request.method == "POST" and request.url.endswith("/actions") and response.status_code == 200:
            response.close()
            raise SystemExit(73)
        return response

    sys.argv = [str(script), *sys.argv[3:]]
    with patch.object(requests.adapters.HTTPAdapter, "send", interrupt):
        runpy.run_path(str(script), run_name="__main__")
    raise AssertionError("no accepted order")

from dsh_invest_trading import Executor, SessionMarket

client = Executor("es_jointquant", "paper-a", "jq-paper")
strategy = Path(sys.argv[sys.argv.index("-s") + 1])
version = hashlib.sha256((strategy / "strategy.py").read_bytes()).hexdigest()
client.call("/link", {"strategy": {"kind": "strategy", "strategySessionId": client.instance,
                                  "strategyId": strategy.name, "version": version, "expectedMode": "paper"}})
market = SessionMarket(client)
assert market.read("time") > 0
assert market.instruments(["BTCUSDT"])["BTCUSDT"]["stepSize"] == "0.001"
bar = market.read("bars", ticker="BTCUSDT", timeframe="15m", limit=1)[0]
assert (bar["quoteVolume"], bar["trades"], bar["takerBuyVolume"], bar["takerBuyQuoteVolume"]) == (600, 10, 0, 0)
view, account, positions = client.snapshot()
assert not positions and account["effectivePositionMode"] == "one-way"
form = client.call("/order-form", ticker="BEATUSDT", accountId=client.account_id)["form"]
intent = SimpleNamespace(symbol="BEATUSDT", reference_price=1.25, leverage=2, reduce_only=False,
                         size_pct=.05, direction="long")
checked = {}


def check(label, expected, change):
    snapshot, rules = deepcopy(view), deepcopy(form)
    change(snapshot, rules)

    def read(path="", body=None, **params):
        assert body is None and path in ("", "/order-form"), "unexpected write or fallback"
        return snapshot if not path else {"form": rules}

    with patch.object(client, "call", read):
        try:
            client.order(intent, "probe")
        except ValueError as error:
            assert expected in str(error), (label, str(error))
            checked[label] = str(error)
            return
    raise AssertionError(label)


assert client.order(intent, "probe")["args"]["leverage"] == 2
assert not form.get("leverageBrackets"), "new tier support requires a tier-specific sizing test"
check("account", "Missing account", lambda view, _: view.update(accounts=[]))
check("partial", "Incomplete", lambda view, _: view["accounts"][0].update(positionsComplete=False))
check("hedge", "one-way", lambda view, _: view["accounts"][0].update(effectivePositionMode="hedge"))
check("margin", "margin", lambda view, _: view["accounts"][0].pop("margin"))
check("cash", "cash", lambda view, _: view["accounts"][0].pop("cash"))
check("maintenance", "maintenanceMargin", lambda view, _: view["accounts"][0].pop("maintenanceMargin"))
check("fills", "fills", lambda view, _: view["accounts"][0]["reads"].pop("fills"))
check("actions", "order.place", lambda view, _: view.update(actions=[]))
check("entry", "market orders", lambda _, rules: rules.update(entries=[]))
check("step", "quantity.step", lambda _, rules: rules["quantity"].pop("step"))
check("leverage", "differs", lambda _, rules: rules.update(effectiveLeverage=3, leverageSource="fixed"))
check("unconfirmed", "missing effective leverage", lambda _, rules: rules.pop("effectiveLeverage"))
check("overLimit", "unsupported sizing", lambda _, rules: rules["leverage"].update(max=1))
with patch.object(client.http, "request", side_effect=requests.ConnectionError()) as transport:
    try:
        client.order(intent, "unreachable")
    except requests.ConnectionError:
        assert transport.call_count == 1
        checked["disconnect"] = "connection error propagated"
    else:
        raise AssertionError("unexpected fallback")
order = {"status": "filled", "filledQty": "2"}
fill = {"accountId": client.account_id, "clientOrderId": "probe", "fillId": "fill",
        "qty": "2", "fee": "0.1", "feeCurrency": "USDT"}
with patch.object(client, "rows", side_effect=[[order], [fill, fill]]):
    assert client.confirm("probe") == (order, [fill])
for case, rows, reason in [
    ("noFee", [dict(fill, fee=None)], "missing fill fee"),
    ("noCurrency", [dict(fill, feeCurrency=None)], "missing fill fee"),
    ("duplicate", [fill, dict(fill, qty="1")], "conflicting duplicate"),
    ("otherOrder", [dict(fill, clientOrderId="different")], "unassociated fill"),
]:
    with patch.object(client, "rows", side_effect=[[order], rows]):
        try:
            client.confirm("probe")
        except RuntimeError as error:
            assert reason in str(error)
            checked[case] = str(error)
        else:
            raise AssertionError(case)
print(json.dumps(dict(checked=checked, account=account, form=form)))
