# 行情湖下载管理 · 接口与架构设计

- 状态：草案 v2（已按 builder check 修正）
- 日期：2026-11-01
- 关联：`2026-10-26-market-data-lake-design.md`、`docs/download_historical_data/index.html`

## 1 · 目标

给「历史数据下载」界面完整的控制面：**静态区间下载、补到最新的一次性下载、持续订阅**三种意图；按**标的**组织任务；能看覆盖/缺口、暂停/重试/取消、核对缺失数据；不破坏「文件是权威、SQLite 是缓存」。

非目标：多写者、远端共享、鉴权、云端存储、回测派生、把交易所协议写回核心。

## 2 · 三种意图

| 模式 | 起点 | 终点 | 结束 | 追新 |
|---|---|---|---|---|
| `static` | `from` | `to`（固定） | `[from,to]` 无 `missing` | 否 |
| `latest` | `from` | 完成时的最新已收线 bar | 追平后冻结 `targetTo`，进入 `done` | 否 |
| `subscription` | `since` | 永远「现在」 | 永不结束；追平后 `live` | 是 |

`latest` 与订阅必须分开：前者补完课就停；后者长期跟随。三者的共同执行单位都是**序列**（`symbol × kind × tf`），都按**缺口段**拉取。

## 3 · 现有基线

| 模块 | 现有能力 |
|---|---|
| `index.ts` | 写锁、缓存懒开、60s 同步 / 5min 压实 / 1h 预算 |
| `sync.ts` | 订阅 → 计划 → 取数；weight 桶、429 退避、`backfill.queue.json` |
| `planner.ts` | forward（`lastTs+1→now`）+ backward（90 天窗口） |
| `scope.ts` | `subscriptions.json`，revision + CAS |
| `record.ts` / `tail.ts` | tail 追加 + SQLite 单事务 |
| `compact.ts` / `sweep.ts` | tail→part、成对合并、阈值/6h 补压 |
| `cache.ts` | `series_state` / `hot_bars` / `indicator_cache` |
| `routes.ts` | 10 个 `/lake/*` 端点 |
| `venues/` | `BarSource` 契约、注册表、`investLakeVenues` |

### 3.1 P0 缺陷：part 文件名不能当作精确覆盖

现在的压实与合并会**跨洞**：

- `compact.ts` 用 tail 首尾给 part 命名；tail 里若有洞（拉取失败/部分成功），洞被算进覆盖。
- `mergeParts` 只合并相邻 part，不检查两段之间连续；名字取并集首尾。
- `verify` 只校验行数与首尾，不校验连续性。
- `coverageOf` 直接信文件名首尾。

今天没咬人，是因为 planner 只做连续窗口；新设计**故意**留洞（未取、失败、verified-missing），
所以 P2 的缺口计划、`/lake/coverage`、`done` 判定都站在错误前提上。**P0 必须先修**：

1. 压实 tail 时按 `eventTime` 切成**连续段**（相邻差 > `tfMs` 即断开），每段一个 part。
2. 合并只允许**连续**的相邻 part：`right.firstTs - left.lastTs <= tfMs`。
3. 合并后校验连续性（逐根 `next - prev <= tfMs`），不只首尾。
4. 已有的湖做一次 `verify-coverage` 扫描：发现洞的 part 读回、按连续段重写。
5. 覆盖判定继续只读文件名——前提是 1–3 成立。

## 4 · 架构

```
浏览器 ── HTTP /lake/* ──► routes.ts ── deps ──► LakeRuntime
                                               ├─ JobStore        _meta/downloads.json（意图）
                                               ├─ ScopeStore      _meta/subscriptions.json
                                               ├─ CoverageService part 区间 + tail + listings + CSV
                                               ├─ Syncer          队列 + 调度 + 限速 + 暂停
                                               ├─ RateMeter       内存滚动窗口
                                               └─ LakeCache       _cache/lake.sqlite（水位，可重建）
```

新增：JobStore、CoverageService、MarketService、RateMeter。

## 5 · 数据模型

### 5.1 DownloadJob（`_meta/downloads.json`）

```json
{
  "version": 1, "revision": 7,
  "jobs": [{
    "id": "dl_01J9Z6W3Q8",
    "requestId": "8f0f0b1e-…",
    "mode": "latest",
    "venue": "binance", "marketType": "usdm",
    "symbols": ["BTCUSDT", "ETHUSDT"],
    "kinds": ["trade"], "tfs": ["5m", "1h"],
    "from": 1730419200000, "to": null,
    "state": "running",
    "pausedSymbols": [],
    "failures": { "ETHUSDT": { "code": "rate-limit", "message": "429", "at": 1762000000000 } },
    "lastError": null,
    "createdAt": 1762000000000, "updatedAt": 1762000000000,
    "targetTo": null, "finishedAt": null
  }]
}
```

- `to`：`static` 必填；`latest` 为 `null`。
- `requestId`：持久化，用于重放幂等（重启后仍认）；缺省按内容哈希。
- `targetTo` / `finishedAt`：**只在 `latest` 完成时写一次**（`targetTo = 当时的 lastClosed`）。
  这是「Job 只存意图」的唯一例外，用来冻结终态，避免新 bar 让它复活。
- 进度不存：由 `series_state` + 目标区间派生。
- 保留：`done`/`cancelled` 最多 100 条；`running/paused/failed` 不淘汰。

### 5.2 队列项（`_meta/backfill.queue.json`）

```json
{ "id": 12, "jobId": "dl_01J9Z6W3Q8", "seriesId": "binance:usdm:BTCUSDT:trade:5m",
  "from": 1730419200000, "to": null, "nextFrom": 1730419200000 }
```

- **一个队列项 = 一个 (job, series)**，不跨 Job 合并——否则取消/重试会互相伤害。
- 同一 `(jobId, seriesId)` 只保留一项；重复入队取区间并集。
- `to: null` 表示 latest；执行时算 `lastClosed`。
- 旧文件无 `to:null` 时按数值兼容。
- 订阅**不**走这条队列（沿用现有 planner）；P5 再统一，避免同序列双拉。

### 5.3 订阅条目

```ts
interface ScopeEntry {
  id?: string;      // 稳定 id；旧文件缺失时按字段哈希派生，下次写回持久化
  paused?: boolean;
}
```

`symbols:'*'` 的展开仍按实时名录；任务投影按 symbol 排序分页，不保证跨请求稳定（名录变化时接受）。

### 5.4 覆盖区间

```ts
type CoverageStatus = 'covered' | 'empty' | 'missing';
interface Segment { from: number; to: number; status: CoverageStatus;
  reason?: 'pre-listing' | 'delisted' | 'calendar' | 'verified-missing'; }
```

判定优先级（高 → 低）：

1. 完全在 `listings` 之外 → `empty`（pre-listing / delisted）
2. 命中 `missing_data_checks.csv` 的 `verified=true` → `empty`
3. 落在 driver 的 `tradingRanges` 之外，或 `calendar.csv` 标记休市 → `empty`（calendar）
4. 被 part 区间 ∪ tail 首尾覆盖 → `covered`（P0 保证精确）
5. 其余 → `missing`

裁剪到查询区间；相邻同状态合并；最多 500 段。

### 5.5 市场级 CSV

`<venue>/<marketType>/calendar.csv`：

```csv
date,isOpen,openTime,closeTime,timezone,note
2026-10-01,true,09:30,15:00,Asia/Shanghai,
```

- 日级；`openTime/closeTime/timezone` 可选。
- 盘中时段优先由 driver 的 `tradingRanges` 给出；`calendar.csv` 负责节假日/临时休市覆盖。
- 磁盘时间用 ISO-8601；API 用 epoch ms。

`<venue>/<marketType>/missing_data_checks.csv`：

```csv
venue,marketType,symbol,timeframe,from,to,reasonType,reason,verified,evidenceUrl,seriesPath
binance,usdm,BTCUSDT,5m,2024-10-02T00:00:00Z,2024-10-02T04:00:00Z,exchange-outage,维护,true,https://…,binance/usdm/BTCUSDT/trade/5m
```

- `timeframe` 精确匹配；`*` 表示全周期。
- 重写时**保留无法解析的行**（原样写回），只追加/更新匹配行；`verified` 只能由接口改。
- 坏行计数并在 `GET /lake/missing-checks` 的 `invalid` 字段报告。

## 6 · 状态机

### 6.1 一次性 Job

```
queued ──有缺口──► running ──无 missing──► done（写 targetTo/finishedAt，终态）
  ▲                  │ ├─用户暂停──► paused ──恢复──► running
  │                  │ ├─全部标的失败──► failed ──重试──► running
  │                  │ └─用户取消──► cancelled（终态）
  └── paused/failed 重新入队
```

- `done` 是**终态**：新 bar 不会复活它；要追新请建 `latest` 或订阅。
- ENOSPC/磁盘满：`paused` + `lastError`（自动暂停），不是新状态。
- 状态枚举：`queued | running | paused | failed | done | cancelled`。

### 6.2 订阅

```
idle ──► backfilling ──► live
  ▲           │            │
  └── paused ◄┴────────────┘
```

- `live`：`since → now` 无 `missing`。
- 暂停只跳过执行，不删条目。

## 7 · 接口

约定：前缀 `/dsh-invest/lake`；JSON；256 KB；**API 时间一律 epoch ms**；错误 `{code,message}`；
列表 `limit`（≤200）+ `cursor`；写操作 `202`；只读实例写接口 `409 lake-read-only`。

### 7.1 市场与标的

`GET /lake/markets`

```json
{ "markets": [{
  "venue": "binance", "marketType": "usdm", "label": "Binance · U 本位永续",
  "symbols": 533, "kinds": ["trade"], "timeframes": ["1m", "5m", "1h", "1d"],
  "calendar": { "mode": "24x7", "timezone": "UTC" },
  "enabled": true, "readOnly": false
}]}
```

- `label` 缺省由核心拼 `${venue} · ${marketType}`；marketType 的中文名来自 driver 可选 `label`。
- `timeframes` = driver 可选 `timeframes`，否则 `TIMEFRAMES`。
- `calendar` = driver 可选 `calendar`，否则 `{mode:'24x7',timezone:'UTC'}`。
- `enabled` = 已注册驱动；`readOnly` = 本实例无写锁。

`GET /lake/markets/:venue/:marketType/symbols?q=&order=symbol|volume&limit=&cursor=`

```json
{ "symbols": [{ "symbol": "BTCUSDT", "status": "TRADING",
  "listedFrom": 1567468800000, "listedTo": null, "volume24h": 123456789 }],
  "nextCursor": null }
```

`volume` 需要 driver 可选 `volumeOf`；没有则 `400 order-unsupported`。

### 7.2 覆盖

`GET /lake/coverage?seriesId=…` 或 `?venue=&marketType=&symbol=&kind=&tf=&from=&to=`

```json
{ "seriesId": "binance:usdm:BTCUSDT:trade:5m",
  "from": 1730419200000, "to": 1761955200000,
  "firstTs": 1730419200000, "lastTs": 1761951600000,
  "parts": 7, "tailRows": 214, "bytes": 1200000,
  "segments": [
    { "from": 1730419200000, "to": 1735689600000, "status": "covered" },
    { "from": 1735689600000, "to": 1738368000000, "status": "missing" }
  ] }
```

### 7.3 一次性下载

`POST /lake/jobs`

```json
{ "requestId": "8f0f0b1e-…", "mode": "static",
  "venue": "binance", "marketType": "usdm",
  "symbols": { "all": true }, "kinds": ["trade"], "tfs": ["5m", "1h"],
  "from": 1730419200000, "to": 1761955200000 }
```

- `mode=latest` 禁止 `to`。
- `symbols`：`{"all":true}` / `{"top":50,"order":"volume"}` / `{"list":[...]}`。
- 校验：市场、kinds ⊆ driver.kinds、tfs ⊆ timeframes、`from<to`（static）、`from<now`。
- 名录缺失时触发一次 `listInstruments()`；失败 `409 catalog-unavailable`。
- 上限：`symbols ≤ 5000`、`series ≤ 50000`，否则 `400 too-many-series`。
- 相同 `requestId` 返回同一个 Job。

`202`：

```json
{ "job": { "id": "dl_…", "mode": "static", "state": "queued", "symbols": 533, "series": 1066 } }
```

`GET /lake/jobs?mode=&state=&venue=&marketType=&q=&limit=&cursor=`

```json
{ "jobs": [{ "id": "dl_…", "mode": "latest", "venue": "binance", "marketType": "usdm",
  "symbols": 533, "seriesTotal": 1066, "seriesDone": 812, "coveragePct": 0.76,
  "state": "running", "createdAt": 1762000000000, "failures": 2,
  "rate": { "barsPerMinute": 540, "requestsPerMinute": 12, "weightPerMinute": 240 },
  "etaMs": 1680000, "lastError": null }], "nextCursor": null }
```

`GET /lake/jobs/:id` → 单条；`GET /lake/jobs/:id/symbols?...` → 每标的：

```json
{ "symbols": [{ "symbol": "BTCUSDT", "state": "running",
  "seriesTotal": 2, "seriesDone": 1, "coveragePct": 0.93,
  "segments": 4, "currentTf": "5m", "lastError": null }], "nextCursor": null }
```

控制：

- `POST /lake/jobs/:id/pause|resume|retry|cancel`
- `POST /lake/jobs/:id/symbols/:symbol/pause|resume`
- `DELETE /lake/jobs/:id`：删 Job 与其队列项；**已落盘数据保留**（v1 不做数据删除）。

### 7.4 订阅

沿用 `GET/PUT /lake/subscriptions`（revision + CAS）。新增：

- `POST /lake/subscriptions/entries`：按 `(venue,marketType,kinds,timeframes)` 合并/新增，
  并集 symbols、取更早 since；返回新 revision。
- `DELETE /lake/subscriptions/entries?entryId=`
- `POST /lake/subscriptions/entries/:entryId/pause|resume`

### 7.5 统一任务投影（给 UI）

`GET /lake/tasks?mode=&state=&venue=&marketType=&q=&updatedSince=&limit=&cursor=`

**一行 = 一个标的**，聚合该标的所有 active Job 与订阅：

```json
{ "tasks": [{
  "taskId": "task:binance:usdm:BTCUSDT",
  "mode": "latest",
  "venue": "binance", "marketType": "usdm", "symbol": "BTCUSDT",
  "state": "running",
  "jobIds": ["dl_…"], "entryIds": [],
  "tfs": ["5m", "1h"], "kinds": ["trade"],
  "from": 1730419200000, "to": null,
  "seriesTotal": 2, "seriesDone": 1, "coveragePct": 0.93,
  "currentTf": "5m", "rate": { "barsPerMinute": 540 }, "etaMs": 120000,
  "lastError": null
}], "nextCursor": null }
```

- 同标的多个 Job 时，`jobIds` 列出；状态取并集（running > paused > failed > queued > done）。
- 订阅行 `entryIds` 非空，`mode="subscription"`，永不 `done`。
- 只读投影；写操作走 7.3/7.4。

### 7.6 缺失核对与日历

- `GET /lake/missing-checks?venue=&marketType=&symbol=&verified=`
- `POST /lake/missing-checks`：写入/更新一行，`verified` 可为 `true/false`；保留无法解析的行。
- `GET /lake/calendar?venue=&marketType=`
- `PUT /lake/calendar`：整表替换（原子写、保留坏行）。

### 7.7 存储

`GET /lake/storage`

```json
{ "root": "…", "source": "workspace", "writable": true,
  "totalBytes": 9223372036, "freeBytes": 442381631488,
  "bytes": { "parts": 8810000000, "tail": 331000000, "cache": 48000000, "meta": 2000000 },
  "markets": [{ "venue": "binance", "marketType": "usdm",
    "series": 1119, "parts": 1279, "bytes": 8200000000, "tailRows": 12840 }],
  "compaction": { "pendingRows": 12840, "pendingBytes": 331000000, "series": 37 },
  "meta": { "subscriptionsRevision": 7, "jobs": 4, "queueItems": 3,
            "missingChecks": 12, "verifiedChecks": 9 },
  "cache": { "bytes": 48000000, "series": 12301, "hotRows": 1200000 } }
```

- `freeBytes` 用 `fs.statfs`，失败为 `null`。
- `POST /lake/compact`：立即补压一轮。
- `POST /lake/rebuild-cache` 保留。

### 7.8 兼容

保留现有 10 个端点；`POST /lake/backfill` 作为兼容层（转成一次 `latest` Job），新客户端用 `/lake/jobs`。
`/lake/status` 增加 `jobs: {queued,running,failed}` 汇总（additive）。

## 8 · 驱动能力（全部可选）

```ts
interface BarSource {
  label?: string;                                  // "U 本位永续"
  timeframes?: readonly Timeframe[];               // 缺省 TIMEFRAMES
  calendar?: { mode: '24x7' | 'sessions'; timezone: string };
  volumeOf?(symbol: string): Promise<number | undefined>;
  lastClosedBar?(tf: Timeframe, now: number): number;   // 市场时钟
  tradingRanges?(from: number, to: number): Promise<{ from: number; to: number }[]>;
}
```

- `lastClosed` 缺省：`floor(now/tfMs)*tfMs - tfMs`（UTC）。
- `tradingRanges` 缺省：`[{from,to}]` 全天。
- 三个 provider 包无需立刻改；缺省行为兼容。

## 9 · 调度

1. **建 Job**：解析 symbols → 写 `downloads.json`（CAS）→ 每个 (job,series) 生成队列项。
2. **每 tick**：
   - 目标：static `[from,to]`；latest `[from,lastClosed(market,tf)]`；订阅 `[since,now]`。
   - 用 CoverageService 求 `missing` 段；切 ≤90 天窗口，newest first。
   - 受 perTick、weight、429、磁盘满、暂停约束执行。
   - RateMeter 更新 bars/请求/weight。
3. **完成**：Job 无队列项时重算覆盖；`missing=0` → 写 `targetTo/finishedAt`，`done`，清队列。
   覆盖结果按 `(seriesId, mtime, size)` 内存缓存。
4. **优先**：latest 的 forward > 历史 backward；订阅与 Job 按创建顺序 FIFO（订阅用 entry 数组顺序）。

## 10 · 一致性与失败

- 单写者；只读实例可查不可写。
- 进程内互斥：`downloads.json` / `subscriptions.json` / CSV 的读-改-写各一条 promise 链。
- 原子写：tmp → fsync → rename；Job/订阅各自 CAS。
- 队列每次变更落盘；重启加载；Job 不存在或已终态的项丢弃。
- 429：整市场本轮停止，不丢队列。
- ENOSPC：整市场暂停 60s，Job `paused` + `lastError`。
- 单标的失败：记 `failures[symbol]`，不阻塞其他；`retry` 清错误并重排。
- CSV 重写保留坏行；坏行数在接口返回。
- 崩溃：part/tail 由对账恢复；Job 状态从覆盖重推。

## 11 · 分阶段

| 阶段 | 内容 | 依赖 |
|---|---|---|
| **P0** | 压实/合并连续性修复 + 存量 `verify-coverage` | 现有 compact/merge |
| P1 | JobStore + `/lake/jobs`（含 DELETE）+ 队列改 (job,series) + latest 冻结 + RateMeter | P0 |
| P2 | CoverageService + `/lake/coverage` + `/lake/tasks` + 缺口段计划 | P1 |
| P3 | `/lake/markets`、`/lake/symbols`、驱动可选能力 | P2 |
| P4 | `calendar.csv` / `missing_data_checks.csv` 读写 + 核对接口 | P2 |
| P5 | 订阅条目增删/暂停 + 与 Job 统一执行计划 | P3 |

## 12 · 对既有湖 spec 的增量

| 位置 | 增量 |
|---|---|
| `_meta/` | 新增 `downloads.json` |
| `_meta/backfill.queue.json` | 项增加 `jobId`；`to` 允许 `null` |
| `_meta/subscriptions.json` | `ScopeEntry` 增加 `id`/`paused` |
| `<venue>/<marketType>/` | `calendar.csv`、`missing_data_checks.csv` |
| 驱动契约 | 可选 `label/timeframes/calendar/volumeOf/lastClosedBar/tradingRanges` |
| 压实 | tail 按连续段切 part；合并仅限连续 |
| planner | 改为按覆盖缺口段切窗口 |
| routes | 新增 `/markets`、`/coverage`、`/jobs`、`/tasks`、`/storage`、`/missing-checks`、`/calendar`、`/compact` |
| `/lake/status` | 增加 `jobs` 汇总 |

## 13 · 我的取舍

- **P0 先修覆盖前提**，否则缺口驱动的下载全是假数据。
- **Job 只存意图，唯一例外是 latest 的 `targetTo/finishedAt`**：done 必须终态。
- **队列一 (job,series) 一项**：取消/重试精确，不做跨 Job 合并。
- **任务投影按标的一行**：多个 Job 聚合到 `jobIds[]`，符合 UI 卡片。
- **订阅与一次性 Job 暂不共用执行队列**（P5 统一），先保证语义清晰。
- **`top N` 仅 driver 支持 `volumeOf` 时可用**。
- **订阅暂停 v1 只到 entry 级**。
- **`calendar.csv` 先做日级 + 驱动 `tradingRanges` 覆盖盘中**；不做核心日历引擎。
- **删除 Job 不删已落盘数据**（v1 无 `/gc`）。

## 14 · 待定

无。P0 是否现在做、存量湖是否接受一次 `verify-coverage` 扫描，请评审拍板。
