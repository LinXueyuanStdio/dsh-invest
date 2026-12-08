# 单源场景复核：看起来只有一家，实际有数据

Status: implemented（2026-12-08）

## 0 · 结论

上一轮补完首页卡片与榜单后，仍有 32 个场景只有一个候选。逐个核对上游后，其中 5 组
其实有第二家数据，只是没接；这一轮把它们接上。剩下的单源要么确实没有同义源，要么
属于详情/K 线平面，需要新的 facet 或平面声明，不在这次范围。

## 1 · 接上的第二源

| 场景 | 原候选 | 新增候选 | 数据形态 |
|---|---|---|---|
| `home:ranking:eastmoney.sector-concept` | `eastmoney:hotspots` | `sina:concept-boards` | 新浪概念板块汇总（GBK，与行业板块同一套字段） |
| `home:ranking:eastmoney.hk-gainers` | `eastmoney:hk-movers` | `sina:hk-gainers` | 全量港股列表按涨幅排序（最多 60 行） |
| `home:ranking:eastmoney.hk-losers` | `eastmoney:hk-movers` | `sina:hk-losers` | 同上，按跌幅排序 |
| `home:ranking:dsh-invest-home.futures-*` | 各交易所日行情 | `sina:futures-movers` | 四家交易所的主力连续合约快照 |
| `market:a-share-margin` | `sse:margin-trading` | `eastmoney:margin-trading` | 东财 datacenter 的沪深全市场两融（按融资余额降序） |
| `bars:history:crypto:spot` | `finnhub.crypto` | `binance` 与全部 CCXT 现货 venue | 现货平面统一映射到 `crypto:spot` |
| `detail:announcements:stock:cn` | `cninfo:announcements` | `lixinger:announcements` | 理杏仁公告折成详情 `NewsFeed`，Token 未配时回 `unavailable` |
| `detail:announcements:stock:us` | `sec:announcements` | `finnhub:announcements` | Finnhub `/stock/filings` 折成公告流 |
| `detail:news:stock:cn` | `eastmoney.sh.stock:news` | `sina.cn:news` | 新浪 7×24 快照按 `ext.stocks` 过滤个股 |
| `detail:news:stock:intl` | `longbridge:news` | `sina.cn:news` | 只覆盖港股/美股快讯；其它市场不认，仍只有长桥 |
| `bars:history:index:us` | `cboe` | `yahoo.index` | `^GSPC` / `GSPC` 走 Yahoo 图表接口 |

### 口径说明

- **期货**：新浪给的是**主力连续**，不是交易所的逐合约日行情；`volume` /
  `openInterest` 没有，消费端按空列隐藏。它是盘中可用的降级数据，不替换交易所日行情。
- **港股**：新浪是全量港股列表，不是固定 15 只快照；但一次最多 60 行，榜单单次取
  50 行，足够覆盖榜单卡片。
- **两融**：东财覆盖沪深全市场，上交所官方只覆盖沪市；两边的 ETF/标的集合不保证
  完全一致，界面只承诺「融资余额排行」。
- **加密现货平面**：这是同一份市场被拆成 `spot` 与 `crypto:spot` 两个统计组，不是
  数据缺失。映射后 Binance 与 CCXT 的现货进入 Finnhub 同一组，场景页不再显示单源。

## 2 · 有数据、但要另一套接法的

| 场景 | 数据在哪 | 为什么这次没接 |
|---|---|---|
| `bars:history:inverse-btc` | Deribit / Bybit 都有反向 BTC 永续 | Binance 用 `BTCUSD`，CCXT 用 `BTC/USD:BTC`，两边不是同一个 ticker；场景候选必须能回答同一写法，先做符号归一才接得上 |
| `bars:history:stock:in/jp/kr/tw` | Yahoo 有 `.NS` / `.T` / `.KS` / `.TW` 代码 | Yahoo 只注册了美股/港股/A 股三个 venue，新增印度/日本/韩国/台湾需要各自的符号语法与时钟 |
| `bars:history:fx:ecb` / `fx:global` / `fx:infoway` | ECB、Finnhub、Infoway 都有汇率数据 | 三个平面按符号语法拆开，合并要先核对同一对货币的写法与覆盖 |

这些是真实的第二源，但接法不是一条 `provideSceneBinding` 或一个平面声明；需要先
决定多市场 venue 的形状，再开工。

## 3 · 确实没有第二家的

- `home:ranking:eastmoney.sector-flow`：新浪板块资金流端点已下线（`MoneyFlow.ssl_bkzj_*`
  返回 `Input error / Service not found`），东财是唯一可用的板块资金流。
- `home:ranking:dsh-invest-home.crypto-market-cap` / `market:crypto-top`：按市值排名的
  全市场榜单只有 CoinGecko 一类聚合源给市值；Binance 没有市值，Dexscreener 只有交易对
  FDV 且必须带搜索词。
- `home:ma`：并购重组是东财的报表口径，巨潮/理杏仁只有公告，没有结构化事件。
- `bars:history:board:cn`：东财板块 K 线是唯一能按 BK 代码回答的源。
