# 标的身份字符串解析审计

Status: 只读调研（无代码改动）
日期: 2026-12-05
范围: `packages/**/src`、`integrations/**/src`（不含 `lib/`、`dist/`、测试）

## 0. 结论

坏味道成立，而且不是零星几处：**同一个身份（venue / 市场键 / assetClass / base-quote）
在系统里有多套字符串判据，几乎每个消费方都自己拆一遍**。仓库里其实已经有规范实现
（`parseInstrument` / `parseInstrumentRef` / `splitTickerMarket` / `marketOfKey` /
`parseExecutorId`），但它们在核心包之外**零引用**：

```
grep -rn "parseInstrumentRef\|splitTickerMarket\|marketOfKey\|parseExecutorId" \
  packages/dsh-invest-{home,market,watchlist,asset,me,ai,canvas,schedule,executor-context} \
  packages/client integrations        # → 0 命中
```

量化（`packages/*/src` + `integrations/*/src`）：

| 指标 | 数量 |
|---|---|
| `indexOf(':')` | 77 |
| `split(':')` | 35 |
| 含上述之一的文件 | 24 |
| 手写的 `venueOf` / `tickerOf` 同义函数 | 30+（其中约 12 个是在拆**标的身份**，其余是拆卡id/列id/上游字段，属正常） |
| `venue 段` 提取的独立实现 | 5 份（`identity.parseInstrument`、`executor-match.venueOfSymbol`、`chart-page.venueOfSymbol`、`candle-overlay.venueOf:541`、`prediction.venueOfChartSymbol`） |
| `市场前缀` 剥离的独立实现 | 7 份（见 §4） |
| `base/quote` 判定表 | 4 份客户端 + 2 份 provider 私有（见 §4） |
| executor id 拆解 | 6 处绕过 `parseExecutorId`（含 1 处与语法不兼容，见 §3） |

真正的判据不是「有没有解析」，而是**解析结果有没有结构可用**。按这个判据，可解析出三类
（下文 §3 按危害排序），以及一类「上游确实缺字段」（§5）——后者才是要补的。

## 1. 根因：两套身份模型并存

`shared/market/ids.ts:29-36` 把 `InstrumentId` 定义成**刻意不可读**的稳定 id，并在注释里
预言了后果：

> 刻意**不可读**：一旦它长得像代码，调用方就会开始解析它，而"解析 id"这个习惯会在 id
> 生成策略改变的那天变成一片散落的隐式契约。

但运行期的 `InstrumentId` 实际就是 `VENUE[:MARKET]:TICKER` 串，包装一脱就解析：

- `packages/dsh-invest/src/shared/watchlist.ts:157` —— `WatchlistItem.instrumentId: InstrumentId`
- `packages/dsh-invest/src/host/watchlist/shape.ts:360` —— `parseInstrumentRef(instrumentId)`
- `packages/dsh-invest/src/client/components/chart-page.tsx:681-683` ——
  `activeInstrumentId`（类型是 `InstrumentId`）被 `indexOf(':')` 拆开当图表 symbol 用

同时另一套模型 `InstrumentRef { venue, family, contract?, symbol }`
（`shared/invest/identity.ts:75-82`）才是结构化的，但它在**层与层之间退化成裸串**。
于是每个下游都要么拿到串、要么重新拼串 —— 这是所有 §3 发现的共同源头。

## 2. 判据与边界

**算坏味道**（三类）：

- **A｜摊平再解析**：上游手里有结构，压成 `VENUE:MARKET:TICKER` 后下游再拆回来。
- **B｜重复实现**：自己 `indexOf` / `split`，而不是用已有的 `parseInstrumentRef` /
  `splitTickerMarket` / `marketOfKey` / `parseExecutorId`。
- **C｜按形状猜身份**：从字符形状推断 venue / family / assetClass / base-quote
  （`QUOTE_ASSETS` 表、`/^(sh|sz|bj)/`、`endsWith('USDT')`、`/^[569]/`、`venue.includes('.sh')`）。

**不算坏味道**（已在报告中排除）：

1. **Vela 边界**：`host-provider.ts` 的 `splitTickerMarket` / `marketIdentityOfTicker`
   是正确用法 —— 先读 `symbolFacts`，再退到「只剥 venue 声明的市场表」。
2. **用户/agent 输入的第一道门**：`chart/actions.ts:352-361`（注释已写明「外部输入，拆一次」）、
   自选手输、TradingView 导入、各 provider 的 `symbolOf` 校验。
3. **provider 自己的符号语法**：ccxt 的 `BTC/USDT:USDT`、Binance 连写 `BTCUSDT`、
   新浪 `sh600519`、长桥 `700.HK` —— 这是交易所协议知识，且必须在 provider 里，
   不能上移核心（见 AGENTS.md 微内核判据）。
4. **不是标的身份的复合键**：`mux` 订阅 id、卡片 id、列贡献 id、路由 path。

## 3. 发现（按危害排序）

### P0 — 下单与撮合路径

| # | 位置 | 代码 | 类 | 上游结构 | 危害 |
|---|---|---|---|---|---|
| 1 | `packages/dsh-invest/src/client/chart/executor-match.ts:30-45`（表在 `:21`） | `for (const quote of QUOTE_ASSETS) { if (raw.endsWith(quote)) return \`${raw.slice(0, -quote.length)}/${quote}\`; }` | C | **无**：`ChartInstrument`（`shared/document.ts:81-92`）没有 base/quote；`InstrumentRef` 也没有 | 输出 `executor-ticket.tsx:275` → 票据 `instrument` → 提交给 `order.place` 的 `OrderIntentBase.instrumentId`（`shared/trading/types.ts:422`）。猜错就是另一只标的/被拒 |
| 2 | 同文件 `:24-27`、`:51-56`、`:64-72` | `const venue = symbol.slice(0, symbol.indexOf(':'))`；`symbol.split(':')` 逐段 `marketOfKey` | B+C | 有：`venue.markets`（`shared/sources.ts:53`）+ `parseInstrumentRef(symbol, declared)` | `matchingExecutors`（`:100-116`）决定**哪个执行器/账户**可点；注释自己承认「猜错会把一张现货单送进合约账户」，但兜底仍是形状猜测 |
| 3 | `integrations/dsh-invest-provider-szse/src/host/szse-paper.ts:163-175`；`sse/src/host/sse-paper.ts:163-175` | `codeOf()` 拆出 code 后：`ticker: instrumentId,` | A（**真 bug**） | 有：`PaperMarketRef` 契约明写「ticker（不含 venue 段）」并禁止直传 instrumentId（`host/trading/executors.ts:212-226`） | 湖侧按 `exchange + ticker` 拼候选（`host/trading/paper-symbol.ts:25-32`），拿到 `szse:159915` 会拼出 `szszse:159915`，**永远命中不了** → 静默回落参考价，paper 撮合用的是错价 |
| 4 | `integrations/dsh-invest-provider-binance/src/shared/market.ts:213-221` | `const byTicker = marketOfTicker(series.symbol);` — `if (byTicker !== SPOT_MARKET) return byTicker;` | C | 有：入参本身就是 `family` + `contract.margin` | **ticker 形状压过结构化 family/contract**；同一文件 `:181-209` 又从形状反推 linear/inverse |
| 5 | 同包 `src/shared/manifest.ts:150-153` | `function symbolOfMarket(_market: MarketKey, ticker: string) { return upstreamSymbolOf(ticker); }` | A+B | 有：`market` 已是入参却被丢弃 | 规范化市场键在这里被扔掉，下游只能从 ticker 重猜 |
| 6 | `integrations/dsh-invest-provider-eastmoney/src/host/datasets.ts:4588-4589` | `const market = quoteTarget.venue.includes('.sh') \|\| raw.startsWith('sh') \|\| /^[569]/.test(code) ? 1 : 0;` | B+C | 有：`QuoteTarget.market`（`shared/invest/quote.ts:55-64`）、本包 `marketOfVenue` | 从 **venue id 里切后缀**推市场 |

### P1 — 取数、订阅与持久化路径

| # | 位置 | 代码 | 类 | 上游结构 |
|---|---|---|---|---|
| 7 | `packages/dsh-invest/src/client/instrument/market.ts:25-45` | `const at = ticker.indexOf(':'); const identity = marketIdentityOfKey(ticker.slice(0, at));` | B | 端口缺字段：`MarketApi.bars/subscribe` 的 query 只有 `venue/ticker/timeframe`（`shared/chart-contributions/types.ts:63-84`），`book` 才有 family/contract（`:88-96`）。且 ticker 前缀压过显式 `market` 参数 |
| 8 | `packages/dsh-invest/src/client/components/instrument-detail-chart.tsx:187-192` | `const at = ticker.indexOf(':');` | B | 与 #7 同一函数第二份实现；`DetailChartOptions` 只有 `symbol`（`:115-127`），虽然 `props.target` 结构齐全 |
| 9 | `packages/dsh-invest/src/host/invest/router.ts:188-194` | `return ref.market === undefined ? \`${ref.venue}:${ref.ticker}\` : \`${ref.venue}:${ref.market}:${ref.ticker}\`;` | A | **先编码再解析**：`instrumentOfTarget` 把结构拼回串，随后 `:209-212` 与 `:508` 又 `parseInstrument` / 走串入口 |
| 10 | 同文件 `:139`、`:508`、`:520`、`:1075-1076` | `parseInstrument(instrument)?.symbol ?? instrument.trim()` | B | `resolveSeriesOf`/`quote()` 的 Query 只有 `instrument: string`，目录已解析过一次 |
| 11 | `packages/dsh-invest/src/host/invest/directory.ts:172-178`、`:180-209`、`:212-226`、`:238-257` | `const parsed = parseInstrument(instrument);` ×4 | B | `InvestDirectory` 四个方法的入参都是**串**，尽管有 `resolveHistoryRefCandidates(ref, …)` 的结构化重载（`:228-236`） |
| 12 | 同文件 `:112-119` 的 `splitDeclaredMarket` + `:84-101` 的 `marketOfRead` | `splitTickerMarket(ticker, [...venue.markets, ...caps.history.markets, …])` | B | 与 `router.splitMarketPrefix`（`:469-471`）、`identity.splitTickerMarket`（`:198`）三者同义，且各自合并市场表的方式不同（一个含 `stream.markets`，一个不含） |
| 13 | `packages/dsh-invest/src/host/quotes/service.ts:81-88` + `subscription.ts:70-77` | `function venueOf(id){…} function tickerOf(id){…}` | B | `QuoteReadRow.venue/ticker/market` 已是可选结构化字段（`shared/invest/quote.ts:34-46`，注释明说「不必把它拼进 id 再让服务拆回来」），但两处仍以 `id` 解析为兜底 |
| 14 | `packages/dsh-invest/src/host/invest/hub/index.ts:168-181` | `request.series.symbol.toLowerCase().startsWith(\`${market.toLowerCase()}:\`)` | B | 订阅请求的 `series.family` 只到 venue 级，市场轴只能留在 ticker 前缀里 |
| 15 | `packages/dsh-invest/src/host/lake/paths.ts:83-87` + `:91-105` + `:143-146` | `[venue, marketType, symbol, kind, tf].join(':')` / `id.split(':')` / `[venue, marketType, symbol].join(':')` | A+B | 文件头（`:1-7`）写死「身份由 `SeriesKey` 的显式字段给出，`instrumentId` 只写不反解」，实际同模块有两套冒号身份串，并保留 `seriesKeyOf` 的 `parseSeriesId` 兜底（`:120-138`） |
| 16 | `packages/dsh-invest/src/index.ts:4835-4840` | `const parts = parseInstrumentRef(String(target.instrumentId));` | A | `TickerTarget` 已带 `venue`/`ticker`（`host/quotes/ticker-aggregator.ts:16-21`），这里绕开它们重拆，还对 ticker `.toUpperCase()` |
| 17 | `packages/dsh-invest/src/client/chart/candle-overlay.ts:119-129` | `if (second > 0 && marketOfKey(...) !== undefined) ticker = ticker.slice(second + 1);` | A+B | `OverlayCandidate` 自带 `venue/market/ticker`（`:30-37`），调用点（`:589`、`:601`）却把 `candidate.instrumentId` 传进来；`spot` 与 `linear-usdt` 因此被判成同一只 |
| 18 | `packages/dsh-invest/src/client/components/chart-page.tsx:1370` | `instrument = instrumentOfSymbolText(defaultSymbolOf(symbolOfInstrument(instrument), sources)) ?? instrument;` | A | 同作用域里 `instrument: ChartInstrument` 就在手上；往返一趟丢掉 `type`/`name`（`shared/document.ts:86-91`）。`:1506`、`:1533` 同型兜底 |
| 19 | `packages/dsh-invest/src/client/chart/vela-controller.ts:728-732` | `const venue = colon > 0 ? symbol.slice(0, colon) : instrument.venue;` | A | 同一函数 `:751` 刚用 `symbolOfInstrument(instrument)` 拼出这个 symbol |
| 20 | `packages/dsh-invest/src/host/catalog/store.ts:991-994` | `const separator = slot.indexOf(':'); const venue = slot.slice(0, separator);` | A | slot 是 `venue:market` 复合键；`venue`/`market` 在调用点都是实参 |
| 21 | `packages/dsh-invest/src/shared/trading/types.ts:493-497` | `const ticker = instrumentId.slice(at + 1); return ticker.replace(/[^a-z0-9]/gi,'').toUpperCase();` | B | 「比较用的标的键」；对 `venue:market:ticker` 会把市场段并进键里，与 `context.ts` 的 `contractIdentity` 是两套口径 |

### P2 — 应用包（同型，量大）

| # | 位置 | 代码 | 类 | 上游结构 |
|---|---|---|---|---|
| 22 | `packages/dsh-invest-watchlist/src/client/positions.ts:89-119` | `const MARKET_SEGMENT = /^(?:spot\|margin\|perp\|linear\|inverse\|future\|option)-\|…/` 后 `instrumentId.split(':')` | A+B | `InvestAssetPosition.venue`（`dsh-invest-asset/src/client/service.ts:19`）已有；此处是 `marketOfKey` 的**第二套市场键词表** |
| 23 | 同文件 `:137-138` | `position.instrumentId.toLowerCase().startsWith(\`${venue.toLowerCase()}:\`)` | C | 同一字段已给出 venue |
| 24 | `packages/dsh-invest-watchlist/src/client/grouping.ts:47-52`、`:64-74`、`:75-79`、`:90-97` | `venueOf` 回落拆前缀；`marketOf` 用正则判 perp；`bareTickerOf` 按第一冒号切；`tickerKeyOf` 按 `(USDT\|USDC\|USD)$` 去后缀 | B+C | `WatchlistItem.provider/ticker/market`（`shared/watchlist.ts:165-180`，注释警告「按第一个冒号拆会把市场段算进代码」） |
| 25 | `packages/dsh-invest-watchlist/src/client/history.ts:45-58` | `venue: quote.instrumentId.slice(0, at), ticker: quote.instrumentId.slice(at + 1)` | B | `WatchlistQuote` 有 `market` 但**没有 ticker/venue**（`shared/watchlist.ts:294-300`） |
| 26 | `packages/dsh-invest-asset/src/client/model.ts:303-307`、`:318-320` | `startsWith(\`${venue}:\`) ? id : \`${venue}:${id}\`` 然后 `id.slice(venue.length + 1)` | A | 自己拼的键自己按长度切回；声明处（`:297-302`）已解释为什么不能按冒号拆 |
| 27 | `packages/dsh-invest-market/src/client/instrument-link.ts:201-230`、`:246-264`、`:279-310` | `const market = code.startsWith('92') \|\| /^[48]/.test(code) ? 'bj' : /^[569]/.test(code) ? 'sh' : 'sz';` | C | 详情 target 只给 `instrumentId`；跨 venue 映射没有 `Listing` 可用（见 §5） |
| 28 | `packages/dsh-invest-market/src/client/tabs/crypto-tab.tsx:69-70` | ``instrumentId: `binance:${symbol}USDT` `` | C | 榜单行只有 `symbol`，计价对被凭空补齐 |
| 29 | `packages/dsh-invest-home/src/client/instrument-link.ts:20-31`、`:49-52` | `text.startsWith('92') \|\| /^[48]/.test(text)`；``return `binance:${text}USDT`;`` | C | 同上（热榜行只有 code/symbol） |
| 30 | `packages/dsh-invest/src/client/chart/extensions.ts:315-320`、`:370-373` | `const colon = raw.indexOf(':'); const ticker = raw.slice(colon + 1);` | A+B | 读的正是 `/watchlist` 文档，`provider/ticker/market` 就在响应里 |
| 31 | `packages/dsh-invest/src/client/components/session-launcher.tsx:289-291` | `item.venue ?? item.id.split(':')[1] ?? ''` | B | `ExecutorInfo.venue`（`trading-api.ts:199`）；`[1]` 对 `paper:binance:spot:1d` 只是侥幸 |
| 32 | `packages/dsh-invest/src/client/trading-account.ts:17-23` | `const legacy = parsed.mode === undefined ? id.split(':') : [];` | B | `parseExecutorId` 就在上一行；旧两段 account id 缺共享解析 |
| 33 | `packages/dsh-invest/src/host/trading/execution-kind.ts:15-17`、`:55-58` | `const parts = executorId.split(':');` | B | `parseExecutorId` 已 import（`:10`）却在同函数手拆 |
| 34 | 同包 `runtime.ts:1244`；`integrations/dsh-invest-provider-binance/src/host/binance-rest.ts:270` | `item.executorId.split(':').slice(2).join('-')`；`account.executorId.split(':')[2]` | B | `parseExecutorId(id).marketType` |
| 35 | `packages/client/dsh-invest-executor-action-ui/src/describe.ts:73` | `const [idMode='', idPlugin='', idMarket=''] = target.executorId.split(':');` | B（**与语法冲突**） | 契约允许 `marketType` 自带冒号（`shared/trading/executor-id.ts:4-7`），这里会截断 `spot:1d` 只留 `spot` |
| 36 | paper 适配器一族：`tencent-paper.ts:181`、`eastmoney-paper.ts:162/177`、`fmp-paper.ts:141`、`polymarket/src/host/paper.ts:123`、`infoway/src/host/paper.ts:141` | `instrumentId.trim().split(':').at(-1) ?? ''` | B | 无上游结构：`OrderIntentBase.instrumentId` 是 paper 唯一入口（§5.4） |
| 37 | `integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts:107/129/176`、`host/lake.ts:90`、`host/executors.ts:59` | `const [margin, settle] = key.split('-')`；`instrumentId.indexOf(':')` | B | `marketOfKey(key)` 是 `marketKey()` 的唯一逆；`host/paper.ts:104-114` 已为「首冒号切法会吃掉 `:USDC` 结算段」写了注释，`executors.ts:59` 仍是这个错法 |
| 38 | `integrations/dsh-invest-provider-finnhub/src/host/symbol.ts:8` | `const body = (colon < 0 ? trimmed : trimmed.slice(colon + 1)).trim().toUpperCase();` | B | 调用点拿的是 `q.series.symbol`（`history.ts:45`），而 `HistoryQuery.series` 是 `SeriesKey`，本不该带 venue 段 |
| 39 | `integrations/dsh-invest-provider-viben/src/client/cards/today.tsx:50` | `/^(5\|15\|16\|18)/.test(code) ? \`eastmoney.${/^5/.test(code) ? 'sh':'sz'}.etf:${code}\`` | B+C | 东财已有 `venueOfCode` / `instrumentIdOf`（`eastmoney/src/shared/descriptor.ts:101-121`），这里是复制件（注释自认） |

## 4. 同一件事的 N 份实现（收敛清单）

| 职责 | 现有实现 |
|---|---|
| venue 段提取 | `identity.parseInstrument`；`executor-match.venueOfSymbol:24`；`chart-page.venueOfSymbol:308`；`candle-overlay:541`；`prediction.venueOfChartSymbol:29` |
| 市场前缀剥离 | `identity.splitTickerMarket:198`；`router.splitMarketPrefix:469`；`directory.splitDeclaredMarket:112`；`instrument/market.marketOfTicker:25`；`instrument-detail-chart.marketOfTicker:187`；`venue-market.tickerWithoutMarket:109`；`book-body:118` |
| 「这是市场键吗」 | `identity.marketOfKey:283`；`watchlist/positions.ts:90` 的 `MARKET_SEGMENT`；`watchlist/grouping.ts:69` 的 `/^(?:linear\|inverse\|future\|option)-/`；binance `market.ts:93` 的三常量比对 |
| base/quote | `executor-match.QUOTE_ASSETS:21`；`book-body.QUOTE_SUFFIXES:64`；`catalog.splitCatalogSymbol:427`；`watchlist/grouping.ts:90`；provider 私有：`binance QUOTES_BY_LENGTH`、`ccxt STABLES` |
| executor id | `parseExecutorId`；`execution-kind.ts:56`；`runtime.ts:1244`；`binance-rest.ts:270`；`describe.ts:73`；`session-launcher.tsx:290`；`trading-account.ts:21` |
| 标的比较键 | `trading/types.instrumentKeyOf:493`；`lake/paths.instrumentKeyOf:143`；`candle-overlay.overlayInstrumentKey:119`；`marketKeyOfSymbol:51` —— 四套口径互不相同 |

## 5. 上游缺什么字段（「直传」的前提）

这几处不是下游乱来，是**契约里确实没有那个字段**，所以修在生产者：

| 消费方在猜什么 | 缺的字段 | 生产者 |
|---|---|---|
| base / quote（P0 #1、§4） | `ChartInstrument.base/quote`（或 `InstrumentRef` 上的 `base`/`quote`） | `shared/document.ts:81`；目录行已有 `base/quote`（`shared/invest/catalog.ts:394`）但到不了图表/票据 |
| market / family / contract（#7、#8） | `MarketApi.bars`/`subscribe` 的 query 加 `market`/`family`/`contract`（`book` 已有，`types.ts:88-96`） | `shared/chart-contributions/types.ts:63-84` |
| ticker / venue（#25） | `WatchlistQuote.ticker`（或 `venue`） | `shared/watchlist.ts:294-300` |
| 纸面执行器的标的（#36） | `OrderIntentBase.instrument` 的结构化伴随字段，或 `PaperExecutor` 的入参改为 `InstrumentRef` | `shared/trading/types.ts:418-422` |
| 跨 venue 映射（#27、#29） | `Instrument.listings`（`shared/market/ids.ts:125-171` 设计已有，运行期没用起来）：同一实体的各市场代码 | 目录 `catalog/store` |
| `TickerTarget.family` 收窄的联合 | 改用 `MarketFamily`（`identity.ts:51-56`），现缺 `etf/fund/prediction/margin` | `host/quotes/ticker-aggregator.ts:16-21` |
| eastmoney 的 exchange（#6） | 直接用 `QuoteTarget.market`（已存在），不需要新字段 | —— |

把 §5 前五项补上之后，§3 的 P0/P1 里除了「Vela 边界」与「用户输入」，其余都能删掉。

## 6. 建议顺序

1. **先修两个功能 bug**（改动小、可测）：szse/sse 的 `ticker: instrumentId`；binance
   `marketOfSeries` 让 ticker 压过 `family`/`contract`。
2. **补 §5 的前三个字段**（`ChartInstrument.base/quote`、`MarketApi` 的 market、
   `WatchlistQuote.ticker`），再顺流删掉 P0 #1 与 P1 #7/#12/#17、P2 #25。
3. **把结构传过 6 个边界**（票据 seed、`MarketApi` query、`DetailChartOptions`、
   `WatchlistQuote`、`OrderIntent`、`ChartDocument.symbol` 的派生用法），之后
   每个边界内都不再需要 `indexOf(':')`。
4. **让 `InstrumentId` 名实相符**：要么真做成不可读（按序发号 + 别名表），要么承认
   它就是 `VENUE[:MARKET]:TICKER` 的串并改名（`symbolKey`），同时保留唯一一个
   `parseInstrumentRef` 作为唯一解析入口。现状是「类型上禁止解析、实现上处处解析」，
   两边都不成立。
5. 收敛 §4 的六张表到 `identity.ts` + `marketOfKey`；`tests/build` 可加一条静态门禁：
   核心包之外出现 `indexOf(':')`/`split(':')` 的目标必须是白名单（展示/上游协议）。

## 7. 实施进展（2026-12-05）

裁定：`InstrumentId` **承认它就是 symbolKey**（`venue[:market]:ticker`，品牌挪到
`SymbolKey`，`InstrumentId` 只留给实体 id）；旧持久化数据**读时迁移一次**，之后
只认新格式。下面按这两条推进。

已修：

| 切片 | 内容 | 提交 |
|---|---|---|
| P0 #3 | szse/sse paper 不再把 instrumentId 当 ticker 传湖（含 mark 价格回归用例） | `8b62d528e` |
| P0 #4/#5 | binance 市场由 family/contract 决定；`symbolOfMarket` 不再丢 market | `db3cd5531` |
| S2 | 标的串改名 `SymbolKey`，watchlist/报价/工作台不再标成不可读 id | `22f39a46e` |
| P0 #1/#2 | 票据按结构化标的匹配执行器；删 `QUOTE_ASSETS` 猜测，seed 由执行器清单归一 | `8c77638eb` |
| P1 #7/#8 | `MarketApi` 带 market；`marketOfTicker` 收口为「显式 > 前缀」 | `80651b578` |
| P1 #13 | 报价行拆成 wire 输入与归一后行，`quoteRowOf` 是唯一拆串点 | `53581708d` |
| P1 #20/#21 | 目录 slot 身份与 `instrumentKeyOf` 不再从串拆 | `a9c54e8be` |
| P1 #9 部分 | `TickerTarget` 兜底直接用 venue/ticker | `a9c54e8be` |
| P1 #17 | 叠加面板用候选自带 venue/ticker 造键 | `8e0d81503` |
| P1 #18 | 默认文档换源不再「结构 → 串 → 结构」 | `8e0d81503` |
| P1 #16 部分 | 自选侧栏读 `provider/ticker/market`，市场轴不再丢 | `8e0d81503` |
| executor id | 收口到 `parseExecutorId` / `venueOfExecutorId`（含旧两段账户 id） | `8e0d81503` |
| P0 #6 | 东财按 `marketOfVenue` 声明表定交易所 | `2f2dd2d50` |
| P2 #37 | ccxt unified symbol 只有一处剥法（修掉裸 `BTC/USDC:USDC` 被截） | `2f2dd2d50` |
| P2 #36 | tencent/fmp/eastmoney/polymarket/infoway paper 用规范解析器 | `785fab17f` |

仍待处理（按建议顺序）：

1. **P1 #9/#10/#11 核心 `router` / `directory`**：`resolveSeriesOf` 仍按串解析；
   目录四个方法吃串，结构化解法只到 `resolveHistoryRefCandidates`。建议给
   `directory` 增加 `resolveHistoryRef()`，router 的结构化分支直接用它。
2. **P1 #14 hub**：`StreamRequest.series` 仍以 venue 级 family 订阅，Hub 从
   ticker 前缀反推市场。修法是把市场键带进订阅帧（`SeriesKey` 或
   `StreamRequest` 上加 `market`），Hub 不再嗅探前缀。
3. **P1 #15 lake**：`seriesId`（5 段）与 `instrumentKeyOf`（3 段）两套冒号身份；
   `seriesKeyOf` 仍有 `parseSeriesId` 兜底。身份列回填完成后应删掉兜底。
4. **P1 #12 市场表合并**：`router.declaredMarketsOf`（含 `stream.markets`）与
   `directory.splitDeclaredMarket`（不含）仍各写一份，建议收进 `shared/invest`。
5. **P1 #19 vela-controller**：`noteSymbolFacts` 仍按首冒号切 venue —— 但
   `hostProviderFor` 要求**原样大小写**的 venue，结构化身份里的是小写，这条是
   Vela 边界；要消掉得把「原样 venue 段」一并传进来。
6. **P2 #22–#26**：自选/资产应用包的 `MARKET_SEGMENT` 词表、`quoteRowId` 按长度
   回切、`eastmoneyStockOf` 号段猜测。前者应改用 `marketOfKey`；后两者需要目录
   侧给出 `listings`。
7. **P2 #27/#29（market/home 跨 venue 映射）**：仍是号段表。真正的解法是
   `Instrument.listings`（`shared/market/ids.ts:125-171` 设计已有、运行期未用）。
8. **S8 静态门禁**：等 1–4 落地后，给 `tests/build` 加一条「核心包外出现
   `indexOf(':')` / `split(':')` 的目标必须白名单」的检查。

### 第二轮进展

已修：

| 切片 | 内容 | 提交 |
|---|---|---|
| P1 #9/#10/#11 | 目录 `resolveHistoryRef(ref, vela)` + `historyOf` 共用；router 结构化分支不再拼串，串入口只解析一次 | `d4ba50858` |
| P1 #12 | `declaredMarketsOf(venue)` 收进 `host/feed/venues.ts`，Router/目录/Hub 共用 | `a2fadc354` |
| P1 #14（部分） | Hub 与 `marketOfRead` 改用 `splitTickerMarket`，不再 `startsWith` 比对市场前缀 | `a2fadc354` |
| P2 #37 补 | 币安 paper 的 venue 段、东财分时 ticker 改用规范解析器 | `de266b1df` |
| P2 #26 | 资产页不再按长度为键切片取 ticker（不发 `ticker`，由宿主归一时拆一次） | 见下一提交 |
| S8 | 静态门禁：integration 包出现 `instrumentId.indexOf/split` 即失败（无白名单） | `de266b1df` |

**对 §5 的修订**：`ChartInstrument.base/quote` 不再需要 —— 票据改为按执行器
自报的 instrument 清单归一匹配（`8c77638eb`），base/quote 的用途只剩表头展示，
不值得为一个展示字段扩身份契约。`MarketApi` 只加了 `market`（family/contract
在 `book` 上本来就有）。

仍待处理（按价值排序）：

1. **`OrderIntent` 的结构化标的**：`order.place` 的动作参数仍是 `instrument`
   串，票据只提交串。要做需要同时改动作 schema、票据 wire 与各 paper 适配器
   （它们目前各自 `parseInstrumentRef` 一次）。先改这里，再删适配器里的解析。
2. **目录 `listings`**：跨 venue 映射（`market/home` 的号段表、`crypto-tab` 拼
   `binance:${symbol}USDT`）仍靠猜。需要目录侧给出「同一实体的各市场代码」。
3. **湖**：`seriesId`（5 段）与 `instrumentKeyOf`（3 段）两套冒号身份；
   `seriesKeyOf` 的 `parseSeriesId` 兜底待身份列回填完成后删除。
4. **子插件遗留**：`watchlist` 的 `positions.ts` / `host/actions.ts` /
   `host/dynamic.ts` 各有一处 `instrumentId` 拆分（子插件不能 value-import 核心，
   等 1/2 落地后由核心投影带结构）。

### 第三轮进展

| 切片 | 内容 | 提交 |
|---|---|---|
| `OrderIntent` 结构化 | 契约加 `OrderInstrumentRef`；执行器适配层从动作参数归一（裸 ticker 用执行器 venue、四段 id 用解析结果、市场键前缀折成 market 轴）；`parseOrderIntent` 认得它 | `46f28c56b` |
| paper/live 适配器 | tencent/fmp/polymarket/infoway/szse/sse/eastmoney 与币安 paper+live 全部改读 `intent.instrument`，旧事件才回退 | `46f28c56b` `b44ace289` |
| 门禁扩到子插件 | 子插件另起一段判据，3 处已知回退进白名单（每条写明原因），新增即失败 | `1113578af` |

**为什么子插件的 3 处回退只能等核心**：子插件产物只允许 `import type` 核心
（`dsh-invest/client` 除外），运行期 `import 'dsh-invest/identity'` 会被各自
`build.mjs` 的产物自检拦下（实测：watchlist 的 `lib/index.js 运行期 import 了核心`）。
所以要消掉它们，必须先让核心在投影里带结构：

- `positions.ts` → `PortfolioPosition` 带 `ticker`/`market`（`valueBook` 的账本键
  目前只有 `instrumentId`，需要在下单时把结构化身份一起记进账本）。
- `host/actions.ts` → 自选动作的入参带结构化标的（与 `order.place` 同一类改动）。
- `host/dynamic.ts` → 动态分组的文档已带 `provider/ticker`，这一处是读旧文档的回退，
  可以随「读时迁移一次」一起删。

仍待处理：

1. **目录 `listings`（跨 venue 映射）** —— `market/home` 的 `instrument-link.ts` 仍
   靠号段表把一只标的映射到另一个 venue（`eastmoneyStockOf`、`aShareInstrumentOf`），
   `crypto-tab` 拼 `binance:${symbol}USDT`。需要目录侧给出「同一实体的各市场代码」，
   再把 app 侧的表删掉、未命中就显示未覆盖。**这是最后一块**。
2. 湖的两套冒号身份：`seriesId`（5 段）与 `instrumentKeyOf`（3 段）。`seriesKeyOf`
   的 `parseSeriesId` 兜底**保留**：`lake/cache.ts` 的 `backfillSeriesIdentity`
   只在打开旧库时跑一次，读侧对还没回填的行仍要能读；这是「读时迁移」的合法遗留，
   回填完成后可删。
3. 子插件 3 处回退（见上，需先做核心投影）。

### 第四轮进展

| 切片 | 内容 | 提交 |
|---|---|---|
| 东财数据集认外部 venue | `secidOfStock` 用 `venueOfCode` 补交易所轴：`tencent:600519` / `sse:510050` 可直接当参数（`dc42c...` → `3613a214`） | `3613a2142` |
| market 详情 tab | 删掉 `eastmoneyStockOf` 这张跨 venue 映射表，换成 `aShareParamsOf`（只回答「是不是 A 股」、原样透传 venue/ticker）；板块/研报/股东/资金流四个 tab 与 registry 可见性都改用结构化 target | `3613a2142` |
| ETF 持仓来源 | `etfHoldingsOf` 只挑数据源（东财/ FMP），不再拼 `eastmoney.*.etf` | `3613a2142` |
| 组合持仓 | `PortfolioPosition` 增加 `ticker`/`market`，`valueBook` 与账户切面投影时解析一次；自选持仓行删掉 `MARKET_SEGMENT` 词表与 `identityOf` | `9b37286eb` |
| 子插件清空 | 自选动作与动态分组不再拆 `instrumentId`；门禁**白名单清空并删掉这个概念** | `b45a2a27a` |

产物验证：`dsh-invest-market` / `-watchlist` / `-asset` 的 `build` 自检通过（子插件
不能运行期 import 核心这条约束仍然成立，结构全靠核心投影）。

仍待处理：

1. **目录 `listings`（最后一块）**：`home` 的 `aShareInstrumentOf(code, market)` 与
   `cryptoInstrumentOf(symbol)` 仍在「代码/符号 → 某 venue 的 id」。
   - `cryptoInstrumentOf` 是真正的跨源映射（CoinGecko 符号 → 币安 USDT 对），
     CoinGecko 不知道币安的交易对；要么由目录给出 listings，要么接受「可能未覆盖」。
   - `aShareInstrumentOf` 优先用行上的 `market`，缺省按代码段推。
   两条都要求「同一实体的各市场代码」这份数据，属于目录侧的 `Instrument.listings`。
2. 湖：`seriesId`（5 段）与 `instrumentKeyOf`（3 段）两套冒号身份；`parseSeriesId`
   兜底保留（`backfillSeriesIdentity` 只在打开旧库时跑一次）。

### 第五轮进展

跨源映射定案为「点开时按目录解析」（用户选的 A 案）：

| 切片 | 内容 | 提交 |
|---|---|---|
| 目录解析 | `resolveSymbolListing(symbol)`：按目录搜索行的 ticker/base 归一比较，回答「这个符号落在哪个 venue/ticker」，指数/板块行排除 | `892189098` |
| 打开标的 | `ctx.invest.openInstrument` 收到没有 venue 的符号时先解析再压页；解析不到发 `detail.resolveFailed` 通知（zh/en 文案） | `892189098` |
| 首页榜 | `cryptoInstrumentOf` 只返回裸符号；`aShareInstrumentOf` 缺 `market` 时也只返回裸代码——两处都不再拼别家 venue 的 id | `892189098` |

**门禁无白名单**：integration 包与子插件都不允许出现 `<instrumentId>.indexOf/split`，
新增任何拆法直接失败。

仍待处理（**最后一条，纯展示层**）：

- `ChartInstrument.base/quote`：审计里它原本是给票据猜 base/quote 用的，票据改成
  「按执行器清单归一匹配」后不再需要。剩下唯一的消费者是**展示**：
  `host-provider.baseAssetOf` 从 `description`/ticker 的后缀推 `syminfo.basecurrency`
  与图标 `{base}`。要彻底消掉这处形状推导，结构得从目录一路带出来：
  `CatalogRow.base/quote`（已有）→ `SymbolRow` → `VenueSymbol`（`/symbols`）→
  `ContributionSymbol` → `baseAssetOf` 优先用结构化字段。改的是展示链路，不动身份。

### 收尾（第六轮）：base/quote 也走结构

`ChartInstrument.base/quote` 最终**没有加**，改成了更上游的一步：目录行的
`base/quote` 直接带出去，展示层不再推。

- `SymbolRow` / `VenueSymbol` / `/symbols` wire 带 `base`/`quote`；`catalogRowOf`
  优先用 provider 给的值，缺省才按 ticker 推（`splitCatalogSymbol`）。
- 图表 provider 的 `baseAssetOf` / `quoteAssetOf` 优先结构化字段，旧目录行缺席时
  才退回描述/后缀推导（`syminfo.basecurrency`、图标 `{base}` 都读它）。

至此审计里的「坏味道」全部收敛或按裁定保留：

| 项 | 状态 |
|---|---|
| 从 instrument id / 标的串反解 venue / market / assetClass / base-quote | 已消除（integration 与子插件门禁零白名单） |
| 重复解析器（venue 提取、市场前缀、市场键词表、executor id、比较键） | 各收口到一处 |
| 形状猜测（`QUOTE_ASSETS`、号段表、`platform` 后缀、`USDT` 后缀） | 删除或改为读声明（目录/venue 声明表） |
| `OrderIntent` / `PortfolioPosition` / `WatchlistQuote` / `MarketApi` / 报价行 | 都带结构化字段，下游不再拆串 |
| 首页跨源映射 | 点开时按目录解析，解析不到提示未覆盖 |
| 湖的 `parseSeriesId` 兜底 | 按裁定保留（读时迁移，`backfillSeriesIdentity` 回填后自然失效） |
| `ChartInstrument.base/quote` | 不加：改为目录行带 base/quote 到展示层（见上） |

---

## 第七轮复扫（2026-12-05 晚）：收尾声明不成立

上面「全部收敛」的结论按**文档**读是完整的，按**代码**读不成立。本轮在 `b97ea4ce1`
上用 grep + 逐文件读复核了 `packages/*/src`、`packages/client`、`integrations/*/src`，
未跑测试、未改代码。结论：

1. **坏味道仍在**，而且不再是「零散几处」，而是集中在几条**结构被压回字符串的链路**上。
2. **门禁有洞**：`tests/build/provider-identity-parsing.spec.ts` 只扫 `.ts`、只认
   `instrumentId|instrument` 两个变量名、不扫核心；它绿不代表规则成立。
3. **最贵的不是解析函数，是「上游有字段、边界丢字段」**：几个公共入口把
   `venue`/`ticker`/`market` 丢掉后，下游只能拆串。

### A. 结构在边界被丢弃（P0）

| # | 位置 | 事实 | 后果 |
|---|---|---|---|
| 1 | `packages/dsh-invest/src/client/instrument/global.ts:38-48` | `targetOf()` 只复制 `instrumentId/assetClass/market/provider/name/code`，**不复制 `venue`/`ticker`**；且没有 `instrumentId` 直接返回 undefined | 调用方明明传了 `{venue,ticker}`，`instrumentDetail.open()` 仍报 `bad-args`；下游 `detailIdentityOf` 退化成拆串 |
| 2 | `packages/dsh-invest-market/src/client/pages/market-instrument-page.tsx:30-42`、`:56-61` | 页参数类型只有 `instrumentId`，`detail.create` 也只传 `instrumentId`；而核心 `invest/service.ts:442-450` 是**带着** `venue/ticker/market` 压页的 | 结构化字段在页面入口被 TypeScript 类型「合法地」丢掉，行情页 8 个详情 tab 因此全部重拆（见 A #4） |
| 3 | `packages/dsh-invest-home/src/client/discover/search.ts:216-230` | 目录行的 `venue/ticker/market` 读出来后，`market` 被塞进 React key 的 `@` 后缀，`instrumentId` 仍是 `${venue}:${ticker}`；`open()` 只传串 | 同一份结构化行被拆成「串 + 私有后缀」两种表示 |
| 4 | `packages/dsh-invest-asset/src/client/model.ts:327-340` | `quoteRowsOf()` 手里有 `position.ticker`，却只发 `{ id, venue, market }`，注释写「只给结构字段」 | 宿主 `quoteRowOf` 只能从 `id` 再拆一次；`ticker` 字段白拿不用 |
| 5 | `packages/dsh-invest/src/client/instrument/market.ts:50-60` 与 `components/instrument-detail-chart.tsx:242` | 有 `venue` 与 `ticker`，却拼 `` `${venue}:${ticker}` `` 交给 `loadDetailBars(symbol)` | `loadDetailBars` 里的 `parseDetailSymbol` 是纯往返；四段 id 还会再丢一次市场段 |
| 6 | `packages/dsh-invest/src/client/instrument/builtin/chart.tsx:31-37` | `ctx.target.venue` 就在手，换标的时仍 `ctx.target.instrumentId.indexOf(':')` 取 venue | `InstrumentDetailTarget.venue`（`instrument/types.ts:30-37`）形同虚设 |
| 7 | `packages/dsh-invest/src/client/components/instrument-detail-chart.tsx:763`、`:827` | 同一文件先按 `target?.venue ?? parsed.venue` 算过 `venue`，`:827` 的周期 effect 里又 `parseDetailSymbol(symbol)` | 同一次渲染拆两遍；`target.venue` 在 effect 里被绕过 |

### B. 同一份语法仍有多套实现（P1）

| # | 位置 | 代码 | 说明 |
|---|---|---|---|
| 8 | `packages/dsh-invest-market/src/client/instrument-link.ts:122-144`、`:231-254`、`:296-310` | `text.indexOf(':')` 拆 venue/ticker；`:245` 还 `ticker.replace(/^stock:/i,'')` | 5 个 helper 都吃 `instrumentId: string`；调用方 `registry.ts:39/47/55/63/71/79/140` 与各 tab body 手里都是 `ctx.target`（带 `venue/ticker`） |
| 9 | `packages/dsh-invest-market/src/client/detail-tabs/*` | 同一次渲染里 `when()` 与正文各拆一次 | 包内已有正例：`etfHoldingsOf(ctx.target)`、`aShareParamsOf(ctx.target)`（`:87`、`:108`），没有推广 |
| 10 | `packages/dsh-invest/src/client/components/symbol-search-panel.tsx:445-474` | `entry.ticker` 后缀（`.HK`/`.SS`）、6 位码、venue 白名单（`tencent/eastmoney/sse/...`）一起推资产类别 | 核心认识具体 provider id；`sourceAssetClass` 已是结构字段，却用 `includes()` 子串匹配 |
| 11 | `packages/dsh-invest/src/client/instrument/book-body.tsx:108-135` | `bookMarketOf` 用 `binance`/`infoway.crypto`/`ccxt.` 白名单判加密；`pairUnitsOf` 用 `/` 与 `QUOTE_SUFFIXES` 拆 base/quote | 核心里的交易所名单，违反微内核判据；`target.assetClass` 已有，缺的只是 base/quote |
| 12 | `packages/dsh-invest/src/client/chart/order-chart-model.ts:93-119` | `orderChartSymbol()` 拼 `venue:market:instrument`，`orderChartProviderKey()` 再 `indexOf(':')` 拆首段 | 同一个 `subject` 里 `venue`/`pluginId` 都是现成字段 |
| 13 | `packages/dsh-invest/src/client/chart/prediction.ts:29-32` 与 `prediction-view.ts:44-49` | 一个取**首**冒号做 venue，一个取**末**冒号做 ticker | 两套约定；`lastIndexOf` 遇到 `BINANCE:linear-usdt:BTC/USDT:USDT` 会得到 `USDT` |
| 14 | `packages/dsh-invest/src/client/chart/candle-overlay.ts:119-146`、`:555-558`、`:674` | `overlayInstrumentKey`/`venueOf`/`row.symbol.split(':')[0]` 三处 | Vela 只存字符串，属边界；但同一文件已有结构化的 `overlayKeyOf(candidate)`，两套并存 |
| 15 | `packages/dsh-invest/src/client/chart/vela-controller.ts:728-736` | `noteSymbolFacts` 用首冒号取 venue，`instrument.venue` 就是同一值 | 已知残留（Vela 要原样大小写）；把原样 venue 一并传进来即可消掉 |
| 16 | `packages/dsh-invest/src/client/detail-model.ts:38-45` | `parseDetailSymbol` 仍是公共 fallback | 函数注释自己写着「四段 id 读不出真正的 ticker」；它存在的前提就是上游丢字段 |
| 17 | `packages/dsh-invest/src/client/components/chart-page.tsx:691` | `activeInstrumentId.indexOf(':')` 校验后再 `setSymbol` | `InvestSnapshot.activeInstrumentId` 只有 `SymbolKey`，没有 `venue/ticker`（契约缺口）；`workbench` 的窗口模型同样只有 `instrumentId` |
| 18 | `packages/dsh-invest/src/client/chart/extensions.ts:388-396`；`dsh-invest-watchlist/src/client/symbol.ts:15-19` | 两处按首冒号拆 provider/ticker 再拼 | 自选文档已带 `provider/ticker/market`；`addWatchlistSymbols` 的入参是 `readonly string[]`，把结构压掉了 |
| 19 | `dsh-invest-watchlist/src/client/grouping.ts:47-78`、`:90-97`；`actions.ts:90-91`；`query.ts:127-134`；`components/watchlist-surface.tsx:1528` | venue/ticker 兜底拆串、`/^(linear\|inverse\|...)-/` 二次实现 `marketOfKey`、`USDT` 后缀去计价币、`lastIndexOf` 取代码、venue 塞进 `market` | 多数是旧文档兜底，但 `watchlist-surface.tsx:1528` 是**导入后立刻拆回** `tradingview.ts:191` 刚拼的 id（纯往返） |
| 20 | `packages/client/dsh-invest-executor-ticket/src/Ticket.tsx:128-131`、`:155-166`；`OrderBook.tsx:47-50` | `symbol.replace(/^(?:[a-z][a-z0-9-]*(?::\|\.))+/, '')` 与后缀表猜 base/quote | 与核心 `identity.ts:30` 漂移：`VENUE_ID` 允许 `_`，这条正则不允许；`TicketModel` 没有 venue/ticker/base/quote |
| 21 | `dsh-invest-home/src/client/instrument-link.ts:20-25`；`rankings/builtin.ts:53-55` | `aShareInstrumentOf` 把 `market` + `code` 拼成 `tencent:sh600519` | 行上 `ticker`/`market` 是分开的，交给 `openInstrument(instrumentId)` 又变成串 |
| 22 | `dsh-invest-market/src/client/tabs/crypto-tab.tsx:70`；`quote-tab.tsx:68`、`:94` | 写死 `binance:${symbol}USDT`、`sina:hk:<id>` | 与第五轮「只返回裸符号、由核心按目录解析」的裁定相反；`sina` 的 `hk`/`us` 是 dataset id，不是 `marketKey` |

### C. Provider 侧（P2）

| # | 位置 | 说明 |
|---|---|---|
| 23 | `integrations/dsh-invest-provider-binance/src/shared/market.ts:93-115`、`:199-237` | `splitTicker`/`withoutVenue` 是 `splitTickerMarket`/`parseInstrument` 的第二套；`marketOfTicker`/`marketOfSeries` 又让 ticker 上的市场键压过 `family`/`contract`；`:82` 的 `tickerOf` 与 `host/intent-instrument.ts:47` 拼了再拆 |
| 24 | `integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts:108`；`host/lake.ts:87-99`、`:243` | `market.split('-')` 反解析市场键（`marketOfKey` 现成）；湖写盘手拼 `venue:marketType:symbol` |
| 25 | `integrations/dsh-invest-provider-eastmoney/src/host/datasets.ts:4592-4604`、`:583-596`；`shared/descriptor.ts:101-123`；`shared/trends.ts:74-88`；`host/detail.ts:81-85` | venue/assetClass/market 由 6 位号段、`sh/sz` 前缀、venue 后缀推；`venueDeclOf(...).market` 与 `marketType` 就在旁边 |
| 26 | `integrations/dsh-invest-provider-coindesk/src/host/symbol.ts:54-59`、`:363-384`；`theblock/src/host/symbol.ts:171`、`:283-305` | `stripVenuePrefix` 自写 `VENUE_ID` 正则；`isCryptoVenue` 用 venue 白名单推 assetClass；`cryptoPlaneOf` 用 ticker 形状推 family |
| 27 | `integrations/dsh-invest-provider-futu/src/host/venue.ts:17-20`、`:43` | venue 已唯一决定市场，仍从 `700.HK` 后缀取时区 |
| 28 | `integrations/dsh-invest-provider-viben/src/client/cards/today.tsx:48-56` | 在资讯源里复制了东财的号段映射并手拼 `eastmoney.*` id |
| 29 | `integrations/dsh-invest-provider-tencent-finance/src/host/tencent-paper.ts:196-206` | `options.venue.slice('tencent.'.length)` 再和 ticker 前缀比 |
| 30 | 八份 `*SymbolOf`：`tiingo/polygon/alpaca/twelvedata/finnhub/yahoo/longbridge/futu` 各 `indexOf(':')` | 同一份「剥 `VENUE:`」复制八次；都只丢不猜，但语法一改要改八处 |

### 门禁为什么没拦住

`packages/dsh-invest/tests/build/provider-identity-parsing.spec.ts`：

- `:50` 只 yield `path.endsWith('.ts')`，**`.tsx` 全部漏扫**。因此
  `watchlist-surface.tsx:1528`、`dynamic-group-dialog.tsx:135` 这两处
  `instrumentId.indexOf(':')` 能被 `:31` 的正则命中却永远不会被扫到。
- `:31` 只认变量名 `instrumentId|instrument`；`symbol/ticker/code/raw/text/id` 一律放过，
  B/C 两类的绝大多数因此不在判据内。
- 只扫 `integrations/` 与 `packages/dsh-invest-*`，**不扫核心** `packages/dsh-invest`，
  所以 `global.ts` / `book-body.tsx` / `symbol-search-panel.tsx` 这些最该守的地方是盲区。

### 仍然缺字段的契约（修这里比修调用点小）

| 缺的字段 | 位置 | 被逼出来的解析 |
|---|---|---|
| `DetailTarget` 只有 `venue + symbol`（无 `assetClass`/`family`/`market`） | `shared/invest/manifest.ts:389-394` | `coindesk`/`theblock` 的 `isCryptoVenue`、`cryptoPlaneOf`；`binance` 的 `marketOfTicker` |
| `MarketInstrumentPageParams` / `OpenInstrumentTarget` 只有串 | `market/src/client/pages/market-instrument-page.tsx:30-42`、`market/src/client/types.ts:65-75` | A #2、#4，以及全仓 20+ 处 `openInstrument({ instrumentId: … })` |
| `instrumentDetail.open()` 接受结构却在 `targetOf` 丢掉 | `client/instrument/global.ts:38-48` | A #1，下游全部 fallback |
| 订阅帧 `SeriesKey` 的 `family` 只到 venue 级，市场轴留在 ticker 前缀 | `shared/invest/stream.ts:37-60`；`host/invest/hub/index.ts:175` | Hub 与 `binance.marketOfSeries` 都必须嗅探前缀 |
| `ChartDocument.symbol` 是派生串 | `shared/document.ts:81-99`；`host/document/shape.ts:381` | 文档每次读回都要 `symbolOfInstrument` 再在某些路径拆 |

### 建议顺序（本轮不改代码）

1. 先补 A #1/#2 的字段透传（`targetOf` 复制 `venue/ticker`；页参数与
   `OpenInstrumentTarget` 加 `venue/ticker/market`），再删 `detail-model.parseDetailSymbol`
   的调用点。这一步收益最大，因为它一次性消掉行情页 8 个 tab 的重复解析。
2. A #4：`quoteRowsOf` 直接发 `position.ticker`（宿主已经支持）。
3. A #5：`loadDetailBars` 改吃 `{ venue, ticker, market }`。
4. 门禁补 `.tsx`、扩大变量名、加核心白名单；先让它对现有代码**红**，再逐条修。
5. 最后才动 provider（binance/eastmoney/coindesk/theblock）；它们的 B/C 多数是
   上游契约缺字段的症状，先补字段能少改一半。

---

## 第八轮：按「上游结构直传」落地（2026-12-05）

方向修正：下游不再「解析得更准」，而是把结构传到下游。落地顺序与结果：

| 改动 | 结果 |
|---|---|
| `DetailQuery` / `DetailTarget` / `DetailSelectionRef` 带 `assetClass/market/family` | 详情客户端、宿主路由、service、provider 候选选择全链路透传 |
| binance `detail.ts` 的 `endpointsOf` | 只读 `query.market/family`；`marketOfKey(market).contract.margin === 'inverse'` 才走 COIN-M |
| `Hub.subscribe` | 不再从 ticker 前缀反推市场；直接用 `series.family/contract` |
| `HostProvider.subscribe` | 发裸 ticker，市场轴走 `family/contract` |
| binance `shared/market.ts` | **删除** `splitTicker` / `withoutVenue` / `marketOfTicker` / `tickerOf`；`upstreamSymbolOf` 只吃 `{symbol, contract}`；`marketOfSeries` 只读 `family/contract` |
| binance 目录行 | `ticker` 不再带市场键前缀，市场写在 `VenueSymbol.market` |
| `instrumentIdOf` | 契约加可选 `market`，宿主 `/instrument` 接受 `?market=`，binance 按结构折交易面 |
| 客户端 | 删除 `chart-avatar.tickerOf`、`symbol-search-picker.tickerOf`、`symbol-labels` 的 `bareTickerOf`；改成读 `instrument.ticker` / `entry.ticker` / `data.resolve().ticker` |

门禁基线剩 13 条，全部是明确的边界：用户手输、TradingView 导入、Vela 只回传字符串的缓存/显示兜底、`venue-market` 的市场前缀收口、`catalog.splitCatalogSymbol` 的 base/quote 归一化、`identity.ts` 本身。基线每条都带 `reason`。

仍保留的边界（不在「结构直传」范围内）：Vela 的 `symbol` 串仍可能带市场段，但只在 `HostProvider` 入口按 facts 或 `splitTickerMarket` 拆一次；图表文档同时保存 `instrument.market`。provider 自己的上游符号语法（ccxt `BTC/USDT:USDT`、DAPI `BTCUSD_PERP`）不在此列。

---

## 第九轮复扫（2026-12-05 夜，HEAD `d68dfcd56`）：剩下的是 8 条链路

**口径**：`packages/*/src`、`packages/client/*/src`、`integrations/*/src`、`apps/*/src`，
不含 `tests/`、`lib/`、`dist/`。判据是「上游已有结构化字段、或已有唯一解析入口，下游
仍从串里取身份」。用户/agent 第一次输入、HTTP 与动作 wire、Vela 的 `symbol` 串、
provider 自己的上游符号语法（ccxt `BTC/USDT:USDT`、新浪 `sh600519`）、持久化读时迁移、
路由/卡/列等复合键，都不算。

**数字（这次没有只看"有没有调用解析器"）**：

| 指标 | 数量 |
|---|---|
| `parseInstrument` / `parseInstrumentRef` 直接调用 | 48（核心 38、provider 10） |
| 手写冒号拆解（`indexOf/split/lastIndexOf(':')`） | 56 行；核心与应用层约 17 行，其余是 provider 上游语法与 executor id |
| `marketOfKey` | 17（这是 `marketKey()` 的规范逆运算，**多数合法**，不要一起删） |
| 形状表 | base/quote 后缀 3 张、A 股代码段 3 处、venue 白名单 2 份 |
| 静态门禁命中 | **0** |

最后一行是这次复扫最该注意的事实：`tests/build/provider-identity-parsing.spec.ts` 的
正则只认 `<instrumentId|instrument>.indexOf/split`，所以它绿不代表语法收口 ——
同样的身份正在被 `symbol` / `ticker` / `raw` / `text` / `code` / `providerId` 这些变量名
拆，至少 20 处。**判据要按"解析发生在哪"来定，不能按变量名来定。**

### A. 结构在边界被压回串（P1，会改变行为）

| # | 位置 | 事实 | 上游已有的结构 | 影响 |
|---|---|---|---|---|
| 1 | `host/quotes/service.ts:283` + `host/quotes/ticker-aggregator.ts:38`、`:54`、`:125` | 兜底把 `pending`（`Set<id>`）交给 `aggregator.read(ids)`，`targetOf(id)` 再 `parseInstrument` | 同函数里 `unique: QuoteReadRow[]` 带着 `venue/ticker/market`；`TickerTarget` 也已经是结构 | **`venue:market:ticker` 的 id 在兜底路径会把市场段当成 ticker 的一部分**（`parseInstrument` 不剥市场键，facet 路径用的是 `row.ticker`）。同一行报价在两条路径上问的不是同一只标的 |
| 2 | `host/invest/routes.ts:89-103`、`:212`、`:267` + `host/invest/router.ts:269-274`、`:284-287`、`:971`、`:1007`、`:1055` | `/router/quote` 与 `/router/coverage` 用 `instrumentOf()` 把 `venue+ticker+market` 拼成串；`QuoteRequest` / `CoverageRequest` 只有 `instrument: string`，router 再 `parseInstrument` | `SeriesQuery`（`router.ts:230-246`）**已经有** `venue/ticker/market`，`/router/query` 是直传的 | 同类请求两条路：query 用结构、quote/coverage 绕一圈串。多市场标的上 `market` 只能留在前缀里 |
| 3 | `client/detail-model.ts:45`、`:60-70`；`client/components/instrument-detail-chart.tsx:342`、`:767`；`client/instrument/builtin/chart.tsx:24-31` | 有 `target.venue/ticker` 时仍 `parseDetailSymbol(target.instrumentId)` / `parseInstrumentRef(target.instrumentId)` 兜底 | `InstrumentDetailTarget` 从 `instrument/global.ts:39-70` 起就复制了 `venue/ticker/market` | 只给 id 的旧调用方与给结构的调用方对四段 id 得到不同 ticker；`nextSymbolFor` 还把结构再压回串交给 `openSymbol`，下游重新拆 |
| 4 | `packages/dsh-invest-market/src/client/instrument-link.ts:88`、`:308`；`detail-tabs/registry.ts:55`、`:63` | `worldIndexIdOf(instrumentId)` / `globalIdOf(instrumentId)` 用正则从 id 里取 dataset 参数，调用点传的是 `ctx.target.instrumentId` | `ctx.target.venue` / `ctx.target.ticker` 就在手（同一个 `InstrumentTargetLike`） | 应用包在核心之外又维护了一套 id 语法；venue 改名/加市场段就断 |
| 5 | `packages/dsh-invest-market/src/client/instrument-link.ts:109`、`:137-144`、`:166-178`、`:181-199`、`:211-224`、`:340-341`；`components/etf-detail-hero.tsx:39` | 6 位代码段推交易所（`5`→sh、`1`→sz、`4/8`→bj、`11/12`→东财沪深）、venue 白名单判 A 股 | 行上常有 `market` / `exchange`；详情 target 有 `assetClass` | 与第五轮"点开时按目录解析"的裁定相反：这里仍在"代码 → 另一家 venue 的 id" |
| 6 | `packages/client/dsh-invest-executor-ticket/src/Ticket.tsx:128-131`、`:158-166`；`OrderBook.tsx:48-51` | `displayInstrument` 自写 venue 前缀正则（比 `identity.VENUE_ID` 窄，不允许 `_`）；`unitOf` 用 6 个后缀猜 base/quote | `ActionCapabilities.instruments` 只有 `{symbol,label}`（见 D3） | 票据是下单入口，标的显示单位与 base/quote 都靠猜；正则与核心已经漂移 |
| 7 | `client/chart/order-chart-model.ts:94-127` | `VENUE_PREFIX` + `parseInstrumentRef(subject.instrument)`；其实 `subject.venue/pluginId/marketType` 都是现成字段 | `OrderChartSubject`（`executor-session-ui/src/views.tsx:23-30`）自带 `venue/pluginId/marketType` | 同一份身份两种来源；`VENUE_PREFIX` 是第三份 venue 语法 |
| 8 | `integrations/dsh-invest-provider-binance/src/host/intent-instrument.ts:47-51` + `shared/market.ts:127-134` + `binance-rest.ts:78-86` | `intentTickerOf` 把结构重新拼成 `market:ticker`，`binanceSymbol`/`upstreamSymbolOf` 再 `split(':')` 拆回来 | `intent.instrument`（`OrderIntentBase.instrument`）已经是 `{venue, market?, ticker}` | 下单链路里的纯往返；`binance-futures.ts:337` 甚至绕过 `intent.instrument` 直接 `binanceSymbol(intent.instrumentId)` |

### B. 同一份语法仍有多套实现（P2，维护风险）

| 位置 | 实现 | 说明 |
|---|---|---|
| `client/chart/prediction.ts:29-32`；`candle-overlay.ts:549`；`chart-page.tsx:310` | `venueOfChartSymbol` / `venueOf` / `venueOfSymbol` | 三份"首冒号取 venue"。Vela 边界可以留，但应只留一份 |
| `client/chart/candle-overlay.ts:132-146`、`:549`、`:665` | `overlayInstrumentKey` 解析串，旁边已有 `overlayKeyOf(candidate)` | 候选本身带 `venue/ticker`；同一文件两套口径 |
| `client/chart/vela-controller.ts:337`、`:363`、`:730`、`:755` | `barKeysFor` / `historyKeysFor` / `noteSymbolFacts` / `applySymbol` 四次 `indexOf(':')` | 前三处的结构化身份在 `knownInstruments` / `instrument` 里；`noteSymbolFacts` 是已知的 Vela 大小写边界 |
| `client/chart/extensions.ts:336`、`:391` | 自选侧栏读时迁移 + `watchlistTargetsOf(string[])` | 读时迁移合法；写入口把结构压成 `string[]` 是接口选择，不是必需 |
| `shared/invest/catalog.ts:406-445` | `splitCatalogSymbol` 的 base/quote 后缀表 | 目录 ingest 归一化（合法），但它是第 3 张报价后缀表；`CatalogRow.base/quote` 有值时不该再走 |
| `host/trading/position-ledger.ts:66-74` | `compactInstrument` / `expandInstrument` 的 `USDT|USDC|BUSD|USD` 后缀 | 旧 CSV 读时迁移；新行不再压缩，注释已写明 |
| `integrations/dsh-invest-provider-coindesk/src/host/symbol.ts:41`；`theblock/src/host/symbol.ts:33` | `VENUE_PREFIX = /^[A-Za-z][A-Za-z0-9_.-]{0,31}:/` | `identity.VENUE_ID` 的复制件；语法一改要改两处 |
| `packages/client/dsh-invest-executor-action-ui/src/describe.ts:77` | `executorId.split(':')` | 旧事件兜底；`parseExecutorId` 在核心，UI 包不能 value-import，属于已知跨包约束 |

### C. 按形状猜身份（P2/P3）

| 位置 | 猜什么 | 备注 |
|---|---|---|
| `client/instrument/book-body.tsx:65`、`:113-130` | 盘口表头的 base/quote（`QUOTE_SUFFIXES`） | `assetClass` 已经是结构字段；缺的只是 base/quote（见 D4） |
| `client/executor-depth.ts:32` | `marketIdentityOfTicker(instrument) ?? marketOfKey(market)` — **串压过结构** | 调用方 `bookQueryOf(venue, instrument, market)` 已经把执行器的 `marketType` 传进来了；应改为显式优先 |
| `packages/dsh-invest-watchlist/src/client/grouping.ts:84-97` | crypto 的 `USDT|USDC|USD` 后缀折价 | 已由 venue 投影的 `assetClass` 把门（合法），但仍是形状规则 |
| `packages/dsh-invest-watchlist/src/client/positions.ts:105-106` | `instrumentId.startsWith(venue + ':')` 判断"是否已带场所" | `position.venue` 已给出场所；这个判断只影响 `quoteId` 拼法 |
| `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx:2008` | 从 `providerId`（`<plugin>:<local>`）取本地段当数据源名 | 显示层；`quote.market` 当"数据源"用本身也是语义错位 |
| `integrations/dsh-invest-provider-coindesk/src/host/symbol.ts:329-370`；`theblock/src/host/symbol.ts:283` | `isCryptoVenue` 的 venue 白名单 | 详情 `query.assetClass` 已经直传；白名单只在 `assetClass === undefined` 时兜底 |
| `integrations/dsh-invest-provider-eastmoney/src/host/datasets.ts:2112`、`:4603`；`detail.ts:619` | 6 位号段推沪深 | provider 自己的代码规则（可留），但 `venueDeclOf(...).market` 就在旁边时不该再猜 |
| `integrations/dsh-invest-provider-sina/src/host/datasets.ts:405`、`:751`；`tencent-finance/src/host/ticks-dataset.ts:35-40`；`futu/src/host/venue.ts:17-20` | `sh/sz/bj`、`.HK` 后缀 | 上游符号语法，属于 provider 协议知识，按 AGENTS.md 留在包内 |

### D. 契约缺口（修这里比修调用点便宜）

| # | 缺的字段 | 位置 | 被逼出来的解析 |
|---|---|---|---|
| 1 | `QuoteRequest` / `CoverageRequest` 没有 `venue/ticker/market` | `host/invest/router.ts:269-274`、`:284-287` | A2 的"结构 → 串 → 解析" |
| 2 | `TickerAggregator.read(ids: string[])` 不收结构 | `host/quotes/ticker-aggregator.ts:37-39` | A1 的兜底重拆（接口已经有 `TickerTarget`） |
| 3 | `ActionCapabilities.instruments` 只有 `{symbol,label}` | `packages/api/dsh-invest-executor-api/src/view.ts:29` | 票据 `displayInstrument` / `unitOf`（A6） |
| 4 | `InstrumentDetailTarget` 没有 `base/quote` | `client/instrument/types.ts:22-47` | 盘口表头猜币种（C） |
| 5 | `HoldingView` / `RestingOrder` 没有结构化 `instrument` | `shared/trading/types.ts:650-663`、`:577-600` | `instrumentKeyOf`（`:518`）与 `runtime.ts:446`、`triggers.ts:114`、`binance-futures.ts:506` 都只能拿串比/拆 |
| 6 | `CanvasCardProps.openInstrument(instrumentId: string)` | `packages/dsh-invest-canvas/src/client/card-contract.ts:128` | canvas 卡片无法把一个结构化标的交给详情面（只能先拼串） |
| 7 | `OrderChartSubject.instrument` 是串 | `executor-session-ui/src/views.tsx:23-30` | A7；同结构里其实已经有 `venue/marketType`，先补的是"用它们"而不是加字段 |

### E. 门禁为什么还是绿的

`packages/dsh-invest/tests/build/provider-identity-parsing.spec.ts`：

- `:31` 的判据是 `\b(instrumentId|instrument)\s*\.\s*(indexOf|split|lastIndexOf)\(`。
  当前全仓命中 **0**；而 `symbol` / `ticker` / `raw` / `text` / `code` / `providerId`
  上的拆解（`candle-overlay.ts:134`、`book-body.tsx:115`、`Ticket.tsx:130`、
  `watchlist-surface.tsx:2008`、`describe.ts:77` 等）一条都不在判据内。
- `:50` 只收 `.ts`，`.tsx` 不进扫描。
- 只扫 `integrations/` 与 `packages/dsh-invest-*`，不扫核心 `packages/dsh-invest`，
  所以 A3/A1 这些最该守的地方是盲区。

建议把判据改成**反向白名单**：除 `shared/invest/identity.ts`、`venue-market.ts` 的
`marketIdentityOfTicker/tickerWithoutMarket`、Vela 入口（`host-provider.ts`）、
读时迁移（`watchlist/shape.ts`、`lake/paths.ts`）与各 provider 自己的 `symbol.ts` 外，
源码里出现 `indexOf(':')` / `split(':')` / `lastIndexOf(':')` 一律失败；
`.tsx` 与核心包都纳入。这样它才对现有代码**红**，而不是继续绿。

### F. 建议顺序（本轮不改代码）

1. **A1**：`TickerAggregator.read` 改收 `TickerTarget[]`（或 `QuoteReadRow[]`），删
   `targetOf` 的兜底解析。这是唯一一条会算错标的的。
2. **A2**：`QuoteRequest` / `CoverageRequest` 补 `venue/ticker/market`，让
   `/router/quote`、`/router/coverage` 与 `/router/query` 走同一条结构直传。
3. **A3**：三处详情 fallback 改成"有 `venue/ticker` 就不解析"，并把
   `nextSymbolFor` 改成返回结构（或接受结构）。
4. **A8**：binance 下单链路按 `intent.instrument` 折上游 symbol，删 `intentTickerOf`
   的重新拼串。
5. **D3/D4**：票据与盘口的 base/quote 走结构（`ActionCapabilities` 与详情 target
   各补两个字段），之后 C 的两张后缀表才能删。
6. **E**：门禁改成反向白名单，先让它红。
7. 应用层 A4/A5 随目录 `listings` 的落地一起收（与第五轮同一条裁定）。

`marketOfKey` 的 17 处调用**不要**一起删：它读的是 `marketKey()` 写出来的规范键，
是唯一合法的逆运算；该删的是"从 `instrumentId` 里拆出市场键"的那些调用。

---

## 第十轮复扫（2026-12-05 深夜，HEAD `355bce5dd`）

**口径**同第九轮；**方法**是 `node scripts/identity-parsing.mjs`（冒号门禁 + 解析器
按调用点白名单）加一组第九轮没用过的判据：正则 / 号段表 / 模板拼串 / `startsWith`
上推 venue·assetClass·base-quote。只读，不改代码。

### 0. 结论

1. **冒号拆解已经收口**。`packages/**/src` + `integrations/**/src` 共 57 行
   `split(':')/indexOf(':')`：46 处是白名单里的规范解析器调用（9 类边界），冒号基线
   12 条全部是裁定内边界，门禁绿。**这一步不要再当成主要问题**。
2. **坏味道换了副面孔**：**正则与号段表**推身份（门禁完全看不见），以及**入口只收串**
   把上游结构压回去。
3. **assetClass 基本已声明化**：`client/instrument/resolution.ts:174-221` 是
   target → venue 投影 → catalog，不再从 ticker 猜。只剩 coindesk/theblock 的
   venue 白名单兜底（B7/B8）。

### A. 入口只收串：上游有结构，下游只能拆（P1）

| # | 位置 | 事实 | 上游已有 |
|---|---|---|---|
| A1 | `src/host/trading/risk.ts:174-179`（工作区改动，未提交） | 白名单比较时 `symbolOf()` 用 `indexOf(':')` 切 `intent.instrumentId` | `OrderIntentBase.instrument`（`shared/trading/types.ts:440`）带 `ticker` |
| A2 | `packages/dsh-invest-market/src/client/detail-tabs/registry.ts:55`、`:63`；`global-quote.tsx:125`；`world-quote.tsx:86` | `globalIdOf(ctx.target.instrumentId)` / `worldIndexIdOf(...)` 用正则从 id 取 dataset 参数 | `ctx.target.venue/ticker` 就在同一个 `InstrumentTargetLike` 上 |
| A3 | 行情模块与 tab 的 `onOpenInstrument({ instrumentId: … })`：`modules/movers.tsx:61`、`capital-flow:46`、`limit-up:111`、`lhb:104`、`margin:89`、`hotspots:59`、`hot-sectors:45`；`tabs/a-share-tab.tsx:229`、`quote-tab:68`、`:94`；`detail-tabs/index-constituents:59`、`etf-holdings:46`、`:56` | 行上 `ticker`/`code` 是分开的，却拼成 `tencent:${ticker}` / `eastmoney.board:${code}` 再交出去 | `OpenInstrumentTarget`（`market/src/client/types.ts:65-80`）已经收 `venue/ticker/market` |
| A4 | `src/client/components/chart-page.tsx:688` | 自选 → 图表的同步只拿 `activeInstrumentId` 再 `setSymbol(串)` | `InvestSnapshot` 只有 `activeInstrumentId: SymbolKey`（`invest/types.ts:135`），无 venue/ticker —— 契约缺口 |
| A5 | `src/client/instrument/book-body.tsx:114-131` | `pairUnitsOf()` 用 `/` 与 `QUOTE_SUFFIXES` 拆 base/quote | `target.assetClass` 已是结构字段；`base/quote` 在目录行有，到不了详情 target |
| A6 | `packages/client/dsh-invest-executor-ticket/src/Ticket.tsx:128-131`、`:155-166`；`OrderBook.tsx:48-51`；`src/client/components/executor-order-chart.tsx:28` | 四份「去 venue 前缀」正则 + 后缀猜计价币；`Ticket.tsx` 的正则比 `identity.VENUE_ID` 窄（不允许 `_`） | `ActionCapabilities.instruments` 只有 `{symbol,label}`；`TicketModel` 无 venue/ticker/base/quote |
| A7 | `src/client/symbol-catalog.ts:330-332` | `listingKey()` 在归一化时剥 `^(SH|SZ|BJ)`，即假定前缀是交易所 | 排行行只有裸代码 —— 这里靠目录兜底，属低危 |

### B. 按字符形状猜身份（P2，门禁盲区）

| # | 位置 | 猜什么 |
|---|---|---|
| B1 | `packages/dsh-invest-market/src/client/instrument-link.ts:111`、`:169`、`:191-195`、`:296`、`:339-341` | 6 位代码段 → 交易所 / ETF / 转债（`5`→sh、`1`→sz、`4/8`→bj、`6/9`→sh、`11/12`→沪/深、`5`/`15`/`16`/`18`→etf） |
| B2 | `packages/dsh-invest-market/src/client/components/etf-detail-hero.tsx:39` | `exchangeOf()` 复用同一张号段表 |
| B3 | `integrations/dsh-invest-provider-coindesk/src/host/symbol.ts:339`、`:357-370`（`isCryptoVenue`、`cryptoPlaneOf`）；`host/detail.ts:268` | 用 venue 白名单推 assetClass，用 ticker 形状推 family；`query.assetClass` 只在 `undefined` 时才退到这里 |
| B4 | `integrations/dsh-invest-provider-theblock/src/host/symbol.ts:283`、`:299`；`host/detail.ts:211-224` | 同 B3 |
| B5 | `integrations/dsh-invest-provider-eastmoney/src/host/detail.ts:59-66`、`:619`；`host/datasets.ts:2007`、`:2112`、`:2194`、`:2789`、`:4603`；`shared/trends.ts:86` | `sh/sz` 前缀与号段推沪深北、`marketOfVenue` 旁边仍留号段兜底 |
| B6 | `integrations/dsh-invest-provider-sina/src/host/datasets.ts:401-405`、`:751`、`:1384`；`shared/stock.ts:59` | `sh/sz/bj` 前缀补全与市场号 |
| B7 | `integrations/dsh-invest-provider-tencent-finance/src/host/ticks-dataset.ts:35`、`:40`；`host/datasets.ts:558`；`host/tencent-paper.ts:288-289`；`host/symbol.ts:56` | 前缀判指数/北交所、按代码段给涨跌停幅度 |
| B8 | `integrations/dsh-invest-provider-tushare/src/host/datasets.ts:469`；`integrations/dsh-invest-provider-viben/src/client/cards/today.tsx:50`；`integrations/dsh-invest-provider-infoway/src/host/symbol.ts:52` | 号段拼 `SH/SZ`、复制东财号段表拼 `eastmoney.*` id |
| B9 | base/quote 后缀表共 8 处：`book-body.tsx:65`；`catalog.ts:427`；`watchlist/grouping.ts:95`；`coingecko/symbol.ts:42`；`binance/shared/market.ts:65`；`binance/host/detail.ts:132`；`coindesk/symbol.ts:27`；`theblock/shared/descriptor.ts:109`；`ccxt/host/executors.ts:37` | ticker 后缀推计价币（`USDT/USDC/…`） |

**这 31 行号段判据与 16 行 `sh/sz/bj` 前缀判据，旧的冒号门禁一条都不扫**：它的
`CORE_OP` / `INSTRUMENT_SPLIT` 只认 `instrumentId|instrument|symbol|ticker|code|
raw|text` 上的 `indexOf/split(':')`，`parseInstrument*` 走另一条按行白名单。
（第十一轮已补 `--shapes` 判据，见 §F.5；provider 的 host 侧按微内核判据仍排除。）

### C. 同一份语法的多份实现（P2，维护面）

| 职责 | 现有多份 |
|---|---|
| 剥 venue 前缀 | `identity.VENUE_ID`；`Ticket.tsx:130`；`OrderBook.tsx:49`；`executor-order-chart.tsx:28`；`chart/host-provider.ts:437`；`coindesk/symbol.ts:41`；`theblock/symbol.ts:33`；再加 8 个 provider 的 `symbol.ts` 各一份 `indexOf(':')`（tiingo / polygon / alpaca / twelvedata / finnhub / yahoo / longbridge / futu） |
| 市场前缀剥离 | `identity.splitTickerMarket`；`client/chart/venue-market.ts:95`、`:110`；`order-chart-model.ts:94` 的 `VENUE_PREFIX` |
| 市场键词表 | `identity.marketOfKey`；`watchlist/grouping.ts:76-79` 的 family 映射；`ccxt/shared/manifest.ts:134`、`host/lake.ts` 的 `market.split('-')`；`lake/paths.ts:91` 的 5 段 id |
| executor id | `parseExecutorId`；`execution-kind.ts:16` 的 `marketType.split(':')`；`describe.ts:77` 的 `split(':')` |

### D. 契约缺字段（修这里比修调用点小）

| 缺的字段 | 位置 | 被逼出来的解析 |
|---|---|---|
| `InvestSnapshot` 的 venue/ticker | `client/invest/types.ts:135`、`:163`、`:173` | A4 |
| `ActionCapabilities.instruments` 的 venue/ticker/base/quote | `packages/api/dsh-invest-executor-api/src/view.ts:29` | A6 |
| `TicketModel` 的 venue/ticker/base/quote | `executor-ticket` 的 model | A6 |
| `HoldingView` / `RestingOrder` 的结构化 instrument | `shared/trading/types.ts:578-600`、`:651-663` | `instrumentKeyOf`（`:519`）与 runtime 的串比较 |
| `OrderChartSubject.instrument` 的结构 | `executor-session-ui/src/views.tsx:23-30` | `order-chart-model.ts:109` 的 `parseInstrumentRef` |

### E. 仍然不算坏味道（沿用前九轮裁定）

用户/agent 手输、TradingView 导入、Vela 的 `symbol` 串（`venue-market.ts`、
`vela-controller.ts`、`host-provider.ts`）、旧持久化读时迁移（`watchlist/shape.ts`、
`lake/paths.ts`）、provider 自己的上游符号语法（ccxt `BTC/USDT:USDT`、DAPI
`BTCUSD_PERP`、新浪 `sh600519`、长桥 `700.HK`）、以及路由/卡/列/executor id
这类复合键。

### F. 建议顺序（本轮不改代码）

1. **A1**：`risk.ts` 改 `intent.instrument?.ticker ?? parseInstrumentRef(...)`。这是
   工作区里新增的一处，正好是「上游有结构、下游又拆」的样板。
2. **A2/A3**：detail tab 的 helper 改吃 `ctx.target`；`onOpenInstrument` 补
   `venue/ticker` —— 两处都只是把已有字段传下去，不改 wire。
3. **A5/A6**：base/quote 从目录行带进 `InstrumentDetailTarget` 与票据 wire，之后
   B9 的 8 张后缀表才能删。
4. **B3/B4**：coindesk/theblock 的 assetClass 缺省改读 venue 声明的 `assetClass`，
   白名单只留作最后的兜底或直接删。
5. **门禁**：已扩到「正则/号段表」。`scripts/identity-parsing.mjs` 新增
   `--shapes` 判据与 `scripts/identity-shape-baseline.json`（12 条，全部是 B1-B9
   的存量）。默认只拦新增；`integrations/*/src/host` 按微内核判据排除，只扫
   `packages/**`、`apps/**` 与 `integrations/*/src/client`。模板拼串还没进判据，
   B1-B9 消掉后应把 baseline 清零。
6. **B5-B8**：provider 内部的号段表属于上游协议知识，可留；但
   `venueDeclOf(...).market` / `marketOfVenue` 就在旁边时不该再猜。

---

## 第十一轮复扫（2026-12-07，HEAD `b2144b6a0`）：`parseInstrumentRef` / `instrumentSymbolOf`

**口径**沿用第十轮；**范围**这两个函数的全部调用点，再顺着它们的产物找下游。
**方法**：逐个看调用点的上游是否已有结构字段，以及产物被谁当身份用。

### 0. 结论

1. **解析侧已经收口**。`parseInstrumentRef` 7 处外部调用、`parseInstrument` 7 处，全部落在
   第十轮裁定过的边界（HTTP / agent 动作 / Vela / 手输 / 会话 header / 旧串入口）。
   `node scripts/identity-parsing.mjs` 绿；冒号基线 6 条、形状基线 13 条。
2. **瓶颈换到了序列化侧**。`instrumentSymbolOf` 的 10 个调用点里，3 处给报价面、2 处给
   窗口/联动位、2 处给详情 target、3 处给 report payload。产物一旦落进字段，下游只剩串
   可用。
3. **同一份语法的手写副本没有减少**。至少 13 个文件在拼 `venue[:market]:ticker`；键有
   4 套规范化规则；2 处在解析之后用正则把原始大小写找回来。

### A. 调用点

**`parseInstrumentRef`（7 处外部调用）**

| 位置 | 输入来源 | 判定 |
|---|---|---|
| `packages/dsh-invest/src/shared/invest/identity.ts:251` | 自身实现 | 唯一语法 |
| `packages/dsh-invest/src/host/invest/http-input.ts:28` | URL 查询参数 `instrument` | 边界；`venue/ticker/market` 优先，串只作旧参数兜底 |
| `packages/dsh-invest/src/host/charts/actions.ts:367` | agent 动作 `symbol` | 边界 |
| `packages/dsh-invest/src/host/trading/session-instrument.ts:29` | 会话 header 字符串 | **内部往返**，见 B1 |
| `packages/dsh-invest/src/client/chart/vela-symbol.ts:16`、`:33`、`:48` | Vela 回传的串 | 边界；三个导出函数都是「图里没有结构时」的兜底 |
| `packages/dsh-invest-canvas/src/client/cards/target.ts:27` | 编辑框草稿 | 边界；配置里只存结构 |

**`parseInstrument`（7）**

| 位置 | 判定 |
|---|---|
| `packages/dsh-invest/src/host/invest/directory.ts:244`、`:252`、`:266` | 旧串入口：`resolveInstrument` / `resolveHistory` / `resolveHistoryCandidates` 仍只收串 |
| `packages/dsh-invest/src/host/invest/router.ts:210`、`:516`、`:530` | 旧串入口的最小兜底；`instrumentOfTarget` 会先把结构拼回串（B2） |
| `packages/dsh-invest/src/client/chart/prediction.ts:32` | Vela 串取 venue，只读 |

**`instrumentSymbolOf`（10）**

| 位置 | 产物去向 | 判定 |
|---|---|---|
| `packages/dsh-invest/src/host/quotes/service.ts:194`、`:240`、`:318` | `QuoteTarget.instrumentId`、请求集合、回包对账 | **契约缺字段**，见 B3 |
| `packages/dsh-invest/src/client/invest/service.ts:239`、`:414` | `displayedInstrument` 的返回值、`InvestWindow.instrumentId` | 见 B5 |
| `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx:1398`、`:1423` | `InstrumentDetailTarget.instrumentId` | 见 B4 |
| `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx:1800`、`:2779`；`packages/dsh-invest/src/client/chart/extensions.ts:1395` | report 的 `instrument` 字段 | wire；本仓没有消费方（事件名只在发送侧出现） |

### B. 发现

**B1 会话 header 的写-读对（P1）**
`packages/dsh-invest/src/host/trading/executor-session-create.ts:65` 用
`sessionInstrumentTextOf` 写成 `TICKER` / `MARKET:TICKER`；
`executor-session-market.ts:107` 用 `sessionInstrumentOf` 读回来。三个问题：

- 串里不存 venue，读时一律用账户 venue。跨 venue 的清单被静默归到账户的 venue。
- `session-instrument.ts:36` 用 `marketOfKey(parsed.venue)` 判断第一段是市场还是 venue，
  按词表猜身份；venue id 恰好叫 `spot` / `fund` / `margin` 时会被当成市场。
- 订阅键另写一套：`executor-session-market.ts:78` 是 `venue|market|ticker|timeframe`，
  与 `instrumentRefKey` 的 NUL 不同。

**B2 Router 自己拼串再交给目录拆（P1）**
`packages/dsh-invest/src/host/invest/router.ts:156-164` 的 `instrumentOfTarget` 在结构化
字段齐全时仍会拼出 `venue:market:ticker`；`resolveSeriesOf`（`:515`）再交给
`directory.resolveInstrument` / `resolveHistory`，`directory.ts:244/252/266` 用
`parseInstrument` 拆回来。`SeriesQuery` 同时保留 `instrument?: string` 与
`venue/ticker/market`（`router.ts:232-239`）。结构化分支已经存在，但拼串在函数入口
无条件执行。

**B3 报价行只带串（P1）**
`packages/dsh-invest/src/shared/invest/quote.ts:104` 的 `QuoteRow` 只有 `instrumentId`；
请求侧的 `QuoteTarget` 同时有 `venue/ticker/market`（`:82-91`）。于是 host 先拼
（`quotes/service.ts:194`），provider 原样回填
（`integrations/dsh-invest-provider-binance/src/shared/manifest.ts:318/344`、
`integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts:491/520`），host 再按字符串
对账（`quotes/service.ts:350`）。报价行的身份本来就可以直传结构。

**B4 详情页面键由调用方各拼各的（P2）**
`packages/dsh-invest/src/client/instrument/types.ts:22-42` 让 `instrumentId` 可选、
`DetailTarget` 里必有；`target.ts:24` 兜底 `?? ticker`。生产者写法不一致：
`invest/service.ts:459` 用 `ticker`；`instrument/builtin/chart.tsx:29` 用 `ref.ticker`；
`watchlist-surface.tsx:1398` 用 `venue:market:ticker`；
`client/components/chart-avatar.ts:60` 用 `venue:ticker`。同一个
`binance:spot:BTCUSDT` 可能得到 `BTCUSDT` / `binance:BTCUSDT` /
`binance:spot:BTCUSDT` 三个页面键。页面栈的 entry id 与它无关（`invest/pages.ts:142`），
用到它的是持久化、telemetry 与 `data-symbol`。

**B5 窗口模型同时存结构和串（P2）**
`packages/dsh-invest/src/client/invest/types.ts:126` 的 `InvestWindow.instrumentId` 由
`openWindow` 用 `instrumentSymbolOf` 写入（`invest/service.ts:414`）；同一快照里
`activeInstrument` 已经是结构（`invest/types.ts:156`）。`displayedInstrument`
（`invest/service.ts:235-241`）又把两者折成一个串返回。

**B6 序列化副本（P2）**
同一语法在这些地方各写一遍：
`packages/dsh-invest-canvas/src/client/cards/target.ts:65`、
`packages/dsh-invest/src/host/invest/router.ts:163`、
`packages/dsh-invest/src/index.ts:2405`、
`packages/dsh-invest/src/client/chart/candle-overlay.ts:131`、
`packages/dsh-invest/src/client/chart/vela-controller.ts:778`、
`packages/dsh-invest/src/host/trading/session-instrument.ts:51`、
`packages/dsh-invest/src/client/components/chart-avatar.ts:60`、
`packages/dsh-invest/src/client/components/chart-page.tsx:2028`、
`packages/dsh-invest-home/src/client/discover/search.ts:222`、
`packages/dsh-invest-market/src/client/detail-tabs/related-etfs.tsx:56`、
`integrations/dsh-invest-provider-viben/src/client/cards/today.tsx:55`、
`integrations/dsh-invest-provider-sina/src/client/rankings.ts:72`、
`integrations/dsh-invest-provider-eastmoney/src/client/rankings.ts:72`。
规范化也不一致：`instrumentSymbolOf` 原样保留大小写；`velaSymbolOf` 按 Vela 的约束丢
market；`sessionInstrumentTextOf` 丢 venue；`vela-controller.ts:778` 用
`providerOfSymbol` 的原始大小写重建；`index.ts:2405` 在路由层再拼一次。

**B7 对齐键 4 套（P2）**

| 键 | 位置 | 规范化 |
|---|---|---|
| `instrumentRefKey` | `identity.ts:297` | NUL 分隔，venue/market 小写，ticker 原样 |
| `overlayInstrumentKey` | `client/chart/candle-overlay.ts:126` | 冒号分隔，ticker 大写并剥市场段 |
| `instrumentKeyOf` | `shared/trading/types.ts:519` | NUL 分隔，ticker 去非字母数字并大写 |
| 会话订阅键 | `host/trading/executor-session-market.ts:78` | 竖线分隔 |

同一只标的在四个子系统里四个键，跨子系统对账前必须先统一。

**B8 解析完再用正则补回（P2）**
`packages/dsh-invest/src/client/chart/order-chart-model.ts:94/110`：
`parseInstrumentRef` 把 venue 小写，`VENUE_PREFIX` 再从原串取一次大小写。
`packages/dsh-invest/src/client/chart/vela-controller.ts:330-341`：`barKeysFor` 用
`providerOfSymbol` + `slice` 手工重建历史缓存键，并把 venue 小写。

**B9 全局词表猜市场（P2）**
`splitTickerMarketGlobal` 在 `client/chart/venue-market.ts:96/110`、
`client/history/provider.ts:47` 使用（客户端拿不到 manifest）。`identity.ts:44-52` 的注释
同一页里写着任何自写切分都是重写语法。

**B10 形状推断 13 条（P2，沿用第十轮）**
基线没有下降；`packages/dsh-invest-market/src/client/instrument-link.ts` 占 7 条。
第十轮的 B1-B9 仍是存量。

**B11 门禁的盲区（P2）**
`scripts/identity-parsing.mjs` 只扫 `indexOf/lastIndexOf/split(':')`（`:103-106`）与
`parseInstrument*` 调用（`:43`）；模板拼接一条都不扫（B6 全部通过），`.test/.exec` 里的
身份正则也不扫（`packages/dsh-invest-market/src/client/instrument-link.ts:231/334`、
`integrations/dsh-invest-provider-ccxt/src/shared/symbols.ts:20`）。
`PARSER_ALLOW` 的理由有过期项：`router.ts` 的「quote/coverage 已有结构分支」
（`scripts/identity-parsing.mjs:54-56`）描述的是本轮之前的状态。

**B12 venue id 规则抄错了一份（P1，可复现）**
`packages/dsh-invest-watchlist/src/client/manual.ts:17` 的
`VENUE = /^[a-z][a-z0-9_-]{0,23}$/` 与核心的 `CUSTOM_ID`
（`packages/dsh-invest/src/shared/settings.ts:43`）逐字相同，注释也写着「与核心 CUSTOM_ID
同一套规则」；核心的 venue id 规则在 `identity.ts:30`（允许 `.`，长度 32）。后果：
`ccxt.okx`、`eastmoney.sh.stock` 这类带点的 venue 手输时被 `bad-format` 拒绝。
`TICKER`（`manual.ts:20`）的字符集不含冒号，`:56` 又显式拒绝第二个冒号，ccxt 永续
`BTC/USDT:USDT` 同样进不来。
手输还会把 ticker 大写（`:55`），目录行是源侧小写；`instrumentRefKey` 保留大小写，
`host/watchlist/shape.ts:315` 只按这个键去重，`SH600519` 与 `sh600519` 可以同时成为两条
membership。

### C. 建议顺序

1. **B12**：`manual.ts` 改用 `dsh-invest/identity` 的 `venueId`（纯入口，`watchlist-surface`
   已有先例）；ticker 允许已声明市场键与一个冒号；ticker 保持源侧写法。改动独立，可先用
   单测钉住。
2. **B3**：`QuoteRow` 补 `venue/ticker/market`，报价对账改 `instrumentRefKey`；
   `instrumentId` 降为可选展示字段。wire 变动需要跟着 provider 包一起改。
3. **B2**：`resolveSeriesOf` 只在 `ref === undefined` 时调 `instrumentOfTarget`；
   `SeriesQuery.instrument` 标成旧串入口。
4. **B1**：session format 的 `instruments` 改成 `{ venue, market?, ticker }[]`；两个字符串
   函数只留给旧文件读入。
5. **B4/B5**：页面键与窗口标的改由详情/核心派生，调用方只给 `venue/ticker/market`。
6. **B6-B8**：合并到 `instrumentSymbolOf` / `instrumentRefKey`，删副本与 `VENUE_PREFIX`。
7. **B11**：门禁加「模板拼身份串」判据，B6 的 13 处先进 baseline 再逐条消。

### 第十一轮落地（2026-12-07）

1. **B12**：`packages/dsh-invest-watchlist/src/client/manual.ts` 改用核心
   `parseInstrument`（venue 段按 `identity.ts` 的规则，带点的 `ccxt.okx` 可以通过），并按
   `/sources` 的 `venue.markets` 用 `splitTickerMarket` 剥声明过的市场段。自选与核心面板的
   `ManualParse` 多了可选 `market`，`sources-store` 的投影保留 `markets`。新增用例覆盖
   带点 venue、市场段与 ccxt 结算段。
2. **B3**：`QuoteTarget` / `QuoteRow` 只带 `venue/ticker/market`，`QuoteRow` 去掉
   `instrumentId`，`QuoteBatch.missing` 改成目标数组；host 用 `instrumentRefKey` 对账，
   `QuoteReadOptions.markets` 删除（没有消费者）。8 个 provider 的报价切面改为回显结构字段。
3. **B2**：旧串入口整体删除。`HistoryRequest` / `SeriesQuery` / `CoverageRequest` /
   `QuoteRequest` 只收 `venue/ticker/market`；`InvestDirectory` 去掉
   `resolveInstrument` / `resolveHistory` / `resolveHistoryCandidates`，保留
   `resolveHistoryRef` / `resolveHistoryRefCandidates` / `resolveQuoteRef`；
   `instrumentQueryOf` 不再读 `instrument` 查询参数。

### Vela 与 chart.json 的结构化迁移（2026-12-07）

1. **`chart.json` schema 升到 2**：`ChartDocument` 只保留 `instrument`，删掉派生
   `symbol`；`ChartSummary` 不再带 `symbol`。读入仍接受 schema 1（丢掉 `symbol`、
   升为 2），未知版本才 `not-implemented`。`scripts/migrate-chart-instrument.mjs`
   同时处理 schema 0（没有 `instrument`）与 schema 1（有 `symbol`），输出 schema 2。
2. **控制器与动作只收结构**：`ChartController.setSymbol(instrument)`，
   `chart.set_symbol` / `detail.chart.set_symbol` 的入参改成
   `venue` + `ticker` + 可选 `market`；Vela 串只在 `cell.setSymbol` 与 workspace
   状态里出现。
3. **展示标签集中到一处**：列表/标签条用 `chartLabelOf` 从 `instrument` 生成
   `venue:ticker`，不再读摘要里的 `symbol`。

### 详情页键、窗口模型与门禁（2026-12-07）

1. **详情页键只派生一次**：`InstrumentDetailTarget` 删除 `instrumentId`（输入不再接受
   页面键），`detailTargetOf` 从 `venue`/`market`/`ticker` 用 `instrumentSymbolOf` 派生；
   `detail.open` 的动作参数与最后标的的落盘都不再带这个键。自选、行情页、
   首页与图表换标的只交结构。
2. **窗口模型改结构化**：`WindowSeed.instrument` / `InvestWindow.instrument` /
   `WindowPatch.instrument` 改为 `ChartInstrument`，`displayedInstrument` 返回结构；
   `data-dsh-invest-window-instrument` 仍在渲染时序列化一次（DOM 属性只能是串）。
3. **日志不再拼页面键**：删掉自选侧栏 `ui.chart.symbol` 与 `ui.watchlist.add/remove`
   里的 `instrument` 串；三处都没有消费方。
4. **门禁补洞**：`scripts/identity-parsing.mjs` 新增 `--templates`（模板拼
   `instrumentId`，只扫应用层）与 `--stale-allows`（白名单里文件/行文本已消失的条目），
   模板基线 5 条全部是 provider 榜单行的展示 id；顺带删掉 `charts/actions` 的过期白名单。
   `tests/build` 里拿 `directory.ts` 当白名单正例的旧夹具改为仍在白名单里的
   canvas 调用点。
