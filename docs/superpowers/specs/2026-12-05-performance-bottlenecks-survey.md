# 性能卡点调研与 e2e 资源账单

**日期：** 2026-12-05
**范围：** 浏览器半（核心与子插件的 `src/client`）、host 半（`src/host` 与
`integrations/*` 的取数面）、启动产物。结论只记录当前源码里能定位到的路径；
标「待实测」的条目只证明代码路径，不承诺量级。

## 0. 2026-12-05 的处理结果

- 自选表格不再把 `frameAt` 放进 `buildGridPayload` 的依赖：空增量帧不再重建整表；
  整行数据改成按 payload 懒建、只组装被画到的行；一秒内的连续空帧合并成一次提交。
  5000 行实测：空帧从 182ms/10 降到 23ms/10，价格帧仍是 122ms/10。
- 报价订阅窗口按 100 行一块对齐（`quotesWindowRange`），块内滚动不换订阅身份。
  实测 20 次滚轮从 22 次 `sub` 降到 7 次，单条订阅最多 200 行。
- 行情 Map 上限 500 行，超出时先丢不在当前可见窗口里的最旧行；落盘从每帧一次改成
  至少间隔 10 秒，内存帧仍每帧更新。
- market 的详情 tab 由注册表包一层 `MarketVisibilityContext`（值取 `ctx.visible`），
  详情浮层隐藏后 tab 里的 `useDataset` 会退订。

下文的「卡点」保留的是改动前的代码路径与量级；后续两节里未处理的项仍是待办。

## 1. 启动与产物

| 卡点 | 证据 | 影响 |
|---|---|---|
| 客户端核心产物 6.0 MB（解码后），启动期必解析 | `e2e/performance/01-invest-tab-budget.spec.ts` 的账单（本机 2026-12-05：`dsh-invest=6035KB`） | 每次页面加载的解析/执行；Vela 已动态 import，但核心自身的图表扩展、组件与样式仍在主 bundle |
| Pine 引擎 2.4 MB 在 `apply` 期进模块图 | `packages/dsh-invest-pine/lib/client.js` 2.5 MB；`src/client/index.ts` 的 `apply` 直接 `createPineEngine()` | 不打开图表、不用 Pine 的会话也付这份解析 |
| 启动期一次 `/sources` 全量投影 | `src/index.ts` 的 `/sources` 分支（revision + ETag + 60s 缓存） | 首次加载的 JSON 体积随 provider 数增长；已有 ETag/304 与客户端缓存兜底 |

`01` 的账单是这三条的可复现入口：`DSH_E2E_PATH=e2e/performance pnpm run e2e:run`。

## 2. 浏览器半热路径

### 2.1 自选：每帧整表重建，空增量也重建

`packages/dsh-invest-watchlist/src/client/components/grid-table.tsx` 的
`buildGridPayload` / `rowData` 都依赖 `props.frameAt`；而 `frameAt` 来自
`store.lastUpdated`，空增量帧也会推进它（`store.ts` 的 `applyQuotesDelta` 空
`upsert` 分支）。因此 1 万行文档下，安静市场里的每个空帧仍会做一次 O(rows×cols)
的数组与对象分配。canvas 只省了绘制，没省这段计算。

同一路径还有两处全量序列化：

- `store.ts` 的 `applyQuotes` / `applyQuotesDelta` 每帧 `cache.rememberQuotes(...)`，
  `cache.ts` 的 `persistQuotes` 同步 `JSON.stringify` 整份行情并写 `localStorage`；
  行情 Map 只增不减，滚过的行会一直留在里面。
- 文档帧在 `store.ts` 的 `contentSignatureOf` 做两次全量 `JSON.stringify`，写入缓存
  时再序列化一次。

`02-watchlist-quotes-budget.spec.ts` 用 mux 替身把这段隔离出来：5000 行、10 个空
增量帧与 10 个价格帧各测一次 `ScriptDuration` / `TaskDuration` / 堆增量，数字落在
`watchlist-quotes-budget.json`。修复前本机 2026-12-05 的一次（并发负载下）：空帧
182ms/10 帧、价格帧 178ms/10 帧 —— 空帧几乎和真改价一样贵。

### 2.2 自选：滚动时重订报价

`store.ts` 的 `setQuotesVisible` 每次可见窗口变化都 `scheduleSync()`；订阅 key 含
整串排序后的行 id（`syncQuotes`），所以纵向滚一行就可能换一条身份。`mux/needs.ts`
的合并只按 `(refreshSec, global)` 合并 quotes，窗口本身仍是身份的一部分。宿主侧
每条新身份会立即读一次上游（`host/mux/kinds/quotes.ts` 的 `open()` 先 `readOnce()`）。

`02` 在滚动阶段统计 `sub` / `unsub` 条数与单条 key 的最大行数，断言滚完只剩一条
存活订阅，并把累计重订次数写进账单。同一次实测：20 次滚轮触发 22 次 `sub`、
21 次 `unsub`；单条订阅最多 21 行（视口窗口），滚完存活 1 条。

### 2.3 隐藏页

自选与行情都用元素可见性退订（`panel-visibility.ts`、`market/client/visibility.ts`），
图表回退轮询用 `shouldPollNow()` 拦网络。已确认的漏网在标的详情的 market 插件
tab：`instrument/overlay.tsx` 关闭时只加 `hidden`，`instrument/instance.tsx` 的
`tabBody()` 不判断可见性，`market/client/detail-tabs/use-detail-dataset.ts` 调
`useDataset` 时没传 `visible`。切到成分股/基本面/指数估值等 tab 再关详情，dataset
订阅会继续每 5 秒收帧并重渲染。

`03-hidden-page-push-budget.spec.ts` 覆盖的是同一条链的自选侧：真实 mux 下，
切到图表后 `/health.mux.pushedByKind.quotes` 必须停，切回后恢复。详情 tab 的
漏网还没进 e2e；要测它需要一个带 market tab 的标的（指数/ETF）并在关闭浮层后读
`pushedByKind.dataset`。

### 2.4 其余可测项

| 卡点 | 证据 | 何时最贵 |
|---|---|---|
| 按行情列排序或带搜索词时每帧全量 filter + sort | `watchlist-surface.tsx` 的 `quotesForView` 分支 | 5000+ 行，且表头按 `price/pct` 排序或搜索框非空 |
| 每帧 3–5 遍 O(n) 统计（状态、均涨跌、总额、资金费率） | `watchlist-surface.tsx` 的 `quoteStatus` / `avgPct` / `summaryAmount` / `hasFunding` | 默认视图也会付 |
| 每个数字格 `new Intl.NumberFormat` | `watchlist/client/grid.ts` 的 `fixed()` / `formatCompact()` | 滚动 + 每帧 `updateCells` 全视口重取 |
| 无分组时 `stickySection` 从当前行扫到 0 | `grid-table.tsx` 的 `stickySection` | 默认 `group: 'none'` 滚到深处 |
| market/home 数据集缓存每帧 `JSON.stringify` 测字节 + 800ms 全量镜像 | `market/client/dataset-cache.ts` 的 `save` / `persistMirror`；`home/client/discover/cache.ts` | 同时有 9–10 条 dataset 在推 |

自选包里的 `watchlist/client/perf.ts`（`__DSH_INVEST_PERF__` / `__dshInvestWatchlistPerf`）
当前没有被任何文件 import，是死代码：打开全局开关也不会有样本，不能当现有观测面。

## 3. host 半热路径

| 卡点 | 证据 | 触发 |
|---|---|---|
| 一份共享帧按订阅者深拷贝 + 各自 `JSON.stringify` | `host/invest/hub/topics.ts` 的 `deliver` → `copyFrame`；`host/mux/server.ts` 的 `writeFrame` | 同一身份被两个页面/面板订阅，载荷越大越明显 |
| `/data/:venue/symbols` 每页都全量读目录 | `host/feed/index.ts` 的 `symbolsOf` 先调 `catalogSymbols` 再看 `symbolCache`；`host/feed/route.ts` 构造全量数组再 `slice` | 10 万行目录按 2000/页 = 50 次全表读 |
| `/catalog/status` 每次每 slot × 每 source 查询 | `host/catalog/store.ts` 的 `report` → `sources` → `samples` | 打开标的搜索/设置状态页 |
| `/catalog/search` 1–2 字符走全表 LIKE，且再算一次 COUNT | `host/catalog/store.ts` 的 FTS 分支 | 10 万行目录下输入首字母 |
| `/lake/intents/:id/progress` 每 3 秒读整张 attempts 表 + 逐序列解析覆盖 | `host/lake/routes.ts` 的 progress 分支；`host/lake/series.ts` 的 `intentProgressOf` | 默认 `selector=all` 的大市场任务，序列数上千 |
| 每次 `recordBars` 把 tail 读三遍并在两个库各提交一次 | `host/lake/record.ts`；`host/lake/tail.ts` 的 `truncateTornLine` / `readTail` | 回填每个窗口、盯盘落盘 |
| `transaction.csv` 每笔订单事件全量读 + 全量重写 | `host/trading/order-ledger.ts` 的 `load` / `save` | 活跃策略、高频成交 |
| executor 每 500 条事件重读整份日志并哈希 | `host/trading/executor-session-service.ts` 的 checkpoint | 长会话 |
| `marks()` 每个标的跨 source/timeframe 全扫 + 排序 | `host/feed/bars-cache.ts` 的 `marks`；`host/trading/market-observation-host.ts` | 一个会话持仓标的多、历史长 |

宿主侧的共同放大器是 `node:sqlite` 的同步查询跑在事件循环上：一次大查询会同时
堵住 mux 推帧与其它 HTTP 路由。上面几条里，目录分页、catalog status、湖进度都
属于这一类。

## 4. 已进 e2e/performance 的故事

| 故事 | 覆盖 | 判据 |
|---|---|---|
| `01-invest-tab-budget.spec.ts` | 启动 → 右栏 → 投资 tab 的 CPU/堆/DOM/网络/包体积 | tab 正文根可见；账单 JSON |
| `02-watchlist-quotes-budget.spec.ts` | 5000 行自选：空帧、价格帧、滚动重订、隐藏退订 | 单条订阅只含可见窗口；滚完不泄漏；隐藏后存活订阅 0 |
| `03-hidden-page-push-budget.spec.ts` | 真实 mux：可见期推帧、隐藏期停推、恢复期恢复 | `pushedByKind.quotes` 的阶段性差值；`mux.sockets === 1` |

共用采集面在 `e2e/performance/harness.ts`（CDP、GC 后指标、网络账本、长任务、
`/health`）与 `helpers.ts`（quotes mux 替身、自选种子）。

### 还没进 e2e 的三条（按可测性排）

1. **详情 tab 隐藏后仍订阅**：用带 market tab 的指数/ETF 打开详情，切到
   `market:constituents` 或 `market:index-facts`，关闭浮层，读
   `/health.mux.pushedByKind.dataset` 的阶段差值；需要处理上游失败时的 skip。
2. **目录分页重复全表读**：在真实宿主里连续请求
   `/dsh-invest/data/<venue>/symbols?offset=0,2000,…`，比较第 0 页与第 N 页耗时；
   需要先触发目录 warm，否则量到的是空目录。
3. **湖进度 O(序列数)**：建一个 `selector=all` 的下载 Intent（或直接 POST
   `/lake/downloads/static`），在页面里给 `/lake/intents/:id/progress` 的每次轮询
   计时，并用独立 `/health` 探针观察宿主停顿；任务本身可能跑很久，适合只测进度
   接口而不等下载完成。

## 5. 不做阈值的理由

同一台机器重跑墙钟抖动 10%–30%，CI 与开发机的负载也不同。故事只钉**行为**
（订阅数、可见行、推帧是否停止）并输出可比对的 JSON；耗时与堆差值留给同机前后
对比，不在 CI 里设绝对阈值。
