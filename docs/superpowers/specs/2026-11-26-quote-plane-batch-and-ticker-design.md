# quotes / ticker 行情面设计

Status: ready-for-agent  
日期：2026-11-26

## 1. 结论

`quotes` 是**批量报价视图**，不是 detail section，也不是第二套行情源。行情源仍然只有
`ticker`（单标的市场通道）和 provider 的批量报价能力；`quotes` kind 负责在 host 侧
选择批量源、对缺失标的做 ticker 聚合、最后用 bars 兜底。

```
quotes kind
  → host/quotes/service       按 venue 分组 / 选择 / 缓存 / 映射 WatchlistQuote
      → QuoteFacet (批量)     有批量能力的 provider 一次读
      → TickerAggregator      缺批量的 id 走 ticker；ticker 不可用再走 bars
```

## 2. 问题

当前 watchlist 的报价实际由 `host/watchlist/feed-quotes.ts` 用 1m/日线合成，是一条
独立的取数链路；同时 provider 已有批量报价、snapshot、ticker 等能力。结果是：

- `quotes` 与 `ticker` 语义重叠，却各自维护缓存、错误和节奏；
- 有批量接口的 provider 没有被自选利用；
- 没有 ticker 的品类只能长期走 bars 合成；
- `global` 这类自选文档作用域混进了行情身份。

## 3. 领域词

| 词 | 含义 |
|---|---|
| ticker | 单标的市场通道；一个订阅一个标的，载荷是最新价/买卖价/涨跌幅/量等 |
| quotes | 批量报价视图；一批 ids 的最新报价，属于行情面，不属于 detail |
| QuoteFacet | provider 的批量报价能力；按 venue 声明，输入 ids，返回 `QuoteRow` |
| QuoteRow | 最小行情行：instrumentId、price、prevClose?、pct?、chg?、amount?、volume?、timestamp |
| QuoteBatch | 一批 `QuoteRow` + asOf + missing |
| QuoteService | host 通用报价服务：分组、批量、聚合、缓存、映射 |
| TickerAggregator | 按 id 聚合 ticker；ticker 不可用时在内部走 bars 兜底 |

## 4. 决策

### D1 · QuoteFacet 是新契约

- 在 `shared/invest/quote.ts` 定义具名 `QuoteRow` / `QuoteBatch`；不返回
  `WatchlistQuote`，避免把自选展示字段带进 provider 契约。
- `QuoteFacet` 在 manifest 中声明 `caps`（markets、batch 上限）和
  `quote(ids, port)`；错误按数据面码归一。
- `SnapshotFacet` 继续只管 venue 级全市场快照，不复用为隐式 QuoteFacet。

**理由**：一个 provider 不能同时有两套“批量报价”语义；字段、缓存和错误必须只有一份。

**否决**：复用 `SnapshotFacet` 加 `quote(ids)`（字段不足、venue 全量语义会漂）；
让 QuoteFacet 直接返回 `WatchlistQuote`（自选展示模型污染行情契约）。

### D2 · 按 venue / 按 id 混合选择

- 一批 ids 先按 venue 分组；
- 该 venue 有 QuoteFacet 且覆盖这些 ids → 一次批量读；
- 没有批量 → 这些 id 交给 TickerAggregator；
- ticker 也没有 → TickerAggregator 内部走 bars；
- 不因为一只票缺失把整批降级。

**理由**：自选天然跨 venue；全有或全无会让一个长尾标的拖垮整页。

### D3 · QuoteService 是通用 host 服务

- 新增 `host/quotes/service.ts`；不放在 `host/watchlist/`，不依赖自选文档。
- `quotes` kind 只调用 QuoteService；watchlist 只是消费者。
- QuoteService 负责：按 venue 分组、QuoteFacet 选择、TickerAggregator 调用、
  `venue + market` 批量缓存、`QuoteRow → WatchlistQuote` 映射。
- `host/watchlist/` 不新增文件；只保留文档、HTTP 路由和 watchlist 扩展面。

**理由**：报价不只服务自选；把 QuoteService 塞进 watchlist 会把通用行情面重新绑死。

### D4 · TickerAggregator 在内部做 bars 兜底

- 新增 `host/quotes/ticker-aggregator.ts`；由 index 注入 Hub / `streamOf`。
- 对外只有 `watch(id, handlers)` / `unwatch(id)`；内部按 instrument 引用计数。
- ticker 不可用（无 stream、`not-covered`、不支持该市场）时，对该 id 走 bars；
  bars 也失败才计入 missing。
- bars 逻辑从 `feed-quotes.ts` 迁入 aggregator；不保留独立 quote source。
- `refreshSec` 只影响批量和 bars 兜底，不影响 ticker 推送。

**理由**：兜底属于“取不到 ticker 之后”的策略，不应再变成一套全局 quote source。

### D5 · quotes kind 去掉 global

- `quotes` key 变成 `{ ids, refreshSec }`。
- `global` 留在 watchlist 文档层；`ctx.invest.quotes` 的 `global` 选项删除。
- name/labels 由 watchlist 自己补；QuoteService 不读自选文档。

**理由**：同一批 ids 的行情与“看哪份自选文档”无关；把 scope 留在行情身份里会让两个
scope 无法共享同一份上游。

**难逆**：这是 wire key 变更，旧客户端不兼容；本次明确不做旧兼容。

### D6 · 批量缓存按 venue + market

- QuoteService 缓存整份 venue+market 批量快照，TTL 取 `refreshSec` 下限；
- 不同 ids 子集复用同一份，不按 ids 子集缓存；
- QuoteFacet 可以内部再缓存，但 host 不依赖它。

**理由**：Tencent/Eastmoney/快照类接口通常一次返回全市场或整页，按 ids 缓存会反复拉全量。

### D7 · 部分失败与 missing

- 一个 venue 批量失败 → 该 venue 的 ids 回退 ticker/bars；
- ticker/bars 也失败的 id 进 `QuoteBatch.missing`；
- 其余行照常返回并标 degraded；
- 全部失败才 `quote-failed`。
- 缺字段不补 0：`prevClose` 可由 price + pct 反推则反推，`amount` 可由 quoteVolume
  映射；`turnover/vr/funding/spark` 缺失就缺席。

### D8 · 删除旧路径

- 删除 `host/watchlist/feed-quotes.ts`；
- 删除 `WatchlistService.registerQuoteSource` 与单一 quote source 注册；
- 删除相关测试，改为 QuoteFacet / QuoteService / TickerAggregator 测试；
- 不做旧 host 回退。

### D9 · provider 能力矩阵

| 能力 | provider |
|---|---|
| QuoteFacet 批量 | Tencent、Eastmoney、Binance、Polymarket、CCXT、Sina |
| ticker 聚合 | 有 ticker 的源（Longbridge 等） |
| bars 兜底 | 既无批量也无 ticker 的源 |
| 完全无行情 | 该 id 进 missing |

“全部都接”指所有能提供行情的 provider 都走统一链路，不给没有行情的源伪造 QuoteFacet。

## 5. 迁移顺序

1. `QuoteRow` / `QuoteBatch` / `QuoteFacet` 契约；
2. `QuoteService` 骨架 + 按 venue 分组；
3. `TickerAggregator`（含 bars 兜底）；
4. Tencent / Eastmoney 的 QuoteFacet；
5. `quotes` kind / `ctx.invest.quotes` 切到 QuoteService，删 `feed-quotes.ts` 与 source registry；
6. Binance / Polymarket / CCXT / Sina，再 Longbridge / Infoway；
7. 删旧测试，补契约、混合批次、部分失败、缓存复用测试。

## 6. 不在范围

- 不改 detail section；quotes 本来就不属于 detail。
- 不做旧客户端/旧 quote source 兼容。
- 不把 K 线并入 quotes；bars 只在 aggregator 内兜底。
- 不在本次删除 `quotes` kind（它保留为批量视图入口）。

## 7. 难逆决策

1. `quotes` key 去掉 `global`（wire 不兼容）。
2. 删除 `WatchlistService.registerQuoteSource`（第三方 quote source 扩展面消失）。
3. `QuoteFacet` 成为 provider 长期契约，字段只增不减。
4. 把 bars 兜底收进 TickerAggregator，不再有独立 quote source。

## 8. 验收

- 两个 quotes 订阅者要同一批 ids：只产生一条 quotes kind 上游；批量源只读一次。
- A 股自选：Tencent/Eastmoney 走批量 QuoteFacet，不再按行读 1m bars。
- 混合批次：A 股批量 + 加密 ticker 聚合 + 长尾 bars，各自出价，missing 显式。
- 有 ticker 的标的走 ticker，不被 `refreshSec` 轮询拖慢。
- 批量失败 → ticker/bars 回退；部分失败保留其余行。
- 缺字段不补 0；name 由 watchlist labels 补。
- `feed-quotes.ts` 与 quote source registry 删除；现有 watchlist 报价测试迁移。
- `quotes` kind / `ctx.invest.quotes` 无 `global`。


## 9. Spec

### Problem Statement

自选表现在显示价格，但报价走的是一条独立的 bars 合成链路：`feed-quotes.ts` 用 1 分钟
线和日线拼出最新价、前收、成交额。与此同时，一部分 provider 已经有批量报价接口
（腾讯/东财/快照/CCXT `fetchTickers`），却完全没有被自选利用；另一部分 provider 有
ticker，但自选没有复用它。用户看到的结果是：A 股自选每行都在读 K 线，跨市场自选
没有统一的批量/推送语义，批量接口的 provider 性能优势用不上；缺字段时还可能被补成
0，看起来像真实行情。

`quotes` 应该属于行情报价，不属于 detail；它应该是“批量视图”，底层优先用 provider
的批量报价，没有批量能力时才用 ticker 聚合，最后才用 bars 兜底。

### Solution

保留 `quotes` kind 作为批量报价入口，但把它改成一条统一的 quote plane：

- provider 通过新的 `QuoteFacet` 声明批量报价能力；
- host 的通用 QuoteService 按 venue 分组，有批量接口就一次读，没有就交给
  TickerAggregator；
- TickerAggregator 复用现有 Hub 的 ticker 通道；ticker 不可用时在内部读 bars 兜底；
- 删除 `feed-quotes.ts` 和 watchlist 的 quote source 注册表；
- `quotes` key 去掉 `global`，自选作用域留在文档层；
- 批量缓存按 `venue + market`；部分失败保留其余行，缺失字段不补 0。

### User Stories

1. 作为自选用户，我希望打开自选表就能看到最新报价，而不是等待逐行 K 线合成。
2. 作为 A 股自选用户，我希望同一页的 A 股报价走腾讯/东财的批量接口，一次请求覆盖多只票。
3. 作为加密自选用户，我希望有 ticker 的标的一到手就更新，而不是等 `refreshSec` 轮询。
4. 作为跨市场自选用户，我希望同一页里 A 股批量、加密 ticker、长尾 bars 能混合工作，不因为一个市场缺失拖垮整页。
5. 作为自选用户，我希望批量接口失败时该市场自动回退 ticker/bars，而不是整表空白。
6. 作为自选用户，我希望部分标的失败时其余行照常显示，并明确知道哪些行缺失。
7. 作为自选用户，我希望缺失的字段显示为未知（`—`），不要用 0 伪装成真实数据。
8. 作为自选用户，我希望名称/代码仍然来自我保存的自选文档和标签，而不是 provider 猜。
9. 作为自选用户，我希望两个页面/两张表要同一批标的时只产生一条上游，不重复打接口。
10. 作为自选用户，我希望批量接口的 `refreshSec` 是下限，上游更慢时如实慢，不要并发轰炸。
11. 作为自选用户，我希望 ticker 推送不被批量轮询节奏拖慢。
12. 作为自选用户，我希望切换工作区/全局自选文档时，行情订阅不因为文档作用域变成两条上游。
13. 作为自选用户，我希望批量快照按 `venue + market` 复用，不同 ids 子集不要反复拉全量。
14. 作为自选用户，我希望 `asOf`/`stale` 反映数据点时间，而不是取数时间。
15. 作为 provider 作者，我希望只实现一个 `QuoteFacet.quote(ids)`，不用关心自选表、name、stale 或 UI。
16. 作为 provider 作者，我希望批量接口的字段可以缺省，核心不会拿 0 填充。
17. 作为 provider 作者，我希望批量失败时能返回可归一的错误码，让核心决定是否回退。
18. 作为 provider 作者，我希望没有批量接口时只声明 ticker，不需要伪造 QuoteFacet。
19. 作为核心维护者，我希望 QuoteService 是通用 host 服务，不被 watchlist 文档/scope 绑死。
20. 作为核心维护者，我希望 TickerAggregator 复用 Hub 的 refcount/重连/扇出，不再造一套订阅账本。
21. 作为核心维护者，我希望 bars 兜底只存在于 TickerAggregator 内部，不再有独立 quote source。
22. 作为核心维护者，我希望 `quotes` kind 只做 identity/规划，共享/宽限/last 继续由 broker 负责。
23. 作为核心维护者，我希望删除 `feed-quotes.ts` 和 quote source 注册表，避免两条取数路径。
24. 作为核心维护者，我希望 quotes key 不再含 `global`，同一批 ids 的行情只由 ids 决定。
25. 作为核心维护者，我希望有测试钉住批量优先、ticker 回退、bars 兜底、部分失败和缓存复用。
26. 作为核心维护者，我希望第一版先打通 A 股批量，再扩 Binance/Polymarket/CCXT/Sina，最后补 Longbridge/Infoway。
27. 作为测试作者，我希望测试的是 QuoteService/TickerAggregator/quotes kind 的外部行为，而不是内部调用次数。
28. 作为发布者，我希望本版明确不做旧客户端兼容，避免旧 quote source 路径继续存在。

### Implementation Decisions

- 新增 `QuoteFacet` 契约：provider 按 venue 声明 `caps`（markets、batch 上限）和
  `quote(ids, port)`；返回具名 `QuoteBatch`（`rows`、`asOf`、`missing`）。
- `QuoteRow` 是最小行情行：`instrumentId`、`price`、`prevClose?`、`pct?`、`chg?`、
  `amount?`、`volume?`、`timestamp`。不把 `WatchlistQuote` 作为 provider 契约。
- `SnapshotFacet` 不复用为隐式 QuoteFacet；它继续服务全市场快照/排行榜。
- 新增通用 `QuoteService`，不放在 watchlist 下、不依赖自选文档；负责按 venue 分组、
  QuoteFacet 选择、TickerAggregator 调用、`venue + market` 批量缓存、
  `QuoteRow → WatchlistQuote` 映射、labels/name 补全。
- `TickerAggregator` 由 host 注入 Hub/`streamOf`；对外只有 `watch(id)`/`unwatch(id)`；
  Hub 负责 topic/refcount/重连，aggregator 只负责 ticker→bars 的降级状态和 bars 读取。
- bars 兜底从 `feed-quotes.ts` 迁进 TickerAggregator，复用现有 HostFeed/feed facade；
  不再注册 quote source。
- `quotes` key 变成 `{ ids, refreshSec }`；删除 `global` 与 `ctx.invest.quotes.global`。
- `quotes` kind 的 identity 由 ids + refreshSec 决定；共享/宽限/last 继续由 broker 负责。
- 批量缓存按 `venue + market`，TTL 取 `refreshSec` 下限；不按 ids 子集缓存。
- 部分失败：批量失败回退 ticker/bars；ticker/bars 也失败的 id 进 missing；其余行照常
  返回并标 degraded；全部失败才 `quote-failed`。
- 缺字段不补 0；`prevClose` 可由 price+pct 反推则反推，`amount` 可由 quoteVolume 映射。
- Provider 能力矩阵：批量 QuoteFacet（Tencent、Eastmoney、Binance、Polymarket、CCXT、
  Sina）；ticker 聚合（Longbridge 等有 ticker 的源）；bars 兜底（既无批量也无 ticker）；
  完全无行情进 missing。不伪造 QuoteFacet。
- 删除 `feed-quotes.ts` 与 `WatchlistService.registerQuoteSource`；本版不做旧兼容。
- 迁移顺序：契约 → QuoteService 骨架 → TickerAggregator（含 bars）→ 腾讯/东财批量 →
  quotes kind/`ctx.invest.quotes` 切换与删除旧路径 → 其他 provider → 测试收敛。

### Testing Decisions

好的测试只断言外部行为：QuoteService 输出哪些行、哪些 missing、缓存是否复用、错误码；
TickerAggregator 是否在 ticker 不可用时读 bars；quotes kind 的 identity/帧/错误；provider
的 `quote(ids)` 输出，不断言内部方法调用顺序。

测试接缝：

1. **QuoteService**：fake QuoteFacet + fake TickerAggregator；覆盖批量优先、按 venue/id
   回退、missing、字段不补 0、`venue+market` 缓存复用。
2. **TickerAggregator**：fake Hub + fake feed；覆盖 ticker 优先、ticker 不可用才读 bars、
   bars 失败进 missing；不测 refcount（Hub 的职责）。
3. **quotes kind**：扩展现有 `quotes.spec`，fake QuoteService；覆盖 key 无 `global`、
   identity、`refreshSec` 下限、部分失败、全部失败 `quote-failed`。
4. **watchlist 消费面**：扩展现有 `quotes-port`/store 测试；覆盖不再传 `global`、name 由
   labels 补、不再读 `/watchlist/quotes`。
5. **Provider QuoteFacet**：现有 manifest conformance + 每个 provider 的 `quote(ids)`
   契约测试；只测批量、错误码、字段，不测内部 HTTP 细节。
6. **一条集成**：quotes kind + 真实 QuoteService + fake Hub/QuoteFacet，覆盖 A 股批量 +
   加密 ticker + missing 只出一帧。

先例：`tests/host/invest/datasets/hub.spec.ts`（source/sink/宽限/缓存）、
`tests/host/mux/kinds/quotes.spec.ts`（quotes identity/轮询）、
`tests/host/watchlist/feed-quotes.spec.ts`（bars 字段，迁移前参考）。

### Out of Scope

- 不改 detail section；quotes 本来就不属于 detail。
- 不删除 `quotes` kind；它保留为批量视图入口。
- 不把 K 线并入 quotes；bars 只在 TickerAggregator 内兜底。
- 不做旧客户端/旧 quote source 兼容。
- 不加浏览器 E2E；用 mux kind 集成测试覆盖端到端行为。
- 不保证每个 provider 都有 QuoteFacet；只按能力矩阵接入。

### Further Notes

- 设计访谈记录：[2026-11-26-quote-plane-batch-and-ticker-design.md](./2026-11-26-quote-plane-batch-and-ticker-design.md)
- 决策日志：`D-67 · quotes 是批量视图，行情源仍是 ticker 与 QuoteFacet`
- 关键风险：`quotes` key 去 `global` 是 wire 不兼容；`registerQuoteSource` 删除是扩展面
  不兼容；`QuoteFacet` 成为长期 provider 契约，字段只增不减。
- 第一版验收：A 股自选不再逐行读 1m bars；混合批次只出一帧；`feed-quotes.ts` 与
  quote source registry 删除；相关测试迁移。
