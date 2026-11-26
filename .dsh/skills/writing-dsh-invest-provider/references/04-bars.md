# 04 · 行情数据路径（history / catalog / lake）

> 引用都是仓库根相对路径 + 行号，核实于 2026-11-27。行号会随代码漂移，它只回答「去哪找」。

这是「图表只有一根 K 线」「往左拖没历史」「日期差一天」这一族问题的**唯一**参考。
检查清单是 [`checklists/01-data-source.md`](./checklists/01-data-source.md)。

## 1 · 一次读经过谁

```
Vela / 自选 / 盯盘
 → GET /dsh-invest/router/history?instrument=VENUE:TICKER&timeframe=1d&from&to&limit
     （legacy /data/:venue/bars?ticker=&timeframe=D&from&to&limit 也走 Router 的同一个门面）
 → Router.history
     ① 解析候选：所有 accepts 这个 ticker、且 caps 覆盖「该市场 + 该周期」的 venue
     ② bars-selection 选源（§1.1；只决定先问谁）
 → shared-feed（湖热读 / 内存窗口 / live 尾巴 / 临时失败负缓存）
 → HostFeed（LRU + 单飞 + 落盘只读回退）
 → 投影出来的 venue.bars → 你的 manifest history.fetch(q, port)
 → EgressPort（代理、超时、退避、计量）→ 上游
```

`packages/dsh-invest/src/host/invest/router.ts:768-811,628-690`；
`packages/dsh-invest/src/host/feed/shared-feed.ts:302-560`；
`packages/dsh-invest/src/host/feed/index.ts:1473-1560`；
`packages/dsh-invest/src/host/invest/project.ts:287-301`。
`/data/:venue/bars` 走的是同一个 Router 门面：`packages/dsh-invest/src/index.ts:2029-2045`。

**图表 / 自选 / 盯盘都走这条**（后两者经 Router 门面，
`packages/dsh-invest/src/host/quotes/bar-quotes.ts:104-105`、
`packages/dsh-invest/src/index.ts:4689-4699`），所以你不需要为它们各开一个面。
**回测不来调你**：它只读工作区的 `.csv` / `.jsonl`
（`packages/dsh-invest/src/host/backtest/index.ts:1-6,282-309`）。

### 1.1 谁在读你的 bars（provider 只需要知道这些）

**同一个 market 有多个 venue 时，选谁不只看目录顺序。** 候选是「accepts 这个 ticker
且 caps 覆盖该市场 + 周期」的全部 venue（`packages/dsh-invest/src/host/invest/directory.ts:179-198`），
按 `bars:history:<market>` 这个平面单独打分（候选的 `source` 就是 venue id，
`packages/dsh-invest/src/host/invest/bars-selection.ts:29-38,84-88`）；缺省
`sceneSelection: 'auto'`（`packages/dsh-invest/src/shared/invest/scene.ts:30`、
`packages/dsh-invest/src/config.ts:136`）。

| 行为 | 规则 | 出处 |
|---|---|---|
| 记样本 | **只有真打了上游**才记；`cancelled`/`not-covered`/`bad-args` 连样本都不记 | `packages/dsh-invest/src/host/invest/router.ts:658-665,673-679` |
| 打分 | `reliability × speed × freshness`；最近一次样本带 `stale` 时 freshness 记 0.5 | `packages/dsh-invest/src/host/invest/scenes/score.ts:82-96` |
| 换源 | 只有 `rate-limited`/`upstream-error` 才试下一个；最多 2 个候选、5 s 预算、剩余不足 300 ms 就停 | `packages/dsh-invest/src/host/invest/router.ts:641-644,680-685`；`packages/dsh-invest/src/host/invest/bars-selection.ts:152-154` |
| 接管 | 第二个候选成功 → 换现任（粘滞）并记 `scene.failover` | `packages/dsh-invest/src/host/invest/router.ts:666-671` |

`'declared'` 是部署保险丝：这个模式**根本不把仲裁器交给 Router**
（`packages/dsh-invest/src/index.ts:3067`），所以只看目录第一个候选、不回退、不记样本
（`packages/dsh-invest/src/host/invest/router.ts:643-644`）。
因此别在切面里自己再选一次市场/venue：market 在调用你之前已经选定
（`packages/dsh-invest/src/host/invest/project.ts:259-301`），你内部多打的上游尝试
只会记在你这个 venue 头上。

**湖可能直接把这次读答掉，你的 `fetch` 根本不会被调用。** 常规时段、窗口末端已收盘、
湖映射命中且 `supportsSeries` 不为 false 时，shared-feed 先读湖；盘上连续到窗口末端
就一根上游都不打（`packages/dsh-invest/src/host/feed/shared-feed.ts:318-319,391-500`）。
湖读失败只 warn 并回退上游，只有 `LakeRangeError` 原样抛出、由 Router 折成 `bad-args`
（`packages/dsh-invest/src/host/feed/shared-feed.ts:491-499`；`packages/dsh-invest/src/host/invest/router.ts:591`）。没命中湖的读还会 `touch` 一次，
把这条序列排进回填（`packages/dsh-invest/src/host/feed/shared-feed.ts:531-538`）。

**其余层在你之前/之后兜着，所以别再自己做**：

| 层 | 行为 | 出处 |
|---|---|---|
| shared-feed 内存窗口 | 5 s 内同窗口复用 | `packages/dsh-invest/src/host/feed/shared-feed.ts:356-368` |
| live 尾巴 | `limit ≤ 3` 且推送比 REST 新时用推送那一根 | `packages/dsh-invest/src/host/feed/shared-feed.ts:369-389` |
| 临时失败负缓存 | `upstream-error`/`rate-limited` 5 s 内重抛原错误 | `packages/dsh-invest/src/host/feed/shared-feed.ts:502-507,549-557` |
| HostFeed LRU | 形成中的那根只新鲜 1 s；已收盘窗口永不重拉 | `packages/dsh-invest/src/host/feed/index.ts:711-718,1486-1508` |
| 落盘回退 | 只在 `upstream-error`/`rate-limited` 时读旧数据并标 `stale`；读路径不写盘 | `packages/dsh-invest/src/host/feed/index.ts:1517-1555` |
| 出站退避 | 拨号前就拦；按 host+pathname，2 s 起翻倍、上限 60 s，只罚 429/5xx/超时 | `packages/dsh-invest/src/host/feed/index.ts:253-261,359-360`；`packages/dsh-invest/src/host/feed/guard.ts:39-40,85-88` |

## 2 · 核心已经替你做了（别重做）

| 事 | 规则 | 出处 |
|---|---|---|
| `limit` 夹取 | `min(5000, venue.maxLimit, max(1, floor(limit)))` | `packages/dsh-invest/src/host/feed/index.ts:734-741`（`MAX_LIMIT=5000` 在 `packages/dsh-invest/src/host/feed/index.ts:701`） |
| 缺省 `limit` | `min(300, maxLimit)` | `packages/dsh-invest/src/host/feed/index.ts:699,736` |
| 没有 `to` | `to = 当前 bar 的开盘 + barMs - 1`（**含正在形成的 bar**） | `packages/dsh-invest/src/host/feed/index.ts:829-830` |
| 没有 `from` | `from = to - limit * barMs` | `packages/dsh-invest/src/host/feed/index.ts:834` |
| `from > to` | 已经 `bad-args`，轮不到你 | `packages/dsh-invest/src/host/feed/index.ts:835-840` |
| `limit` 非法 | Router 先拒非整数 / `<1`（`bad-args`） | `packages/dsh-invest/src/host/invest/router.ts:482-491` |
| `pageSize` | 只投影成 `Venue.maxLimit` 用来夹 `limit`；核心**不会**替你多页翻上游 | `packages/dsh-invest/src/host/invest/project.ts:238` |
| 排序/去重 | 你返回后核心再按 `eventTime` 升序去重（保留**最后**一条） | `packages/dsh-invest/src/host/feed/venues.ts:274-278`，调用点 `packages/dsh-invest/src/host/feed/index.ts:950,997` |

**它没替你做的**：裁剪到你请求的窗口、按 `to` 取那一页、按 `pageSize` 多页翻取。
上游结果只过 `normalizeBars`（`packages/dsh-invest/src/host/feed/index.ts:950,997`），
没有窗口裁剪 —— 所以窗口外的 bar 会原样出去，**自己裁**。

## 3 · 一页的契约（P0）

先认清你收到的是什么（`packages/dsh-invest/src/shared/invest/manifest.ts`）：

| 字段 | 含义 | 出处 |
|---|---|---|
| `series` | `SeriesKey`：venue / family / contract / symbol / timeframe / adjust / kind。`timeframe` 是**契约周期**：`60m` 不是 `1h`，`1m` 与 `1M` 大小写敏感 | `packages/dsh-invest/src/shared/invest/manifest.ts:164-165`；`packages/dsh-invest/src/shared/invest/timeframe.ts:17-40`；`packages/dsh-invest/src/shared/invest/identity.ts:88-93` |
| `from` / `to` | epoch **毫秒**、闭区间；没给时核心已按周期算好（§2） | `packages/dsh-invest/src/shared/invest/manifest.ts:166-167` |
| `limit` | 夹紧后的**本次请求根数**，不是总历史 | `packages/dsh-invest/src/shared/invest/manifest.ts:168`；`packages/dsh-invest/src/host/feed/index.ts:734-741` |
| `session` | `'regular' \| 'extended'`；Router 总是显式传（缺省 regular），核心不按它过滤 bar | `packages/dsh-invest/src/shared/invest/manifest.ts:169-173`；`packages/dsh-invest/src/host/invest/router.ts:610-620`；`packages/dsh-invest/src/host/feed/index.ts:812-816` |
| `credentials` | 只有 `requiresApiKey` 的 venue 才由宿主按工作区解一次；不进缓存键 | `packages/dsh-invest/src/shared/invest/manifest.ts:174-178`；`packages/dsh-invest/src/host/feed/index.ts:1479-1484` |

`series.adjust` 是投影挑的默认值（有 `none` 用 `none`，否则第一档），不是逐请求可选：
`packages/dsh-invest/src/host/invest/project.ts:172-174,294`。

一页怎么做：

1. 用 `limit` 向上游要（`pageSize` 是你声明的真实单页上限，核心已经按它夹过）。
2. 解析 → 升序 → 按 `eventTime` 去重（保留**最后**出现的那条）。
3. 裁到 `eventTime >= from && <= to`。
4. 如果还多于 `limit`，**留尾部**：`slice(length - limit)` —— 离 `to` 最近的那一页。

第 4 条是渐进加载的全部秘密：图表先拿最新一页，然后问 `to = 最旧一根 - 1`，一页页往回
（`packages/dsh-invest/src/client/chart/host-provider.ts:655-674`：`cursor = oldest - 1`，
空页或 `oldest` 不前进就停）。**返回窗口头部**会留一个洞；**无视 `to` 再返回最新 N 根**
会让下一页什么都没加，图表停在一页上 —— 这就是「往左拖没历史」。

客户端还会把 Vela 的向后补历史请求夹到 5000 根再发出
（`packages/dsh-invest/src/client/chart/host-provider.ts:106-112,503`）—— 不夹会 400，症状同样是
「往左拖什么都不来」，所以别指望上游或路由替你接住超大 `limit`。

## 4 · 空页是合法页（P0）

上游对「上市前 / 假期 / 这段没有交易日」返回 `[]` 是**成功**：`return { bars: [] }`，
路由答 200，客户端干净地停下。

- **不要**抛错、**不要**返回 `not-covered`、**不要**「历史窗口没数据就改成给最新 N 根」。
- 只有当你**有可靠信号**时才能把空变错误：404、报价行为空、元数据探测说没有这只标的。
- 分不清时，空图好过一个 502 —— 502 会杀掉回填。

⚠️ `/router/query` 是另一个面：它把空页折成 `not-covered`（404，
`packages/dsh-invest/src/host/invest/router.ts:697-702`；码表 `packages/dsh-invest/src/host/invest/routes.ts:35`）。
`/router/history` 才是 200（`packages/dsh-invest/src/host/invest/router.ts:768-790`）。

## 5 · 时间戳（P0）

| 周期 | 规则 | 为什么 |
|---|---|---|
| `Bar.eventTime` | epoch **毫秒**，bar 的**开盘**时刻 | `packages/dsh-invest/src/shared/market/series.ts:33-35` |
| 日线 | 交易日 `00:00 UTC` —— **所有**市场，包括美股 | 核心的日界与自选对齐都是 UTC（`packages/dsh-invest/src/host/quotes/bar-quotes.ts:81,250`；`packages/dsh-invest/src/host/feed/gaps.ts:58-62`），湖的收盘判定也假定这个口径（`packages/dsh-invest/src/host/lake/market.ts:122-124`） |
| 分钟 | 交易所本地 bar 开盘 → epoch ms，**带真实 DST 规则** | 不要在宿主进程时区里 `Date.parse` 一个裸本地串 |
| 周/月 | 周期起点 `00:00 UTC`（周一 / 1 日），并且跨请求稳定 | **没有核心强制**（`packages/dsh-invest/src/shared/market/time.ts:80-95` 刻意不给月/季/年固定毫秒）；日志/测试要钉住 |

日线**不要**改用市场本地零点：那会让图表在另一个方向差一天，并且毁掉「上一个交易日」的判断。
构造日期用分量 + 往返校验（`Date.UTC(y, m-1, d)`），别依赖 `new Date('2026-10-20')` 的解析口味，
更别用 slash 串（`2026/10/20` 是本地时间）。

⚠️ `Bar.eventTime` 的类型是品牌类型 `EpochMs`，而核心**没有从入口导出**构造器 `epochMs()`
（`packages/dsh-invest/src/index.ts:423` 只导出 `Resolution`，没有 `EpochMs`/`epochMs`）。
所以本地转换一次：`Math.floor(t) as unknown as Bar['eventTime']`（先例
`integrations/dsh-invest-provider-tencent-finance/src/host/lake-types.ts:31-35`）。
顺手在这里拒绝 `NaN`/`Infinity` —— 它们会静默污染后面所有区间比较。

`NaN` / 空字段要抛；**`0` 是真实价格/成交量**，不能当「缺失」。
缺的 `volume` 就留 `undefined`，不要补 0（`packages/dsh-invest/src/shared/market/series.ts:44-49`）。

## 6 · 错误映射

manifest 的 `fetch` 是 SDK 风格：HTTP 状态**到不了核心**，核心 catch 你抛的错，再调你的
`classifyError`（`packages/dsh-invest/src/host/feed/index.ts:938-947`）。但核心自己抛的
`FeedError` 会**原样保留码**（`packages/dsh-invest/src/host/feed/index.ts:940-946`）—— 出站退避抛的就是 `rate-limited`
（`packages/dsh-invest/src/host/feed/index.ts:253-261`），别再包一层把它洗成 `upstream-error`。

| 情况 | 你怎么做 |
|---|---|
| 429 / 限流 | 抛 + `classifyError → 'rate-limited'` |
| 404 / 上游说不认识这个标的 | 抛 + `→ 'not-covered'` |
| 5xx / 超时 / 网络 / 解析失败 | 抛 + `→ 'upstream-error'`（或省略，缺省就是它） |
| 200 但窗口内没 bar | **不要抛**：`{ bars: [] }` |
| 200 但业务码说错 | 抛（分类按语义） |

`notCoveredStatus` 只在 `request`/`parse` 那条老路上被读
（`packages/dsh-invest/src/host/feed/index.ts:982`），对 manifest `fetch` **无效**（manifest 走的是 `venue.bars`
那条 SDK 路径，`packages/dsh-invest/src/host/feed/index.ts:938-947`）—— 要在自己的错误里映射状态码。
`classifyError` 只能返回 `'rate-limited' | 'not-covered' | 'upstream-error' | undefined`
（`packages/dsh-invest/src/shared/invest/manifest.ts:190-191`），`undefined` 按 `upstream-error`；
**永远别让 429 变成通用 502**。

## 7 · 时段与时钟

- `q.session` 缺省 `regular`；**核心只校验取值，不按 session 过滤 bar**
  （`packages/dsh-invest/src/host/feed/index.ts:812-816`）。
  上游把盘前盘后混在一起时，用与 `clock` 相同的边界自己过滤。
  湖整条跳过 extended（只存常规时段，`packages/dsh-invest/src/host/feed/shared-feed.ts:318-319`）。
- 只有真的存在盘前/盘后 bar 才声明 `clock.extended` —— 没验证过的阴影比没有更糟。
- 假期两套口径见 [`03-venue.md`](./03-venue.md) §3 末。
- `clock` 还驱动 `getCalendar`、时段底纹、开市状态。时钟错了，实时图会显得「卡住」。

## 8 · 没有 stream 时

图表每 3 s 调一次 `getBars({limit: 2})`（只在页面可见时，
`packages/dsh-invest/src/client/chart/host-provider.ts:117,716-724`），
窗口是「以当前 bar 结束的 2 根」。上游有形成中的 bar 就返回它；周末返回 `[]`。
**只返回已收盘的 bar 会让最后一根看起来冻住。**

## 9 · 不要自己缓存 bar

内存 LRU、单飞、落盘回退、湖热读、live 注册表都在宿主
（`packages/dsh-invest/src/host/feed/shared-feed.ts:302-560`；
`packages/dsh-invest/src/host/feed/index.ts:1473-1560`）。读路径**只读不写**冷段
（`packages/dsh-invest/src/host/feed/index.ts:1517-1521`）：`bars.sqlite` 由盯盘/交易的 live recorder 写。
读不中湖时会 `touch` 订阅回填（`packages/dsh-invest/src/host/feed/shared-feed.ts:531-538`），所以别关掉湖，也别自己写湖。

自己再缓存一份会忽略 `asOf` / `from-to-limit` / `stale` 标记，症状是「图上的数据和别处不一致」。
**token 缓存可以**（按 token 而不是按 bar）。

## 10 · catalog

- **`caps.markets`**：缺省 = manifest 声明的全部市场；写了必须 ⊆ 声明市场
  （`packages/dsh-invest/src/shared/invest/manifest.ts:133-135`；校验
  `packages/dsh-invest/src/shared/invest/validation.ts:79-90`）。
- **`caps.names`**：目录行带**展示名**（`description` 不只是 ticker）时才声明
  （`packages/dsh-invest/src/shared/invest/manifest.ts:136-142`）。有湖的源默认先读湖的标的目录（与 K 线同源、本地、便宜）；
  湖行可能只有代码，所以声明了 `names` 的源在「湖里一行名字都没有」时会改走你的 `catalog.list`
  （`packages/dsh-invest/src/host/feed/index.ts:1252-1290`；`packages/dsh-invest/src/host/invest/project.ts:305-307`）；
  湖行的名字来自驱动 `listInstruments()` 填的 `InstrumentFile.name`
  （`packages/dsh-invest/src/shared/lake/driver.ts:158-172`）。**湖里填了名字就不用声明 `names`**：
  `names` 只在湖没名字时才起作用，填了名字也不会额外打目录。
- **`SymbolRow`**：`{ ticker, description?, type?, mintick? }`（`packages/dsh-invest/src/shared/invest/manifest.ts:46-56`）。
  `type` 用粗粒度词（`stock`/`etf`/`index`/`crypto`），不要塞上游私有枚举。
- **`list(market, port)`** 按每个覆盖市场各调一次；legacy `/symbols` 合并各市场、
  同 ticker 保留**先声明**的那一行（`packages/dsh-invest/src/host/invest/project.ts:310-321`）。
- **`symbols` 语法二选一**：`readonly string[]`（枚举）或 `{ matches(symbol) }`（纯谓词）
  （`packages/dsh-invest/src/shared/invest/manifest.ts:58-64`）。`accepts` 只由它推导，**不读 catalog**
  （`packages/dsh-invest/src/host/invest/project.ts:44-49,241`）；抛错按 `false`（`packages/dsh-invest/src/host/feed/index.ts:793-807`）。
- **能枚举 vs 只能手写 `VENUE:TICKER`**：只有声明了 `catalog` 切面才进 `/symbols` 与选标的列表
  （`packages/dsh-invest/src/host/invest/directory.ts:119-123`；`packages/dsh-invest/src/shared/invest/projection.ts:169-172`）。
  只有 `history` + `matches` 的源仍然能按 `VENUE:TICKER` 画图（`packages/dsh-invest/src/host/invest/directory.ts:179-198`），
  但用户搜不到 —— 这是设计，不是 bug。反过来，目录里的 ticker 必须被该市场的 `symbols`
  语法接受，否则画图会 `not-covered`（`packages/dsh-invest/src/host/feed/index.ts:793-807`）。
- 翻页纪律：**必须翻完**；推进用**原始行数**，不是过滤后的有效行数
  （`integrations/dsh-invest-provider-eastmoney/src/host/catalog.ts:167-200`）；
  中途瞬时失败时「已拿到的 + 一条 warning」收尾
  （`integrations/dsh-invest-provider-szse/src/host/catalog.ts:356-367`）。
- `ticker` 逐字一致：目录、`accepts`、向上游请求用同一个字符串；路由只 `trim()`，
  不替你 uppercase（`packages/dsh-invest/src/host/feed/index.ts:789`；`packages/dsh-invest/src/host/feed/route.ts:219`）。
- 目录失败不能拖垮 K 线：手写 `VENUE:TICKER` 仍然可用（`packages/dsh-invest/src/host/invest/directory.ts:179-198`）；
  `/symbols` 失败只让搜索缺失。
- `mintick` 影响价格轴精度；`/symbols` 剥掉它，`/symbol` 保留
  （`packages/dsh-invest/src/host/feed/route.ts:184-198,209-215`；`packages/dsh-invest/src/client/chart/host-provider.ts:388-407`）。
- 宿主给目录 1 h 内存缓存 + 一份落盘副本（24 h 内算新鲜、过期后台刷新）：
  `packages/dsh-invest/src/host/feed/index.ts:719,1163-1172,1230-1245`。

## 11 · lake（历史回填 / 读通）

`lake.create(port)` 返回一个 `VenueDriver` 或它们的数组
（`packages/dsh-invest/src/shared/invest/manifest.ts:319-322`）。**`VenueDriver` 没有公开导出**：
`packages/dsh-invest/src/index.ts` 只导出 `BarSource`/`BarPage`/`BarRequest`/`MarketCalendar`/`VenueErrorKind`
（`packages/dsh-invest/src/index.ts:416-421`）。所以照 binance 的先例结构重述一份同形接口
（`integrations/dsh-invest-provider-binance/src/host/binance-spot-lake.ts:82-90`）：

```ts
{ id, implementation?, marketTypes, kinds,
  bars: { id, implementation?, marketTypes, kinds,
          calendar?, emptyIsVerified?,
          limits: { weightPerMinute, cost(request) },
          listInstruments(), fetchBars(request), classifyError(error) },
  funding?: { ... } }
```

（`packages/dsh-invest/src/shared/lake/driver.ts:51-54,97-128`。）
`fetchBars` 的 `request` 是 `{ venue, marketType, symbol, kind, tf, from, to, limit }`
（`packages/dsh-invest/src/shared/lake/driver.ts:39-48`）：`tf` 是**湖周期**（`1h`），不是契约的 `60m`（映射在
`packages/dsh-invest/src/host/invest/project.ts:34-38`）；`classifyError` 返回
`{ kind: 'rate-limit' | 'transient' | 'fatal', retryAfterMs? }`（`packages/dsh-invest/src/shared/lake/driver.ts:56-60`）。

`LakeCaps` 全字段（`packages/dsh-invest/src/shared/invest/manifest.ts:294-307`）：`markets`（**必填**）、`kinds`
（必填、非空）、`weightPerMinute`（必填、正数）、`calendars?`、`backfillOnly?`、
`backfillOnlyMarkets?`。

七条容易踩的：

1. **限速以驱动的为准**：`caps.weightPerMinute` 只校验/投影
   （`packages/dsh-invest/src/shared/invest/validation.ts:239-241`；`packages/dsh-invest/src/host/invest/runtime.ts:367-379`），
   令牌桶读 `driver.bars.limits.weightPerMinute`
   （`packages/dsh-invest/src/host/lake/scheduler.ts:428-447`）。写 caps 不会限速。
2. **日历也是驱动的才算数**：`caps.calendars` 的 key 必须是已声明市场
   （`packages/dsh-invest/src/shared/invest/validation.ts:242-246`），它不进调度；湖归一化市场读的是
   `driver.bars.calendar`（`packages/dsh-invest/src/host/lake/market.ts:90-112`；
   `packages/dsh-invest/src/host/lake/venues/service.ts:84-99`）。**只写 caps、不给驱动日历 = 把市场当 24x7。**
   `MarketCalendar.holidays` 要显式列周末（`packages/dsh-invest/src/shared/lake/driver.ts:136-141`，与 feed 的 `clock` 相反）。
3. **`map` / `maps` 是热读的唯一身份**（二者只能选一个，`packages/dsh-invest/src/shared/invest/validation.ts:262-297`）：
   `map` 单市场，`maps` 按市场各一份；投影成 `Venue.lake` 后 shared-feed 用它把一次读
   翻成湖序列键（`packages/dsh-invest/src/host/invest/project.ts:182-214`；
   `packages/dsh-invest/src/host/feed/shared-feed.ts:189-212`）。`ticker` 把行情面 ticker 映成湖里的 symbol
   （缺省原样）。**注册期只查「非空字符串 / 非空对象」**（`packages/dsh-invest/src/shared/invest/validation.ts:269-296`），
   `venue`/`marketType` 与 `create()` 实际返回的驱动对不上不会被拒；表现是
   「湖里有数据、热读永远不命中」。**两个都不给 = 只回填、不供热读**
   （`packages/dsh-invest/src/host/invest/project.ts:196-197,234`）。多市场 `maps` 用**每个市场自己的
   `symbols` 语法**挑映射，不是看请求里的 market（`packages/dsh-invest/src/host/invest/project.ts:199-214`）——
   所以各市场的符号语法必须互斥。
4. **V7（湖 ⊆ history）**：`lake.caps.markets` 的每个市场都要有可读的 history，否则注册期
   `capability-conflict`；只采集不读的源用 `backfillOnly: true`（整块）或
   `backfillOnlyMarkets`（按市场）豁免（`packages/dsh-invest/src/shared/invest/validation.ts:248-258`）。
5. **`nextFrom` 在 bars 路径上没人读**：调度器自己规划窗口；严格前进只存在于 funding 的
   翻页循环（`packages/dsh-invest/src/host/lake/venues/service.ts:266-288`）。
   别把它当 bars 的分页游标。
6. **`fetchBars` 返回的是湖的分页** `{ records, nextFrom }`，与插件的 `BarPage`（`{ bars }`）
   不是同一个类型：从 `dsh-invest` 导出的湖那个叫 `BarPage`，插件那个叫 `InvestBarPage`
   （`packages/dsh-invest/src/index.ts:416,423-428`；`packages/dsh-invest/src/shared/invest/manifest.ts:181-184`）。
7. **写湖是旁路**：调度器切窗口、按 `cost` 扣桶、失败退避，你不要在 provider 里再排一遍
   （`packages/dsh-invest/src/host/lake/scheduler.ts:428-447`）。稀疏市场（预测市场）某天没成交是事实：
   声明 `emptyIsVerified: true` 才会把空窗口记成 verified-empty 并允许完成
   （`packages/dsh-invest/src/shared/lake/driver.ts:107-114`；`packages/dsh-invest/src/host/lake/scheduler.ts:530`）。

湖的读面会拒绝过大的查询（`last` / 候选文件 / 耗时 / 行数超限）；`LakeRangeError` 由 Router
折成 `bad-args`，不重试（`packages/dsh-invest/src/host/feed/shared-feed.ts:491-499`；`packages/dsh-invest/src/host/invest/router.ts:591`）。
