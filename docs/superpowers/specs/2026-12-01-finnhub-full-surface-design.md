# Finnhub provider 全接口接入

**Status:** needs-triage
**Date:** 2026-12-01
**上游:** Finnhub API v1（`https://finnhub.io/api/v1`）。本文以 2026-12-01 拉取的
`https://finnhub.io/static/swagger.json` 为准：**117 个 REST 端点**、**3 个 WebSocket
频道**（trades / news / press-releases）。
**目标:** 117 个端点全部落到 dsh-invest 的面：3 个 venue、107 个 dataset、1 个动作、
1 条推送通道。
**关系:** 扩现有包 [`dsh-invest-provider-finnhub`](../../../integrations/dsh-invest-provider-finnhub)
（0.1.0，已接 9 个端点）。实施计划见
[2026-12-01-finnhub-full-surface.md](../plans/2026-12-01-finnhub-full-surface.md)。

---

## 1 · 结论

- 一个包、三个 venue：`finnhub`（美股）、`finnhub.forex`（外汇）、`finnhub.crypto`
  （加密）。供应方只有 Finnhub，按仓库纪律不拆包。
- 每个 REST 端点对应一个面：venue 切面（目录 / K 线 / 报价 / 详情 / 推送）、dataset、
  或动作。`/stock/profile` 与 `/stock/profile2` 合并进同一个 `detail.profile`；
  `/global-filings/download` 是文件动作；WebSocket trades 是 `stream.trades`。
- 107 个 dataset，每个 id 一一对应一个上游端点。没有「一个 dataset 带 `endpoint` 参数」
  的转发器：参数是 dataset 身份的一部分，转发器会把每条请求变成同一份缓存键。
- 不新增 `execution` / `orderbook` / `snapshot` / `lake`：Finnhub 没有交易接口、没有
  五档深度、没有全市场 24h 快照，也不提供可批量回填的目录。
- 免费 / 付费档位按 swagger 的 `premium` / `freeTier` 字段标注（§2.2 的「档位」列）。
  swagger 的付费标注并不完整，实施时以真实 Key 的 403 复核。
- `/stock/candle`、`/forex/candle`、`/crypto/candle`、`/bond/price` 都是付费端点；
  `/bond/price` 只回收盘价，不能构成 `Bar`（契约要求 OHLC），落在 dataset。
- WebSocket 的 news / press-releases 频道不单独接：内容与 `/company-news`、
  `/press-releases` 的 REST 数据同源，核心的推送通道里没有 news 这一档。

计数：117 个 REST 端点 = 11 个 venue 切面端点（7 个行情 + 4 个详情，profile/profile2
共用一份详情）+ 105 个 dataset 端点 + 1 个下载动作；`/forex/symbol` 与
`/crypto/symbol` 同时提供目录与 dataset，所以 dataset id 共 107 个。另有 3 个 WebSocket
频道，trades 落 `stream`，news / press-releases 由 REST dataset 覆盖。

---

## 2 · 面映射

### 2.1 venue

| venue | 市场 | 切面 | 端点 |
|---|---|---|---|
| `finnhub` | 美股 `stock` | catalog / history / quote / detail / stream | `/stock/symbol`、`/stock/candle`、`/quote`、`/company-news`、`/stock/profile2`、`/stock/profile`、WebSocket trades |
| `finnhub.forex` | 外汇 `fx` | catalog / history / stream | `/forex/symbol`、`/forex/candle`、WebSocket trades |
| `finnhub.crypto` | 加密 `spot` | catalog / history / detail / stream | `/crypto/symbol`、`/crypto/candle`、`/crypto/profile`、WebSocket trades |

- `finnhub` 的 `detail.profile` 先读 `/stock/profile2`（免费），再用 `/stock/profile`
  （付费）补缺；付费端点 403 只丢那一段，不影响免费简况。
- `finnhub.forex` 与 `finnhub.crypto` 的标的写法沿用上游：`OANDA:EUR_USD`、
  `BINANCE:BTCUSDT`。裸写法（`EUR_USD` / `BTCUSDT`）在包内补默认交易所前缀。
- 外汇时钟按 24×5 声明（`00:00–24:00`，周末由宿主休市）；加密不声明时钟（24×7）。
- 三个 venue 都声明 `requiresApiKey: true`；目录、报价、K 线、详情共用一份
  `FINNHUB_API_KEY`。

### 2.2 dataset

档位列：**免** = swagger 未标付费；**订阅** = 需要 Fundamental / All in One；
**按需** = 逐个申请；**付费** = Premium。带 `·` 的是免费档的额度说明。

#### 行情与标的

| 端点 | 面 / id | 参数 | 档位 |
|---|---|---|---|
| `/search` | dataset → `finnhub:symbol-search` | q*, exchange | 免 |
| `/stock/symbol` | venue → `finnhub:catalog` | exchange*, mic, securityType, currency | 免 |
| `/stock/market-status` | dataset → `finnhub:market-status` | exchange* | 免 |
| `/stock/market-holiday` | dataset → `finnhub:market-holiday` | exchange* | 免 |
| `/ca/symbol-change` | dataset → `finnhub:symbol-changes` | from*, to* | 付费 |
| `/ca/isin-change` | dataset → `finnhub:isin-changes` | from*, to* | 付费 |
| `/forex/exchange` | dataset → `finnhub:forex-exchanges` | — | 免 |
| `/forex/symbol` | venue → `finnhub.forex:catalog`；dataset → `finnhub:forex-symbols` | exchange* | 免 |
| `/forex/candle` | venue → `finnhub.forex:history` | symbol*, resolution*, from*, to* | 付费 |
| `/forex/rates` | dataset → `finnhub:forex-rates` | base, date | 付费 |
| `/crypto/exchange` | dataset → `finnhub:crypto-exchanges` | — | 免 |
| `/crypto/symbol` | venue → `finnhub.crypto:catalog`；dataset → `finnhub:crypto-symbols` | exchange* | 免 |
| `/crypto/candle` | venue → `finnhub.crypto:history` | symbol*, resolution*, from*, to* | 付费 |
| `/crypto/profile` | detail → `finnhub.crypto:detail.profile` | symbol* | 付费 |
| `/quote` | venue → `finnhub:quote` | symbol* | 免 |
| `/stock/candle` | venue → `finnhub:history` | symbol*, resolution*, from*, to* | 付费 |

`/forex/symbol` 与 `/crypto/symbol` 同时服务目录与 dataset：目录按交易所聚合，dataset
按单个交易所直读。

#### 新闻与舆情

| 端点 | 面 / id | 参数 | 档位 |
|---|---|---|---|
| `/news` | dataset → `finnhub:market-news` | category*, minId | 免 |
| `/company-news` | detail → `finnhub:detail.news` | symbol*, from*, to* | 免·最近一年 |
| `/press-releases` | dataset → `finnhub:press-releases` | symbol*, from, to | 付费 |
| `/news-sentiment` | dataset → `finnhub:news-sentiment` | symbol* | 付费 |
| `/stock/newsroom` | dataset → `finnhub:newsroom` | symbol*, from, to | 付费 |
| `/stock/social-sentiment` | dataset → `finnhub:social-sentiment` | symbol*, from, to | 付费 |

#### 公司档案与基本面

| 端点 | 面 / id | 参数 | 档位 |
|---|---|---|---|
| `/stock/profile` | detail → `finnhub:detail.profile`（合并） | symbol, isin, cusip | 付费 |
| `/stock/profile2` | detail → `finnhub:detail.profile`（主） | symbol, isin, cusip | 免 |
| `/stock/executive` | dataset → `finnhub:executives` | symbol* | 付费 |
| `/stock/peers` | dataset → `finnhub:peers` | symbol*, grouping | 免 |
| `/stock/metric` | dataset → `finnhub:company-metrics` | symbol*, metric* | 免 |
| `/stock/price-metric` | dataset → `finnhub:price-metrics` | symbol* | 付费 |
| `/stock/similarity-index` | dataset → `finnhub:similarity-index` | symbol, cik, freq | 付费 |
| `/stock/revenue-breakdown` | dataset → `finnhub:revenue-breakdown` | symbol, cik | 付费 |
| `/stock/revenue-breakdown2` | dataset → `finnhub:revenue-kpi` | symbol* | 付费 |
| `/stock/esg` | dataset → `finnhub:esg` | symbol* | 付费 |
| `/stock/historical-esg` | dataset → `finnhub:esg-history` | symbol* | 付费 |
| `/stock/earnings-quality-score` | dataset → `finnhub:earnings-quality` | symbol*, freq* | 付费 |
| `/stock/supply-chain` | dataset → `finnhub:supply-chain` | symbol* | 付费 |
| `/stock/investment-theme` | dataset → `finnhub:investment-theme` | theme* | 付费 |
| `/sector/metrics` | dataset → `finnhub:sector-metrics` | region* | 付费 |
| `/stock/historical-market-cap` | dataset → `finnhub:market-cap-history` | symbol*, from*, to* | 订阅 |
| `/stock/historical-employee-count` | dataset → `finnhub:employee-history` | symbol*, from*, to* | 订阅 |
| `/bank-branch` | dataset → `finnhub:bank-branches` | symbol* | 订阅 |
| `/airline/price-index` | dataset → `finnhub:airline-price-index` | airline*, from*, to* | 订阅 |

#### 财报、预期与日历

| 端点 | 面 / id | 参数 | 档位 |
|---|---|---|---|
| `/stock/financials` | dataset → `finnhub:financials` | symbol*, statement*, freq*, preliminary | 付费 |
| `/stock/financials-reported` | dataset → `finnhub:financials-reported` | symbol, cik, accessNumber, freq, from, to | 免 |
| `/stock/earnings` | dataset → `finnhub:earnings-surprises` | symbol*, limit | 免·最近 4 季 |
| `/calendar/earnings` | dataset → `finnhub:earnings-calendar` | from, to, symbol, international | 免·1 个月 |
| `/calendar/ipo` | dataset → `finnhub:ipo-calendar` | from*, to* | 免 |
| `/stock/recommendation` | dataset → `finnhub:recommendation` | symbol* | 免 |
| `/stock/price-target` | dataset → `finnhub:price-target` | symbol* | 付费 |
| `/stock/historical-price-target` | dataset → `finnhub:price-target-history` | symbol* | 付费 |
| `/stock/upgrade-downgrade` | dataset → `finnhub:upgrade-downgrade` | symbol, from, to | 付费 |
| `/stock/revenue-estimate` | dataset → `finnhub:estimate-revenue` | symbol*, freq | 付费 |
| `/stock/ebitda-estimate` | dataset → `finnhub:estimate-ebitda` | symbol*, freq | 付费 |
| `/stock/ebit-estimate` | dataset → `finnhub:estimate-ebit` | symbol*, freq | 付费 |
| `/stock/net-income-estimate` | dataset → `finnhub:estimate-net-income` | symbol*, freq | 付费 |
| `/stock/pretax-income-estimate` | dataset → `finnhub:estimate-pretax-income` | symbol*, freq | 付费 |
| `/stock/gross-income-estimate` | dataset → `finnhub:estimate-gross-income` | symbol*, freq | 付费 |
| `/stock/dps-estimate` | dataset → `finnhub:estimate-dps` | symbol*, freq | 付费 |
| `/stock/fcf-estimate` | dataset → `finnhub:estimate-fcf` | symbol*, freq | 付费 |
| `/stock/capex-estimate` | dataset → `finnhub:estimate-capex` | symbol*, freq | 付费 |
| `/stock/ocf-estimate` | dataset → `finnhub:estimate-ocf` | symbol*, freq | 付费 |
| `/stock/eps-estimate` | dataset → `finnhub:estimate-eps` | symbol*, freq | 付费 |
| `/stock/dividend` | dataset → `finnhub:dividends` | symbol*, from*, to* | 付费 |
| `/stock/dividend2` | dataset → `finnhub:dividends-basic` | symbol* | 付费 |
| `/stock/split` | dataset → `finnhub:splits` | symbol*, from*, to* | 付费 |

#### 股东、内部人与披露

| 端点 | 面 / id | 参数 | 档位 |
|---|---|---|---|
| `/stock/insider-transactions` | dataset → `finnhub:insider-transactions` | symbol*, from, to | 免 |
| `/stock/insider-sentiment` | dataset → `finnhub:insider-sentiment` | symbol*, from*, to* | 免 |
| `/stock/ownership` | dataset → `finnhub:ownership` | symbol*, limit | 付费 |
| `/stock/fund-ownership` | dataset → `finnhub:fund-ownership` | symbol*, limit | 付费 |
| `/institutional/profile` | dataset → `finnhub:institution-profile` | cik | 付费 |
| `/institutional/portfolio` | dataset → `finnhub:institution-portfolio` | cik*, from*, to* | 付费 |
| `/institutional/ownership` | dataset → `finnhub:institutional-ownership` | symbol*, cusip*, from*, to* | 付费 |
| `/stock/filings` | dataset → `finnhub:filings` | symbol, cik, accessNumber, form, from, to | 免 |
| `/stock/filings-sentiment` | dataset → `finnhub:filing-sentiment` | accessNumber* | 付费 |
| `/stock/international-filings` | dataset → `finnhub:international-filings` | symbol, country, from, to | 按需 |
| `/global-filings/search` | dataset → `finnhub:global-filings-search` | body: query*, page, sort, fromDate, toDate | 付费 |
| `/global-filings/search-in-filing` | dataset → `finnhub:global-filings-search-in-filing` | body: query*, filingId* | 付费 |
| `/global-filings/filter` | dataset → `finnhub:global-filings-filter` | field*, source | 付费 |
| `/global-filings/download` | action → `finnhub.download_filing` | documentId* | 付费 |

#### 基金、指数与债券

| 端点 | 面 / id | 参数 | 档位 |
|---|---|---|---|
| `/index/constituents` | dataset → `finnhub:index-constituents` | symbol* | 付费 |
| `/etf/profile` | dataset → `finnhub:etf-profile` | symbol, isin | 付费 |
| `/etf/holdings` | dataset → `finnhub:etf-holdings` | symbol, isin, skip, date | 付费 |
| `/etf/sector` | dataset → `finnhub:etf-sector` | symbol, isin | 付费 |
| `/etf/country` | dataset → `finnhub:etf-country` | symbol, isin | 付费 |
| `/etf/allocation` | dataset → `finnhub:etf-allocation` | symbol, isin | 付费 |
| `/mutual-fund/profile` | dataset → `finnhub:fund-profile` | symbol, isin | 付费 |
| `/mutual-fund/holdings` | dataset → `finnhub:fund-holdings` | symbol, isin, skip | 付费 |
| `/mutual-fund/sector` | dataset → `finnhub:fund-sector` | symbol, isin | 付费 |
| `/mutual-fund/country` | dataset → `finnhub:fund-country` | symbol, isin | 付费 |
| `/mutual-fund/eet` | dataset → `finnhub:fund-eet` | isin* | 付费 |
| `/mutual-fund/eet-pai` | dataset → `finnhub:fund-eet-pai` | isin* | 付费 |
| `/bond/profile` | dataset → `finnhub:bond-profile` | isin, cusip, figi | 付费 |
| `/bond/price` | dataset → `finnhub:bond-price` | isin*, from*, to* | 付费 |
| `/bond/tick` | dataset → `finnhub:bond-ticks` | isin*, date*, limit*, skip*, exchange* | 付费 |
| `/bond/yield-curve` | dataset → `finnhub:yield-curve` | code* | 付费 |

#### 微观结构、技术指标

| 端点 | 面 / id | 参数 | 档位 |
|---|---|---|---|
| `/stock/bidask` | dataset → `finnhub:bid-ask` | symbol* | 付费 |
| `/stock/tick` | dataset → `finnhub:ticks` | symbol*, date*, limit*, skip* | 付费 |
| `/stock/bbo` | dataset → `finnhub:bbo` | symbol*, date*, limit*, skip* | 付费 |
| `/scan/pattern` | dataset → `finnhub:patterns` | symbol*, resolution* | 付费 |
| `/scan/support-resistance` | dataset → `finnhub:support-resistance` | symbol*, resolution* | 付费 |
| `/scan/technical-indicator` | dataset → `finnhub:technical-indicators` | symbol*, resolution* | 付费 |
| `/indicator` | dataset → `finnhub:indicator-series` | symbol*, resolution*, from*, to*, indicator*, indicator_fields | 付费 |

#### 宏观与另类数据

| 端点 | 面 / id | 参数 | 档位 |
|---|---|---|---|
| `/country` | dataset → `finnhub:countries` | — | 免 |
| `/economic` | dataset → `finnhub:economic-series` | code* | 订阅 |
| `/economic/code` | dataset → `finnhub:economic-codes` | — | 订阅 |
| `/calendar/economic` | dataset → `finnhub:economic-calendar` | from, to | 付费 |
| `/covid19/us` | dataset → `finnhub:covid-us` | — | 免 |
| `/fda-advisory-committee-calendar` | dataset → `finnhub:fda-calendar` | — | 免 |
| `/stock/uspto-patent` | dataset → `finnhub:patents` | symbol*, from*, to* | 免 |
| `/stock/visa-application` | dataset → `finnhub:visa-applications` | symbol*, from*, to* | 免 |
| `/stock/lobbying` | dataset → `finnhub:lobbying` | symbol*, from*, to* | 免 |
| `/stock/usa-spending` | dataset → `finnhub:usa-spending` | symbol*, from*, to* | 免 |
| `/stock/congressional-trading` | dataset → `finnhub:congressional-trading` | symbol*, from*, to* | 付费 |

`/country` 只列一次：它在「公司档案」与「宏观」两节都相关，归属宏观。

#### 公告、电话会与 AI

| 端点 | 面 / id | 参数 | 档位 |
|---|---|---|---|
| `/stock/transcripts/list` | dataset → `finnhub:transcript-list` | symbol* | 付费 |
| `/stock/transcripts` | dataset → `finnhub:transcript` | id* | 付费 |
| `/stock/earnings-call-live` | dataset → `finnhub:earnings-call-live` | from, to, symbol | 付费 |
| `/stock/presentation` | dataset → `finnhub:presentations` | symbol* | 付费 |
| `/ai-chat` | dataset → `finnhub:ai-chat` | body: messages*（包内参数 `query`） | 付费 |

### 2.3 动作与推送

| 类型 | 名称 | 上游 | 参数 |
|---|---|---|---|
| 动作 | `finnhub.download_filing` | `/global-filings/download`（GET，二进制） | `documentId`*, `dir`? |
| 推送 | `finnhub` / `finnhub.forex` / `finnhub.crypto` 的 `trades` 通道 | `wss://ws.finnhub.io?token=…` | `{type:'subscribe', symbol}` / `{type:'unsubscribe', symbol}` |

动作把文件写到工作区 `.dsh/invest/filings/<documentId>`，出站走
`ctx.invest.fetchBytes`（与东财研报下载同一条路）。推送的 `connKey` 按 venue 一条连接；
驱动负责 30 秒心跳与退订帧。

### 2.4 不单列的面

- WebSocket news / press-releases：内容与 `/company-news`、`/press-releases` 同源；
  核心推送通道没有 news 档。REST 面已覆盖，不写没有消费者的 `detail.live`。
- `/stock/profile` 不单独登记 dataset：与 `/stock/profile2` 合并成一份简况。
- `/stock/bidask` 落 dataset：只有最新一档，不构成五档盘口。

---

## 3 · 结构

```
integrations/dsh-invest-provider-finnhub/src/
  shared/
    descriptor.ts        身份、端点 origin、限流常量
    endpoints.ts         117 行覆盖表（path → 面/id/档位/参数），覆盖率测试的真源
    calendar.ts          美股假期
    manifest.ts          三份 venue manifest
  host/
    auth.ts gate.ts http.ts parse.ts symbol.ts url.ts   现有，扩展
    catalog.ts history.ts quote.ts detail.ts            现有，扩展
    forex.ts crypto.ts                                  新 venue 的目录/K 线
    stream.ts                                           WebSocket trades 驱动
    actions.ts                                          下载动作
    provider-config.ts                                  Key（现有）+ 配额档（新）
    datasets/
      factory.ts        createDataset / 参数助手 / 错误映射
      market.ts         行情与标的（10）
      news.ts           新闻与舆情（5）
      company.ts        公司档案与基本面（17）
      financials.ts     财报、预期与日历（23）
      ownership.ts      股东、内部人与披露（13）
      funds.ts          基金、指数与债券（16）
      microstructure.ts 微观结构与技术指标（7）
      macro.ts          宏观与另类数据（11）
      filings.ts        公告、电话会与 AI（5）
      index.ts          汇总并附加 plugin
```

现有 `src/host/datasets.ts` 拆进 `datasets/`；四个已发布 id
（`finnhub:earnings-surprises` / `recommendation` / `insider-transactions` /
`company-metrics`）的 id 与载荷形状保持不变。

### 3.1 dataset 工厂

```ts
export interface JsonDatasetSpec {
  readonly id: string;                       // 'finnhub:peers'
  readonly title: LocalizedText;
  readonly description?: LocalizedText;
  readonly path: string;                     // '/stock/peers'
  readonly method?: 'GET' | 'POST';          // 缺省 GET
  readonly symbol?: 'stock' | 'forex' | 'crypto';
  readonly params?: ActionArgsSchema;
  readonly query?: (p: Readonly<Record<string, unknown>>) => Readonly<Record<string, string>>;
  readonly body?: (p: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>;
  readonly take?: (b: unknown, p: Readonly<Record<string, unknown>>) => unknown;
  readonly minIntervalMs?: number;
  readonly cacheTtlMs?: number;
  readonly maxBytes?: number;
}

export function createDataset(spec: JsonDatasetSpec, options: DatasetOptions): DatasetProvider;
export function createDatasets(specs: readonly JsonDatasetSpec[], options: DatasetOptions): readonly DatasetProvider[];
```

工厂负责：解析 Key、过令牌闸、GET/POST、Header `X-Finnhub-Token`、错误归一、`asOf`
由核心盖。参数助手：`symbolParam` / `limitParam` / `dateParam` / `textParam`。

### 3.2 载荷约定

- 逐标的端点：回上游 JSON，加 `ticker` 回显；数组字段不重命名。
- 列表端点：`take` 把主数组裁到 `limit`（缺省 50，上限按端点声明），不改变行内字段。
- 时间序列端点（stock/forex/crypto candle、bond/price、airline、economic）：返回
  `{ ticker | isin | code, rows }`，行内保留上游时间字段。
- 已发布的四个 dataset 载荷不动。
- 超过 `maxBytes` 的端点单独声明上限（transcript 1 MiB），其余保持默认 512 KiB。

### 3.3 错误与档位

| 上游 | dataset | venue |
|---|---|---|
| 缺 Key | `unconfigured` | `missing-key`（可读提示） |
| 401 | `unconfigured` | `not-covered` |
| 403 | `not-covered`（文案指向套餐档位） | `not-covered` |
| 429 | `rate-limited`（带长退避） | `rate-limited` |

### 3.4 限流

- 令牌闸默认按免费档 60 次/分；`Config` 新增 `plan`（free / basic / premium），
  对应 60 / 150 / 300 次/分，注册期读取。
- 扇出一律串行：报价按代码逐只、目录按交易所逐家。上游 30 次/秒的硬顶不需要额外的
  第二道闸。
- 目录聚合的调用次数：外汇交易所全量、加密交易所上限 40 家；`caps.timeoutMs` 分别
  60s / 120s。目录本身在宿主落盘缓存。

---

## 4 · 约束

- **载荷**：单份 ≤ 512 KiB（例外：`finnhub:transcript` 1 MiB）；参数规范化后
  ≤ 2048 B；单次读 ≤ 8s（核心超时），出站默认 10s。
- **超时**：`financials-reported`、`transcripts`、`ticks`、`bbo` 默认收窄窗口
  （`from` 近 3 年 / 单日 / `limit` 1000），由参数继续收窄。
- **POST**：`/ai-chat`、`/global-filings/search`、`/global-filings/search-in-filing`
  走 JSON body；`fetchJson` 需要支持 `method` / `body` / `content-type`。
- **付费端点无法用免费 Key 验收**：403 必须落成 `not-covered`；真实数据验收需要
  对应档位的 Key。e2e 分免费与 `FINNHUB_PREMIUM=1` 两档。
- **目录规模**：加密目录按交易所聚合，单交易所 `symbol` 可能上千行；目录行只保留
  `ticker` / `description` / `type`。
- **标的写法**：`finnhub.forex` 的 ticker 带 `OANDA:` 前缀，`finnhub.crypto` 带
  `BINANCE:` 前缀；核心的 `parseInstrument` 在第一个冒号处切 venue，ticker 内的
  冒号原样保留。
- **Key** 只走 `X-Finnhub-Token`；WebSocket 必须把 token 放进 URL query（上游要求），
  日志脱敏已覆盖 query。
- **不新增** execution / orderbook / snapshot / lake；不加没有消费者的 `detail.live`。

---

## 5 · 验收

- `tests/endpoints.spec.ts`：`ENDPOINTS` 恰好 117 行；每个 dataset 面 id 有实现；
  每个已注册 dataset 都在表里；venue / detail / action / stream 面各有对应行。
- 每个 dataset：URL/参数/裁剪/错误映射的用例；每类载荷一份 fixture。
- 三个 venue：`describeVenue` 全过；`stream` 的 `connKey` 抽样、退订、心跳。
- 免费档真实 e2e：目录、报价、简况、新闻、`earnings-surprises`、`peers`、
  `company-metrics`、`filings`、`ipo-calendar`、`market-status`、`forex-exchanges`、
  `crypto-exchanges`、`countries` 各返回非空/200。
- 付费档 e2e（`FINNHUB_PREMIUM=1`）：`stock/candle`、`financials`、`estimates`、
  `etf-holdings`、`global-filings-search`、`transcripts` 各返回非空。
- 包内 `pnpm --filter dsh-invest-provider-finnhub run check:all` 绿；根
  `build:all` / `check:all` 的包名行保留。
- 插件页分类条目覆盖更新（chips 加 `fundamental` / `filing`）。

---

## 6 · 风险

- swagger 的 `premium` 标注不完整，个别标注「免」的端点可能实际要付费；以真实 Key
  的 403 复核，错误映射不变。
- 目录聚合要按交易所逐家请求，首次刷新可能接近目录超时；加密目录上限 40 家，
  其余交易所靠 `finnhub:crypto-symbols` 单点读取。
- `financials-reported` 与 `transcripts` 的响应体可能接近或超过 512 KiB，默认窗口
  收窄后仍可能超限；这类端点使用 `maxBytes` 例外并保留窄参数。
- 外汇 24×5 时钟是近似：周日晚间开盘（UTC）会落进周末休市，图表上表现为缺口。
- 免费档新闻、财报日历、财报惊喜都有限窗口（1 年 / 1 个月 / 4 季），超出部分由
  付费档或空页回答。
