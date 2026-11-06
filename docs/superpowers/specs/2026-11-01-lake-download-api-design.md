# 行情湖离线数据管理 · 架构设计 v4

- 状态：草案 v4.1（按严格架构评审重做；不引入任何 part 旁文件）
- 日期：2026-11-02
- 关联：`2026-10-26-market-data-lake-design.md`、`docs/download_historical_data/index.html`

## 1 · 业务

用户对一个市场的若干标的做三件事：

1. **静态下载**：补齐 `[from, to]`。
2. **下载到最新**：从 `from` 补到当下最新已收线 bar，补完结束。
3. **订阅**：长期跟随，永远补到最新。

界面按标的展示；每个标的下有 `kind × tf` 序列；要能看覆盖/缺口、暂停/重试/取消、核对缺失。

## 2 · 事实、派生、投影

| 层 | 内容 | 是否持久化 |
|---|---|---|
| 意图事实 | `Intent`（不可变命令）、`Suppression`（暂停）、`Completion`（latest 冻结终点） | 是 |
| 市场事实 | 文件（part/tail）、CSV（calendar / missing checks）、listings | 是 |
| 尝试事实 | `FetchAttempt`（试过哪段、结果） | 是（append-only） |
| 派生 | 覆盖段、work、进度、ETA、任务卡片 | 否 |
| 索引 | `series_part` / `series_tail` / `series_state` | 可重建 |

铁律：**派生只读事实，事实不读派生**。

## 3 · Intent（不可变命令）

```ts
type Target =
  | { kind: 'range'; from: number; to: number }
  | { kind: 'latest'; from: number }
  | { kind: 'follow'; from: number };

interface Selector {
  kind: 'list' | 'all' | 'rank';
  symbols: readonly string[];   // kind=list 时是输入；once 的 all/rank 是冻结快照
  rank?: number;                // kind=rank
  frozen: boolean;              // once=true；follow=false
  resolvedAt?: number;
}

interface Intent {
  id: string;
  requestId?: string;
  venue: string;
  marketType: string;
  target: Target;
  selector: Selector;
  kinds: readonly Kind[];
  tfs: readonly Timeframe[];
  createdAt: number;
}
```

- 三种业务动作 = `Target` 三个分支；没有 `to?` 的隐式语义，也没有 `(to, follow)` 非法态。
- `once` 在创建时解析 `all/rank` 并冻结 `symbols`；`follow` 每轮重新解析（`includeNew` 即此意）。
- Intent 不含 `paused/resolvedEnd/finishedAt/state`；这些都出去。

### 3.1 Suppression（暂停）

```json
{ "version": 1, "items": [
  { "scope": { "kind": "intent", "intentId": "in_…" }, "pausedAt": 1762000000000, "reason": "user" },
  { "scope": { "kind": "symbol", "venue": "binance", "marketType": "usdm", "symbol": "BTCUSDT" }, "pausedAt": 1762000000000 },
  { "scope": { "kind": "series", "seriesId": "binance:usdm:BTCUSDT:trade:5m" }, "pausedAt": 1762000000000 }
] }
```

- 按**标的**暂停与它被几个 Intent 覆盖无关；这正是 UI 卡片要的粒度。
- 恢复 = 删除对应 scope；不改 Intent。

### 3.2 Completion（只给 latest 一次）

```json
{ "version": 1, "items": { "in_…": { "resolvedTo": 1761951600000, "at": 1762000000000 } } }
```

- latest 第一次追平时写 `resolvedTo`，之后目标终点固定，不会随新 bar 复活。
- 静态不需要（`to` 已在 Target 里）。
- `state` 不存；每次由覆盖重算，覆盖回退时状态会诚实地回到 running。

### 3.3 FetchAttempt（append-only）

`_meta/attempts.jsonl`，一行一条：

```json
{"type":"attempt","intentId":"in_…","seriesId":"binance:usdm:BTCUSDT:trade:5m",
 "from":1730419200000,"to":1735689600000,"at":1762000000000,"outcome":"empty"}
{"type":"retry","intentId":"in_…","at":1762000100000}
```

- `outcome`：`bars | empty | error`；`error` 带 `code`（如 `-1121`）。
- work 只考虑「当前 retry 之后」的尝试；`empty` 连续 3 次或 fatal 1 次 → 该窗口标记 `unavailable`，不再重生。
- `retry` 追加一条事件重新计数，不删除历史。
- 保留期：覆盖后 / 30 天；超过后截断。

## 4 · 覆盖事实

### 4.1 part 就是 parquet，没有旁文件

```
<series>/part-<first>_<last>.parquet
<series>/tail.jsonl
```

- **不允许** `part-*.meta.json`、series manifest、coverage 旁文件；湖里每一份文件都必须是数据本身。
- part 内的真实覆盖段（一个 part 可以有多段）不写进湖，只进 SQLite 派生索引。
- 写 part：tmp → fsync → rename；随后在同一进程里把 segments/rows/bytes 写进 `series_part`。
  崩溃在 rename 与索引之间：part 存在但索引没有 → `unknown`，按需读 parquet 的 `eventTime` 补索引。
- 合并可以跨洞；合并后的 segments 由输入 part 的索引取并集（输入未索引则先补扫）。
- 文件名里的区间只给人看，**不参与判定**。

### 4.2 派生索引

SQLite（可重建）：

- `series_part(series_id, file, segments_json, rows, bytes, indexed_at)`——**唯一**的 part 覆盖索引；没有它就没有旁文件。
- `series_tail(series_id, segments_json, rows, bytes, mtime)`
- `series_state` 保留（首尾/part 数/字节，用于列表）。

规则：**索引里没有的 part = `unknown`，不是连续**。work 派生或覆盖查询遇到 `unknown` 时才补扫；
启动不扫全湖。

### 4.3 唯一覆盖解析器

```ts
type CoverageStatus = 'covered' | 'missing' | 'verified-empty' | 'closed' | 'unknown';
type Segment = { from: number; to: number; status: CoverageStatus; reason?: string };

resolveCoverage(seriesKey, range, facts): Segment[]
```

优先级（唯一实现，API 与调度器共用）：

1. `unknown`：该区间有未索引的 part（不知道，不等于连续）。
2. `covered`：`series_part` / `series_tail` 的段（有数据优先于任何“应当为空”的断言）。
3. `verified-empty`：`missing_data_checks.csv` 中 `verified=true` 且覆盖该区间。
4. `closed`：`calendar` 的 sessions/holidays 判定休市。
5. `missing`。

`verified-empty` 与 `closed` 都算「不需要下载」，但 UI 可区分。

## 5 · Market（注册时归一化）

```ts
interface Market {
  venue: string;
  marketType: string;
  label: string;                    // provider 可选，缺省 `${venue} · ${marketType}`
  kinds: readonly Kind[];
  timeframes: readonly Timeframe[];
  calendar: {
    timezone: string;               // IANA
    sessions: readonly { open: string; close: string }[];  // 00:00–24:00 = 7×24
    holidays: readonly string[];    // YYYY-MM-DD
  };
  volumeOf?: (symbol: string) => Promise<number | undefined>;
}
```

- provider 注册时给出可选元数据，核心**一次补齐**；调用点拿到的 `Market` 字段全必填。
- `lastClosedBar(tf, now, calendar)`、`openRanges(from, to, calendar)` 是纯函数，不是端口。
- 不再有 `MarketClock` / `tradingRanges` / `MarketMeta` 三件套。

## 6 · 组件

```
IntentStore ─┐
Suppression ─┼─► WorkPlanner ─► Scheduler ─► fetch/record
AttemptLog  ─┤                     │
Completion ─┘                     ▼
                     CoverageResolver ◄─ SidecarIndex ◄─ files/CSV
MarketRegistry ─────────────────────┘
Projections（纯函数）◄─ IntentStore + CoverageResolver + Suppression
```

- **IntentStore**：只追加/删除 Intent，CAS。
- **Suppression** / **Completion** / **AttemptLog**：各自小而独立的写入口。
- **CoverageResolver**：唯一覆盖规则；读 `series_part` / `series_tail` + CSV + calendar。
- **WorkPlanner**：每 tick 从 Intent × 覆盖 × Attempt 派生，不落盘。
- **Scheduler**：weight 桶、公平、执行；无持久状态。
- **Projections**：纯函数，供 API 与测试。

## 7 · 接口

统一信封（所有 lake 响应）：

```json
{ "readOnly": false, "writerPid": 1234, "revision": 7, "generatedAt": 1762000000000, "...": "..." }
```

时间 API 用 epoch ms；磁盘 CSV 用 ISO-8601；错误 `{code,message}`。

### 7.1 三个业务入口（同一命令，固定 Target 分支）

- `POST /lake/downloads/static` → `Target{kind:'range'}`
- `POST /lake/downloads/latest` → `Target{kind:'latest'}`
- `POST /lake/subscriptions` → `Target{kind:'follow'}`

Body 相同：

```json
{ "requestId": "…",
  "selector": { "kind": "all" },
  "kinds": ["trade"], "tfs": ["5m", "1h"],
  "from": 1730419200000,
  "to": 1761955200000 }
```

- `static` 必须给 `to`；`latest/follow` 必须不给。
- `selector`：`{"kind":"list","symbols":[…]}` / `{"kind":"all"}` / `{"kind":"rank","rank":50,"order":"volume"}`。
- 三个入口共用同一个校验/归一实现（同一函数），只是固定 Target 分支。
- 不按标的数/序列数拒绝 Intent：全市场 5222 个标的是合法输入。资源压力由调度器
  每 tick 的窗口/权重配额吸收，而不是把一条合法 Intent 变成 400。
- `requestId` 持久化幂等。

响应 `202`：`{ "intent": { "id": "in_…", "state": "queued", "symbols": 533, "series": 1066 } }`

### 7.2 Intent 资源

- `GET /lake/intents?state=&venue=&marketType=&q=&limit=&cursor=`（`state` 是投影，不是存储）
- `GET /lake/intents/:id`（含 `series` 摘要与 `unavailable` 计数）
- `POST /lake/intents/:id/pause|resume`（写/删 Suppression）
- `POST /lake/intents/:id/retry`（append `retry` 事件）
- `POST /lake/intents/:id/extend`：`{ tfs?, kinds?, to? }` → 新建 Intent（`supersedes:[id]`）并给旧 Intent 加暂停；不原地改。
- `DELETE /lake/intents/:id`：删 Intent + 它的 Suppression/Completion；Attempt 保留（按序列的事实）；数据保留。
- `POST /lake/symbols/:venue/:marketType/:symbol/pause|resume`（按标的 Suppression）

### 7.3 事实读接口（无合成状态）

`GET /lake/intents` 返回 Intent + `state`（纯投影）。

`GET /lake/series?venue=&marketType=&symbol=&kind=&tf=&from=&to=`

```json
{ "series": [{
  "seriesId": "binance:usdm:BTCUSDT:trade:5m",
  "kind": "trade", "tf": "5m",
  "firstTs": 1730419200000, "lastTs": 1761951600000,
  "parts": 7, "tailRows": 214, "bytes": 1200000,
  "segments": [{ "from": 0, "to": 0, "status": "covered" }],
  "wantedBy": [{ "intentId": "in_…", "from": 1730419200000, "to": null, "target": "latest" }]
}] }
```

- 每个 `(kind,tf)` 一行；`segments` 来自 `resolveCoverage`。
- 不合成 intent/标的级 state；「一行一个标的、进度平均」是客户端纯函数 `projectTasks` 的事。

`GET /lake/coverage?seriesId=…`：单序列的 `segments`（上面行的子集）。

`GET /lake/markets`：市场 + 标的数 + kinds/timeframes/calendar + **health/rate**：

```json
{ "markets": [{ "venue": "binance", "marketType": "usdm", "label": "…",
  "symbols": 533, "kinds": ["trade"], "timeframes": ["5m", "1h"],
  "calendar": { "timezone": "UTC", "sessions": [{"open":"00:00","close":"24:00"}], "holidays": [] },
  "enabled": true,
  "health": { "state": "live", "backoffUntil": null, "lastError": null,
              "rate": { "barsPerMinute": 540, "requestsPerMinute": 12, "weightPerMinute": 240 } } }] }
```

- **没有 `/lake/tasks`**；ETA 是客户端 `remainingBars / rate`。

`GET /lake/markets/:venue/:marketType/symbols?q=&order=symbol|volume&limit=&cursor=`

### 7.4 缺失核对与日历

- `GET /lake/missing-checks?venue=&marketType=&symbol=&kind=&verified=`
- `POST /lake/missing-checks`：行级 upsert（按 `seriesPath + kind + timeframe + from/to`），保留无法解析的行。
- `GET /lake/calendar?venue=&marketType=`
- `PUT /lake/calendar`：整表替换，保留坏行。

CSV 列（磁盘）：

```csv
venue,marketType,symbol,kind,timeframe,from,to,reasonType,reason,verified,evidenceUrl,seriesPath
```

### 7.5 存储与运维

- `GET /lake/storage`：parts/tail/cache/meta 分解、按市场、待压实、`freeBytes`。
- `POST /lake/compact`
- `POST /lake/reindex?seriesId=`：按需补索引；不带参数则后台分片推进。
- `POST /lake/rebuild-cache`

## 8 · 投影（纯函数，有单测）

```ts
projectIntent(intent, seriesIndex, market, suppressions, completions, attempts): IntentView
projectTasks(intents, seriesBySymbol, suppressions): TaskView[]
```

- `projectIntent` 输出 `state: queued|running|paused|blocked|failed|done|live`、`reason?`、`degraded` 计数。
- 规则集中一处，例如：
  - 任一 Suppression（intent/symbol/全部序列）→ `paused`
  - 市场未启用/只读 → `blocked(venue-unavailable)`
  - 目标区间存在 `unknown` → `blocked(indexing)`
  - 全部序列 `unavailable` → `failed`
  - once 且 `missing=0` → `done`；follow 且 `missing=0` → `live`
  - 其余 → `running`
- `projectTasks` 按 `(venue,marketType,symbol)` 聚合；状态规则与策略 tab 的 `latestRunOf` 同样“只有一处”。
- 两者都不含运行时 rate/backoff（它们在 `/markets.health`）。

## 9 · 调度

1. 每个 tick：读 Intent、Suppression、Completion、Attempts；解析 follow selector。
2. 每个 Intent 目标：range→`to`；latest→Completion.resolvedTo ?? `lastClosedBar`；follow→`lastClosedBar`。
3. `resolveCoverage` → `missing` 段；减去「当前 retry 后已 empty×3 / fatal」的窗口；切 ≤90 天。
4. weight 桶按市场执行；同市场 newest first；Intent 间轮转。
5. 成功 → `recordBars`（tail + SQLite + tail segment）；压实写 part，并把 segments 写进 `series_part`。
6. 每 tick 末：latest 若 `missing=0` → 写 Completion；state 只是投影，不写。
7. RateMeter 更新；429 整市场退避；ENOSPC 整市场暂停 60s。

**每 tick 的扫描量必须有界**（2026-11，全市场计划放开之后补的约束）：

- 规划成本是 O(序列数)，而执行上限是 `perTick`（缺省 3）。全市场 Intent 一轮全量解析
  覆盖 = 拿五千多次磁盘扫描换 3 个请求（空湖实测 1.3 s/tick，真实湖更慢，而且这段时间
  宿主的事件循环是堵的）。
- 所以每个 Intent 有一个**扫描游标**：一轮只看 `scanWindow` 条（缺省 512），窗口还有
  活就留在原地，干涸了才推进；跑满一圈回到起点。游标只决定「这一拍看哪一段」，
  事实仍然每拍现读，不是队列。
- latest 的完成判定要验全部序列，因此只在一个扫描周期**整圈无活**时做；否则它会在
  每一拍把刚省下的扫描又做一遍。
- 台账/日历（`calendar.csv` / `missing_data_checks.csv`）按市场在 tick 内读一次，
  不逐序列读。
- **selector 解析读名录索引，不打上游**：`driver.bars.listInstruments()` 是网络请求，
  而 follow 的 `all` / `rank` 每拍重解。名录 6 小时一刷、本身就是它的权威读面；
  新湖上索引还没建时才回退到实时目录（与 `/lake/symbols` 同一口径）。

## 10 · 一致性与失败

- 单写者；只读实例所有写 `409 lake-read-only`；读响应带 `readOnly/writerPid`。
- Intents/Suppression/Completion：各自 CAS + 进程内互斥链；Attempt 追加。
- part 写完但未入索引：覆盖 `unknown`，按需读 parquet 补索引；不丢数据，也不伪造连续。
- 索引丢失/损坏：`unknown`，按需重扫 parquet 重建；`rebuild-cache` 后由后台索引器推进。
- 取消/重试：无队列残留；work 下一 tick 自然消失/重建。
- 覆盖回退（删 verification、补对账洞）：state 自动回 `running`，不靠写回。

## 11 · 迁移

1. `subscriptions.json` → `Intent{target:{kind:'follow'}, selector:{kind:'all'|'list',frozen:false}}`。
2. `backfill.queue.json` → 丢弃（日志提示），用户按需重建 Intent。
3. 不做启动全湖扫描：`series_part` 为空时覆盖为 `unknown`，首次查询/派生时按需读 parquet 补索引；
   `POST /lake/reindex` 可后台分片推进（可中断，记录 `indexed_at`）。
4. `series_state` 保留；新增 `series_part` / `series_tail`。

## 12 · 分阶段

| 阶段 | 内容 |
|---|---|
| P0 | `series_part`/`series_tail` 索引 + `resolveCoverage` + 按需扫 parquet |
| P1 | IntentStore / Suppression / Completion / AttemptLog + 三个入口 + WorkPlanner + Scheduler |
| P2 | Market 归一化 + `/intents` `/series` `/markets` + `projectIntent`/`projectTasks` |
| P3 | CSV 缺失核对 + calendar sessions + `closed/verified-empty` 接入 |
| P4 | storage/compact/reindex/rebuild + 旧队列/订阅下线 |
| P5 | UI 接读（另立计划） |

## 13 · 取舍

- **Intent 不可变**：暂停、完成、重试都是独立事实；调度器不写意图。
- **没有持久队列**：work 每 tick 派生；只有「试过什么」被持久化。
- **读面有 30 秒索引租约**：页面每 5 秒轮询一次，一次要问几千条序列的覆盖。湖自己写的
  数据会立刻更新索引，所以租约只影响「用户手改目录」的可见延迟；要看立刻的实扫结果走
  `POST /lake/reindex`。调度器不用租约 —— 它要的是这一拍的事实。
- **名录索引按文件身份记忆**：`_meta/instruments.index.json` 在真实湖上是几十 MB
  （ccxt 一百多家交易所合计十万+ 标的），解析要 200~300ms 并临时分配几百 MB；而
  `/markets`、`/symbols` 是每几秒轮询一次的读接口。按 `inode/mtime/size` 记忆解析结果，
  刷新用 rename 原子替换，所以文件一换就重解析。
- **没有旁文件**：覆盖索引只在 SQLite；丢了就按需扫 parquet，未知即补扫。
- **没有服务端任务状态**：`/intents` 与 `/series` 是事实读；卡片是客户端纯投影。
- **没有 `/tasks` 资源**：和策略 tab 一样，投影有名字、有测试、有 tie-break。
- **Market 在注册边界补齐**：调用点无 `Partial`。
- **CSV 仍是权威**：行级 upsert，保留无法解析行；不换成 jsonl。

## 14 · 两处明确的范围外

1. **数据族注册表**：`KindSchema` 取代 `DATA_KINDS`/`Bar` 固定列/`hot_bars` 固定列，
   是独立的数据契约项目；本次仍只支持四个 OHLCV 族。评审的批评成立，但不塞进下载设计。
2. **完整交易日历引擎**：只做 `calendar.sessions + holidays` 与纯函数 `lastClosedBar/openRanges`；
   半日市、临时休市改由 CSV 覆盖。A 股 provider 需要自己提供 calendar。

## 15 · 待定

无。若评审认为 `Completion` 也应并入 Intent（接受一次写回），或 CSV 应改为 API 拥有的断言日志，
可以直接改；当前选择是「意图不可变 + 事实分离」。
