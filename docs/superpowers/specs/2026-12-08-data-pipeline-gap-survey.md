# 数据管线复核：还缺哪些源

Status: survey（2026-12-08）

## 0 · 结论

按当前代码，约 90 个场景里仍有 13 个只有单源。另有 8 个直接订阅的 dataset
没有进场景，其中 5 个已经有现成第二源，只是还没接。

单源分成三类：

1. **已有第二源、只差绑定**：市场页的快讯、热点、成交额、资金流，以及
   `detail:news:etf:cn`。
2. **上游有数据、但要补语法/平面**：全球期货、三组外汇、反向 BTC、`stock:intl`。
3. **没有第二家**：板块资金流、加密市值、板块 K 线、`inverse-usdt`、
   `linear-pusd`、并购重组、主动基金资料。

## 1 · 场景覆盖

| 层 | 场景数 | 单源 | 说明 |
|---|---:|---:|---|
| 首页卡片 | 7 | 0 | 7 个场景都有两家以上 |
| 首页榜单 | 31 | 2 | 板块资金流、加密市值 |
| 行情页 | 14 | 1 | 加密市值榜 |
| 详情 | 8 | 1 | ETF 资讯；`stock:intl` 只算部分覆盖 |
| 标的详情 | 5 | 0 | 成分股/财务/分红/ETF 持仓/股东户数都多源 |
| K 线 | 25 | 9 | 见下表 |

## 2 · 仍然单源的场景

| 场景 | 当前源 | 第二源情况 |
|---|---|---|
| `home:ranking:eastmoney.sector-flow` | `eastmoney:board-flow` | 新浪板块资金流端点已下线；THS 没有板块资金流。暂无现成源 |
| `home:ranking:dsh-invest-home.crypto-market-cap` | `coingecko:top-coins` | Binance 没有市值；需要新的聚合源 |
| `market:crypto-top` | `coingecko:top-coins` | 成交额/涨幅/跌幅三榜可由 Binance 供，市值榜不行；部分可补 |
| `detail:news:etf:cn` | `eastmoney.sh.stock:news` | 新浪 7×24 有 `market:'fund'` 条目，补 ETF 平面即可 |
| `bars:history:board:cn` | `eastmoney.board` | 没有第二家提供 BK 代码的板块 K 线 |
| `bars:history:future:global` | `sina.futures` | Yahoo 有连续期货（`CL=F` / `GC=F` / `ES=F`），要新增期货 venue |
| `bars:history:fx:ecb` | `ecb.fx` | Finnhub / Infoway 有汇率，但平面与符号写法不同 |
| `bars:history:fx:global` | `finnhub.forex` | 同上 |
| `bars:history:fx:infoway` | `infoway.fx` | 同上 |
| `bars:history:inverse-btc` | `binance` | Deribit / Bybit 有数据，ticker 是 `BTC/USD:BTC`，Binance 用 `BTCUSD` |
| `bars:history:inverse-usdt` | `ccxt.bybitid` | 未见第二个已接入源 |
| `bars:history:linear-pusd` | `ccxt.polymarket` | Polymarket 独有 |
| `bars:history:stock:intl` | `longbridge` | Yahoo / Futu 的港股美股在各自的 `stock:hk` / `stock:us` 平面，不并入 `stock:intl` |

`detail:news:stock:intl` 已有长桥 + 新浪（港股/美股），其它市场仍只有长桥。

## 3 · 没进场景的直连 dataset

这些卡片绕过场景，主源失败时没有回退。

| 面 | Dataset | 现成第二源 |
|---|---|---|
| 首页并购重组卡 | `eastmoney:ma` | 无结构化第二源 |
| 行情页全球快讯/要闻 | `eastmoney:flash` / `eastmoney:headlines` | `sina:news-roll`，需适配 |
| 行情页 A 股热点 | `eastmoney:hotspots` / `eastmoney:hot-sectors` | `sina:sector-boards` / `sina:concept-boards`，需适配 |
| 行情页 A 股成交额 | `tencent:turnover` | `eastmoney:turnover`，需场景 |
| 行情页 A 股资金流 | `eastmoney:capital-flow` | `sina:a-share-inflow`，需适配 |
| 行情页 A 股分时 | `eastmoney:trends` | 暂无同形源；新浪 1 分钟只能算候选 |
| 行情页全球期货 | `sina:futures` | 同 `bars:history:future:global` |
| 加密页统计 | `coingecko:global-stats` | 暂无 |
| 基金页资料/净值 | `lixinger:fund-profile` / `fund-net-value` | 暂无 |
| 个股详情页研报/所属板块/个股资金流 | `eastmoney:stock-research` / `stock-sectors` / `stock-fund-flow` | 暂无已接入源 |

## 4 · 建议顺序

1. **先把现成第二源接进市场页直连卡片**：快讯、热点、成交额、资金流。四组数据
   已经在首页场景里跑通，主要工作是加行情页场景与适配，不改上游。
2. **补 `detail:news:etf:cn`**：新浪 7×24 的 `fund` 条目已经按代码关联，扩一下
   新浪详情面的平面与过滤即可。
3. **扩 Yahoo 期货 venue**：连续期货能补 `future:global`，但要先定合约语义
   （连续/主力）与 ticker。
4. **统一外汇平面**：ECB、Finnhub、Infoway 的数据都有，先统一货币对写法，再合并
   `fx:ecb` / `fx:global` / `fx:infoway`。
5. **反向 BTC 做 ticker 归一**：Deribit/Bybit 有数据，`BTCUSD` 与 `BTC/USD:BTC`
   要在场景入口折成同一写法。
6. **加密市值与板块资金流**：现有 provider 都没有同义数据，需要新增聚合源或接受单源。

## 5 · 复核方式

- 宿主 `/dsh-invest/scenes` 在 2026-12-08 15:06 的快照是 83 个场景、38 个单源；
  其中 24 个已由本日提交补上第二源，7 个首页卡片场景在该快照之后才注册。
- 当前代码核对结果：首页 31 个榜单 + 7 个卡片、行情 14、详情 8、标的 5、K 线 25。
- 宿主尚未重启，新源不会出现在旧进程的 `/scenes` 里；重启后应以实际候选数为准。
