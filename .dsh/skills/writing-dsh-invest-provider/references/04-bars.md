# 04 · 行情数据路径（history / catalog / lake）

这是「图表只有一根 K 线」「往左拖没历史」「日期差一天」这一族问题的**唯一**参考。
检查清单是 [`checklists/01-data-source.md`](./checklists/01-data-source.md)。

## 1 · 一次读经过谁

```
Vela
 → host-provider.getBars(ticker, timeframe, {from,to,limit,session})
 → GET /dsh-invest/router/history?instrument=VENUE:TICKER&timeframe=1d&from&to&limit
     （或 legacy /data/:venue/bars?ticker=&timeframe=D&from&to&limit）
 → router.history → directory.resolveHistory → feed.bars
 → shared-feed（湖 / live / 缓存 / 单飞 / 落盘）
 → 你的 manifest history.fetch(q, port)
 → EgressPort（代理、超时、计量、护栏）→ 上游
```

`packages/dsh-invest/src/host/invest/router.ts:583-598,636-655`；
`packages/dsh-invest/src/host/feed/index.ts:900-913`。

**券商/回测/自选读的是同一条流水线**，所以你不需要为它们各开一个面。

## 2 · 核心已经替你做了（别重做）

| 事 | 规则 | 出处 |
|---|---|---|
| `limit` 夹取 | `min(5000, venue.maxLimit, max(1, floor(limit)))`；缺省 `min(300, maxLimit)` | `host/feed/index.ts:662-704` |
| 没有 `to` | `to = 当前 bar 的开盘 + barMs - 1`（**含正在形成的 bar**） | `host/feed/index.ts:790-793` |
| 没有 `from` | `from = to - limit*barMs` | `host/feed/index.ts:797` |
| `from > to` | 已经 `bad-args`，轮不到你 | `host/feed/index.ts:798-801` |
| 排序/去重 | 你返回后核心还会再排一次、按 `eventTime` 去重（保留最后一条） | `host/feed/venues.ts:272-276`，调用点 `host/feed/index.ts:913` |

**它没替你做的**：裁剪到你请求的窗口。你返回窗口外的 bar，会被原样发出去，所以**自己裁**。

## 3 · 一页的契约（P0）

1. 用 `limit` 向上游要（`pageSize` 是你的真实上限）。
2. 解析 → 升序 → 按 `eventTime` 去重（保留**最后**出现的那条）。
3. 裁到 `eventTime >= from && <= to`。
4. 如果还多于 `limit`，**留尾部**：`slice(length - limit)` —— 离 `to` 最近的那一页。

第 4 条是渐进加载的全部秘密：图表先拿最新一页，然后问 `to = 最旧一根 - 1`，一页页往回。
**返回窗口头部**会留一个洞；**无视 `to` 再返回最新 N 根**会让下一页什么都没加，
图表停在一页上 —— 这就是「往左拖没历史」。

## 4 · 空页是合法页（P0）

上游对「上市前 / 假期 / 这段没有交易日」返回 `[]` 是**成功**：`return { bars: [] }`，
路由答 200，客户端干净地停下。

- **不要**抛错、**不要**返回 `not-covered`、**不要**「历史窗口没数据就改成给最新 N 根」。
- 只有当你**有可靠信号**时才能把空变错误：404、报价行为空、元数据探测说没有这只标的。
- 分不清时，空图好过一个 502 —— 502 会杀掉回填。

⚠️ `/router/query` 是另一个面：它把空页折成 `not-covered`（404）。
`/router/history` 才是 200（`host/invest/router.ts:748-771` 对比 `:674-686`）。

## 5 · 时间戳（P0）

| 周期 | 规则 | 为什么 |
|---|---|---|
| `Bar.eventTime` | epoch **毫秒**，bar 的**开盘**时刻 | `shared/market/series.ts:33-35` |
| 日线 | 交易日 `00:00 UTC` —— **所有**市场，包括美股 | 核心的按日分桶与自选日对齐都是 UTC（`host/watchlist/feed-quotes.ts:81`） |
| 分钟 | 交易所本地 bar 开盘 → epoch ms，**带真实 DST 规则** | 不要在宿主进程时区里 `Date.parse` 一个裸本地串 |
| 周/月 | 周期起点 `00:00 UTC`（周一 / 1 日），并且跨请求稳定 | 没有核心强制；日志/测试要钉住 |

日线**不要**改用市场本地零点：那会让图表在另一个方向差一天，并且毁掉「上一个交易日」的判断。
构造日期用分量 + 往返校验（`Date.UTC(y, m-1, d)`），别依赖 `new Date('2026-10-20')` 的解析口味，
更别用 slash 串（`2026/10/20` 是本地时间）。

⚠️ `Bar.eventTime` 的类型是品牌类型 `EpochMs`，而核心**没有从入口导出**构造器 `epochMs()`。
所以本地转换一次：`Math.floor(t) as unknown as Bar['eventTime']`（先例
`integrations/dsh-invest-provider-tencent-finance/src/host/lake-types.ts:31-33`）。
顺手在这里拒绝 `NaN`/`Infinity` —— 它们会静默污染后面所有区间比较。

`NaN` / 空字段要抛；**`0` 是真实价格/成交量**，不能当「缺失」。
缺的 `volume` 就留 `undefined`，不要补 0（`shared/market/series.ts:44-49`）。

## 6 · 错误映射

manifest 的 `fetch` 是 SDK 风格：HTTP 状态**到不了核心**，核心 catch 你抛的错，再调你的
`classifyError`（`host/feed/index.ts:905-911,1093`）。

| 情况 | 你怎么做 |
|---|---|
| 429 / 限流 | 抛 + `classifyError → 'rate-limited'` |
| 404 / 上游说不认识这个标的 | 抛 + `→ 'not-covered'` |
| 5xx / 超时 / 网络 / 解析失败 | 抛 + `→ 'upstream-error'`（或省略，缺省就是它） |
| 200 但窗口内没 bar | **不要抛**：`{ bars: [] }` |
| 200 但业务码说错 | 抛（分类按语义） |

`notCoveredStatus` 只在 `request`/`parse` 那条老路上被读，对 manifest `fetch` **无效**
（`host/feed/index.ts:945`）—— 要在自己的错误里映射状态码。
`classifyError` 只能返回闭集里的值或 `undefined`；**永远别让 429 变成通用 502**。

## 7 · 时段与时钟

- `q.session` 缺省 `regular`；**核心不按 session 过滤 bar**（`host/feed/index.ts:775-777`）。
  上游把盘前盘后混在一起时，用与 `clock` 相同的边界自己过滤。
- 只有真的存在盘前/盘后 bar 才声明 `clock.extended` —— 没验证过的阴影比没有更糟。
- 假期两套口径见 [`03-venue.md`](./03-venue.md) §3 末。
- `clock` 还驱动 `getCalendar`、时段底纹、开市状态。时钟错了，实时图会显得「卡住」。

## 8 · 没有 stream 时

图表每 3 s 调一次 `getBars({limit: 2})`（只在页面可见时，`client/chart/host-provider.ts:660-690`），
窗口是「以当前 bar 结束的 2 根」。上游有形成中的 bar 就返回它；周末返回 `[]`。
**只返回已收盘的 bar 会让最后一根看起来冻住。**

## 9 · 不要自己缓存 bar

内存 LRU、单飞、落盘、湖读通、live 注册表都在宿主（`host/feed/index.ts:1409-1511`）。
自己再缓存一份会忽略 `asOf` / `from-to-limit` / `stale` 标记，症状是「图上的数据和别处不一致」。
**token 缓存可以**（按 token 而不是按 bar）。

## 10 · catalog

- **必须翻完**（A 股几千行）；翻页失败时**返回已拿到的 + 一条 warning**，不要整份失败
  （`integrations/dsh-invest-provider-szse/src/host/catalog.ts:336-379`）。
- 翻页的推进量用**原始行数**，不是过滤后的有效行数，否则会死循环或漏页
  （`integrations/dsh-invest-provider-eastmoney/src/host/catalog.ts:8-13`）。
- 目录里的 `ticker` 必须与 `accepts`、与向上游请求时的写法**逐字一致**；路由只 `trim()`，
  不会替你 uppercase（`host/feed/index.ts:781,1405`）。
- **目录失败不能拖垮 K 线**：手写 `VENUE:TICKER` 要能用（`host/invest/directory.ts:145-172`）。
- `mintick` 影响价格轴精度；`/symbols` 会剥掉它，而 `symbolInfo` 用它
  （`host/feed/route.ts:186-201`；`client/chart/host-provider.ts:379-397`）。
- 宿主给目录 1 h 缓存 + 一份落盘副本（`host/feed/index.ts:682`）。

## 11 · lake（历史回填 / 读通）

`lake.create(port)` 返回一个 `VenueDriver` 或它们的数组；驱动形状在
`packages/dsh-invest/src/shared/lake/driver.ts:113-122`：

```ts
{ id, marketTypes, kinds, bars: { id, marketTypes, kinds, limits: { weightPerMinute, cost }, listInstruments, fetchBars, classifyError }, funding? }
```

四条容易踩的：

1. **`weightPerMinute` 以驱动的为准**：manifest 的 `lake.caps.weightPerMinute` 只是声明/投影，
   **不接进令牌桶**（`host/invest/lake.ts:24-29`；`host/lake/scheduler.ts:355-363`）。
   真限速写在 `driver.bars.limits.weightPerMinute`。
2. **`nextFrom` 在 bars 路径上没人读**（`shared/lake/driver.ts:50-55`；调度器自己规划窗口，
   `host/lake/scheduler.ts:428-453`）。严格前进那条约束只存在于 funding 的翻页循环。
3. **读身份要对得上**：`lake.map`（单）与 `lake.maps`（多市场）**二选一**，
   `{ venue, marketType, ticker? }` 必须与 `create()` 落盘时用的同一个 `venue/marketType`，
   否则热读会把两份数据当成一份（`shared/invest/validation.ts:241-275`）。
   两个都不给 = 只回填、不供热读。
4. **日历要显式列周末**（见 [`03`](./03-venue.md) §3）。

`fetchBars` 返回的是**湖的分页**（`{ records, nextFrom }`），与插件的 `BarPage`（`{ bars }`）
不是同一个类型 —— 它从 `dsh-invest` 导出的名字叫 `BarPage`（湖），插件的是 `InvestBarPage`。

**写湖是旁路**：调度器把窗口切开、按 `cost` 计费、失败退避，你不要在 provider 里再排一遍。
