# 全市场行情湖：文件权威 + 热尾追加 + 定期压实

> 日期：2026-10-26 · 状态：**待评审（v13，三方独立复核后的定稿候选）**
> 读者：接手的 builder。凡「谁定的」都标来源：**【用户】**= 提问方当场拍的；
> **【我的判】**= 我代拍的，可以否掉；**【实测】**= 我在仓库/环境里核过的现况。
>
> 版本线：v2 身份、v3 机器一份/不兼容、v4 每序列热尾、v5 水位进 SQLite、v11 venue
> 驱动、v12 不重构现有链路。**v13** 按三方复核修掉全部已知矛盾：tail = `Bar` JSON、
> 时间字段统一 `eventTime`、INT64 用 BigInt、无 worker、无运行时派生、无 `/lake/gc`、
> 默认订阅 90 天、`rev/kt = -1`、出站复用 `FetchJson`。

---

## 0 · 一句话

行情落在 `~/.dsh/invest/lake/`：每个 `(venue, marketType, symbol, kind, tf)` 序列一个
目录，里面有按覆盖区间命名的不可变 `part-*.parquet` 和只追加的 `tail.jsonl`；压实只碰
自己目录。SQLite 只做热行情、水位（可重算）、指标缓存。三个入口：订阅驱动同步、
`/lake/*` 控制面、`BarStore` 接缝（留给将来的 feed/service 重构）。

## 1 · 为什么

### 1.1 写放大

**【用户】**现有数据是「一个标的 43 个平铺 parquet，每次更新整文件重写」。按 5m 一根
54 MB / 708,480 行（≈76 B/行）算：

| 方式 | 单次重写 | 每 5 分钟一次 | 每标的每天 |
|---|---|---|---|
| 全文件 | 54 MB | ×288 | **15.5 GB** |
| 按年分片 | 8 MB | ×288 | 2.3 GB |
| 只追加一行 | ≈180 B | ×288 | 52 KB |

**parquet 不能出现在 5 分钟一次的写路径上**。热尾吸收高频写，压实负责把 tail 变成
不可变 part。

### 1.2 现况（实测）

- 仓库里已有 `host/feed`（采集 + `BarsDiskCache`）、`host/service`（asOf 缓存/回声）、
  `shared/market`（契约）。**v1 不重构它们**（§12.3）。
- 唯一行情落盘是 `<workspace>/.dsh/invest/cache/<source>/<SYMBOL>/<SYMBOL>_<tf>.parquet`，
  20 000 根滚动、可删（`docs/architecture/05-data.md:296`）。
- 桌面运行时 **Electron 44 / Node 24.18.1**，`node:sqlite` 可用、无需 flag：
  ```
  24.18.1 44.0.0
  node:sqlite ok in electron
  ```
- `hyparquet-writer@0.17.0` 的 `parquetWriteFile`：**`INT64` 列只接受 bigint**（传 number
  直接抛 `parquet expected bigint value`）；写文件是**同步**实现、**没有 fsync**；
  `codec` 默认 **SNAPPY**（【实测】）。
- `page_count` 已包含 freelist（【实测】：253 页 / 136 空闲页，按两倍算会高估 54%）。
- 出站围栏 `createFetchJsonForProxy()` 返回 `FetchJson = (url, init?) => Promise<{status, body}>`
  —— **有 status、有代理、有超时**，但没有响应头。

## 2 · 目标 / 非目标 / 反目标

### 目标

1. **布局**：`<lakeRoot>/<venue>/<marketType>/<symbol>/<kind>/<tf>/` 下的不可变 part +
   每序列一个 `tail.jsonl`。
2. **写路径**：追加一行到 tail（fsync）+ 一个 SQLite 事务更新热行与水位；不重写历史。
3. **压实**：阈值触发、启动补压、成对合并；幂等，崩溃可重跑。
4. **读路径**：进程内 `hyparquet` 读 part + tail；最近 N 根优先读 SQLite。
5. **订阅**：声明式，装上即可用；默认只拉 90 天，历史按需推进。
6. **控制面**：状态、覆盖、订阅、回填（含取消）、暂停/恢复、重建缓存。
7. **接缝**：`BarStore` / `BarSource` 两个面，留给后续把 feed/service 接进来。

### 非目标（v1 明确不做）

- tick/逐笔；非 OHLCV 族（`metrics` / `fundingRate` 装不进 `Bar`，等契约扩字段）。
- 运行时派生周期（`1w/1M` 等只留给离线 DuckDB 或将来物化）。
- worker 线程；`/lake/gc`；多写者；界面切读路径；重构 feed/service。
- 复权/换月规则的**应用**（只透传 `adjustments`）。
- 交易日历的完整建模（v1 一律 `alwaysOpen`）。

### 反目标

- 任何一次 5 分钟更新重写 > 1 MB。
- 压实崩溃导致覆盖出现洞，或同一 `(series, eventTime)` 读出两行。
- 删掉 `_cache/` 后数据丢失（它只是缓存）。
- 界面上出现无法区分的「转圈」或静默空。
- 新增交易所要改核心、同步器或控制面。

## 3 · 继承的约束

| 约束 | 出处 |
|---|---|
| 文件唯一权威；缓存可删可重建 | [D-17](../../architecture/15-cache-and-architecture.md#d-17) / `15-cache-and-architecture.md` |
| append = `resolve` 即已 fsync；一行一条 | 15 §A.4（[U-26](../../architecture/15-cache-and-architecture.md#u-26) 按「保留」执行） |
| 替换 = tmp + fsync + rename | 15 §A.4 |
| 不 spawn 外部命令、不碰凭据 | `AGENTS.md` |
| 测试 import `src/**`、不 import `lib/**` | `AGENTS.md` |
| 时间用契约层 `EpochMs`（`epochMs()` 构造） | `shared/market/time.ts` |
| 身份用 `InstrumentId`，**不解析 id** | `shared/market/ids.ts:32` 明令 |

## 4 · 目录与命名

### 4.1 树

```
~/.dsh/invest/lake/                      # lakeRoot（机器级；工作区存在 .dsh/invest/lake 时优先）
├── _meta/                               # 全湖共享
│   ├── subscriptions.json               # 订阅（含 revision）
│   ├── schemas.json                     # 版本 + kind 列定义
│   ├── instruments.index.json           # 标的名录缓存（可重建）
│   └── backfill.queue.json              # 回填队列（重启续跑）
├── _cache/                              # 缓存（可删；§9）
│   └── lake.sqlite
├── binance/
│   └── usdm/
│       ├── calendar.csv                 # 交易日历（可缺省 = 7×24）
│       ├── missing_data_checks.csv      # 缺口台账：缺失区间 + 原因 + 证据
│       └── BTCUSDT/
│           ├── instrument.json          # 合约规格 + listings
│           ├── trade/
│           │   ├── 5m/
│           │   │   ├── part-20200101T000000000_20211231T235500000.parquet
│           │   │   └── tail.jsonl
│           │   └── 1h/…
│           ├── markPrice/5m/…
│           ├── indexPrice/5m/…
│           └── premiumIndex/5m/…
└── binance/…                            # 其他 venue 同构；v1 只跑 binance/usdm
```

### 4.2 序列与身份

```ts
export interface SeriesKey {
  readonly venue: string;        // 'binance'
  readonly marketType: string;   // 'usdm'
  readonly symbol: string;       // 'BTCUSDT'
  readonly kind: DataKind;       // v1: trade | markPrice | indexPrice | premiumIndex
  readonly tf: Timeframe;        // '1m'…'1d'
}
```

- **`seriesId` = 5 段**：`venue:marketType:symbol:kind:tf`，恒 5 段，**没有可选段**。
- `instrumentId` = `instrumentId('venue:marketType:symbol')`，**只写进 part 的列**，读侧
  不反解（`ids.ts` 明令「解析 id」是反模式）。
- 目录名即身份来源；`instrument.json` 记 `listings[]`（`validFrom/validTo`），symbol 变更
  时同一目录可含多条 listing。
- **v1 只有四个 OHLCV kind**；`metrics`/`fundingRate` 等契约扩字段后再加。

### 4.3 part 命名

```
part-<firstTs>_<lastTs>.parquet
```

- `firstTs/lastTs` 是 `YYYYMMDDTHHMMSSmmm`（UTC，毫秒精度，闭区间）——分钟精度会把非分钟对齐的 venue 覆盖区间截断。区间本身就是 part 的唯一标识与幂等键。
- 同一序列的 part 区间**两两不相交**（合并期间允许瞬时重叠）。
- 只读文件名即可裁剪，不必打开 footer。

## 5 · 文件类型

| 文件 | 语义 | 可删？ |
|---|---|---|
| `part-*.parquet` | 已压实的行情事实，不可变 | 否 |
| `tail.jsonl` | 未压实的热尾，一行一条 | 压实后清空；丢了要重拉，**别当缓存删** |
| `instrument.json` | 合约规格 + listings | 否 |
| `_meta/subscriptions.json` | 订阅意图 | 否 |
| `_meta/schemas.json` | 版本 + 列定义 | 否 |
| `_meta/instruments.index.json` | 标的名录缓存（TTL 24h） | ✅ 可重建 |
| `_meta/backfill.queue.json` | 回填队列（重启续跑） | ✅ 可重建（丢掉只影响未完成的回填） |
| `<venue>/<marketType>/calendar.csv` | 交易日历（可缺省 = 7×24） | ✅ 可缺省/可重建 |
| `<venue>/<marketType>/missing_data_checks.csv` | 缺口台账：已核对的缺失区间、原因类型与证据 | 否（删了等于撤销断言，下次会重拉） |
| `_cache/lake.sqlite` | 热行 / 水位 / 指标 | ✅ 删了从文件重建 |

**没有水位文件**：覆盖 = 所有 part 文件名区间 ∪ tail 首尾。水位是它的 SQLite 副本。

## 6 · 写路径

### 6.0 进程模型（无守护进程、无 worker）

v1 只有插件进程。采集、压实、对账都是 `apply` 里的定时任务，生命周期跟**插件实例**
绑定，**不跟会话绑定**：

| 任务 | 触发 |
|---|---|
| 同步 | `start()` 后立即一次，之后每 60 s |
| 压实 | `start()` 补压一次，之后每 5 min 扫一次阈值 |
| 预算 | 每 60 min `evict` + `indicatorEvict` |
| 对账 | 只在 `start()` 一次（主线程，分片 yield） |

`node:sqlite` 是同步 API。v1 **不用 worker**：对账只重灌最近 `HOT_BARS` 根 + 水位，
按序列 `await setImmediate()` 让出事件循环；`rebuild-cache` 删库后分片重建。

### 6.1 一次更新

```
采集器拿到 n 根新 bar
  → 追加到 <series>/tail.jsonl，整批一次 write + fsync
  → 一个 SQLite 事务：upsert 热行 + 裁剪 + 更新 series_state
  → 返回
```

### 6.2 tail 记录 = `Bar` 的 JSON

```
{"eventTime":1729900800000,"open":68123.4,"high":68190.1,"low":68001.2,"close":68155.7,"volume":123.45,"amount":8412345.6}
```

- 身份**只在路径里**（`i/k/tf` 不写进行）；行宽 ≈ **180 B**。
- 时间一律 `eventTime` 毫秒 UTC；空缺的可选字段**省略**。
- 只写**已收线**的 bar。
- 一行一条 `\n`；坏尾行（无换行）读取丢弃，**追加前先截断到最后一个 `\n`**（否则半行
  会吃掉下一行）。

### 6.3 单写者

`<lakeRoot>/.writer.lock`（`O_CREAT|O_EXCL` + `{pid,at}`）。抢不到 ⇒ **只读模式**：
`status.readOnly = true`、`lastError = '另一个实例正在写这个湖'`；不抛、不采集。

### 6.4 幂等

同一 `(series, eventTime)` 读时按 `eventTime` 去重（后写优先）；压实按 `eventTime` 覆盖。
追加前截断半行保证「重试不粘行」。

## 7 · 压实

### 7.1 触发

1. **阈值**：`rows >= 2000` 或 `bytes >= 1 MB`（≈5,700 行）。
2. **补压**：`start()` 时扫所有非空 tail，逐个压实。
3. **时间**：`now - series_state.last_compacted_at > 6h && rows > 0`。
4. **合并**：压实后 part 数 > 12 ⇒ 成对合并。

### 7.2 压实

1. 读 tail，丢弃坏行，按 `eventTime` 排序去重。
2. `partName(min,max)`：目标名只由覆盖区间决定。
3. `parquetWriteFile(tmp, columnData)`（SNAPPY 默认）→ 打开 tmp `fsync` → `rename`。
4. 读回校验（行数、首尾 `eventTime`）。
5. `clearTail`（写空 tmp → rename）。
6. 失败：删 tmp、**不清 tail**、抛给调用方。

**列**（四族同构）：`eventTime:INT64`、`open/high/low/close:DOUBLE`、
`volume/amount/openInterest:DOUBLE`（缺席写 `NaN`）、`instrumentId:STRING`、
`rev:INT64`、`kt:INT64`（v1 恒 `-1`）。**INT64 写 `BigInt(x)`**；读回 `Number(x)`。

### 7.3 合并

`count > 12` 时取 **bytes 之和最小的相邻对** → 读两段 → 去重 → 写新 part
（新名 = 并集区间）→ 校验行数 = 并集 → unlink 旧的。
顺序：写 tmp → fsync → rename → 校验 → unlink。

### 7.4 幂等键

- 压实：目标 part 名 = tail 首尾区间；同名且内容一致 ⇒ 校验后跳过写，不一致（tail 修正）⇒ 覆盖写。
- 合并：新 part 名 = 两段并集区间；重跑得到同名 ⇒ 覆盖写，结果一致。

### 7.5 空与洞

「空」分两类，判定来源不同：

- **上市前 / 退市后**：由 `instrument.listings` 自动判定，不需要台账。
- **该有但确认没有**（交易所维护、品种不提供、历史归档缺失…）：写进
  `<venue>/<marketType>/missing_data_checks.csv` 的缺口台账，附 `reasonType`、
  `reason`、`verified` 与 `evidenceUrl`；交易日历在 `<venue>/<marketType>/calendar.csv`
  （缺省 = 7×24）。

只有 `verified: true` 且覆盖目标区间的记录才会被跳过；未验证的记录只是候选，不阻止
重拉。既没有台账记录、也没有上市区间解释的空白仍按「缺口」处理——下次继续拉。
台账按 venue 分文件，记录跨 marketType / symbol / timeframe，字段见 §11.2。

## 8 · 读取

### 8.1 三条路径

| 用途 | 路径 | 预算 |
|---|---|---|
| 最近 N 根（策略/界面热区） | SQLite `hot_bars`，miss 回填 | < 5 ms |
| 区间读（part + tail） | `hyparquet` + tail | < 100 ms/序列 |
| 研究/回测 | 进程内 `hyparquet`；离线可换 DuckDB | 秒级 |

### 8.2 研究侧（离线 DuckDB，不是运行时）

```sql
CREATE VIEW bars AS
SELECT * FROM read_parquet('~/.dsh/invest/lake/*/*/*/*/*/part-*.parquet', filename = true);
-- 未压实：read_json('.../tail.jsonl', filename = true)
```

### 8.3 护栏

- `last` 上限 **10001**（界面深历史一块的量级）；行数上限 5000 万；时间预算 **30 s**。
- 超限抛 `LakeRangeError`，路由折成 400。
- 跨序列扫描必须带 venue/symbol 前缀，否则拒绝。

## 9 · SQLite

### 9.1 定位与位置

**只是缓存**：热行情、水位（推导）、指标。文件
`<lakeRoot>/_cache/lake.sqlite`；单连接、宿主单写者；外部工具可只读打开（WAL）。

### 9.2 表（`user_version = 1`）

```sql
PRAGMA journal_mode=WAL; synchronous=NORMAL; busy_timeout=5000;
PRAGMA auto_vacuum=INCREMENTAL; user_version=1;

CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;

CREATE TABLE series_state(
  series_id TEXT PRIMARY KEY, first_ts INTEGER NOT NULL, last_ts INTEGER NOT NULL,
  parts INTEGER NOT NULL DEFAULT 0, tail_rows INTEGER NOT NULL DEFAULT 0,
  tail_bytes INTEGER NOT NULL DEFAULT 0, tail_mtime INTEGER NOT NULL DEFAULT 0,
  hot_rows INTEGER NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0,
  last_compacted_at INTEGER NOT NULL DEFAULT 0, touched_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX series_state_last_ts ON series_state(last_ts);

CREATE TABLE hot_bars(
  series_id TEXT NOT NULL, eventTime INTEGER NOT NULL,
  open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL,
  volume REAL, amount REAL, open_interest REAL, PRIMARY KEY(series_id, eventTime)
) WITHOUT ROWID;

CREATE TABLE indicator_cache(
  key TEXT PRIMARY KEY, value BLOB NOT NULL,
  computed_at INTEGER NOT NULL, watermark INTEGER NOT NULL, bytes INTEGER NOT NULL
) WITHOUT ROWID;
```

### 9.3 写协议（一个事务）

`recordBarsTx(series, bars, facts)`：`BEGIN IMMEDIATE` → `INSERT OR REPLACE` 热行 →
删 `eventTime` 早于第 `HOT_BARS` 根的行 → `UPDATE series_state`（含
`last_compacted_at` 不动）→ `COMMIT`。失败 `ROLLBACK`、`warn`、**不抛**。

顺序：tail fsync 之后才写库；库落后不致命（§9.4）。

### 9.4 对账（启动一次，分片执行）

| 检查 | 不一致 |
|---|---|
| `tail_bytes/tail_mtime` vs `stat` | 该序列重算 |
| `tail_rows` vs 实际行数 | 该序列重算 |
| 目录有、库里没有 | 新增 |
| 库里有、目录没了 | **删 `series_state` + `hot_bars`**（不留幽灵） |

重算 = `coverageOf` + `readSeries({last: HOT_BARS})` 重灌；每序列 `setImmediate` 让出。

### 9.5 保留与预算

- `HOT_BARS = 500`（1d ≈1.37 年、1h ≈20 天、5m ≈1.7 天；更长 warmup 从 part 读）。
- 热表预算 **256 MB** = `page_count × page_size`（**不要**再加 freelist）。
- 指标预算 128 MB，按 `computed_at` 淘汰。
- 超预算按 `touched_at` 升序清 `hot_bars`（保留 `series_state`）→ `incremental_vacuum`。

### 9.6 重建与损坏

| 触发 | 动作 |
|---|---|
| 文件不存在 / `user_version≠1` / `lake_root` 不符 / `quick_check≠ok` | 关闭 → 改名 `.corrupt-<ts>` → 新建 → 全量对账（分片） |
| `POST /lake/rebuild-cache` | 同上，但保留旧文件为 `.rebuild-<ts>` 直到新库建好 |

### 9.7 维护

空闲 `wal_checkpoint(TRUNCATE)`；关闭前 `PRAGMA optimize`；不自动 `VACUUM`。

### 9.8 界面索引（预留）

运行记录属于交易子系统，`user_version=2` 时加表；本 spec 不定义。

## 10 · 订阅与同步

### 10.1 装上就能用（默认 90 天）

`ensureLake` → 写默认订阅 → 先回填**最近 90 天**（分钟级可用）；更早历史**按需**
（控制面/agent 显式触发），不默认拉 2 年。

```json
{ "version": 1, "revision": 1,
  "subscriptions": [
    { "venue": "binance", "marketType": "usdm", "symbols": ["*"],
      "kinds": ["trade"], "tf": ["5m", "1h"], "since": "-90d", "order": "quoteVolume" }
  ] }
```

### 10.2 订阅文件（权威）

- `_meta/subscriptions.json`；`revision` 单调 +1；PUT 带 `expectedRevision`，不匹配 409。
- `symbols: '*'` 由 driver 的 `listInstruments()` 展开；不在名录里的代码 `warn` 并跳过。
- `since` 支持 `-90d` / `-2y` / ISO 日期。

### 10.3 水位

同步器每轮读 `series_state`（miss 才走对账），**不 readdir**。

### 10.4 出站

复用 `host/feed` 的 `FetchJson`：`(url, init?) => {status, body}`，代理/超时/体积上限
都由 `createFetchJsonForProxy` 统一实施。**没有响应头** ⇒ `Retry-After` 拿不到，
429 一律按 **60 s** 退避（写进 driver）。

### 10.5 回填计划

`planBackfill` 产出两类窗口：

- **forward**：`coverage.lastTs+1 → now`（日常增量）；
- **backward**：`since → coverage.firstTs-1`，每次一个窗口（默认 90 天），按
  `order: 'quoteVolume'` 倒序推进。

每轮先 forward 再 backward；`from >= to` 跳过。

## 11 · 多市场

### 11.1 venue 驱动

```ts
export interface BarSource {
  readonly id: string;
  readonly marketTypes: readonly string[];
  readonly kinds: readonly DataKind[];
  readonly limits: { readonly weightPerMinute: number; cost(request: BarRequest): number };
  listInstruments(): Promise<readonly InstrumentFile[]>;
  fetchBars(request: BarRequest): Promise<BarPage>;
  classifyError(error: unknown): { kind: 'rate-limit'|'transient'|'fatal'; retryAfterMs?: number };
}
```

- 注册表 `(venue, marketType) → driver`；重复注册抛错；新增交易所 = 一个文件 + 一次注册。
- `fetchBars` 收归一化请求，返回 `Bar[]`；交易所协议/列名只在 driver 里。
- 限速按 **weight**：令牌桶容量 `weightPerMinute`，每次请求扣 `cost(request)`。

### 11.2 元数据、交易日历与缺口台账

- `instrument.json`：`{schemaVersion, instrumentId, venue, marketType, symbol, status,
  tickSize?, stepSize?, minQty?, minNotional?, pricePrecision?, quantityPrecision?,
  listings:[{validFrom, validTo?}], adjustments?: []}`。
- `adjustments` **只透传、不应用**（v1）。
- `<venue>/<marketType>/calendar.csv`：**交易日历**，一个市场一份。
  `date,isOpen,openTime,closeTime,note`；缺失 = 7×24 恒开。完整交易时段/半日市建模
  不在 v1（接入 A 股等市场时再写）。
- `<venue>/<marketType>/missing_data_checks.csv`：**缺口台账**。记录「该有但确认没有」
  的区间，一个市场一份；CSV 便于 diff 与人工审计：

  ```csv
  venue,marketType,symbol,timeframe,from,to,reasonType,reason,verified,evidenceUrl,seriesPath
  binance,usdm,BTCUSDT,5m,2024-10-02T00:00:00Z,2024-10-02T04:00:00Z,exchange-outage,交易所维护,true,https://status.binance.com/incidents/…,binance/usdm/BTCUSDT/trade/5m
  ```

  `reasonType` 取值：`pre-listing` / `delisted` / `exchange-outage` / `holiday` /
  `not-provided` / `collect-failed` / `other`。只有 `verified=true` 且覆盖目标区间的
  记录才会被跳过；`verified=false` 只作候选。

## 12 · 自举、控制面与接缝

### 12.1 自举

`ensureLake`：建 `_meta` `_cache`；缺才写 `subscriptions.json` / `schemas.json`；
`schemas.json = { schemaVersion: 1, kinds: { [kind]: columnsFor(kind) } }`。

### 12.2 控制面（10 个端点）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/lake/status` | `{root, readOnly, venues:[{venue,marketType,state,lastClosedBar,lagMs,pendingJobs,diskBytes,rateLimitedUntil,lastError}], cache:{bytes,series}}` |
| GET | `/lake/venues` | `{drivers:[{id,marketTypes,kinds,weightPerMinute}]}` |
| GET | `/lake/series?venue&symbol` | `{series:[{seriesId,firstTs,lastTs,parts,tailRows,bytes}]}` |
| GET | `/lake/subscriptions` | ScopeFile |
| PUT | `/lake/subscriptions` | 带 `revision`；冲突 409 |
| POST | `/lake/backfill` | `{series: SeriesKey[], from}`（1–100 条）→ `202 {intentId}`；折成 latest Intent |
| POST | `/lake/backfill/cancel` | `{id}` → `200 {cancelled}` |
| POST | `/lake/pause` / `/lake/resume` | `{venue?}` |
| POST | `/lake/rebuild-cache` | `202` |

- 错误信封与现有 `/dsh-invest/*` 一致（扁平 `{code,message}`；`sendError` 的名单要加
  `/lake`）。
- 请求/响应切面**直接复用** `src/index.ts` 的 `HttpRequestLike` / `HttpResponseLike`
  （`statusCode` + `setHeader` + `end`，`on?` 可选），不另造。

### 12.3 与现有链路的接缝（v1 不改）

v1 **不动** `host/feed/**`、`host/service/**`、`bars-cache.ts`。湖只暴露：

```ts
interface BarStore {
  read(key: SeriesKey, range: RangeSpec): Promise<readonly Bar[]>;
  append(key: SeriesKey, bars: readonly Bar[]): Promise<{ accepted: number }>;
  coverage(key: SeriesKey): Promise<SeriesCoverage | undefined>;
}
```

将来重构三步：`BarsDiskCache` 适配器 → `HostFeedOptions.diskCache` 换 `store` →
`MarketDataService` 加 `store` 读穿写回。v1 的两条写者（feed 的旧缓存 / 湖）键空间不重叠。

### 12.4 旧路径

v1 **不退役** `.dsh/invest/cache/`，界面继续读它；湖不接图表/NAV。

## 13 · 失败模式

| 故障 | 恢复 |
|---|---|
| 追加时崩溃留下半行 | 追加前截断到最后一个 `\n`；读取也丢弃半行 |
| 压实中断 | 重跑同名 part：内容一致跳过、不一致覆盖；tail 未清则再压 |
| 压实后、清 tail 前崩溃 | 读侧按 `eventTime` 去重；下次压实跳过同名 part |
| SQLite 损坏 | `quick_check` 失败 → 改名 `.corrupt-*` → 重建 |
| 两个实例 | 抢锁失败 ⇒ 只读 + `lastError` 说明 |
| 磁盘满 | `recordBars` 上抛 `ENOSPC`；同步置 `error` 并**暂停该 venue 60 s**，不静默丢行 |
| 429 | `rateLimitedUntil = now + 60s`，本轮停 |

## 14 · 容量

| 项 | 数值 |
|---|---|
| tail 行宽 | ≈180 B（`Bar` JSON） |
| 未压实上限 | 序列数 × 1 MB |
| 默认订阅（533 标的 × 2 序列 × 90 天） | ≈0.8 GB |
| 全历史（4 族 × 11 tf = 44 序列/标的，533 标的） | 40–60 GB |
| 5m 单序列 part 数 | ≈54 MB / 8 MB ≈ 7 |
| 全量序列数 | 533 × 44 ≈ 23,452 |
| SQLite | 热表 ≤256 MB + 指标 ≤128 MB |

## 15 · v1 交付范围

1. 初始化器（目录 + 默认订阅 + schemas + 锁）。
2. tail 追加/截断/读取/事实。
3. 覆盖（part 文件名 + tail）。
4. 读服务（热行优先、区间、护栏）。
5. 压实 + 合并 + 补压 + 定时扫描。
6. SQLite（DDL、单事务、对账、预算、损坏、重建）。
7. 合约元数据 + 名录缓存。
8. 写入编排 `recordBars` + `BarStore`。
9. 订阅展开 + 前后向回填计划。
10. venue 驱动契约 + Binance 驱动（weight 限速）。
11. 同步循环（429、暂停、状态）。
12. 控制面 10 端点 + `deps()`。
13. 接入 `apply`（定时器、路由、404 清单、`handler.spec`、`verify.mjs`）。

**不在 v1**：界面切读、worker、`/lake/gc`、运行时派生、多写者、tick、第二个 venue。

缺口台账（`<venue>/<marketType>/missing_data_checks.csv`，§7.5/§11.2）在 v1 只有**目录与字段约定**；运行时不写也不读，
写入与「verified 才跳过」随后续缺失校验流程接入。

## 16 · 我代拍的

| # | 决定 | 备选 |
|---|---|---|
| 1 | tail 记录 = `Bar` JSON，身份只在路径 | 短键 + 身份字段（多一套映射） |
| 2 | 无 worker，对账分片让出事件循环 | 加第二个 esbuild 入口 + worker |
| 3 | 默认只拉 90 天，历史按需 | 默认 2 年 ≈10 GB |
| 4 | 无 `/lake/gc` | 做保留策略（与「v1 不做」冲突） |
| 5 | 删除运行时派生 | 运行时 `resample`（`Bar` 无 `derived` 标记） |
| 6 | `rev/kt` 恒 `-1` | NULL（写入器 nullable 未验证） |
| 7 | 429 退避固定 60 s | 扩 `FetchJson` 拿响应头（触碰 feed） |
| 8 | 交易日历（sessions）v1 恒开 | 完整交易日历；缺口台账是另一个概念（§11.2） |
| 9 | 不接界面 | v1 切图（多一层读服务） |

## 17 · 裁决记录

**【用户】2026-10-26：**

- A. 湖 = **机器一份**（`~/.dsh/invest/lake/`），订阅也在机器级。
- B. 数据**从 0 拉**，不迁移、不导入。
- C. **不考虑兼容**；但 v1 仍不重构现有链路（见 §12.3）。
- D. 水位**放 SQLite**（可重建的缓存）。
- E. 术语用**订阅**，不用「采集范围」。
- F. `rev/kt` 写 `-1`（不是 NULL）。
