# 15 · 工作区／全局文件存储与整体插件架构（对照 nautilus_trader v2.0.0rc7）

> 这一篇做两件事，都要求**可追溯**：
>
> - **任务 A**：抽象一个**文件存储端口** ——
>   **工作区级产物**（交易日志 / 回测结果…）默认落在**工作区目录下的本地文件**；
>   **全局数据**（`watchlist`）落在**全局文件夹下的一个文件**（同一套机制，只是不在某个工作区内）；
>   **别的插件可以换后端**；端口要**窄**；注册语义照 `llm.registerAdapter` 模板。
>   并回答那个悬着的问题：**权威在哪**。
> - **任务 B**：不只讲回测（[14](./14-backtest.md) 已讲），而是拿 nautilus 的**整体**分层
>   逐条对照我们已经定的东西（三段生命周期 / 三级层级 / 工作区边界 / 两套 tab 容器 /
>   两个 UI peer / localStorage）。
>
> 冲突时以 [`11-layering.md`](./11-layering.md)（层级）与各主题篇里的裁定（`D-xx` 锚点）为准。
>
> **实现状态（2026-11-27 核对）**：本文的"退役"是**裁定**，不是"已从代码删除"。
> 自选已是 `watchlist.json` 文件（`host/watchlist/store.ts`），交易日志 / 回测结果 / 执行会话
> 已是工作区文件；但 `host/storage/domains.ts` 的 `INVEST_DOMAIN`（四张表）仍在，
> `src/index.ts` 仍动态注入 `storageDomain`，`/health` 也仍报它的三态。
> 撤除动作是 [A.8](#a8-investdomainspec-退役与它留下的四个洞) 的落地项的待办，不要把它读成已完成。

## 0 · 取材约定

### 0.1 版本必须写明 —— 同一个 checkout 里有两个版本号

| 层 | 版本 | 出处（逐字） |
|---|---|---|
| Python 包 | **2.0.0rc7** | `references/nautilus_trader/python/pyproject.toml:3`：`version = "2.0.0rc7"`；`RELEASES.md:1`：`# NautilusTrader 2.0.0rc7` |
| Rust crate 工作区 | **0.66.0** | `Cargo.toml:52`：`version = "0.66.0"` |

⇒ 所有 `crates/…` 引用按 **0.66.0 / 2.0.0rc7 同一 checkout** 记；
写"nautilus 有 X"时一律给 `路径:行号` + 逐字原文。
证据优先级：**代码 > 该版本的文档 > README/愿景**。

### 0.2 ★ 两条方向更正（2026-10，用户裁定）—— 本文的任务 A 已改写两次

**第一条更正**（把"cache 层"改成"文件存储端口"），用户原话：

> "我们有 **All Projects 和各个工作区的区别**，也是想用户可以在**不同的工作区查看不同部分的数据**，
> 因此**交易日志、回测结果等东西都可以放工作区里对应的文件夹下的本地文件**
> （当然这部分**允许别的插件进行调整**）。**自选股 watchlist 存全局吧，不需要 cache**。"

**第二条更正（量级更大）**，用户原话：

> 1. **watchlist 是全局文件夹下的一个文件**（与工作区文件同一套机制，只是不在某个工作区内）
> 2. **要移**（指 `holding` 与 `providerConfig` 也移出宿主 domain）

⇒ **四张表全部离开 `dsh_invest` domain**：

| 原表 | 现在 | 依据 |
|---|---|---|
| `watchlist` | **全局文件夹下的一个文件** | 裁定第二条-1 |
| `fill`（交易日志） | **工作区文件** | 裁定第一条 |
| `holding`（持仓快照） | **工作区文件** | 裁定第二条-2 |
| `providerConfig`（数据源配置） | **工作区文件** | 裁定第二条-2 |

本文按这两条写的。**由此产生的结论与后果分布在**：
[A.2 权威在哪](#a2--权威在哪--已裁定工作区与全局文件夹里的文件) /
[A.3 三层载体](#a3-三层载体与一个退役的层) /
[A.8 domain 退役](#a8-investdomainspec-退役与它留下的四个洞) /
[A.9 四条要自己补的能力](#a9-四条我们得自己补的能力domain-白给文件不给) /
[A.10 IO 端口是地基](#a10--io-端口是地基不许第二套-fs-访问) /
[A.11 待用户确认](#a11-待用户确认四条) / [§3 差异](#3--与既有文档的差异只列不改) / [B.0 正式结论](#b0--正式结论权威是文件不用-storage-domain也不用-cache-层)。

> ⚠️ **已作废的两版**（保留留痕，别按它们实现）：
> ① 通用 `CacheBackend` 端口 + 默认实现 = 宿主 storage domain；
> ② "权威在哪"的 (a)/(b) 两条候选 —— 正确答案是**第三条：文件即权威**；
> ③ `watchlist` 落 domain 的 `global` 记录（上一版我的建议）—— 已按裁定第二条-1 改为**全局文件**。
> 两条旧候选的代价保留在 [A.2.5](#a25-留档上一版两条候选-ab-的代价)（"将来若真要换"的对照）。

### 0.3 本轮**推翻或更正**的说法

| 先前的说法 | 核实结论 | 关键事实 |
|---|---|---|
| `CacheConfig` 有 `snapshot_orders` 字段 | ❌ **不是** `CacheConfig` 的字段 | 它属于 `ExecutionEngineConfig`（`crates/execution/src/engine/config.rs:42-46`）与 `LiveExecutionEngineConfig`（`crates/live/src/node/config.rs:412-417`）；`CacheConfig`（`crates/common/src/cache/config.rs:44-82`）**12 个字段里没有它**，cache 里唯一痕迹是**注释掉的 TODO**（`crates/common/src/cache/mod.rs:2890-2893`）。⚠️ [14 §3.3](./14-backtest.md) 引的也属同类：它是**引擎**配置 |
| nautilus 的 crate 分组在 `crates/README.md` | ⚠️ **指向错了** | 那是**容器 crate `nautilus-trader` 的 README**（55 行，逐字 *"Container crate for NautilusTrader. This crate re-exports the core, model, and common component crates"*）。真正的分组在 `docs/concepts/architecture.md`：`## Framework organization`（`:549-585`）与 `### Rust crates`（`:613-672`） |
| nautilus 的 `plugin/` 是零代码营销（8 个 `.md`） | ❌ **那是 `dsh-quant`** | [10 §3.0](./10-reference-review.md):203-204。nautilus v2.0.0rc7 的 `crates/plugin/` 是**真代码**：10 个文件（`Cargo.toml`/`README.md`/`build.rs` + `src/{boundary,component,host,lib,macros,manifest,panic}.rs`），**`.md` 只有 1 个** |
| **四张表都落在 `dsh_invest` 一个 domain 里** | ⚠️ **本次更正推翻了它** | 四张表**全部**变成文件（见 §0.2），⇒ **domain 不再承载任何用户数据**，结论与理由见 [A.8](#a8-investdomainspec-退役与它留下的四个洞) |
| [05 §10.2](./05-data.md):297 说 `INVEST_DOMAIN` "要补 `global` 槽位" | ❌ **已作废**（**不删，写明为什么不再需要**） | 那个槽位的候选用途是"注册表级状态"与 `watchlist`。现在：`watchlist` 去**全局文件**（裁定），"哪些工作区有数据"是**可从目录树派生**的（[A.8](#a8-investdomainspec-退役与它留下的四个洞) 候选 A），"上次打开的工作区"是 **UI 偏好**（该去宿主偏好面，[12 §6](./12-user-data.md):153-157）。**没有东西要装它了** ⇒ 补 `global` 槽位这件事**不再需要** |
| **`stock-research-system` 是"用 sqlite 存投资数据"的项目** | ❌ **假设全错 —— 它走的正是"文件"路线** | 它是 **Vite 8 + React 19 + Express 5**（`client/package.json:23`、`:15`、`server/package.json:15`）；**全仓零 SQL / 零 ORM / 零迁移**，`better-sqlite3` 只出现在一段"**为什么不用它**"的注释里（`server/src/quant/paperTrading.ts:18-23` 逐字）；存储 = 一堆 JSON/JSONL 文件 + tmp + 原子 rename。★ ⇒ **这是"文件即权威"的正面先例**，逐条见 [A.13.1](#a131-先把事实纠正过来它不是-sqlite它走的正是文件) |
| **我们的"四类分法"字段设计已经够用** | ⚠️ **漏了六组字段 + 两条同族**，全部来自上面那次实测 | 配置的 `revision` / `lastChange`；配置的来源标记 `source`；事实的判据输入 `evidence`；意图的配对原始计数 b/c；外部说法的**改动前后两份完整快照**；事实的**不可从窗口重建的累计量 rollup**（有界序列 + 无界统计双写，写读两侧都注明"顺序不能反"）。另两条：精简时间线、到期回填专用台账。逐条行号与理由见 [A.13](#a13-字段设计的修正来自-stock-research-system-的存储实测) |
| **我们那条"读失败必须可重试"的判据足够** | ⚠️ **缺一条三档失败语义** | 它把失败分三档且**成文**：**缓存失败静默降级**（`quantCache.ts:18` 逐字 *"缓存是加速器，不是数据源，读不到就当未命中"*）/ **台账失败不阻断**（`factorLedger.ts:9-10`、`improvementLedger.ts:15-16`）/ **配置失败必须报**（`harnessPolicy.ts:213-216` 逐字 *"写盘失败同样返回 `ok=false` —— 内存里生效而盘上没有，重启即丢失，属于**假保留**"*）。见 [A.15](#a15--三档失败语义我们现在没有这条三分法) |
| **`tmp + rename` 就够防"写坏"** | ⚠️ **它只防半写，不防丢更新** | `server/src/quant/factorLedger.ts:156` 逐字：*"原子替换，避免半写状态（**tmp+rename 只防半写，不防丢更新**，见上方串行锁）"*；丢更新的形态在同文件 `:106`：*"并发调用会各自读到同一份旧文件后整体覆盖，最多 `MAX_LEDGER_ITEMS` 条实验记录静默消失"*。⇒ 我们的 `FileStore` **必须显式选一种并发策略**，见 [A.14 ②](#a142-tmp--rename-不防丢更新必须显式选一种并发策略) |

---

# 任务 A · 工作区／全局文件存储

## A.1 为什么**不**引入 cache 层

### A.1.1 对照：nautilus 的 `Cache` 到底是什么

只为**对照**（结论见 A.1.2）。

**① 装什么**

> `Cache` keeps trading state in memory:
> - Stores instruments, accounts, orders, positions, and more.
> - Provides indexed reads for trading components.
> - Optionally persists configured state through a cache database backing.
>
> —— `docs/concepts/architecture.md:91-97`

> The `Cache` is the central in-memory store for trading state **and recent market data**. Actors and
> strategies use it to read data maintained by the data and execution engines or to share raw bytes
> under application-defined keys.
>
> —— `docs/concepts/cache.md:3-5`

字段层面（`crates/common/src/cache/mod.rs:111-147`，32 个命名字段 + 一个 `defi`）：

| 类别 | 字段 | 关键性质 |
|---|---|---|
| 交易对象 | `orders` / `positions` / `accounts` / `order_lists` / `position_snapshots` | `SharedCell<…>`（活对象）+ 多张索引 |
| 主数据 | `currencies` / `instruments` / `synthetics` / `instrument_closes` / `instrument_statuses` | reset 时是否清掉由 `drop_instruments_on_reset` 决定 |
| 市场数据（**有界**） | `books` / `own_books` / `quotes` / `trades` / `bars` / `mark_prices` / `index_prices` / `funding_rates` | `BoundedVecDeque`，容量 = `tick_capacity` / `bar_capacity` |
| 路由与归属 | `client_accounts` / `client_routes` / `default_client_id` / `external_clients` / `external_order_claims` | 执行侧 |
| 汇率与 Greeks | `mark_xrates` / `greeks` / `option_greeks` / `yield_curves` | — |
| 自定义字节 | `general: AHashMap<String, Bytes>` | 逐字 *"The cache stores only raw bytes; interpretation is the caller's responsibility."*（`mod.rs:2117-2118`） |

**② 公开方法的规模（"能不能抄"的关键）**

| 面 | 规模 | 出处 |
|---|---|---|
| `Cache` 自身的公开方法 | **279**（`^    pub fn` 271 + `async fn` + `const fn`） | `crates/common/src/cache/mod.rs`（7037 行） |
| 面向用户/actor 的 `CacheApi<'a>` | **147** 个 `pub fn`，2036 行 | `crates/common/src/cache/api.rs:57-66`（逐字 *"User-facing cache API."*） |

`mod.rs` 自带方法目录：`COMMANDS :446` / `IDENTIFIER QUERIES :3756` / `ORDER QUERIES :4701` /
`EXEC ALGORITHM QUERIES :5390` / `POSITION QUERIES :5472` / `STRATEGY QUERIES :6001` /
`GENERAL :6015` / `DATA QUERIES :6028` / `INSTRUMENT QUERIES :6623` /
`SYNTHETIC QUERIES :6710` / `ACCOUNT QUERIES :6744`。

**③ 后端怎么插**

```rust
pub struct Cache {
    config: CacheConfig,
    index: CacheIndex,
    database: Option<Box<dyn CacheDatabaseAdapter>>,   // ← 唯一的后端插槽
    ...
}
```
—— `crates/common/src/cache/mod.rs:111-116`；
构造 `Cache::new(config: Option<CacheConfig>, database: Option<Box<dyn CacheDatabaseAdapter>>)`（`:202-205`），
之后还能 `set_database(...)` 替换（`:437-445`）。

| 端口 trait | 位置 | 规模 | 职责 |
|---|---|---|---|
| `CacheDatabaseAdapter` | `crates/common/src/cache/database.rs:138-655` | **66 方法：61 必需 + 5 有默认体** | cache 读写的传输中性面 |
| `CacheDatabaseFactory` | `crates/common/src/cache/database.rs:123-135` | **1 方法** | "配置 → 适配器" |

**"内存 / Redis / Postgres"三者的真实关系**：

| "后端" | 它到底是什么 | 出处 |
|---|---|---|
| 内存 | **不是一种后端** —— 它就是 `database: None` | `try_new` 把 `database` 直接搬进结构体（`mod.rs:224`）；到处是 `match &self.database { None => AHashMap::new() }`（如 `:520-523`） |
| Redis | `impl CacheDatabaseFactory for RedisCacheConfig`（`crates/infrastructure/src/redis/cache.rs:1312-1323`）+ `impl CacheDatabaseAdapter for RedisCacheDatabaseAdapter`（`:1326-…`） | 同左 |
| Postgres | `impl CacheDatabaseFactory for PostgresCacheConfig`（`crates/infrastructure/src/sql/cache.rs:175-190`）+ `impl CacheDatabaseAdapter for PostgresCacheDatabase`（`:563-…`） | 同左 |
| `NoopAdapter` | 存在，**只在测试里用过一次**（`crates/system/src/builder.rs:527`；`#[cfg(test)] mod tests` 起于 `:422-423`，定义在 `:899-902`） | 测试替身，**不是**"内存后端" |

⇒ **`Cache` = 内存本体 + 可选的一个持久适配器。** 全仓 `grep -rn "enum CacheBackend"` = **0 命中**，
**没有**"几个可互换后端"这种形状。

**④ `CacheConfig` 的字段与默认值**（`crates/common/src/cache/config.rs:44-82`，
`#[serde(default, deny_unknown_fields)]` 在 `:43`；pyo3 侧逐字段写明默认值，`crates/common/src/python/cache.rs:1601-1614`）

| 字段 | 类型 | 默认 | 依据 |
|---|---|---|---|
| `encoding` | `SerializationEncoding` | `Json` | `config.rs:46-47`；`python/cache.rs:1602` |
| `timestamps_as_iso8601` | `bool` | `false` | `config.rs:49-50`；`python/cache.rs:1603` |
| `buffer_interval_ms` | `Option<usize>` | **`None`** | `config.rs:51-52`；`python/cache.rs:1604` |
| `bulk_read_batch_size` | `Option<usize>` | **`None`** | `config.rs:53-55`；`python/cache.rs:1605` |
| `use_trader_prefix` | `bool` | **`true`** | `config.rs:57-58`；`python/cache.rs:1606` |
| `use_instance_id` | `bool` | `false` | `config.rs:60-61`；`python/cache.rs:1607` |
| `flush_on_start` | `bool` | `false` | `config.rs:63-64`；`python/cache.rs:1608` |
| `drop_instruments_on_reset` | `bool` | **`true`** | `config.rs:66-67`；`python/cache.rs:1609` |
| `tick_capacity` | `usize` | **`10_000`**（范围 `[1, 1_000_000]`） | `config.rs:69-71`；范围由 `MAX_CACHE_DATA_CAPACITY`（`:26`）+ `check_cache_data_capacity`（`:28-30`）强制 |
| `bar_capacity` | `usize` | **`10_000`** | `config.rs:73-75`；`python/cache.rs:1611` |
| `persist_account_events` | `bool` | **`true`** | `config.rs:77-78`；`python/cache.rs:1612` |
| `save_market_data` | `bool` | `false` | `config.rs:80-81`；`python/cache.rs:1613` |

⚠️ **共享 config 会被某个后端静默忽略**：`buffer_interval_ms` 只有 Redis 读
（`redis/cache.rs:676` 的 `unwrap_or(0)`），**Postgres 硬编码 0**（`sql/cache.rs:299`）；
只在 Redis 侧被消费的还有 `bulk_read_batch_size`（`redis:348`、`:460`）、
`use_trader_prefix`（`redis:1205`）、`use_instance_id`（`redis:1211`）。

**⑤ 写是同步还是入队**

> Implementations must **queue persistence without waiting** for the database operation to complete.
>
> —— `crates/common/src/cache/database.rs:400-401`

通道**确实是无界**的（建点才是"无界"的证据行）：

| 后端 | 建点 | 发送点 |
|---|---|---|
| Redis | `crates/infrastructure/src/redis/cache.rs:344`：`tokio::sync::mpsc::unbounded_channel::<DatabaseCommand>()` | `send_command` 在 `:1237-1248`，`self.database.tx.send(op)` 在 `:1244-1247` |
| Postgres | `crates/infrastructure/src/sql/cache.rs:262`：`tokio::sync::mpsc::unbounded_channel::<DatabaseQuery>()` | `:1063-1065` / `:1070-1072` / `:1077-1080` |

⚠️ **精度更正**：[11 §2.1](./11-layering.md) 引的 `redis/cache.rs:1237-1248` 与 `sql/cache.rs:1068-1073`
**都落在正确区域、不用改**，但它们证明的是"**发送点**"；**"无界"的证据行是 `redis:344` / `sql:262`**。
另外：默认 `buffer_interval_ms = None` ⇒ `Duration::from_millis(0)`，消费端**零间隔就直接 drain 并 await**
（`redis:759-763`、`sql:522-526`）⇒ 无界风险只在**显式设了 `buffer_interval_ms`** 时出现。
**但 `tx.send` 返回 `Ok` 时没有落盘这一点不变**（无界 `send` 永不等待 ack）。

**唯一**的落盘屏障是 `close()`，不是 `flush()` —— 而这两个名字的语义互相矛盾：

| 名字 | 真实行为 | 逐字证据 |
|---|---|---|
| `close()` | **drain 屏障** | `crates/infrastructure/src/sql/cache.rs:568`：`// The close command follows all pending writes on the FIFO channel and drains the buffer`；Redis 走 `DatabaseOperation::Close`（发送 `:387`，处理 `:739-744` 先 drain 再 break） |
| `flush()` | **删数据**（Redis 上是 `FLUSHDB`） | `crates/infrastructure/src/redis/cache.rs:1332-1334`：`fn flush(&mut self) { self.database.flushdb_sync() }` |
| trait 的 doc | *"Flushes any pending changes to the database."* | `crates/common/src/cache/database.rs:146-147` |
| `Cache::flush_db` 的 doc | *"…**permanently removing the data the backing owns**."* | `crates/common/src/cache/mod.rs:2104-2105` |

**⑥ ★ 它敢把 cache 当投影，是因为另有权威**

> **Core principles**:
> - The event store is the **durable authority** for state-affecting history.
> - The cache is a **write-through projection, not the source of truth**.
> - Cache replay rebuilds state by applying captured history to cache-owned state.
>
> —— `docs/concepts/event_sourcing.md:7-13`（前两行是 `:9-10`）

> The event store is the durable boundary for deterministic engine history.
> - The synchronous core is deterministic.
> - The cache is a **write-through projection, not the source of truth**.
> - Replay derives state from captured history and **named deterministic replay rules**.
>
> —— `crates/event_store/README.md:24-31`

> `nautilus-event-store` is a **single-node, embedded** event store for **one trading instance**.
>
> —— `crates/event_store/README.md:29`

| | cache 的持久后端 | event store |
|---|---|---|
| 通道 | **无界**（`redis:344` / `sql:262`） | **有界** `mpsc::sync_channel(config.channel_capacity.max(1))`（`crates/event_store/src/writer/mod.rs:213`；`channel_capacity` 在 `:60`） |
| 反压 | **没有** | **有**：stall 超过 `halt_threshold` 就 halt（`docs/concepts/event_sourcing.md:110-118`；`writer/mod.rs:68`、`writer/halt.rs:16-23`） |
| 序号 | 无 | writer 分配 `seq` → 批次 → 后端 ack → 推高水位（`event_sourcing.md:101-103`） |
| 传播 | 入队即返回（`database.rs:400-401`） | 同样**不是验收门**：*"Capture is **asynchronous**, not an acceptance gate on dispatch."*（`event_sourcing.md:110`） |
| 坏掉 | 写丢了，cache 少一条 | fail-stop：*"Fail-stop does not interrupt the run"*（`event_sourcing.md:121-125`） |

### A.1.2 ★ 我们不引入它的三条理由

> **理由 1 · 因果反了。** nautilus 的 cache 之所以能是"**投影**"，是因为它**另有**一个持久权威
> （`event_sourcing.md:9`、`event_store/README.md:26`）。**投影是从权威导出**的。
> 在本次裁定里，**权威就是文件** ⇒ 文件本身已经是真源，中间再插一层"与真源并行、需要同步"
> 的内存结构，只会造出**第二个读源**，而不是导出关系。

> **理由 2 · 装的东西与访问模式不同，接口形状本来就该不同。**
> 它的 `Cache` 装逐 tick 行情（`BoundedVecDeque`，默认容量 10_000，`config.rs:69-75`）
> 与撮合热路径上的活对象（`SharedCell` + 多张索引）—— 那是"大量按索引点查"的负载。
> 我们的是**日志与结果**：**追加、按范围读、列举、删除**。
> 这就是你说"端口要窄"的物质基础：**负载形状不同，端口就不该长得一样**。

> **理由 3 · 缓存引入一致性问题，而不是解决它。** 你对付 `watchlist` 的原话是"**不需要 cache**"，
> 含义逐字是"读一次、改了就写，**不做内存镜像、不做写穿**"。
> 我们手里有**自己代码的实证**：`InvestStore` 先把内存镜像改掉、再 `await persist(...)`
> （[`store.ts:170-173`](../../packages/dsh-invest/src/host/storage/store.ts)），
> 且**写失败不回滚内存**（`store.ts:19-21`、`:240-246`）
> ⇒ 可观测后果是**一个进程内两个读源会短暂不一致**。**这不是要修的 bug，而是"有权威在场时再加一层镜像"的宿命。**

**该抄的只有两条**：**窄端口 + 一个可插拔实现**的纪律（不抄它 66 方法的宽度），
以及 **`common` 层该装什么**（[B.1](#b1-它的分层里有没有我们缺的一层)）。
**该明确不抄的一条**：把数据当"写穿投影"（[A.2.2](#a22-与-nautilus-的写穿投影逐条对比我们为什么反过来)）。

<a id="d-16"></a>
## A.2 ★ 权威在哪 —— 已裁定：**工作区与全局文件夹里的文件**

### A.2.1 答案

> **(c) 权威 = 文件。** 工作区级产物在**工作区目录**下；`watchlist` 在**全局文件夹**下的一个文件里。
> 不是内存里的东西，不是宿主的 domain，也不是另设的一个"日志子系统"。

| | 权威在哪 | 中间层 | 恢复 |
|---|---|---|---|
| (a) 旧候选 | 宿主 domain | **内存镜像**（`InvestStore.memory`） | 宿主 domain 的打开路径 |
| (b) 旧候选 | 追加型 journal | journal + 重放规则 | **重放** |
| **(c) 本次裁定** | **文件** | **没有**（[A.7.1](#a71-不需要-cache的确切含义三种机制只有一种要避免) 的"只读快照"例外） | **重读文件** |

### A.2.2 与 nautilus 的"写穿投影"逐条对比：**我们为什么反过来**

| | nautilus v2.0.0rc7 | 我们（本次裁定） |
|---|---|---|
| **权威** | event store（`event_sourcing.md:9`；`event_store/README.md:26`） | **文件**（工作区目录 / 全局文件夹） |
| 内存 cache 的地位 | **写穿投影，不是真源**（`event_sourcing.md:10`、`event_store/README.md:27`） | **不存在** —— 没有投影层，也就没有"投影是否落后"这个问题 |
| 崩溃恢复 | **重放**捕获到的历史 + *"named deterministic replay rules"*（`event_store/README.md:27`） | **重读文件**；**没有重放机制** |
| 为什么它可以那样 | 它有 `seq` / 高水位 / checksum / `Verifier` / `verify` 独立二进制 / `plan_redb_retention`（`event_store/README.md:33-48`） | 我们**只有文件本身** ⇒ **文件格式必须自带自洽性**（[A.2.3 ②](#a23-三条后果)） |
| 隔离靠什么 | 一进程一节点（[10 §4.3](./10-reference-review.md):391-392 逐字 *"Running multiple nodes concurrently in the same process is not supported"*） | **每个工作区一个目录** —— 隔离靠**目录**，它给不了（它是单节点） |
| "先写日志再发单" | ★ **没解决**（`event_sourcing.md:110` + [11 §2.1](./11-layering.md):82 的复核） | 有**一个明确的写点** ⇒ **可解**，但必须在发单调用点**等**它（[A.2.4](#a24--一条必须写清的边界文件即权威使屏障可做不自动使屏障成立)） |

> **一句话**：**它把数据当投影，因为它把权威放在了别处；我们把文件当真源，因为我们没有别处。**
> 这不是"我们更简单"，而是**规模与要求不同**：它要"逐 tick 可重放"，
> 我们要"这个工作区里发生过什么，重启后还能读到"。

### A.2.3 三条后果

> **① "先写日志再发单"落在同一个 journal 文件上，不需要 event store 子系统。**
>
> 形状（**推断**，文档里还没有这一节）：发单**之前**先把意图 `append` 到该工作区的 journal 文件，
> **并等这次 append 落盘**（`await` 到 resolve），然后才把命令交给执行器。
> 这关掉了"交易所收到了、本地还没落盘"那个窗口 —— 它正是 [11 §2.1](./11-layering.md)
> 说要自己给 fsync / 屏障语义的那条。
>
> **为什么不需要 event store**：它存在的理由是"**把权威的消息再捕获到另一个地方**"
> （`event_store/README.md:31-32` 逐字 *"captures commands, generated events, raw venue reports,
> reconciliation outputs, and request/response traffic **at the message bus boundary**"*）。
> 而我们的**权威就是文件**，不存在"再捕获一份"的需求。
> 它那一整套（有界 `sync_channel` / `seq` / 高水位 / verifier / retention planner / 独立 verify 二进制）
> 是**为"可重放"付的代价**；[14 §8.4](./14-backtest.md) 的可复现已由**确定性**保证。

> **② 崩溃恢复 = 重读文件，不需要重放机制。**
>
> ⚠️ **但"重读"要能被信任，有一个技术前提**（**推断**）：**append-only 文件必须容忍"最后一行被截断"**
> —— 进程写到一半死掉会留下半条记录。所以：**每条记录一行 + 解析失败/不完整的尾行丢弃并记账**。
> 这是我们从 nautilus 的 `Verifier` 该学的**唯一**必要部分：不是 replay，
> 而是**对 append-only 文件的"尾部截断"检测**（它把 `Verifier` 与 `verify` 做成独立二进制，
> 见 `event_store/README.md:44-45`，说明"文件自洽"是一件需要独立工具的事）。

> **③ [D-15](#d-15) 不再需要"权威"这个悬而未决的分叉**，
> 而 [11 §2.1](./11-layering.md) 的"我们必须自己给 fsync / 屏障语义"**第一次有了落点**：
> **journal 文件的 append + 等待**。

### A.2.4 ★ 一条必须写清的边界：文件即权威**使**屏障可做，**不自动**使屏障成立

- **"文件是权威"** 只保证**写点唯一**（有一个明确的地方可以等）。
- 它**不保证**"发单前已经落盘"。要那条保证，**必须在发单调用点上 `await` 到 append 完成**。
- **nautilus 就是反例**：它有一个比我们完备得多的权威（`seq`、高水位、fail-stop），
  但它的文档逐字承认 *"Capture is **asynchronous**, not an acceptance gate on dispatch."*
  （`event_sourcing.md:110`），fail-stop 只是 *"坏了就别再交易"*（`event_sourcing.md:121-125`），
  **不是发单前的持久化屏障**。

> ⇒ **"文件即权威"不是那条一等保证的实现，只是它的载体。**
> 保证的成立条件写在这里：**发单路径上，append 的 resolve 必须早于命令的发出。**
> 这条与"cache 还是文件"的选型**正交**，别让它被选型的光环掩盖
> —— 这正是 [AGENTS.md](../../AGENTS.md)「引用参照项目的纪律」里那条
> *"区分'它声称做了'与'它做到了'……我们要抄的永远是可行性"* 要防的错误。

### A.2.5 留档：上一版两条候选 (a)/(b) 的代价

**不再作为待裁项**，保留是因为"将来若真要换成 (b)（需要重放）"时这些代价要重算一遍。

**(a) domain 仍是权威**（= 改之前 `InvestStore` 的形状，`store.ts:17-23`）：
① "先写日志再发单"没有载体 —— domain 的持久化单位是**一条记录的最新值**
（`face.ts:25-34` 刻意不声明 `update`，因为*"我们所有的写都是'整条记录替换'"*），
崩溃恢复只能看到最终状态；
② 崩溃后的"未知"不可表达（[11 §2.1](./11-layering.md) 已把 `unknown` 立成一等状态）；
③ domain 的 `version` 是**全局**的（[05 §10.1 ④](./05-data.md):281-282）；
④ 键受 `[a-zA-Z0-9_-]+` 限制、单值上限**未找到**；
⑤ 没有跨表事务，只有一条写链（[08 §1.4](./08-engineering.md):70-71）。

**(b) 追加型 journal 作为权威**（形状照 nautilus 的 event store）：
① 多一层与一条**恢复（重放）**路径，而重放要求"确定性的 replay 规则表"（`event_store/README.md:27`）；
② 保留/轮转/完整性校验都得自己做；
③ ★ **它买到的不是"先落盘再发单"** —— 见 A.2.4；
④ 两个权威必须分存储，而 domain 的 `version` 是全局的；
⑤ 对账需要的"外部来源"条目类型要预留（`VENUE` / `RECONCILIATION` tag，[11 §2.1](./11-layering.md)）；
⑥ 写放大与延迟进入下单热路径；`ctx.jobs` 的输出环**不能**当 journal
（[14 §16.4](./14-backtest.md):1632-1633 逐字：它是*"进程内的（重启即丢），且输出环**有界、满时 `lossy`**"*）。

## A.3 三层载体与一个退役的层

### A.3.1 四层表

| 层 | 装什么 | 载体 | 状态 |
|---|---|---|---|
| **全局（All Projects）** | **`watchlist`**、**账户集合**、**数据源 / 交易所连接设置（除 proxy）**；跨工作区聚合视图所需的**小状态** | **全局文件夹下的一个文件**（同一套文件机制，只是不在某个工作区内） | 本次裁定 |
| **工作区文件夹（本地文件）** | **交易日志（`fill` / journal）、`holding`、策略、归因、proxy**，以及"等"其他工作区级产物 | **该工作区的目录**（DSH 已经给了，[A.5.1](#a51--工作区文件夹不是我们发明的--dsh-已经给了)）；**默认本地文件，后端可插拔** | 本次裁定 |
| ~~宿主 storage domain~~ | ~~小的结构化配置 + `global` 单例记录~~ | **退役** —— 四张表全部移出，见 [A.8](#a8-investdomainspec-退役与它留下的四个洞) | ★ 本次 |
| **浏览器 `localStorage`** | **查看偏好**（导航顺序、上次路径、子插件偏好） | 客户端（[13](./13-layout-state.md) 记录现状） | 不变 |
| **浏览器 IndexedDB** | **已收盘行情历史**（K 线、预测概率、分时 spark、指数 trends）与 **dataset / scene 的最后一帧** | 客户端派生死缓存：可随时删库重取，不是用户数据 | 2026-12-08 |

⇒ **从"四层"变成"三层载体 + 一个退役层"。** `localStorage` 没有被本次裁定碰到（[D-13](./05-data.md#d-13) 的范围限定已定）。

### A.3.2 判据（三个问题，按顺序问）

> **Q1 · 它属不属于"这台机器上的这个浏览器"？**
> 属于 ⇒ **`localStorage`**（布局这类高频 UI 状态）。不属于 ⇒ 往下。
>
> **Q2 · 它属不属于**某一个**工作区？**
> 属于 ⇒ **工作区文件**（<workspace path> 下的文件）。
> 不属于（它是"全部工作区"共有的）⇒ **全局文件**（全局文件夹下的文件）。
>
> **Q3 · 它大不大 / 结构会不会演进？**
> 这一问现在**只决定文件名与切分**，不再决定"去 domain 还是去文件" ——
> **所有数据都去文件**（本次裁定）。小且结构化（`watchlist` / `providerConfig`）⇒ **一个文件 + 原子整份替换**；
> 大或按条追加（journal / 回测产物）⇒ **一个目录 + append**。
> 见 [A.9 ①②](#a9-四条我们得自己补的能力domain-白给文件不给)。
>
> ⚠️ **"全部工作区"不是一个工作区**（[05 §10.3](./05-data.md):315 逐字：
> *"**`global` 是"全部工作区"，不是"没有工作区"。**"*）⇒ Q2 的"不属于"这一支
> **没有工作区目录可用**，只能落全局文件夹。这是 `watchlist` 为什么在全局层的全部理由。

### A.3.3 每层为什么是这一层

**① 交易日志 / `holding` / `providerConfig` / 回测结果为什么是"工作区文件"**

- **逐条追加、体量大、格式会演进**：回测结果一条记录里可能有几万条成交明细
  （[14 §13](./14-backtest.md) 的"未找到"清单第 10 条已把 `per-record` 单值上限列为落地前必验项）。
- **格式版本不该动全局的东西**：[14 §16.2](./14-backtest.md) 第 2 条已逐字论证
  *"格式演进不必动 domain 的 `version`"*（domain 版本是全局的、两个工作区的表结构不能各自演进）。
  **本节把它落到目录上**：格式版本成为**那个工作区目录里的事**。
- **隔离靠目录**：比"记录键前缀"强一档 —— 键前缀是**约定**，目录是**介质上的事实**
  （删工作区 = 删目录；对比 [05 §10.1 ④](./05-data.md):281 逐字
  *"**删一个工作区 = 按前缀删记录**（不是删 domain）"*）。
- **`providerConfig` 虽然小，但按裁定也移**：它是**工作区的属性**（[05 §10.4](./05-data.md):319-321 逐字：
  *"数据源是工作区的属性，不是用户的属性"*）⇒ 与它的工作区**同生共死**最自然
  （删工作区目录 = 那份数据源配置也没了，这**是对的**：换项目就不该继承上一个项目的数据源）。
  代价见 [A.9 ④](#a9-四条我们得自己补的能力domain-白给文件不给)（要自己保证 schema 往返）。

**② `watchlist` 为什么是"全局文件"而不是 domain 的 `global` 记录**

裁定已定（全局文件）。规则上它与 A.7 的判据一致：它是"**全部工作区**共有的小状态"（Q2 的第二支），
所以它有资格进**全局文件夹**；而它**不是**"这台机器上的浏览器"的状态（Q1 不命中），
所以不能进 `localStorage`。⚠️ 上一版我建议过 domain 的 `global` 槽位，**已作废** —— 见 §0.3 最后一行。

**③ 浏览器偏好为什么留在 `localStorage`（本次不动）**

[13](./13-layout-state.md) 记录的是现状：目前进 `localStorage` 的是一级导航顺序、
上次路径与子插件自己的 UI 偏好；窗口与页面布局**还没有落盘**。
这些偏好属于**这台机器上的这个浏览器**（Q1 命中），清缓存即丢、写失败可接受。

**③b 已收盘行情历史与 dataset / scene 帧为什么是 IndexedDB**

它是**派生死缓存**，不是用户数据：删库、换浏览器、清站点数据都只是让下一次重取，
不影响任何事实。放进 Q1/Q2 的任何一层都不对（它既不是偏好，也不属于工作区）。
选中 IndexedDB 只因为「已收盘 bar 不可变、会持续变长、5 MiB 同步 JSON 装不下」，
dataset / scene 的最后一帧同样会超过 localStorage 的容量；写失败与 LRU 淘汰都按缓存语义
静默降级。历史库的键、容量与读穿透见
[`2026-12-05-frontend-history-store-design.md`](../superpowers/specs/2026-12-05-frontend-history-store-design.md)，
帧缓存的键与上限见
[`2026-12-08-dataset-scene-frame-cache-design.md`](../superpowers/specs/2026-12-08-dataset-scene-frame-cache-design.md)。

**④ 为什么"三层"而不是"两层"**

因为 **Q1 与 Q2 是两条独立的轴**：布局既不属于任何工作区，也不该进"全部工作区"的共享数据
（它是每个浏览器各自的视图偏好）。合并会得到"换个浏览器布局没了、但自选还在"的混乱模型 ——
而 [12 §6](./12-user-data.md):153-157 已逐字立过这条边界：
*"**偏好是"这台机器上的我"，providerConfig 是"这个工作区里的我"。**"*

<a id="d-15"></a>
## A.4 端口定义：`FileStore`（窄必需）

### A.4.1 接口

```ts
/**
 * 一个产物存储后端。工作区级与全局级**共用这一个端口**（只是根不同）。
 *
 * 必需面刻意只留"没有默认答案"的东西（判据来自 nautilus 的 client 端口：
 * 它 8 个必需方法全是身份与生命周期 —— 见 A.4.2）。
 * 记录以**行**为单位（一行一条，JSONL），见 A.4.4。
 * 两种写形状**分开**：append（追加）与 replace（整份原子替换），见 A.9 ①。
 */
export interface FileStore {
  /** 后端名（注册表的 key，必须带命名空间前缀）。 */
  readonly id: string;

  /** 追加若干条记录。**resolve 时必须已经落盘**（这是"先写日志再发单"的落点）。 */
  append(rel: RelPath, records: readonly string[]): Promise<void>;

  /** 整份原子替换一个文件（小文件：`watchlist` / `providerConfig` / Executor Session 索引）。 */
  replace(rel: RelPath, content: string): Promise<void>;

  /** 按**行号**范围读。`skip` 省略 = 从头；`limit` 省略 = 到结尾。 */
  read(rel: RelPath, range?: { readonly skip?: number; readonly limit?: number }): Promise<readonly string[]>;

  /** 列举一个目录下的条目（不递归；要递归由调用方走）。 */
  list(dir: RelPath): Promise<readonly Entry[]>;

  /** 删除一个条目或一棵子树；返回是否真的删掉了（幂等）。 */
  remove(rel: RelPath): Promise<boolean>;

  /** 可选：把已入队的写推下去并等它完成。缺席 = 这个后端没有屏障能力。 */
  sync?(): Promise<void>;
  /** 可选：释放资源。缺席 = 没有要释放的东西（见 A.4.2 的 `NoopAdapter` 教训）。 */
  close?(): Promise<void>;
  /** 可选：诊断（根在哪、可写否、健康）。 */
  describe?(): { readonly kind: string; readonly root?: string; readonly writable?: boolean; readonly detail?: string };
}
```

`RelPath` 是**相对该后端根**的路径（工作区后端的根 = 工作区目录，全局后端的根 = 全局文件夹）。

### A.4.2 逐条交代必需面与可选面

| 方法 | 必需？ | 理由 |
|---|---|---|
| `id` | **必需** | 身份。没有它无法进注册表（判据同 nautilus `DataClient.client_id` / `venue`，那 8 个必需之一） |
| `append` | **必需** | 日志与产物的原始动作；且它必须承诺"resolve = 已落盘"，否则"先写日志再发单"无处可等 |
| `replace` | **必需** | ★ **它与 `append` 是两个不同的原语，不能合并**：小文件（`watchlist` / `providerConfig`）要的是"整份换掉且不能读到半份"，那是 **tmp + fsync + rename**；journal 要的是"追加且不丢"，那是 **append + fsync**。nautilus 的存储层里这两种协议**是分开命名的**（[A.9 ①](#a9-四条我们得自己补的能力domain-白给文件不给)） |
| `read` | **必需** | 恢复 = 重读文件（[A.2.3 ②](#a23-三条后果)）—— 没有它就没有恢复路径 |
| `list` | **必需** | "这个工作区里有哪些回测/日志"是**列举**，不是查询；没有它用户看不到自己跑过什么（全局侧："哪些工作区有数据"也是靠它，见 [A.8](#a8-investdomainspec-退役与它留下的四个洞) 候选 A） |
| `remove` | **必需** | 清理是**要设计的**（[05 §8](./05-data.md):233-238 逐字：*"容量是**要设计的**"*）。幂等返回 `boolean`，照 `face.ts:32-33` |
| `sync?` | **可选** | **屏障是能力，不是义务**。nautilus 的实证是"唯一屏障是 `close()`，而 `flush()` 被起成了删库"（[A.1.1 ⑤](#a11-对照nautilus-的-cache-到底是什么)） |
| `close?` | **可选** | ★ **为避免 nautilus 的 `NoopAdapter` 那种反模式**：把 `close` 做成必需会逼每个纯文件后端写一个永远是 `return` 的空方法；而 nautilus 为满足一个 61 必需的 trait **真的**在测试里长出了一整段 `Ok(())` + 空 map 的 `NoopAdapter`（`crates/system/src/builder.rs:899-960`）。**"缺席 = 没有要释放的东西"是可表达的** |
| `describe?` | **可选** | 诊断。缺席不影响功能（照 [06 §4](./06-plugin-contract.md) 的能力探测方向：*"降级的正确方向永远是**少一个功能**"*） |

**必需面的数量对照**（[B.4](#b4-窄必需--宽可选--我们的服务面该不该照这个比例) 要数的比例）：

| 端口 | 必需 | 总 | 出处 |
|---|---|---|---|
| nautilus `DataClient` | **8** | 62 | `crates/common/src/clients/data.rs:49-670` |
| nautilus `ExecutionClient` | **8** | 41 | `crates/common/src/clients/execution.rs:105-507` |
| nautilus `CacheDatabaseAdapter` | **61** | 66 | `crates/common/src/cache/database.rs:138-655` |
| 我们的 `MarketDataProvider`（已实现） | **2** | 2 | `src/host/providers/types.ts:57-66` |
| **我们的 `FileStore`（本文提议）** | **6** | **9** | 上面 |

### A.4.3 刻意不塞进端口的东西

每条都附 nautilus 的实证。

| 不塞进去的 | 为什么 |
|---|---|
| **事务 / `begin` / `commit`** | 文件没有事务。做成端口方法 = 要求每个后端**假装**有，而**假的语义比没有更坏** —— 实证是 nautilus 的 `flush()`：trait 上写 *"Flushes any pending changes"*（`database.rs:146-147`），Redis 实现是 `FLUSHDB`（`redis/cache.rs:1332-1334`），同一个名字同时意味着"推下去"与"删光" |
| **查询语言（SQL / 谓词 / 排序）** | 查询是**服务层**的事（[05 §1](./05-data.md) 第 ⑤ 层）。端口只给"按行号范围读"；谓词与排序在内存里算 —— 这也是默认实现能是"一个目录"的原因 |
| **schema 校验** | 归我们的记录类型与往返自检（[A.9 ④](#a9-四条我们得自己补的能力domain-白给文件不给)），**不归后端**。端口收 `readonly string[]`，不是泛型 `T` |
| **索引 / 二级查询** | 需要它时是**另一个能力**（可选面，或另一个端口），不是改必需面。nautilus 的 `CacheDatabaseAdapter` 里 `load_index_order_position` / `load_index_order_client`（`database.rs:242-244`）就是"把索引也塞进后端接口"的结果 |
| **目录/路径策略** | 路径由**调用方**给（相对路径），后端只负责"在它的根下解析"；**防越界是端口的共同义务**（[A.10](#a10--io-端口是地基不许第二套-fs-访问)） |
| **并发 / 锁** | 单写者纪律由**调用方**保证（每工作区一个实例，[B.3](#b3-单写者-vs-多写者--我们的是两个分区轴不是同一个)）。后端不提供锁 ⇒ 也就不能靠"后端会保护我"偷懒 |
| **`node:fs` 的直接访问** | ★ 见 [A.10](#a10--io-端口是地基不许第二套-fs-访问)：**任何后端（含第三方）都不许自己 import `node:fs`**，文件读写全部走那个 IO 端口 |

### A.4.4 一个待确认的形状决定

要定的那一项是：**端口级的"一行一条"契约**。

`append(rel, records: readonly string[])` + `read(rel, {skip, limit})` 把"**一条记录 = 一行**"
放在**端口契约**里。这是形状决定（**推断**）：

- **好处**：① 按范围读在**任何**后端上含义相同（不把编码泄漏给调用方，也不需要调用方懂字节偏移）；
  ② "尾部截断"可规格化（最后一行不完整就丢弃，[A.2.3 ②](#a23-三条后果)）；
  ③ journal 的物理形状天然就是 append-only 的行。
- **代价**：① 把 JSONL 钉成了事实上的编码（parquet 这类**不能按行追加**的后端只能以"整文件替换/分片文件"适配，语义变弱）；
  ② 一行有大小上限吗？（**未找到**依据，要定）
- **替代方案**：`read` 收**字节范围**、`append` 收 `Uint8Array` —— 端口更中性，但**把编码推给了调用方**，
  与"别的插件可以换后端"直接冲突（换后端就可能要换编码 ⇒ 所有调用点都要改）。

> 倾向**保留"一行一条"**（端口窄且有确定语义），但需要你点头 ⇒ [§4 U-26](#4--待用户裁决)。

## A.5 默认实现 = 工作区目录 / 全局文件夹下的本地文件

### A.5.1 ★ 工作区文件夹不是我们发明的 —— DSH 已经给了

> Durable shape of one workspace record. **`path` is the `fs.realpath` canon** stamped at create;
> `sessionIds` is the ordered ownership account (array order is display order); timestamps are ISO-8601 strings.
>
> —— `references/deepseek-harness/packages/workspace/workspace/src/spec.ts:19-23`

```ts
export const workspaceRecord = z.object({
  path: z.string(),
  title: z.string(),
  sessionIds: z.array(sessionId),
  createdAt: z.string(),
  updatedAt: z.string(),
})
```
—— 同文件 `:24-30`

实体面同样把 `path` 当公开字段：

```ts
export interface Workspace {
  /** Stable record id (generated uuid). */
  readonly id: WorkspaceId
  /**
   * Canonical directory path: the `fs.realpath` of the path given at create
   * time (trailing slashes, `..`, and symlinks all resolved). Never rewritten
   * afterwards, even when the directory disappears (see {@link status}).
   */
  readonly path: string
  ...
```
—— `references/deepseek-harness/packages/workspace/workspace/src/types.ts:63-72`

| 事实 | 出处 |
|---|---|
| 服务叫 **`ctx.workspaceRegistry`** | `packages/workspace/workspace/src/index.ts:2` 逐字：*"Workspace entity registry (`ctx.workspaceRegistry`)"* |
| `get(id)` 取实体、`list()` 列全部 | `index.ts:280-292` |
| 还有 `sessionPath(id)` | `index.ts:184` |
| **目录消失是一等状态**：`status(): Promise<'ok' \| 'missing-dir'>` | `types.ts:143`；`path` 注释逐字 *"Never rewritten afterwards, **even when the directory disappears**"*（`types.ts:69-70`） |

⇒ **工作区后端的根 = `ctx.workspaceRegistry.get(workspaceId)?.path`。** 我们**不新造目录**。

> **直接推论**：`missing-dir`（`types.ts:143`）**白送**了那条最难做对的降级信号 ——
> "工作区目录不见了"**不用靠猜**。它可以像原 `storageDomain` 三态一样变成一条**说得出来**的状态
> （[AGENTS.md](../../AGENTS.md) 的数据态约定 + `store.ts:30-43` 的形状）。

### A.5.2 目录布局

⚠️ **目录名与 `.gitignore` 策略见 [A.11](#a11-待用户确认四条)。**

在工作区根的**一个命名空间子目录**下，按用途分目录、按"一次运行/一天"分文件：

```
<workspace.path>/                       ← DSH 给的 canonical 工作区目录
└─ .dsh/invest/                         ← ★ 位置已定（[U-29](#u-29)）；`.gitignore` 策略见 §8.1
   ├─ journal/
   │  └─ orders-2026-10.jsonl           ← 交易日志：一行一条意图/状态；append-only
   ├─ state/
   │  ├─ holdings.json                  ← holding 快照（小 → replace，见 A.9 ①）
   │  └─ providers.json                 ← providerConfig（小 → replace）
   └─ sessions/
      └─ <executorSessionId>/                       ← 一次回测 = 一个目录
         ├─ index.json                  ← 小索引（指标摘要 + 输入哈希）→ replace
         └─ records.jsonl               ← 大产物（净值曲线/成交明细/逐 bar 诊断）→ append
```

全局侧（根待确认，见 [A.11 Q3](#a11-待用户确认四条)）：

```
<全局文件夹>/
└─ watchlist.json                       ← 一个文件（小 → replace）
```

四条理由：

1. **一个命名空间子目录**：工作区是**用户的目录**（可能是一个 git 仓库），不该把文件散在根上。
   ⚠️ 但**它会进入用户的仓库** —— 这是"放项目目录"的**代价与好处**，见 [A.11 Q1/Q4](#a11-待用户确认四条)。
2. **`sessions/<executorSessionId>/` 而不是一个大文件**：一次回测的产物是**一组**同生命周期的东西，
   一个目录让"删掉这次运行"变成一次目录删除（介质上的事实，不是约定）。
3. **`index.json` 与 `records.jsonl` 分开**：这是 [14 §16.1](./14-backtest.md) 那张两层表
   （**索引**小而结构化 / **产物**大而会演进）的**文件版**：让"列出我跑过的回测"不需要读大文件。
4. **`state/` 下的小文件用 `replace`，`journal/` 与 `records.jsonl` 用 `append`** ——
   两种协议对应两种生命周期，见 [A.9 ①](#a9-四条我们得自己补的能力domain-白给文件不给)。

⚠️ **三个"未找到"**：① 工作区目录里放插件子目录，DSH 有没有**约定名**（如 `.dsh/`）？**未找到**；
② 单行的**大小上限**与单文件**行数上限**，**未找到**依据；
③ "插件全局数据目录"的宿主 API，**未找到**（`home-paths` 只给 `resolveDshHome` / `dshHomePath` / `dshCachePath`，
`packages/util/home-paths/src/index.ts:135,160,170`，没有"按插件名分目录"的约定）⇒ 需落地前定。

### A.5.3 路径围栏（照既有纪律，不新发明）

- **词法包含 → 是文件 → `realpath`** 三层（出处是 [08 §2](./08-engineering.md):127 的 dsh-git 复核：
  *"loopback + 三层路径围栏（**词法 → `isFile` → `realpath`**）+ **分隔符比较**"*）
- ⚠️ **围栏的实施点要摆对**：`ProviderPorts` 的围栏是**核心侧统一实施**的
  （`providers/types.ts:13-14` 逐字：*"超时、并发上限、响应体大小上限、路径围栏这些**义务**在核心这一侧统一实施一次,
  而不是每个 provider 各写一遍(各写一遍的结果是总有一个忘了)"*）
  ⇒ 对 `FileStore` 同理：**围栏是端口的义务**，且**由 IO 端口实施一次**（[A.10](#a10--io-端口是地基不许第二套-fs-访问)），
  换来的后端**必须**走同一条路。

### A.5.4 与 `localStorage` 的边界（[13](./13-layout-state.md) 记录现状）

| | 文件（工作区 / 全局） | `localStorage` |
|---|---|---|
| 内容 | 交易日志、`holding`、`providerConfig`、回测结果、`watchlist` | **查看偏好**（导航顺序、上次路径、dataset 首帧快照、子插件 UI 偏好） |
| 写入频率 | 一次操作一条 / 一次运行一批 | 按用户操作；dataset 快照延迟 250ms 批量写 |
| 归属 | 某个工作区 / 全部工作区 | **这台机器上的这个浏览器** |
| 丢了会怎样 | 用户的历史没了（**不可接受**） | 回到默认视图（**可接受**） |

### A.5.5 工作区目录消失 / 不可写时

| 情形 | 我们该做什么 | 依据 |
|---|---|---|
| `status() === 'missing-dir'` | **说得出来**："这个工作区对应的目录不在了" —— 一条可重试的失败说明，**不是**永恒转圈 | `types.ts:143`；[AGENTS.md](../../AGENTS.md) 数据态约定 |
| **目录存在但不可写**（只读挂载/容器/权限） | ★ **待你定**（降级为"只读历史"还是报错）⇒ [A.11 Q5](#a11-待用户确认四条) | — |
| 单个文件读失败 | 那一个视图给失败与重试入口，**不拆掉整个工作区面板** | [04 §2.4](./04-window-manager.md) 的每窗口独立错误边界 |
| 目录**重新出现** | 不需要迁移：权威就是那个目录，重读即可 | [A.2.3 ②](#a23-三条后果) |
| `append` / `replace` 失败（磁盘满/只读） | ★ **发单路径必须失败**（`append` 的 reject 就是屏障的否决） | [A.2.4](#a24--一条必须写清的边界文件即权威使屏障可做不自动使屏障成立) |

## A.6 注册语义 = adapter 模板

[14 §5.1](./14-backtest.md) 把两个模式分得很清楚，adapter 模式逐字是：
*"**一个能力多实现 + 路由**"*、注册项 `(providers[], impl)`、冲突是
*"**任一 route 已被占 ⇒ `DUPLICATE_ADAPTER`（all-or-nothing）**"*、disposer 是
*"可调用 disposer **+ `.replace()`**"*（`14-backtest.md:515-523`）。逐字依据在
`references/deepseek-harness/packages/llm/llm/src/index.ts:300-311`：

> The candidate set is validated in full first — a conflict with another adapter, an invalid name, or
> bad provider metadata throws and leaves the current routes untouched — and the swap itself is one
> synchronous section, so no request can observe a gap.

实现里还有一条容易漏的守卫（`:381-410`）：`released` 标志 ⇒ 一旦 disposer 跑过，
再 `replace(...)` 抛 `REGISTRATION_DISPOSED`，逐字理由是
*"Registering here would leak: the effect's disposer already ran, so nothing remains to release
whatever this call would put in the map."*

**所以 `FileStore` 的注册面**：

```ts
interface FileStores {
  /** 注册一个后端服务一组后端名。任一名字已占 ⇒ 抛（all-or-nothing）。 */
  register(names: readonly string[], store: FileStore): FileStoreHandle;
}
interface FileStoreHandle {
  (): void;                                   // 可调用 disposer（必须包在 ctx.effect 里）
  replace(names: readonly string[]): void;     // 重写自己持有的名字集；被 dispose 后抛
}
```

四条必须一起抄的纪律：

1. **一个后端名只能有一个实现**（否则"我这次写到哪个后端"是未定义的）；
2. **多名字的占用是 all-or-nothing**（部分成功会留下半张路由表）；
3. **`replace` 先整体校验再原子换** —— ★ 对文件后端尤其危险：换到一半意味着
   **同一份日志的前半段与后半段写到了两个后端**（比"两个不同步的自选列表"严重得多）；
4. **dispose 后再 `replace` 要抛**（否则泄漏）。

> ⚠️ **我们今天的 `createRegistry` 做不到这套** —— `src/shared/registry.ts:52-92` 是**具名条目**注册表：
> 按**单个 `id`** 注册、没有多 route 的 all-or-nothing、**没有 `.replace()`**、没有 disposed 守卫。
> 见 [§3 差异第 5 条](#3--与既有文档的差异只列不改) 与 [§4 U-22](#4--待用户裁决)。

**默认实现**：核心在 `apply` 里注册一个 `local-files` 后端，根由调用方给（工作区目录 / 全局文件夹）。
"用哪个后端"的机制本文**不定** ⇒ [§4 U-27](#4--待用户裁决)。

## A.7 `watchlist`：已裁定，以及"不需要 cache"的确切含义

### A.7.1 "不需要 cache"的确切含义：三种机制，只有一种要避免

你说"**自选股 watchlist 存全局吧，不需要 cache**"，并给了确切含义：
**读一次、改了就写，不做内存镜像、不做写穿。**
把这句话落成**可判定的**规则，需要先把三种常被混为一谈的机制分开：

| 机制 | 它是什么 | 是不是你说的"cache" | 判据 |
|---|---|---|---|
| **写穿投影 / 内存镜像** | 一个与权威**并行**的第二读源，**参与写路径**（写先改内存、再落介质；失败要回滚或记账） | ★ **是，要避免** | 一旦与权威不一致，"谁对"没有答案 ⇒ **第二真源** |
| **打开时读一次的只读快照** | 作用域打开/后端替换时读一份，之后**只在写成功后整份替换**；写失败就丢弃重读 | **不是**（可接受） | **不参与写路径**、**没有失效逻辑**、**不需要回滚** ⇒ 不是真源，只是一份缓存了时间的**读结果** |
| **按需重读** | 每次读都去问权威 | **不是**（可接受） | 没有第二份 |

> ⇒ **规则（写下来，因为这是唯一可判定的版本）**：
> **"不做 cache" = 不做"写穿投影"**（不维护一个参与写路径的第二读源）。
> **允许**只读快照与按需重读。**判一个内存结构是不是写穿投影，问一句**：
> *"写失败时，它需要被回滚或被记账吗？"* 需要 ⇒ 写穿投影（**不要**）；不需要 ⇒ 只读快照（**可以**）。

⭐ 这条规则也解释了为什么 `watchlist` 特别不该有写穿投影：它**小**（几百条）、**读少写少**
（用户手动改）、**一致性敏感**（用户会立刻看到自己刚加的那只票）。
小数据加写穿镜像买到的是"省一次文件读"，付出的是"两个读源会短暂不一致"
—— 而我们**自己的代码里就有这个实证**（`store.ts:170-173` 与 `:240-246`，[A.1.2 理由 3](#a12--我们不引入它的三条理由)）。

### A.7.2 已裁定的落点：全局文件夹下的一个文件

| | 内容 |
|---|---|
| **落点** | **全局文件夹下的一个文件**（裁定第二条-1） |
| **机制** | 与工作区文件**同一套**（同一个 `FileStore` 端口、同一个默认实现、同一套围栏与错误语义），只是根不在某个工作区目录下 |
| **读写形状** | 小文件 ⇒ **`replace`（整份原子替换）**；**不做内存镜像、不做写穿**（[A.7.1](#a71-不需要-cache的确切含义三种机制只有一种要避免)） |
| ✅ 好处 1 | **只有一套读写机制**：与工作区文件同一个端口、同一个实现、同一套围栏 |
| ✅ 好处 2 | **不受 domain 全局 `version` 的约束** —— 它的 schema 演进是自己的事（而这恰好是 [14 §16.2](./14-backtest.md) 第 2 条论证过的收益） |
| ✅ 好处 3 | 不必碰 `global` 槽那条"schema 必须拒绝 `null`"的陷阱（我们**根本没有那个哨兵** —— [05 §3.4 第 4 条](./05-data.md):115-118 已逐字写过同一句话） |
| ✅ 好处 4 | 与"全部工作区"的语义**天然对齐**：它本来就不属于任何工作区（[05 §10.3](./05-data.md):315） |
| ⚠️ 代价 1 | **schema 往返自检 / 版本与迁移 / 健康三态全都要自己补**（原来 domain 白给）⇒ 这正是 [A.9](#a9-四条我们得自己补的能力domain-白给文件不给) 的四条 |
| ⚠️ 代价 2 | **"全局文件夹该在哪"要我们定**，且 DSH **没有**"插件全局数据目录"的 API（**未找到**）⇒ [A.11 Q3](#a11-待用户确认四条) |
| ⚠️ 代价 3 | **"全部工作区"仍然不是工作区**：这个文件夹**不在任何工作区里**，"换个工作区看不同数据"对 `watchlist` **不成立** —— 这是**你要的**行为，但要说清它是一条例外，不是三层模型的自然后果 |
| ⚠️ 代价 4 | 与工作区文件的**生命周期不同**：工作区目录会随工作区被删/被移；全局文件夹**永远不会**因为删工作区而变小 ⇒ 需要一条"清理孤儿 watchlist 条目"的路径（**推断**） |

<a id="d-17"></a>
## A.8 `InvestDomainSpec` 退役与它留下的四个洞

### A.8.1 结论：**整体退役**，不保留

四张表全部移出（§0.2）⇒ `INVEST_DOMAIN`（[`domains.ts:151-161`](../../packages/dsh-invest/src/host/storage/domains.ts)，
`name: 'dsh_invest'`、`version: 1`、`layout: 'per-record'`、4 张表）**不再承载任何用户数据**。
我判断应当**整体退役**，理由三条：

1. **一个装不下任何东西的 domain 是纯成本。** 它在模块加载期被声明
   （`domains.ts:165` 的 `assertDomainSpec(INVEST_DOMAIN)`）、在 `apply` 里被打开
   （`src/index.ts:240-241` 的 `ctx.inject(['storageDomain'], …)`）、占一条写链，
   而且**它可以失败** —— 失败之后我们还要把它折成三态、报进 `/health`、在界面上降级。
   **为一个没人写的表付这一整套，是把失败面留在系统里而不换任何东西。**
2. **两个"留用候选"都有更好的归宿**（逐条评估见 A.8.2）：
   索引是**可从目录树派生**的，偏好是**宿主偏好面**的 —— 两者都不需要 domain。
3. **它的四条"白给"能力我们必须重做（[A.9](#a9-四条我们得自己补的能力domain-白给文件不给)）**，
   所以"留着 domain 好白拿那四条"**不成立**：那四条要建在文件层上，
   留着 domain 只会得到**同一批义务的第二份实现**。

### A.8.2 两个"留用候选"的逐条评估（都不建议）

**候选 A · "哪些工作区有数据"的索引**（否则 "All Projects" 要扫所有工作区目录）

| | 内容 |
|---|---|
| 表面理由 | 聚合视图不想为 N 个工作区做 N 次 `list()` |
| ❌ **否掉的理由 1** | **它是一份派生数据，而派生数据不该有自己的权威。** 目录树是权威；索引是它的一张快照。用户手删一个目录、或把项目 `git clone` 到另一台机器、或从备份恢复 —— 索引就开始撒谎。而**撒谎的索引比没有索引更坏**：它会让 "All Projects" **画出不存在的数据**。这正是 [08 §5](./08-engineering.md):192 那条反模式：*"两个地方各存一份权威状态"* |
| ❌ **否掉的理由 2** | **成本极低。** "哪些工作区有数据" = `workspaceRegistry.list()`（`index.ts:290-292`）之后再对每个目录 `list()` 一次。N 是**工作区个数**（几十这个量级），不是标的个数；这比维护索引的一致性便宜得多 |
| ❌ **否掉的理由 3** | **"目录不见了"宿主已经给了一等状态**：`status(): Promise<'ok' \| 'missing-dir'>`（`types.ts:143`）⇒ 我们不需要一个索引来回答"这个工作区还有效吗" |
| ⚠️ 一个真实的例外 | 若将来工作区数量到**上千**，或目录在网络盘上（`list()` 有百毫秒级延迟），**那时**才需要一个索引；而那时它是一个**缓存**（可丢、可按需重建），**不是 domain** |

**候选 B · 跨项目的插件级状态（例如上次打开的工作区）**

| | 内容 |
|---|---|
| 表面理由 | 它不属于任何工作区，需要一个"全局"的家 |
| ❌ **否掉的理由 1** | **它是 UI 偏好，而偏好已有归宿。** [12 §6](./12-user-data.md):153-157 逐字把 *"布局的**像素值**之外的 UI 偏好（主题、语言）"* 划给**宿主偏好（`configForms` volatile 字段）**，理由逐字是 *"它们不属于某个工作区，也不该被备份/同步到别的工作区"* ⇒ "上次打开的工作区"**逐字命中**这条 |
| ❌ **否掉的理由 2** | 它不是"这台机器"的状态（不能进 `localStorage`：用户换了浏览器还希望接着上次的项目），但**它是"我"的状态而不是"数据"的状态** ⇒ 宿主偏好面（`Config`） |
| ⚠️ 一条要核实的边界 | volatile 的快照是**深冻结**的（[08 §1.5](./08-engineering.md):87-89），且**禁止 volatile 嵌 volatile / 出现在数组里** ⇒ "上次打开的工作区"是一个**字符串标量**，合法；但"最近打开的 N 个工作区"是一个**数组**，要确认宿主接受（**未找到**依据） |
| ⚠️ 另一条 | [05 §10.2](./05-data.md):298-300 已经警告过 *"宿主**已经**自己存了工作区顺序（`workspaceIds`），所以**我们不要复制一份顺序**"* —— 同理，宿主的工作区 domain 里已有 `defaultWorkspaceId`（`workspace/workspace/src/spec.ts` 的 `workspaceDomainState`，逐字 *"First-use Workspace identity, retained after its registration is deleted"*）⇒ **"默认/首个工作区"不是我们要存的**；只有"上次活动的"才可能是我们的 |

### A.8.3 ⇒ 对 [05 §10.2](./05-data.md) 的处置：**那条"补 `global` 槽位"已作废**

[05 §10.2](./05-data.md):297 逐字：*"我们的 `INVEST_DOMAIN` **没有声明这个槽位**，所以要补 —— 它要装的是**注册表级**状态"*。

**处置（按你的要求：别删，写明为什么不再需要）**：
留原样，但在 [§3 差异](#3--与既有文档的差异只列不改) 里标为**已作废**，
并在 [A.8](#a8-investdomainspec-退役与它留下的四个洞)（D-17）里登记。**不再需要的理由**逐条：

1. 它最主要的候选用途 **`watchlist`** 去**全局文件**了（§0.2 裁定第二条-1）⇒ 不需要槽位。
2. 第二个候选 **"哪些工作区有数据"** 是**可从目录树派生**的（候选 A）⇒ 给它一个槽位等于给它一份会撒谎的权威。
3. 第三个候选 **"上次打开的工作区"** 逐字命中 [12 §6](./12-user-data.md):153-157 的**宿主偏好面**（候选 B）⇒ 不归我们。
4. ⚠️ 而且那个槽位有**两条硬限制**（[A.12.1](#a121-它是什么逐字)）：`global` 的 schema **必须拒绝 `null`**、
   **`global` 槽永远 reject**（不许 `backup-and-skip`）。为一个没有消费者的槽位去满足这两条，是纯亏。

> **所以 `InvestDomainSpec` 整体退役，`storageDomain` 这条注入也从 `apply` 里撤掉**
> （`src/index.ts:240-241`；**实施动作不在本文范围，[§5](#5--实施顺序都不改-src只是排给后面) 排顺序**）。

## A.9 四条我们得自己补的能力（domain 白给，文件不给）

这四条是"从 domain 迁到文件"的**真实代价**，逐条给做法与依据。**四条都必须建在 [A.10](#a10--io-端口是地基不许第二套-fs-访问) 那个 IO 端口之上**。

### ① 原子写 —— 但**两种写协议，不能合并**

harness 已经有一个现成的、**逐字写明协议**的实现：

> Atomic whole-file replacement for the JSON backend.
>
> **Publish protocol: write a same-directory temp file, fsync it, then `rename()` over the target.**
> Rename is an atomic replace on POSIX and on Windows (libuv maps it to
> `MoveFileExW(..., MOVEFILE_REPLACE_EXISTING)`), and replacement is the intended semantic here —
> **unlike the session-log backend's `link()`+`unlink()` no-clobber protocol**, a unit file has exactly
> one writer per process and last-write-wins is correct. After the rename the parent directory is
> fsynced on POSIX so the new entry is crash-durable.
>
> —— `references/deepseek-harness/packages/storage/storage-json/src/atomic.ts:1-12`

实现要点（同文件 `:22-52`）：`tmp = join(dirname(path), '.' + randomUUID() + '.tmp')`
→ `open(tmp, 'wx', 0o600)` → `writeFile` + `handle.sync()` → `rename(tmp, path)`
→ `fsyncDirectory(dirname(path))`（Windows 上跳过，`:44-45`）；失败时 `rm(tmp, {force:true})` 再抛。

★ **这段注释本身给了我们最重要的那条区分**：它把"**整份替换**"（tmp+rename，last-write-wins）
与"**日志式不覆盖**"（`link()`+`unlink()` no-clobber）**明确分开命名**。
⇒ 所以我们端口里的 **`replace` 与 `append` 是两个原语**（[A.4.2](#a42-逐条交代必需面与可选面)）：

| 形状 | 协议 | 用在哪 | 为什么不能换 |
|---|---|---|---|
| **`replace`** | tmp + fsync + `rename` + 目录 fsync | `watchlist.json` / `holdings.json` / `providers.json` / `sessions/<id>/index.json` | "整份换掉且**不能读到半份**"。这不是 append 能表达的 |
| **`append`** | 追加 + fsync（**必须自己定**：一次 fsync / 一批 fsync / 只在屏障点 fsync） | `journal/orders-*.jsonl` / `sessions/<id>/records.jsonl` | "追加且**不丢**"。而 `rename` 语义在这里是**错的**（它会把旧日志整份换掉） |

⚠️ **两个"未找到"**：① harness **没有**现成的 append+fsync 函数（`atomic.ts` 只有 `writeAtomic`）
⇒ 这段要我们自己写；② "什么时候 fsync"（每条 / 每批 / 只在"先写日志再发单"的调用点）**未找到**依据，
是**要设计的**决策（**推断**：应当由调用方声明屏障点，见 [A.2.4](#a24--一条必须写清的边界文件即权威使屏障可做不自动使屏障成立)）。

### ② 版本戳与迁移 —— domain 那套语义现在归**文件格式**

domain 白给的是（逐字）：

> **version**: Current domain format version; reads enforce it according to the selected layout.
>
> —— `spec.ts:29-30`

> **compatibleVersions**: Older domain versions whose stored records the current record schemas
> **also accept** (the declaring owner vouches for that, typically by declaring the fields older records
> lack as optional). `per-record` backends read documents stamped with a listed version instead of
> discarding them, and accept a legacy whole-unit file so stamped for the one-time bootstrap;
> writes always stamp `version`.
>
> —— `spec.ts:37-42`

以及那条**会丢数据**的规则（我们自己复核过，[05 §3.4](./05-data.md):121-125 与 [08 §1.4](./08-engineering.md):65）：

> `layout?: 'single' | 'per-record'` … `per-record` … **scopes version checks per record
> (an unaccepted record document is discarded, never migrated)**.
>
> —— `spec.ts:31-35`

⇒ **要在文件层重建的语义**（逐条）：

| domain 给的 | 文件层的对应物 | 依据 / 代价 |
|---|---|---|
| 每条记录**盖一个 `version` 戳** | **每个文件（或目录）里带一个 `format` 字段**：`{ format: 1, ... }`；journal 的**首行**是一条 header 记录 | 逐字段语义照 `spec.ts:29-30` |
| `compatibleVersions`：**列出的旧版本仍可读** | 一份**可读格式集合**（`readableFormats`），与"写入永远盖当前版本"配对 | 逐字照 `spec.ts:37-42` 的语义 |
| **不在列表里的记录被丢弃，不是报错** | ⚠️ ★ **我们要反过来**：文件层的"不认识"**必须报错**，不许丢 —— 因为权威就是这些文件，丢掉就是**用户的历史没了**（[A.12.2](#a122-判断与一个重要的反转) 规则 1 的反面） | 这是我们**偏离** domain 语义的地方，**必须显式写下** |
| 版本 bump 与迁移同时落地 | **迁移就写在工作区目录里**：`v1 → v2` 的转换是**一次性**的（读旧、写新、旧文件加 `.bak` 后缀而不是删） | 与浏览器键的 `v1` 命名是同一套版本纪律 |

### ③ 健康三态 —— `/health` 现在要报**文件存储**的状态

原来的三态（[`store.ts:30-43`](../../packages/dsh-invest/src/host/storage/store.ts)）是四个字段：

```ts
export type StorageState = 'uninitialized' | 'ready' | 'unavailable';
export interface StorageStatus {
  readonly state: StorageState;
  /** 内存与介质是否一致。**两个失败面合一**。 */
  readonly persistent: boolean;
  /** 打开/读失败的原因;没有就是 `null`。 */
  readonly storageError: string | null;
  /** 最近一次写失败的原因;没有就是 `null`。 */
  readonly lastWriteError: string | null;
}
```
—— `store.ts:30-43`。它的设计理由逐字（`store.ts:6-15`）：
*"**状态有三个字段,不是一个是非**……`storageError` 是**打开/读**失败的原因,`lastWriteError` 是**打开成功但写不进去**的原因,
`persistent` 把两个失败面合一。合并成一个 `error` 的后果是 health 撒谎 —— '打得开'被当成'存得住'。"*

⇒ **改成回报文件存储的状态**，并把"域"从"一个 domain"换成"**每个工作区目录 + 全局文件夹**"：

| 状态 | 什么时候 | 是 `storageError` 还是 `lastWriteError` |
|---|---|---|
| `uninitialized` | 还没解析根 / 还没读过 | — |
| `ready` + `persistent: true` | 根存在、可写、格式认得、上次写成功 | — |
| `ready` + `persistent: false` | 根存在且可读，但**上次写失败**（磁盘满 / 只读挂载） | `lastWriteError` |
| `unavailable` | **目录不存在**（`status() === 'missing-dir'`，`types.ts:143`）/ **格式不认**（版本不在 `readableFormats`）/ 打不开 | `storageError` |

⚠️ **三点必须一起做**：
1. **粒度从"一个存储"变成"多个根"**：`/health` 要说清**是哪个工作区**的目录坏了 ——
   否则用户看到"存储不可用"却不知道是哪个项目（[05 §10.3](./05-data.md):311 已立过同一条：
   *"数据源健康 → **逐工作区**呈现，不聚合（'哪个源坏了'是工作区级的事实）"*）。
2. **"只读历史"这个中间态必须能表达**（见 [A.11 Q5](#a11-待用户确认四条)）：
   "读得到、写不进去"正是 `persistent: false` 那个面，**不是** `unavailable`。
3. 保持**"两个失败面不合并"**的纪律 —— 它是这段代码最值钱的部分。

### ④ 往返自检 —— `shape.ts` 的思路保留，对象从"domain spec"换成"文件记录"

现成的机制逐字（[`shape.ts`](../../packages/dsh-invest/src/host/storage/shape.ts)）：

> 对一份声明做**往返自检**:逐表拿 probe 过一遍校验器,比对结果与输入是否一致。
> … 来源:dsh-git 的 `selfCheck()`(《它自己承认这是本仓最有价值的一段》)。

—— `shape.ts:197-231` 的 `selfCheckDomain` / `assertDomainSpec`；
`probe` 的要求与理由在同文件 `:89-100`、`:163-164`，逐字：
*"`probe` 是**我们加的**一条:一个字段全填、且都不是默认值的样本。强制声明 probe 是这套设计的关键:
没有它,'TS 接口加了字段、校验器忘了加'这类错误"* 无人发现；
以及 [08 §3.2](./08-engineering.md):156 的分类：它防的是
*"TS 接口加了字段、zod schema 忘了加 → **写盘成功、下次 open 被 strip 丢数据**"*。

⇒ **保留思路，换对象**：
- 每一类文件记录（`WatchlistFile` / `HoldingsFile` / `ProviderConfigFile` / journal 行 / Executor Session 索引）
  都声明 zod schema + **全字段非默认值的 probe**；
- 在**模块加载期**对它跑一次往返自检（照 `assertDomainSpec` 的位置：`domains.ts:165`）；
- ★ **并且要新增一条 domain 时代不需要的检查**：**文件层的"未知字段"必须拒绝**
  —— 因为文件是权威，静默 strip 就是**静默丢数据**。domain 时代 zod 的默认行为
  （zod 的 object 默认 strip 未知键）**在同一条纪律下是对的**，但到了文件层要显式确认
  （**推断**：`.strict()` 而不是默认行为；理由同 [B.5.3](#b53-差别与谁更好) —— 静默丢字段是我们最不该有的失效）。

## A.10 ★ IO 端口是地基：不许第二套 `fs` 访问

### A.10.1 现成的 IO 端口正好是文件存储需要的

```ts
/**
 * provider 被允许做的 IO。
 *
 * 两种能力刻意分开命名(`readTextFile` / `getJson`)而不是给一个通用的
 * "request":名称即权限,读代码的人一眼能看出这个 provider 会碰什么。
 */
export interface ProviderPorts {
  /** 读一个文本文件。核心侧会做路径围栏(词法包含 → 是文件 → realpath)。 */
  readTextFile(path: string): Promise<string>;
  /** 发一次 GET 并把响应体当 JSON 解析。 */
  getJson(url: string): Promise<unknown>;
  /** 现在(注入而不是读全局时钟:测试要能确定性地驱动)。 */
  now(): EpochMs;
  /** 诊断出口。 */
  warn(message: string): void;
}
```
—— `src/host/providers/types.ts:24-47`

它为什么是这个形状（同文件 `:4-15`）：① **红线可执行** ——
[06 §5 红线 2](./06-plugin-contract.md):176-178 逐字 *"**不许绕过服务面直接取数**（直接 `fetch` / 读文件 / 起子进程）……
一个 provider 拿不到 `fetch` 就没法绕过 —— 约束写在类型里,不写在文档里"*；
② **可测**；③ **包装得起来** —— *"超时、并发上限、响应体大小上限、路径围栏这些**义务**在核心这一侧统一实施一次,
而不是每个 provider 各写一遍(各写一遍的结果是总有一个忘了)"*（`:13-14`）。

### A.10.2 结论（写进架构的一条硬规则）

> **★ 文件存储端口建在同一个 IO 端口之上，不许各写一套 `fs` 访问。**
>
> 具体含义（四条）：
> 1. **`WorkspaceFileStore` / 全局文件的默认实现不 import `node:fs`** ——
>    它拿到的是**注进来的 IO 端口**，与 provider 完全同构。
> 2. **第三方后端（sqlite / parquet / 对象存储）如果也要碰文件系统或网络，同样只能走这个端口** ——
>    端口的能力集**就是**"这个插件被允许做的 IO 的全部"（照逐字原则 *"名称即权限"*）。
> 3. **路径围栏（词法 → `isFile` → `realpath` + 分隔符感知比较）在 IO 端口里实施一次**
>    （三层围栏的出处 [08 §2](./08-engineering.md):127；实施点原则 `providers/types.ts:13-14`），
>    而不是每个后端各写一遍。
> 4. **这个端口今天缺"写"的能力，要补**（见 A.10.3）—— 而补它就是**在同一个端口上加方法**，
>    不是新开一个"文件 IO 端口"。

### A.10.3 端口要补的能力

逐条与 [A.4](#a4-端口定义filestore窄必需) 的必需面一一对应。

| `FileStore` 需要 | `ProviderPorts` 今天有吗 | 要补的 IO 能力 |
|---|---|---|
| `append` | ❌ 没有 | `appendText(path, data)`（**resolve = 已 fsync**，[A.9 ①](#a9-四条我们得自己补的能力domain-白给文件不给)） |
| `replace` | ❌ 没有 | `writeTextAtomic(path, data)`（tmp + fsync + rename + 目录 fsync，照 `atomic.ts:22-52`） |
| `read` | ✅ `readTextFile`（但**要加范围读**） | `readTextRange(path, {skip, limit})` 或保留全读 + 在内存里切（**推断**：先保留全读，等真有超大文件再加范围读 —— 端口窄优先） |
| `list` | ❌ 没有 | `listDir(path)` → `{name, kind, size, mtimeMs}[]` |
| `remove` | ❌ 没有 | `remove(path, {recursive})` |
| `sync?` | ❌ 没有 | `fsync(path)`（可选能力） |
| `describe?` | ❌ 没有 | `stat(path)` / `writable(path)` |
| （provider 用） | ✅ `readTextFile` / `getJson` | 不变 |
| （两者都用） | ✅ `now` / `warn` | 不变 |

⚠️ **一条必须写下来的安全后果**：**补"写"能力会扩大整个 IO 端口的面**，
而它**同时**是 provider 拿到的端口 —— 所以要么 ① **按用途分裂成两个端口（读端口 / 读写端口）**
（provider 只拿读端口，文件存储拿读写端口），要么 ② 一个端口 + 按调用者收窄的**能力标签**
（照 `ProviderPorts` 逐字 *"名称即权限,读代码的人一眼能看出这个 provider 会碰什么"* 的精神）。
**我倾向 ①**（类型上就限制了 provider 不可能写文件 ⇒ 红线继续"写在类型里"），
但这需要你确认 ⇒ [§4 U-28](#4--待用户裁决)。**这是本次裁定引出的最重要的新形状问题**：
如果做错，一个第三方 provider 就拿到了"能删用户工作区文件"的能力。

## A.11 待用户确认（四条）

> 一条原则：**这些都牵动"写进用户的项目目录"这个副作用**，所以我不替你定。

| # | 问题 | 两个方向各自的代价 | 我的倾向 |
|---|---|---|---|
| **Q1** | **工作区文件夹的准确位置**：`<workspace path>/.dsh/invest/`（写进用户的**项目目录**），还是别处（例如 `~/.dsh/invest/workspaces/<id>/`） | **项目目录内**：✅ 与工作区**同生共死**（删项目 = 删数据，`git clone` = 带走数据）；✅ 符合你原话"工作区里对应的文件夹下"；❌ **写进用户的仓库**（`git status` 会多出东西、可能被误提交、CI 可能扫到）；❌ 容器/只读挂载下的工作区**根本写不进去**；**项目外**：✅ 不污染用户仓库、只读挂载可用；❌ 与工作区**生命周期脱钩**（删了项目，数据变孤儿）；❌ 与 `Workspace.path` 失去天然关联，要自己维持 id→目录的映射 | **项目目录内**（`<workspace path>/.dsh/invest/`），因为你原话是"工作区里对应的文件夹下" |
| **Q2** | **要不要自动往 `.gitignore` 加一行** | **自动加**：✅ 用户不会误提交交易记录（**隐私**）；❌ ★ **这是"改用户的仓库"**（比写数据更重：它会进入 `git diff`、可能冲突、可能改掉用户精心维护的 `.gitignore`）；**只文档说明**：✅ 我们绝不碰用户的仓库文件；❌ 用户可能就把成交记录提交上去了 | **只文档说明 + 首次写入时提示一次**（不自动改用户的仓库文件）。理由：写数据是"我们目录里的事"，改 `.gitignore` 是"**用户的仓库根**"，两者的授权层级不同 |
| **Q3** | **全局文件夹的位置**：`~/.dsh/…` 下（宿主的 home，跨项目）还是别的 | **`~/.dsh/invest/…`**：✅ [05 §8](./05-data.md):225-229 已有 `~/.dsh/invest/cache/`（插件缓存）与 `~/.dsh/invest/blocks/` 两个**先例**；✅ `resolveDshHome` / `dshHomePath` 是宿主给的工具（`home-paths/src/index.ts:135,160`）；✅ 跨项目、跨工作区；❌ DSH **没有**"插件全局数据目录"的 API（**未找到**）⇒ 目录名与创建/清理策略都由我们定；**别处**（如工作区外的某个仓库） | **`~/.dsh/invest/`**（与 `blocks/` 同级） |
| **Q4** | **同一份数据能不能被 git 提交并在团队间共享** | **能共享**：✅ 这是"放项目目录"的**隐含好处**（策略/回测结果随项目走、团队 review、review 历史）；❌ **隐私**：`watchlist`、持仓、成交额、账户规模会进 git 历史（**一旦提交，删不干净**）；❌ 别人的回测结果与你的混在一起，需要一个"这是谁的"的区分；❌ 二进制/大文件会撑爆仓库 | **默认不共享**（`.dsh/invest/` 的定位是**本地状态**），但**明确写出**它可以被有意共享（那时用户自己决定提交）；**`watchlist` 与持仓/成交不许进共享路径**（它们在全局文件夹或明确标注为私密的文件名下） |
| **Q5** | **只读工作区 / 权限失败怎么办**（工作区可能在容器/只读挂载里） | **降级为"只读历史"**：✅ 用户仍能看到过去的数据（**读是能做的**）；✅ 与 `persistent: false` 这个已有的失败面**天然对应**（[A.9 ③](#a9-四条我们得自己补的能力domain-白给文件不给)）；❌ 用户要能明白"我现在跑不了新回测"，而且**"先写日志再发单"在这时必须硬失败**（不能假装记了）；**报错**：✅ 语义最简单；❌ 一个只读挂载的工作区会变成"整个面板不可用"，而它**能读** | **降级为"只读历史"**，但 **① 显式标注**（"这个工作区不可写，只能看历史"）、**② 任何写入路径（含回测产物的落盘）必须在动作前拒绝**、**③ 发单路径必须硬失败** |

## A.12 `invalidRecords` 的判据：它的主语没了，但规则与推广留下

### A.12.1 它是什么（逐字）

`references/deepseek-harness/packages/storage/storage-domain/src/spec.ts:44-56` 的 `DomainSpec`：

```ts
  /**
   * What `open` does with a stored table record that fails its zod schema.
   * Absent (the default), the whole open rejects with `invalid-record` —
   * right for authoritative data. `'backup-and-skip'` is for domains whose
   * records are disposable derived data: the backend moves the record's
   * document aside (`KvUnit.backupRecord`), the failure is logged with
   * its cause, and the open continues with the record absent. A backend
   * without `backupRecord` (no per-record document to move) falls back
   * to the rejecting default. The global slot always rejects.
   */
  readonly invalidRecords?: 'backup-and-skip'
```

落地实现在 `packages/storage/storage-domain/src/index.ts:131-132`
（`if (spec.invalidRecords !== 'backup-and-skip' || unit.backupRecord === undefined) throw error`
→ `const moved = await unit.backupRecord(table, key)`），而 `backupRecord` 只有 per-record 后端有
（`packages/storage/storage-json/src/per-record-unit.ts:238`）。两条硬限制：
**只在 `per-record` 有效**；**`global` 槽永远 reject**。

### A.12.2 判断与一个重要的反转

| 数据 | 在哪 | 是不是"可丢弃的派生数据" | 该不该用 `backup-and-skip` |
|---|---|---|---|
| `watchlist` / `holding` / `providerConfig` / `fill` / 回测结果 | **全部在文件里** | 见下 | — **这个选项管不到它们**（它不是 domain 的选项） |
| 将来的**派生缓存**（行情/指标，若真开一个 domain） | domain | 是 | ✅ 该用 |

> ⚠️ **一个重要的反转**：domain 时代，**"不在 `compatibleVersions` 里的记录会被直接丢弃（不是报错）"**
> （`spec.ts:31-35` 逐字 *"an unaccepted record document is **discarded**, never migrated"*）。
> 那是 domain 的**设计选择**，而且**只在"记录是可丢弃的派生数据"时才是对的**。
> 现在**权威就是文件**，所以文件层**必须反过来**：**不认识的版本 = 报错，不许丢**。
> 这正是 [A.9 ②](#a9-四条我们得自己补的能力domain-白给文件不给) 里那条"我们偏离 domain 语义的地方"。

### A.12.3 规则（留档；今天的主体是文件层，但规则本身仍要守）

> **规则 1（判据）**：一条记录该不该"坏了就跳过"，判据**不是"它重不重要"**，而是
> "**丢了它，能不能靠重算或重取把它变回来**"。**能 ⇒ 跳过**（一条坏缓存不该让界面罢工）；
> **不能 ⇒ 报错、保留原文件、让人处置**（照 [AGENTS.md](../../AGENTS.md) 的数据态约定：
> 每次读取必须落到「数据」或「可重试的失败说明」）。

> **规则 2（布局前提）**：`invalidRecords: 'backup-and-skip'` **只在 `per-record` 布局下有效**；
> `single` 布局下声明它等于什么都没声明。

> **规则 3（global 例外）**：`global` 槽**永远 reject**。任何"可丢弃"的东西**不许**进 `global`。

> **规则 4（分存储）**：可丢弃的派生数据与不可丢弃的权威**必须落在不同的存储**里。
> ⚠️ 本次裁定之后这条**自动满足**了 —— 权威在**文件**里，派生数据（若将来有）在 domain 里，
> 它们在介质上就是分开的。

> **规则 5（★ 规则 1 的推广，这才是今天我们真正要用的）**：把"**能不能重算**"当判据去判**文件层的坏数据**：

| 坏法 | 处置 | 依据 |
|---|---|---|
| **尾部截断**（进程写到一半死了） | **丢弃不完整的最后一行并记账** —— 这是"重读即恢复"的技术前提 | [A.2.3 ②](#a23-三条后果)（**推断**） |
| **中间某行解析不了 / 版本不认** | **不许静默跳过**：journal 与"已发生的事实"丢了，用户就不知道自己做过什么 | 规则 1 的反面 |
| **小文件半份 / 不一致**（`watchlist.json`） | **不许静默丢条目**：它是"用户的意图"，丢了用户会以为自己的自选没了 | 同上；且 `replace` 的原子性正是为了**不产生**这个状态（[A.9 ①](#a9-四条我们得自己补的能力domain-白给文件不给)） |

⇒ **所以"文件层的 `backup-and-skip`"这个想法本身是错的**：`backup-and-skip` 之所以安全，
是因为它服务的对象**可以被重算**；journal 与"已发生的事实"**不能被重算**，
它们需要的是**报错 + 保留原文件 + 让人处置**。

## A.13 字段设计的修正（来自 `stock-research-system` 的存储实测）

### A.13.1 先把事实纠正过来：它**不是** sqlite，它走的正是"文件"

我先前以为 `stock-research-system` 是"用 sqlite 存投资数据"的项目。**核实后假设全错，但错得很有价值**：

| 我原先的假设 | 核实结论 | 逐字证据 |
|---|---|---|
| 它是 Next.js | ❌ **Vite 8 + React 19 + Express 5** | `client/package.json:23`：`"vite": "8.3.4"`；`:15`：`"react": "19.3.0"`；`server/package.json:15`：`"express": "5.3.0"` |
| 它用 sqlite / 有 SQL / 有 ORM | ❌ **全仓零 SQL、零 ORM、零迁移**。`better-sqlite3` **只出现在一段"为什么不用它"的注释里** | `server/src/quant/paperTrading.ts:18-23` 逐字：*"持久化方案选型说明：项目当前无任何 sqlite 依赖；Node 24 的 `node:sqlite` 仍标记为实验性（API 可能变动），`better-sqlite3` 则是原生模块需新增依赖。为求「零第三方依赖、最稳妥」，沿用项目现有 `services/watchlistService.ts` 的 JSON 文件存储模式，并升级为「临时文件 + 原子 rename」写入，保证任何时刻磁盘上要么是旧快照要么是新快照，不会出现半写状态。数据仅在日终 `settleDay` 后（或显式 `save()`）落盘，属低频快照，JSON 完全够用。"* |
| 存储 = 某个数据库 | ✅ **存储 = 一堆 JSON / JSONL 文件 + 临时文件 + 原子 rename** | 明确可指的 store 文件名 13 个：`watchlist.json` / `watchlistAlerts.json` / `history.json` / `chatHistory.json` / `factorExperiments.json` / `harnessPolicy.json` / `improvements.json` / `outcomes.json` / `paperTrading.json` / `researchDigests.json` / `screenerLatest.json` / `stockMaster.json` / `modelCalibration.json`（另有 `DATA_CACHE_DIR` 下的按条缓存目录，`quantCache.ts:20`） |

> ★ **这是一个正面先例**：**在这个参照集里，一个成熟的投资类应用从"零第三方依赖 + 最稳妥"出发，
> 自觉选择了文件路线而不是数据库**（`paperTrading.ts:18-23` 的选择理由逐字在上）。
> 这加强了 [A.2](#a2--权威在哪--已裁定工作区与全局文件夹里的文件) / [A.8](#a8-investdomainspec-退役与它留下的四个洞) 的方向：
> **我们不是"退而求其次用文件"，而是与它有同一个判断。**

### A.13.2 ★ 我们的字段设计漏掉的六组（逐条给行号与理由）

这六组是**跨三层的通用修正**（`watchlist` / journal / 小文件都适用），不是某一层的特例。

#### ① 配置的 `revision` + `lastChange` —— "现在生效的是第几版、为什么变成这样"

```ts
export interface HarnessPolicyState {
  policy: HarnessPolicy;
  source: HarnessPolicySource;
  /** 落盘时间（source 为 default 时为 null） */
  updatedAt: string | null;
  /** 保留次数：改进循环每保留一次改动 +1（source 为 default 时为 0） */
  revision: number;
  /** 上一次改动的摘要（由改进循环写入，便于状态接口如实披露） */
  lastChange: string | null;
}
```
—— `server/src/quant/harnessPolicy.ts:109-118`；写入时 `revision: prev.revision + 1`、`lastChange: meta.lastChange ?? prev.lastChange`（`:225-229`）。

**为什么我们要它**：`providerConfig` 与任何"用户配了但看不出改没改"的东西，都需要回答
"**当前生效的是第几版、上一次改了哪一项**"。我们今天的 `ProviderConfig`（4 个字段 + 3 个可选）
**没有任何版本或改动痕迹** ⇒ 用户改了配置之后"到底生效没有"没有可显示的答案。
⚠️ 注意它与 [A.9 ②](#a9-四条我们得自己补的能力domain-白给文件不给) 的**格式版本**是两件事：
`revision` 是**内容**的第几版（业务语义），`format` 是**文件格式**的版本（解析语义）。**两个都要有，别合并。**

#### ② 配置的来源标记 `source: 'default' | 'stored'` —— 区分"读失败回落"与"真的生效了这份"

```ts
/** 策略来源：出厂默认 / 已持久化（改进循环保留过改动） */
export type HarnessPolicySource = 'default' | 'stored';
```
—— `server/src/quant/harnessPolicy.ts:106-107`

**为什么我们要它**：这是我们**已经踩过**的那类失效的正面解法 ——
[AGENTS.md](../../AGENTS.md) 的数据态约定里写着"编辑面**不画值行**，只说'正在读取'"，
理由是*"把默认值画成'当前设置'是在告诉用户一个尚未读到的答案"*。
`source` 把这件事**从渲染纪律变成一条数据**：`source === 'default'` 就**必须**说"这是出厂默认，不是你配的那份"。
配合**删文件 = 回滚**（这是文件路线独有的好处：回滚不需要写代码，删了就好）。
📌 同族的证据：该项目的 `.env.example:355-356` 也用这条语义（我未逐字复核该文件，故此处只记"它也有这条"）。

#### ③ 事实的"判据输入证据"块 `evidence` —— 只存结论会让历史**无法回放**

```ts
/**
 * 判据输入留痕。
 *
 * 「用历史经验调判据」（改进循环）要求台账记得住**当时据以判定的原始数值**。
 * 此前只落了 pValue 与 oosStable，单调性与多空价差没存，于是历史记录无法回放——
 * 攒再多实验也调不动判据。新增本块后，凡带本块的记录都能参与回放；
 * 旧记录缺此块，回放时**跳过**（不猜、不补默认值，宁可样本变少也不造假数据）。
 */
export interface FactorJudgementEvidence {
  /** IC 有效样本期数 */
  icN: number;
  /** 分档数 */
  quantileRows: number;
  ...
```
—— `server/src/quant/factorLedger.ts:18-30`（后续字段见 `:26-70` 一带）

**为什么我们要它**：这是**回测记录**最容易犯的错 —— 只存"结论"（收益/夏普/命中率）而丢掉**判据的输入**，
于是三个月后你无法回答"当时为什么说这个策略好"，也无法用新判据**重算**旧结论。
⇒ 我们的回测记录（[14 §9.2](./14-backtest.md) 的三段形状）与 `fill` / journal 都要有这样一个
**"判据输入"块**（策略参数、输入哈希之外的**原始统计量**）。
★ **而且它给了我们 [A.12.3 规则 5](#a123-规则留档今天的主体是文件层但规则本身仍要守) 一个现成的判据：
"缺证据块的旧记录 = 回放时跳过，不补默认值"** —— 逐字理由
*"不猜、不补默认值，宁可样本变少也不造假数据"*。

#### ④ 意图的"配对原始计数"（b/c）—— 让结论**可被别人重算**

```ts
/**
 * 决策的统计证据（配对 McNemar 精确检验）。
 *
 * 只记「精度从多少升到多少」是不够的：精度是比例，样本少时同样的比值可能来自
 * 完全不同的证据强度。这里把**配对**检验的原始计数一并落盘——不一致对 b/c 是
 * 可复核的最小充分统计量，p 值由它算出，任何人拿这两个数都能重算一遍。
 */
export interface ImprovementSignificance {
  accuracyBefore: number;
  accuracyAfter: number;
  /** 改后对、改前错的条数（McNemar b） */
  afterBetter: number;
  /** 改前对、改后错的条数（McNemar c） */
  beforeBetter: number;
  /** 双侧精确 p 值 */
  pValue: number;
  alpha: number;
  significant: boolean;
}
```
—— `server/src/quant/improvementLedger.ts:37-58`

**为什么我们要它**：我们的评估面已经有 DSR / PBO / Walk-Forward 三件套（[14 §3.1](./14-backtest.md) 第 6 行、
[10 §2.2](./10-reference-review.md) 引 `deflated-sharpe.ts:62-101`），而 [10 §3.0](./10-reference-review.md):194
已经点出它的断点：*"`numTrials` 要**自动取自网格真实组合数**（现在手输 ⇒ 校正等于没做）"*。
⇒ 同样的症结在我们这边是：**如果结果记录只存 `sharpe` 与 `dsr`，那么"这个 DSR 是用几个 trial 校出来的"不可复核。**
**存原始计数（不一致对 / trial 数 / 分数阶矩），让任何人能重算一遍。**

#### ⑤ 外部说法的"改动前后两份**完整**快照" —— 不是 diff

```
 * 每条记录必须能回答四个问题，缺一不可：
 *   1. 改了什么        —— before / after 两份完整策略（不是 diff 摘要，要能直接回滚）
```
—— `server/src/quant/improvementLedger.ts:8-9`；字段是 `before: HarnessPolicy;` / `after: HarnessPolicy;`（`:75-78`）

**为什么我们要它**：`holding` 是"**外部世界的说法**"（[12 §2.4](./12-user-data.md):74-80），
而它的改动是**被外部事件驱动的**。只存 diff 的话：
① **回滚要重放整条链**（而 diff 链一旦有一环缺失就回不去了）；
② 出现 dispute 时无法回答"那一天我到底记的是什么"。
⇒ **`holding` 每次改动存两份完整快照**（`before` / `after`），多占的空间换的是
**"能直接回滚 + 能自证"** —— 这正是它逐字写的取舍。
📌 这与 [12 §4](./12-user-data.md):105-109 已记的"快照 + 时间线双写"是**同一族**：那份记的是
"现在是什么"vs"怎么变成这样的"，本条补的是"**改动本身也要能回滚**"。

#### ⑥ 事实的"不可从窗口重建的累计量"（rollup）—— 有界序列 + 无界统计**双写**

```ts
export interface EquitySummary {
  /** 已记录净值点总数（含已被淘汰的）→ totalDays */
  settledDays: number;
  /** 全部净值点的历史最高值（用于最大回撤的起点，截断后仍需保留） */
  peak: number;
  /** 全部历史的最大回撤 %（逐点增量计算，与"全序列重算"等价） */
  maxDrawdownPct: number;
  /** 上一个净值点（用于下一日收益；即使该点已被淘汰也要留着） */
  prevEquity: number;
  /** 逐日收益率的累计一阶/二阶和与个数（用于全历史夏普） */
  returnCount: number;
  returnSum: number;
  returnSumSquares: number;
}
```
—— `server/src/quant/paperTrading.ts:76-89`；理由在 `:70-74` 逐字：
*"为什么要有它：`equityHistory` 有容量上限（`PAPER_MAX_EQUITY_POINTS`，默认 2000 点），
而绩效统计（累计天数 / 最大回撤 / 夏普）在语义上依赖**完整序列**——直接截断会让总天数缩水、
让'窗口外的历史峰值'消失从而低估最大回撤。故每记录一个净值点就把**不可从窗口内重建的量**累计在这里，
截断后 `computeStats` 仍与截断前逐项一致。"*

**写读两侧都注释"顺序不能反"**：

```ts
      equityHistory: this.equityHistory,
      // 累计统计随快照落盘：否则"存盘→读盘"会把截断后的窗口当成全历史，
      // 总天数/最大回撤/夏普会在重启后静默缩水
      equitySummary: this.equitySummary,
```
—— `:522-525`（**写侧**）

```ts
    // 顺序：先定累计统计（旧快照用完整序列重建），再套用容量上限截断，
    // 否则旧快照的历史峰值/天数会在截断后永久丢失
    if (data.equitySummary) acct.equitySummary = { ...emptyEquitySummary(), ...data.equitySummary };
    else acct.rebuildEquitySummary();
    keepRecent(acct.orders, paperMaxOrders());
    keepRecent(acct.equityHistory, paperMaxEquityPoints());
```
—— `:573-578`（**读侧**）

★ **为什么这条对我们特别重要**：我们的**净值/权益曲线**（[14 §9.2](./14-backtest.md) 的三段形状、
[11 §2](./11-layering.md) 的"账本 Ledger：成交 → 持仓 → 净值"）**一定会带上限**（[05 §8](./05-data.md):233-238
逐字：*"容量是**要设计的**，不是'硬盘很大'"*）。
一旦有上限，**"累计天数 / 最大回撤 / 夏普"就是不可从窗口重建的量** ——
不双写 rollup，重启后绩效会**静默缩水**（它两次在注释里写"静默"）。
⇒ **我们必须在 [14 §9.2](./14-backtest.md) 的结果形状里加一个 `summary` / rollup 段，
并把"先重建 rollup、再截断"这条顺序写成注释 + 一条测试。**

### A.13.3 两条同族的（一并采纳）

**⑦ 同实体的"精简时间线"** —— 对抗"每股只留一条最新快照"

> 去重会覆盖旧结果，因此额外保留一份「精简时间线」（每只股票最近 N 条 `{date,score,rating}`），
> 否则用户无法回答"观点怎么变的"——只能看到最新一份快照。
>
> —— `server/src/services/historyService.ts:6-7`（核心机制与容量在 `:215-228` 的 `saveHistoryEntry`：
> 同代码去重、容量超上限淘汰最旧、写盘失败返回 `null` **不阻断分析主流程**）
> ⚠️ 更正一处指针：你给的 `historyService.ts:11-12` 讲的是"读取走模块级内存 store / 重复读会阻塞事件循环"，
> **时间线那条逐字在 `:6-7`**。

**我们对应**：[12 §4](./12-user-data.md):105-109 已记的"快照 + 时间线双写"，以及
[12 §3](./12-user-data.md):81-97 的"持仓必须与成交分开"。本条给出的是**具体字段形状**
（`{date, score, rating}` 这种"每实体最近 N 条最小元组"）与**它防的具体病**（去重覆盖 ⇒ 用户看不到观点演化）。

**⑧ 到期回填的专用台账**（`OutcomeRecord` + `MIN_HOLD_DAYS`）

```ts
/** 最短持有天数：不足则该条评级尚未到期，暂不评估 */
export const MIN_HOLD_DAYS = 20;
...
export interface OutcomeRecord {
  id: string;
  stockCode: string;
  rating: string;
  totalScore: number;
  /** 分析时的价格（评级发出时的基准价） */
  entryPrice: number;
  createdAt: string;
  /** 已评估时填充以下字段 */
  evaluatedAt?: string;
  exitPrice?: number;
  returnPct?: number;
  /** 相对沪深300的超额收益（%）；基准不可得时为 null */
  excessPct?: number | null;
  /** 评级方向是否兑现；中性评级（谨慎观望）不参与判定，为 null */
  hit?: boolean | null;
  holdingDays?: number;
}
```
—— `server/src/services/outcomeTracker.ts:19-20`、`:33-50`；上限 `MAX_OUTCOME_ITEMS = 500`（`:26`）

而它**刻意不复用去重表**，逐字理由：

> 独立台账而非复用 `historyService`：后者按股票代码去重（每只股票仅保留最新一条），
> 无法累积同一只股票的多次评级样本，不满足命中率统计的样本量要求。
>
> —— `outcomeTracker.ts:15-16`

**我们对应**：这是**"事后校准要的是样本量，去重表给不了"**这条教训。
我们的 `fill` / journal 天然是追加的（不复用去重表），但**"一条意图的到期回填"**
（例如"这笔建议 20 天后结果如何"）在我们的表设计里**没有位子** ——
它属于 journal 的一种**记录类型**（可后填的记录），而 [A.4](#a4-端口定义filestore窄必需) 的
"一行一条 + append"**恰好能承载它**：
先 append 一条"待评估"的记录，到期再 append 一条"回填"记录（**不改原记录**）。
⇒ 这是"**append-only 如何表达'后来才知道的事'**"的现成答案，值得写进我们的 journal 记录类型表。

## A.14 三条写盘约定（工程纪律，直接采纳）

### A.14.1 一切落盘走 tmp + rename，读侧永不半写

```ts
/**
 * 原子写：先写临时文件，再 rename 替换目标（POSIX 与 Windows 的 rename 都会覆盖已存在文件）。
 * 返回是否成功；失败必定清理临时文件，不留残留。
 */
function atomicWriteJson(file: string, data: unknown): boolean {
  const tmp = tmpPathFor(file);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmp, file); // 原子替换：读侧永远看到完整 JSON，不会看到半截
    return true;
  } catch {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* 清理失败也不再抛 */ }
    return false;
  }
}
```
—— `server/src/services/watchlistService.ts:82-101`

**为什么必须这样（它记了一次真实事故，逐字）**：

> **写入原子**：临时文件 + rename 替换（见 `atomicWriteJson`）。此前是 `fs.writeFileSync`
> 直接覆盖目标文件：进程若在写盘中途被杀/断电，盘上留下的是**截断的 JSON**，
> 读侧 `catch` 后静默返回 `[]`——用户看到的就是**「自选清单被清空了」**。
>
> —— `server/src/services/watchlistService.ts:18-20`

★ 这段话正好是我们 [A.12.3 规则 5](#a123-规则留档今天的主体是文件层但规则本身仍要守)
那条"**失效形态**"的实证：**半写 + 读侧 catch 降级成空 ⇒ 用户的数据"看起来被清空了"**。
⇒ 同时给 [A.9 ③](#a9-四条我们得自己补的能力domain-白给文件不给) 的健康三态加一条硬要求：
**"读失败"绝不能折成"空数据"**，它必须是 `unavailable` / `storageError`，
否则我们就是在重复它已经踩过的那个坑。

它另外两个细节也值得抄：
- **tmp 名带 `pid + 时间/随机串`**：`paperTrading.ts:528` 的
  ``const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;``；
  harness 的 `atomic.ts:23` 用 `join(dirname(path), '.' + randomUUID() + '.tmp')` 且 `open(tmp, 'wx', 0o600)`。
  ⇒ **两个写者不会撞到同一个 tmp**（而 `wx` 还能在撞到时立刻失败而不是覆盖）。
- **失败必定清理 tmp、不留残留**（`watchlistService.ts:93-99`；harness `atomic.ts:38-41` 的 `rm(tmp, {force:true})`）。

### A.14.2 tmp + rename 不防丢更新，必须显式选一种并发策略

```ts
    fs.renameSync(tmp, file); // 原子替换，避免半写状态（tmp+rename 只防半写，不防丢更新，见上方串行锁）
```
—— `server/src/quant/factorLedger.ts:156`（★ 逐字）

而那条"丢更新"的具体形态，它写在串行锁的注释里：

> 并发调用会各自读到同一份旧文件后整体覆盖，最多 `MAX_LEDGER_ITEMS` 条实验记录静默消失
>
> —— `server/src/quant/factorLedger.ts:106`

**它给出了三种可选策略，并且每一种都真的用了**：

| 策略 | 它的实现 | 出处 |
|---|---|---|
| **A · 模块级 promise 串行队列** | `withLedgerStoreLock`（台账）、`withStoreLock`（到期台账） | `factorLedger.ts:101`、`:115`（*"台账写入串行锁（与 `services/outcomeTracker.ts` 的 `withStoreLock` 同范式）"*）；`outcomeTracker.ts:90`、`:97` |
| **B · 靠"整段同步"免锁** | `atomicWriteJson` 一带全同步（`writeFileSync` + `renameSync`），中间没有 `await` | `watchlistService.ts:86-101`；`factorLedger.ts:150-163` |
| **C · 重入合并** | `withWriteSection`：非重入时"读盘→改→原子写"，写盘期间被重入（`dirty`）则**再写一次**直到落定；重入时只改内存快照并置 `dirty`，由外层统一落盘 | `watchlistService.ts:21-23`、`:72-73`、`:104`、`:127-132` |

> ★ **对我们的直接后果（必须写下来，不许含糊）**：
> **[A.4](#a4-端口定义filestore窄必需) 的 `FileStore` 端口必须显式选一种并写进契约**，
> 否则 [B.3 要求 3](#b32-我们的是每工作区一个实例而宿主给的分区轴是会话) 的
> "每工作区一个写者由调用方保证"就是一句空话。我的建议（**推断**）：
> **A + B 一起用** —— 端口**不提供锁**（[A.4.3](#a43-刻意不塞进端口的东西)），
> 但**默认实现必须是全同步的**（策略 B，让"忘记加锁"的代价降到最低），
> 并且**核心侧对每个根持一条 promise 串行队列**（策略 A，`workspaceRegistry` 的每个 id 一条）；
> **C（重入合并）留给"同一个操作里多次写"的场景**，不进端口的必需面。
> ⚠️ 注意我们的写入路径**天然是异步的**（宿主 `storageDomain.put()` 是 `Promise`，
> `store.ts:170-173`；IO 端口也是 `Promise`）⇒ **策略 B 需要我们刻意把"读-改-写"整段做成同步或独占**，
> 这条**不能靠"反正很快"糊过去**。

### A.14.3 上限必须存在、有明确出处，超限时如实披露而非静默截断

```ts
  // 容量上限：满员时返回**可操作的 400**（写明上限、当前只数、怎么清理），
  // 而不是静默截断（用户会以为加成功了）或写入超限数据（监控端会整表跑长任务）。
  const cur = getWatchlist();
  const limit = watchlistMax();
  if (!cur.includes(code) && cur.length >= limit) {
    return res.status(400).json({
      error: `自选股清单已达上限（${limit} 只），请先删除部分股票后再添加`,
      detail:
        `当前 ${cur.length} 只 / 上限 ${limit} 只。可用 DELETE /api/watchlist/:code 逐只移除，` +
        '或调整环境变量 WATCHLIST_MAX 提高上限',
      codes: cur,
      limit,
    });
  }
```
—— `server/src/routes/watchlist.ts:37-50`；上限的来源逐字写在 `watchlistService.ts:15-16`：
*"**条数有上限**（默认 200，`WATCHLIST_MAX` 可调，见 `watchlistMax`）：清单会被下游
批量回测/监控整表消费，无上限等于给「一次请求跑几百只股票」留后门。"*

**它的每个 store 都带一个 `MAX_*` 常量**（我 grep 到的）：`MAX_LEDGER_ITEMS = 500`（`factorLedger.ts:83`）、
`MAX_IMPROVEMENT_ITEMS = 500`（`improvementLedger.ts:110`）、`MAX_OUTCOME_ITEMS = 500`（`outcomeTracker.ts:26`）、
`MAX_DIGESTS = 60`（`researchDigest.ts:20`）、`MAX_EVALUATION_* `…

★ **对我们的直接后果**：这**同时**支持两件我们已定的事 ——
① [05 §8](./05-data.md):233-238 的 *"容量是**要设计的**"*；
② [AGENTS.md](../../AGENTS.md) 的数据态约定（**每次读取都必须落到「数据」或「可重试的失败说明」**）。
⇒ 我们的 `watchlist`（全局文件）与 journal（有界？无界？—— **待定，见 §7 第 11 条**）
都要有一条 `MAX_*` 常量 + 淘汰规则，并且**达到上限时用户必须看得到"满了，怎么清"**
（而不是静默丢最旧）。⚠️ 注意它这里的**上限是"业务上限"而不是"文件大小上限"**，两者不要混。

## A.15 ★ 三档失败语义（我们现在没有这条三分法）

它的三档是**成文**的，而且**方向与我们的裁定一致**（缓存是加速器、台账是资产、配置是承诺）：

| 档 | 逐字 | 出处 | 它的处置 |
|---|---|---|---|
| **缓存失败 ⇒ 静默降级** | *"所有 IO 失败静默降级：缓存是加速器，不是数据源，读不到就当未命中。"* | `server/src/quant/quantCache.ts:18`（模块头 `:5-19`） | 什么都不说，当未命中 |
| **台账失败 ⇒ 不阻断主流程** | *"**记录失败绝不阻断主流程**——台账是研究资产，不是数据源。"* / *"记不下改动**绝不**阻断分析主流程；台账是研究资产，不是数据源。"* | `server/src/quant/factorLedger.ts:9-10`；`server/src/quant/improvementLedger.ts:15-16` | 记不下来就记不下来，主流程继续 |
| **配置失败 ⇒ 必须让用户知道** | *"校验不过一律拒绝并如实返回原因，**不做静默夹紧**……写盘失败同样返回 `ok=false` —— 内存里生效而盘上没有，重启即丢失，属于**假保留**。"* | `server/src/quant/harnessPolicy.ts:213-216` | 拒绝 + 如实返回原因 |

> ★ **为什么这条三分法正是我们缺的**：我们今天的判据是**一条**（[AGENTS.md](../../AGENTS.md) 的数据态约定：
> "每一次读取都必须落到「数据」或**可重试的失败说明**"）。那条判据**对所有数据一视同仁**，
> 于是它与 [A.1.2 理由 3](#a12--我们不引入它的三条理由) 的"不做写穿投影"、[A.12.3 规则 1](#a123-规则留档今天的主体是文件层但规则本身仍要守)
> 的"能不能重算"**没有接上**。三分法把两者接上了：
>
> | 档 | 判据 | 我们的对应物（**建议的落点**） |
> |---|---|---|
> | **缓存失败静默降级** | **能重算/重取** | 行情与指标的派生缓存（若将来有）；`quantCache` 那种按条 TTL 缓存 |
> | **台账失败不阻断** | **是资产、不是数据源**，缺一条不影响本次结论 | 回测的**产物**（`sessions/<id>/records.jsonl` 落不下来 ⇒ 回测本身已经跑完，说一句"结果没能存下来"就够 —— 这正是 [14 §12](./14-backtest.md) 第 19 条已定的 *"`succeeded` 必须意味着结果已落盘"* 的反面用法） |
> | **配置失败必须报** | **是承诺**，内存生效而盘上没有就是**假保留** | `watchlist`（用户的意图）+ `providerConfig` + **journal 的 append**（★ 见下） |
>
> ⚠️ **journal 的 append 落在哪一档，是我们必须先定的**（**推断**，需要你点头）：
> 它是**事实**（不能重算）⇒ 绝不可能是第一档；它会不会"阻断主流程"取决于**谁在等它**：
> 如果是**回测/研究**写日志 ⇒ 第二档（不阻断，但必须记账）；
> 如果是**发单路径** ⇒ **第三档**（`append` 失败必须硬失败，因为那是 [A.2.4](#a24--一条必须写清的边界文件即权威使屏障可做不自动使屏障成立) 的那条屏障）。
> ⇒ **同一份 journal 文件，在不同调用点可以落在不同档** —— 所以"档位"应当是**调用点的属性**，
> 不是"文件类型的属性"。这条建议请你在 [§4](#4--待用户裁决) 一并裁（[U-33](#4--待用户裁决)）。

---

# 任务 B · 用 nautilus 的整体架构优化我们的插件架构

## B.0 ★ 正式结论：权威是文件，不用 storage domain，也不用 cache 层

> **三条一句话结论**（代价紧跟在后面）：
>
> 1. **不用 cache 层。** nautilus 的 `Cache` 是"**投影**"，因为它另有持久权威（event store）；
>    我们的权威就是文件 ⇒ 中间再来一层 cache 只会造出第二个读源
>    （逐条取证：[A.1.2](#a12--我们不引入它的三条理由)；`event_sourcing.md:9-10`、`event_store/README.md:26-27`）。
> 2. **不用 event store 子系统。** 它存在的理由是"把权威的消息再捕获到另一个地方"
>    （`event_store/README.md:31-32`）；我们不需要"再捕获一份"⇒
>    崩溃恢复 = **重读文件**，"先写日志再发单" = **append + 等待**（[A.2.3](#a23-三条后果)）。
> 3. **不用宿主 storage domain。** 四张表全部移出（§0.2）⇒ `InvestDomainSpec` **整体退役**
>    （[A.8](#a8-investdomainspec-退役与它留下的四个洞)）。它是"装不下任何东西的纯成本"。
>
> **该抄的是它的两条纪律**：**窄端口 + 一个可插拔实现**（不抄 66 方法的宽度），
> 以及 **`common` 层该装什么**（[B.1](#b1-它的分层里有没有我们缺的一层)）。
> **该明确不抄的一条**：把数据当"写穿投影"（[A.2.2](#a22-与-nautilus-的写穿投影逐条对比我们为什么反过来)）。

### B.0.1 代价（逐条，不美化）

| # | 代价 | 依据 |
|---|---|---|
| 1 | **自建原子写** —— 两种协议（`replace` 的 tmp+fsync+rename；`append` 的追加+fsync），且 harness **只有** `writeAtomic`，append+fsync 要自己写 | [A.9 ①](#a9-四条我们得自己补的能力domain-白给文件不给)；`packages/storage/storage-json/src/atomic.ts:22-52` |
| 2 | **自建版本戳与迁移** —— domain 的 `version` / `compatibleVersions` 语义要在文件格式里重做，且**方向要反过来**（不认识的版本**报错**而不是丢弃） | [A.9 ②](#a9-四条我们得自己补的能力domain-白给文件不给)；`spec.ts:29-42` |
| 3 | **自建健康三态** —— 粒度从"一个存储"变成"**多个根**"，且必须保持"两个失败面不合并"的纪律 | [A.9 ③](#a9-四条我们得自己补的能力domain-白给文件不给)；`store.ts:6-15`、`:30-43` |
| 4 | **自建往返自检** —— 对象从"domain spec"换成"文件记录"，并新增"未知字段必须拒绝" | [A.9 ④](#a9-四条我们得自己补的能力domain-白给文件不给)；`shape.ts:197-231` |
| 5 | **★ 写进用户的项目目录** —— 数据会出现在 `git status` 里、可能被误提交（**隐私**：持仓/成交额会进 git 历史，**提交后删不干净**）、容器/只读挂载下**写不进去** | [A.11 Q1/Q2/Q4/Q5](#a11-待用户确认四条) |
| 6 | **IO 端口要扩大能力（补写/列举/删除）** —— 而它**同时**是 provider 拿到的端口 ⇒ 必须按用途分裂或按调用者收窄，否则第三方 provider 就拿到了"能删用户工作区文件"的能力 | [A.10.3](#a103-端口要补的能力)；[§4 U-28](#4--待用户裁决) |
| 7 | **"哪些工作区有数据"要靠扫目录** —— N 次 `list()`；工作区上千或目录在网络盘上时会痛 | [A.8.2](#a82-两个留用候选的逐条评估都不建议) 候选 A |
| 8 | **失去"一个 domain 一条写链"给出的全序** —— 文件层没有写链、端口不提供锁 ⇒ "每工作区一个写者"**必须由调用方保证** | [B.3 要求 3](#b32-我们的是每工作区一个实例而宿主给的分区轴是会话) |

### B.0.2 换来的是什么（也是逐条）

1. **隔离从"约定"变成"介质上的事实"**：删工作区 = 删目录（对比 [05 §10.1 ④](./05-data.md):281 的"按前缀删记录"）。
2. **格式版本成为那个工作区自己的事**（[14 §16.2](./14-backtest.md) 第 2 条已论证过的收益）。
3. **数据随项目走**：`git clone` 带走回测结果与策略历史（**若用户选择提交**）。
4. **少一个会失败的子系统**：domain 打不开时的三态降级、`storageDomain` 的注入、`/health` 的一条通道 —— 全部消失。
5. **"先写日志再发单"第一次有了落点**：文件是权威 ⇒ **有一个明确的写点可以等**（[A.2.4](#a24--一条必须写清的边界文件即权威使屏障可做不自动使屏障成立)）。

## B.1 它的分层里有没有我们缺的一层

**结论：缺的不是 `common`，是 `system`。**

**它有三组**（`docs/concepts/architecture.md:555-585`）：

| 组 | crates | 逐字定义 |
|---|---|---|
| **Core and domain** | `core` / `model` / `common` / `serialization` | `common`：*"Shared runtime services, including the cache, message bus, clocks, actors, components, and logging."*（`:560-561`） |
| **Trading and analysis** | `analysis` / `indicators` / `data` / `execution` / `portfolio` / `risk` / `trading` | — |
| **Infrastructure and runtimes** | `network` / `cryptography` / `infrastructure` / `persistence` / `event_store` / `system` / `backtest` / `live` / `adapters/*` / `pyo3` / `plugin` / `cli` / `testkit` | `system`：*"The kernel shared by backtest, sandbox, and live environment contexts."*（`:580-581`） |

**依赖边**（`docs/concepts/architecture.md:653-671` 的 mermaid，逐条）：
`model --> core`、`common --> core`、`common --> model`、`system --> common`、`trading --> common`、
`serialization --> model`、`network --> cryptography`、`persistence --> serialization`、`data --> common`、
`execution --> common`、`portfolio --> common`、`risk --> portfolio`、`live --> system`、
`live --> trading`、`backtest --> system`、`backtest --> persistence`、`adapters --> live`、
`adapters --> network`、`pyo3 --> adapters`。

**我们的对应物**：

| nautilus | 我们 | 位置对不对 |
|---|---|---|
| `core`（时间/字符串/序列化基元） | `src/shared/market/time.ts`、`src/shared/errors.ts` | 对 |
| `model`（领域类型） | `src/shared/market/**`、`src/shared/stages.ts` | 对 |
| `common`（cache / msgbus / clock / actor / component / logging） | `src/shared/registry.ts` + **新的 `src/host/files/**`（文件存储端口）+ `src/host/io/**`（IO 端口）** + `src/host/service/**` + `src/client/invest/**` | **对，但被"核心"这一个包同时扮演了 `common` 与 `system` 两个角色** |
| `system`（kernel：把上面装起来 + 选环境） | `apply()`（`src/index.ts:195`、`src/client/index.ts`） | **就是缺的那一层** |

**结论**：

1. **缺的那一层不是 `common`** —— `common` 是"共享机器"，我们的共享机器已经存在，
   把它们放在"核心"里是**对的**：nautilus 也把它们放在**一个** crate 里（`nautilus-common`），
   并没有为 cache / msgbus / clock 各开一个包。
   **"核心"这个词同时覆盖了 `common` + `system`，这是命名问题，不是分层问题。**
   ⚠️ 本次裁定**加强了**这一点：文件存储端口与 IO 端口**正是 `common` 层的东西**
   （"共享运行时机器"），所以它们**该在核心**，不该在某个子插件里。
2. **真正缺的是 `system` 那条缝**：nautilus 把它与 `common` 分成两个 crate，因为
   `backtest` / `sandbox` / `live` **共享同一个 kernel**（`:580-581`、
   `:156-160` 逐字 *"Backtest, sandbox, and live systems share the `NautilusKernel` struct"*）。
   我们**确实**有同样的形状：三段生命周期 × **三种执行器**（[11 §2](./11-layering.md)）。
3. **但今天切开是错的（推断）**：我们的 kernel 现在就是 `apply()` 里十几行，**没有第二个装配实现**。
   判据（推断）：**当"把共享机器装起来"出现第二个实现时**再切 —— 即 `paper` / `live` 执行器真的落地
   （[U-18](./11-layering.md#u-18)）并且要求"同一份共享机器、换一套 runtime"。

## B.2 端口/适配器的边界 —— 它怎么强制，我们缺哪条规则

### B.2.1 它的机制（比"写在文档里"硬，因为有一条构建期断言）

1. **工作区 `Cargo.toml` 有一个专门的段**：`Cargo.toml:331-333`
   ```
   # -----------------------------------------------------------------------------
   # Adapter dependencies
   # -----------------------------------------------------------------------------
   ```
2. **规则**（`docs/developer_guide/rust.md:118-120` 逐字）：
   > - Keep adapter dependencies in the `# Adapter dependencies` section of the workspace
   >   `Cargo.toml`. Core crates must not depend on entries from that section.
3. **★ 构建期真的在查**：`.pre-commit-hooks/check_cargo_conventions.sh` 的 **Check 9**（`:655-688`），**遍历式**：
   - 从工作区 `Cargo.toml` 用 `awk` 取出该段的依赖名（`:664`）；
   - 对每个名字 `find crates -maxdepth 2 -name Cargo.toml -not -path "*/adapters/*" -exec grep -l "^${dep}[[:space:]]*=" {} \;`（`:676`）；
   - 命中就报 `Cargo.toml: '$dep' in Adapter dependencies but used by core crate: $core_usage`（`:678`）
     并把 `VIOLATIONS` 加一（`:682-688`）。
   脚本头部自己写着意图（`:13`）：`# 9. Adapter dependencies section should only contain deps used exclusively by adapters`。

### B.2.2 我们的对应物

- **正向**（已经在守）：[02 §3 铁律 1](./02-repo.md) / [D-07](./02-repo.md#d-07)：
  *"子插件永不 value-import 核心"*，由**构建期纯度门**守（[02 §6](./02-repo.md):250；[08 §3.1](./08-engineering.md):150）。
- **反向**（nautilus 那条）：*"核心不得依赖 adapter 段里的任何东西"* —— 它管**核心的依赖清单**。
  对我们这条路**几乎是空的**：provider 与文件后端都是**运行期注册**的，
  核心的 `package.json` 里本来就不会出现具体实现包。
- [10 §4.2](./10-reference-review.md):373-375 早就写了 *"值得在 `check:all` 里加一条**依赖方向断言**"*，
  但没写出**形状**。本文补上。

### B.2.3 ★ 我们缺的那条规则（方向与已有的纯度门相反）

> **缺的规则**：**契约不得 import 实现。**
> 一条构建期断言，规定 `src/shared/**` 与各处**契约文件**（`providers/types.ts`、
> **`io/types.ts`**、**`files/types.ts`**）**不得 value-import 实现文件**
> （`providers/csv.ts`、`providers/user-file.ts`、**`io/node.ts`**、**`files/local.ts`** …）。

**为什么这条比"核心不依赖具体源包"更咬人**：实现与契约现在**住在同一个目录**
（`src/host/providers/` 里同时有 `types.ts`（契约）与 `csv.ts` / `user-file.ts`（实现）；
`src/host/storage/` 里同时有 `shape.ts` / `face.ts`（契约）与 `store.ts`（实现））。
一旦"每个 provider / 每个文件后端一个包"，**今天这条边界就在同一个目录里、没有任何机器在守它**
—— 而那正是 nautilus 用 Check 9 防的那件事的**镜像**。

| | nautilus | 我们 |
|---|---|---|
| 检查方式 | **遍历式**（`find crates -maxdepth 2 …`，`check_cargo_conventions.sh:676`） | 逐包脚本，**多包参数化还没落地**（[02 §6](./02-repo.md):235-237 自己写明：*"脚本仍是**单包**的"*） |
| 规则住在哪 | 一份**给贡献者的指南**（`rust.md:118-120`）+ 一份脚本 | [02](./02-repo.md) / [08](./08-engineering.md) + 一行自检名 |

★ **本次裁定给这条规则加了一个更硬的版本**（见 [A.10.2](#a102-结论写进架构的一条硬规则)）：
**不许第二套 `fs` 访问** —— 它不只是"契约不 import 实现"，
而是"**连实现也不许自己 import `node:fs`**"。这条同样要能用**构建期断言**守住
（一条 `import`/`require` 扫描：`node:fs`、`node:fs/promises`、`node:child_process` 只许出现在
**IO 端口的实现文件**里）。

## B.3 单写者 vs 多写者 —— 我们的是**两个**分区轴，不是同一个

### B.3.1 它的形状

> Within a node, the core consumes and dispatches messages on a **single thread**. This includes:
> The `MessageBus` and actor callback dispatch. … **Cache reads and writes.**
> … The [LMAX architecture] is a related example of single-threaded transaction processing.
>
> —— `docs/concepts/architecture.md:471-483`、`:497-500`

> Client output methods **enqueue typed values for core processing**. The core remains the **sole writer**
> of trading state.
>
> —— `docs/developer_guide/python_adapters.md:230-231`

> Running multiple nodes concurrently in the same process is not supported.
>
> —— 已在 [10 §4.3](./10-reference-review.md):391-392 引用

⇒ **单线程核心 + 单写者 + 一进程一节点**。"多个写者怎么协调"**它根本不回答**。

### B.3.2 我们的是"每工作区一个实例"，而宿主给的分区轴是会话

[05 §10](./05-data.md):247-250 的裁定原话：*"**每个工作区可以有独立的数据源、dashboard 状态等等。**"*。

⇒ **nautilus 在这里给不了先例**（**未找到**多写者/多实例模型可抄）。我们只能自己立要求：

> **要求 1 · 每一个"共享"对象都必须显式回答三个问题**：谁是写者？状态按工作区分区还是聚合？跨工作区读要不要合并？

逐个过我们现在**共享**的东西：

| 共享对象 | 写者 | 分区 | 状态 |
|---|---|---|---|
| **工作区文件（本次新增）** | **每工作区一个目录** | **靠目录**（介质上的事实） | ✅ [A.3.3 ①](#a33-每层为什么是这一层) |
| **全局文件（`watchlist`）** | 一个文件 | **不分区**（它就是"全部工作区"共有的） | ✅ [A.7.2](#a72-已裁定的落点全局文件夹下的一个文件) |
| `createProviderRegistry`（`src/host/providers/registry.ts:77`） | 应每工作区一份 | — | ⚠️ **今天还是全局一份**（[05 §10.1 ①](./05-data.md) 已判为缺陷） |
| 服务层的 as-of 缓存 / 单飞（`src/host/service/**`） | 每工作区 | 缓存键**必须**含工作区 | ⚠️ [05 §10.1 ②](./05-data.md):259-268 已写：*"**错了不会报错**"* |
| ~~宿主 `storageDomain`~~ | — | — | ★ **退役**（[A.8](#a8-investdomainspec-退役与它留下的四个洞)） |
| client 的三个注册表（windowType / widget / dataView） | 每页一份 | **不分区**（注册是**能力**，不是**状态**） | ✅ 但**没写下来** |
| 窗口实例状态 | 每 `scope` 一份（`src/client/invest/scope.ts:35`） | 按 `scope`（`{sessionId}` / `{global:true}`） | ✅ [04 §2.3](./04-window-manager.md) |
| dashboard 状态 | 待定 | 倾向与 tab 列表同表（[12 §5](./12-user-data.md):119） | ⚠️ 未定 |
| **指标缓存** | 待定 | **未找到**明确的分区规则 | ⚠️ **未找到** |
| `ctx.jobs` 的 owner | 宿主 | 按 **`SessionId`**（[14 §6.1](./14-backtest.md) 已引 `JobSpec.owner?: SessionId`） | ✅ 但见要求 2 |

> **要求 2 · ★ 会话与工作区是两条不同的轴，谁都不包含谁。**
>
> 宿主给我们的分区轴是**会话**（`ctx.jobs` 的 `owner`、`shell.overlay` 的 scope、tab 的 `sessionId`）；
> 我们自己引入的分区轴是**工作区**（`workspaceId`，其目录来自 `Workspace.path`，[A.5.1](#a51--工作区文件夹不是我们发明的--dsh-已经给了)）。
> 三条证据说明它们**不是同一个东西**：
> ① 一个会话可以切到另一个工作区（[12 §6](./12-user-data.md):155-157 的 *"我换个项目"*）；
> ② **"全部工作区"不是一个工作区** —— [05 §10.3](./05-data.md):315 逐字：*"**`global` 是"全部工作区"，不是"没有工作区"。**"*；
> ③ 未分组会话**不进聚合**（同处 `:313`）。
>
> ⇒ **A.11 Q1 的回答必须连这个问题一起答**：**"每工作区一个实例"要先回答"一个会话同时打开两个工作区时，谁持有哪个实例"。**
> 这个问题**今天没有任何文档回答**（**未找到**）。
> 它同时是 `ctx.invest` 服务面签名的约束："把 `workspaceId` 传空串表示全部"**必须被禁止**
> （[05 §10.1 ③](./05-data.md):270-273 已点名）。
>
> ⚠️ 本次裁定之后这条**更硬了**：工作区文件的根是**一个目录**，
> 所以"哪个实例持有它"不再是缓存键的分区问题，而是**"谁拿到了那个目录的写权"** ——
> 两个实例同时往同一个 `journal/orders-*.jsonl` 追加，会让**"一行一条"的假设失效**（交错写入）。
> 对比 nautilus：它是**一进程一节点**（`10 §4.3`），所以它**从构造上**不可能遇到这件事。

> **要求 3 · 单写者必须落到"每工作区一条写链"，而文件层没有写链。**
> 宿主 domain 曾经给一条写链（[08 §1.4](./08-engineering.md):70-71），**现在退役了**；
> 而端口**不提供锁**（[A.4.3](#a43-刻意不塞进端口的东西)）
> ⇒ **"每工作区一个写者"必须由调用方保证**，不能靠后端。
>
> 附带：**崩溃恢复的最小单位也变了**。nautilus 的恢复单位是"一个 node"，我们的是"**一个工作区**"；
> 而文件层的恢复是**以目录为界** —— 这比 05 §10.1 ④ 的"以记录键前缀为界"强一档
> （介质上的事实 vs 约定）。

## B.4 窄必需 + 宽可选 —— 我们的**服务面**该不该照这个比例？

### B.4.1 先把数字摆准（本节最值钱的东西）

| 端口 | **必需**（无默认体） | 总方法 | 出处 |
|---|---|---|---|
| `DataClient` | **8** | 62 | `crates/common/src/clients/data.rs:49-670` |
| `ExecutionClient` | **8** | 41 | `crates/common/src/clients/execution.rs:105-507` |
| `CacheDatabaseAdapter` | **61** | 66 | `crates/common/src/cache/database.rs:138-655` |

`DataClient` 的 8 个必需是**生命周期与身份**：`client_id` / `venue` / `start` / `stop` / `reset` /
`dispose` / `is_connected` / `is_disconnected`。`ExecutionClient` 的 8 个是：
`is_connected` / `client_id` / `account_id` / `venue` / `oms_type` / `get_account` / `start` / `stop`
（`execution.rs:106-113`、`:196-203`）。其余全是 **no-op 默认体**。

> ⇒ **"窄必需 + 宽可选"只在它的 client 端口上成立。** 它自己的 **cache 后端端口是宽的**
> （61/66 = 92% 必需）。该照的是**那条判据**（"没有默认答案的东西才必需"），不是那个比例。

### B.4.2 逐个数我们的面

| 面 | 今天的状态 | 必需 | 可选 |
|---|---|---|---|
| **client `ctx.invest`** | ✅ **已上线**（`src/client/index.ts` 的 `ctx.provide('invest', invest)`） | 8 组注册/扩展面 + `features`（`src/client/invest/types.ts` 的 `InvestWorkbenchServiceLike`） | **0** |
| **host `ctx.invest`** | ✅ **已上线**（`src/host/invest/index.ts` 的 `ctx.provide('invest', seam)`），是**注册面**不是查询 API | 15 个成员 + `features`（`src/host/invest/runtime.ts:170-177`；[03 §2.2](./03-core-plugin.md)） | **0** |
| **`MarketDataProvider`**（已实现） | ✅ | **2**：`descriptor` + `series`（`src/host/providers/types.ts:57-66`） | **0** |
| **`ProviderPorts`**（provider 拿到的 IO 面） | ✅ | **4**（`types.ts:30-47`） | **0** |
| **`FileStore`**（本文提议） | ⬜ | **6** | **3** |
| **IO 端口**（补完之后，见 [A.10.3](#a103-端口要补的能力)） | ⚠️ 要扩 | 读侧 4 + 写侧 5 左右（**按用途分裂与否待定**，[§4 U-28](#4--待用户裁决)） | 1–2 |

⇒ 今天的必需面比例是 **100%**、可选面 **0**。但 `MarketDataProvider` 只用了 2 个必需方法，
却买到了 nautilus 那 62 个方法里的 54 个 optional 想买的东西 —— 靠的是**声明式能力矩阵**：

- provider 在 `descriptor` 里声明它覆盖哪些格子（[05 §4](./05-data.md) 的 `CoverageCell`）
- 核心据此选源并给出"没覆盖"的**说明**：`planProvider(...)` / `notCoveredError(need)`
  （`src/host/providers/registry.ts:83`、`:84-92` 的 `select`）
- 逐字理由在 `types.ts:52-55`：*"只有一个方法:`series`……**而多一个必须实现的方法就多一处会随契约漂移的表面**。"*

### B.4.3 结论

> 1. **不该为了凑比例去加可选方法。** nautilus 的宽 optional 是"adapter 作者少写方法"的补偿；
>    我们用一个方法 + 一份声明把同一件事做得更便宜。
> 2. **该照的是它那条"必需"判据**：8 个必需**全是"没有默认答案"的东西**（身份 + 生命周期）。
>    照这条，`FileStore` 的 6 个必需都"不能默认"（[A.4.2](#a42-逐条交代必需面与可选面) 已逐条交代），
>    而 `sync?` / `close?` / `describe?` **都不是**必需的 —— `close?` 做成可选是**为了不逼出
>    nautilus 那个 `NoopAdapter`**（`crates/system/src/builder.rs:899-960`）。
> 3. **★ 真正缺的不是比例，是"必需清单可被断言"。** Rust 的 trait 没有默认体 = 编译期强制；
>    我们只有**类型**，一个插件可以在运行期交出形状不符的对象。
>    所以必须照 `face.ts:57-79`（`storageDomainFaceOf` / `domainLikeOf`）的做法
>    **在注册点对后端做形状再证**，并把"必需方法的清单"写成**一条测试**
>    —— 照 `tests/host/config.spec.ts:24-27` 比对 `PREF_FIELDS` 的那种写法。
>    这一条现在是**缺口**（**未找到**任何这样的测试）。
>    ⚠️ 本次裁定**加了一条同类要求**：那个形状再证还要**再证围栏与能力标签**
>    （"这个后端会不会自己开 `fs`？它有没有声明 `sync`？"），因为 [A.10](#a10--io-端口是地基不许第二套-fs-访问) 把
>    "不许绕过"从文档变成了**类型 + 注册点检查**两处。

## B.5 配置纪律 —— `deny_unknown_fields` vs `.loose()`，以及两者都抓不到的那一类

### B.5.1 nautilus 的实际纪律（**不是全项目统一**）

| 配置 | serde 属性 | 效果 |
|---|---|---|
| `CacheConfig` | `#[serde(default, deny_unknown_fields)]`（`crates/common/src/cache/config.rs:43`） | 缺字段给默认；**多字段报错** |
| `DataEngineConfig` | `#[serde(default, deny_unknown_fields)]`（`crates/data/src/engine/config.rs:34`） | 同上 |
| `RiskEngineConfig` | `#[serde(default, deny_unknown_fields)]`（`crates/risk/src/engine/config.rs:46`） | 同上 |
| `MessageBusConfig` | `#[serde(default, deny_unknown_fields)]`（`crates/common/src/msgbus/config.rs:35`） | 同上 |
| ⚠️ `ExecutionEngineConfig` | **只有** `#[serde(deny_unknown_fields)]`（`crates/execution/src/engine/config.rs:32`） | **没有结构体级 `default`**；默认**逐字段**给（`load_cache` 用 `#[serde(default = "default_true")]` `:37-39`；`manage_own_order_books` / `snapshot_orders` 用 `#[serde(default)]` `:41-46`） |

⇒ **"缺字段给默认"在这个项目里是逐字段的，不是一条统一纪律。** 引用时必须指明是哪一份 config。

### B.5.2 我们的纪律（读了依赖源码，不靠推断）

`src/config.ts:65-70` 三个字段各 `.default(DEFAULT_PREFS.x).loose()`，并在 `.volatile()` 特征探测后调用。
两条语义来自 `@deepseek-ai/schemastery@3.18.4`（本机 `node_modules/.pnpm/…/lib/index.cjs`）：

1. **`.loose()` 吞掉该字段的任意校验错误，代之以默认值**：
   ```js
   try { return callback(data, schema, options, strict) }
   catch (error) { if (!schema.meta.loose) throw error; return [schema.meta.default] }
   ```
   —— `index.cjs:292-296`
2. **未知字段默认被"合并回去"，不是报错**：
   ```js
   Schema.extend("object", (data, { dict }, options, strict) => {
     ...
     if (!strict) merge(result, data)      // ← 未知键被原样放回
     return [result]
   })
   ```
   —— `index.cjs:518-527`；`strict` 默认 **`false`**（`:256`），公开入口也不传（`:26`）。

我们的守卫是**测试**：`tests/host/config.spec.ts:24-27` 的
`expect(Object.keys(fields())).toEqual([...PREF_FIELDS])`（`config.ts:58-64` 与 [AGENTS.md](../../AGENTS.md) 都写明"靠测试守"）。

### B.5.3 差别与谁更好

| | nautilus（`CacheConfig` 一族） | 我们（`Config`） |
|---|---|---|
| 缺字段 | 默认（`serde(default)`） | 默认（`.default()`） |
| **多/拼错字段名** | **硬报错** | **静默放过**（schemastery 的 object 合并，`index.cjs:525`） |
| **坏取值** | 报错 | **静默降级成默认**（`.loose()`，`index.cjs:294-296`） |

- **我们更好的地方**：坏取值不会让 entry 加载失败。`config.ts:17-18` 逐字：
  *"用户上一次存的 `density: 'roomy'` 不该让插件加载不起来。"* 在"插件是已装用户的静态产物、
  peer 不满足就整层不加载"这个前提下（[U-11](../../COMPATIBILITY.md#u-11)），这条**对的**。
- **nautilus 更好的地方**：**拼错字段名会响亮地失败。** 我们的表现正是 [AGENTS.md](../../AGENTS.md)
  点名的那一类事故 ——「界面能点、点了没反应」；`.loose()` 会把"取值写错"也变成同一类静默。
- ⚠️ **两者都抓不到第三类：接受了却从没人读的字段。** 我核实的反例：
  `CacheConfig` 的 `timestamps_as_iso8601`（`config.rs:50`）与 `persist_account_events`（`:78`）
  在 v2.0.0rc7 的**整个实现里没有任何读取点** —— 全仓 `grep -rn` 只命中四处：
  **声明** / `new()` 的**参数** / 结构体的**初始化** / pyo3 的 **getter 与 stub**。
  `deny_unknown_fields` 对此无能为力。这正是 [14 §5.5](./14-backtest.md) 那条教训的另一半。

### B.5.4 我们该补的一条

本次裁定让这一条更重要了。

> **补一条门禁**：断言 **`PREF_FIELDS` 里的每个字段至少有一个读取点**。
> 今天三个字段都在 `resolvePrefs` 里被读（`src/config.ts:116-123`），所以这**只是纪律、不是缺陷**；
> 但**没有任何东西守着它**。
> ★ 本次裁定之后配置面会**长出一批新字段**（默认后端、全局文件夹位置、journal 的 fsync 策略、
  `.gitignore` 策略…），而它们比三个界面偏好更容易变成"加了没人读"
> —— 实证就是 nautilus 那两个死字段。

## B.6 `plugin/` 那条 —— 它**不是** nautilus 的事，本文不引入第二套"域"计数

- 逐字确认：[10 §3.0](./10-reference-review.md):203-204 的那条属于 **`dsh-quant`**：
  > 以及**再引入第二套"域"计数**（`plugin/` 里 8 个文件全是 `.md` 零代码，
  > 而 `package.json`/`README`/`plugin/README` 给出**三套不一致的域划分**）
- ⚠️ **不许把它挪到 nautilus 头上**：nautilus v2.0.0rc7 的 `crates/plugin/` 是**真代码**
  （[§0.3](#03-本轮推翻或更正的说法) 已核实：10 个文件、只有 1 个 `.md`、7 个 `.rs`）。
- ⇒ **本文不新增任何"域"计数**，也不重述 [10 §3.0](./10-reference-review.md) 的那三套。

---

## 3 · 与既有文档的差异（**只列，不改**）

> 按你的要求：发现某条现有文档说错了，**在这里列出，不直接改那些文档**（可能有别的执行者在改）。
> ⚠️ 本次裁定让差异**变多也变重**：差异 1~7 是**结论级**的，不是措辞问题。

| # | 文档 | 差异 | 我的核实 / 为什么 |
|---|---|---|---|
| 1 | [12](./12-user-data.md) **全篇** | "四张表" + `per-record` + 一个 domain + §5.1 的三条形状约束 | ⚠️ **要重写成"四类文件"**。★ 但**认识论分类本身仍然成立** —— [§1](./12-user-data.md):7-41 的 *"依据不是'页面清单'，而是**认识论分类**"*（"这份数据是谁说的、能不能被推翻"）**逐字继续有效**，变的**只是载体**。要改的是：① §1「四条要求 → 四张表」（`:21-29`）与 §2 的逐表论证（`:42-97`）里"落在 domain 的哪张表"这层；② §4 的参照项目证据（`:98-109`）里与 domain 相关的行；③ §5.1「存储 domain 的三条形状约束」（`:134-144`）—— 这三条**取证依然正确**，但**不再约束我们的数据**，只约束"将来若再开一个 domain"；④ §5 的"缺哪些表"（`:111-133`）：tab 列表 → `localStorage`（已定）、dashboard 状态 → **待定**（现在倾向工作区文件）、订单意图 + `unknown` → **方向更清楚了**（它就该进 journal，[11 §2.1](./11-layering.md)）、回测记录 → **索引进工作区文件、产物进工作区目录**（[14 §16.1](./14-backtest.md)）。★ §3「为什么持仓必须与成交分开」（`:81-97`）**继续成立**，理由与事务无关 |
| 2 | [05 §10.1 ④](./05-data.md):275-282 | 逐字 *"**④ 存储只能靠记录键分区。** … 记录键 = `<单射编码后的 workspaceId>` + 分隔 + `<记录局部 id>`"* | ⚠️ **对新增的文件层不成立，也不再是唯一手段。** 工作区产物的分区靠**目录**（`Workspace.path`，[A.5.1](#a51--工作区文件夹不是我们发明的--dsh-已经给了)），**根本不进 domain**，所以没有"记录键"这回事。**这条仍然成立，但只对将来可能重新进入 domain 的东西**。它下面两条推论要拆开：*"删一个工作区 = 按前缀删记录"* 对文件层变成 **"删工作区 = 删目录"**（更强）；*"domain 的 `version` 是全局的"* 对文件层**不适用** |
| 3 | [05 §10.2](./05-data.md):284-300（缺失的槽位 `global`） | 逐字 *"我们的 `INVEST_DOMAIN` **没有声明这个槽位**，所以要补 —— 它要装的是**注册表级**状态"* | ★ **已作废（不删，写明为什么不再需要）**：① 主要候选 `watchlist` 去**全局文件**（§0.2 裁定）；② "哪些工作区有数据"**可从目录树派生**，给它槽位等于给它一份**会撒谎的权威**（[A.8.2](#a82-两个留用候选的逐条评估都不建议) 候选 A）；③ "上次打开的工作区"逐字命中 [12 §6](./12-user-data.md):153-157 的**宿主偏好面**（候选 B）；④ 那个槽位还带**两条硬限制**（schema 必须拒绝 `null`；永远 reject，[A.12.1](#a121-它是什么逐字)）⇒ 为没有消费者的槽位满足它们是纯亏 |
| 4 | [05 §3.4](./05-data.md):93-129（"用户数据的具体落法"） | 四条**已落地**的决定，尤其第 1 条 *"一个 domain、四张表、`layout: 'per-record'`"* 与第 2 条 *"`holdings` 是 `fills` 的物化缓存"* | ⚠️ **要重写。** 第 1 条的**机制**仍正确（一个 domain 共享一条写链、全序是它能给的最强保证），但**"四张表"不再是事实**（四张表全部移出）。第 2 条 ★ **论证前提塌了**：它说"因为**没有跨表事务**，所以把持仓降级成可重算的派生物" —— 而现在 `fill` 与 `holding` **都在同一个工作区目录里**，我们**自己可以设计**原子性（持仓从 journal 重算），所以"降级成缓存"不再是唯一手法。**但结论反而更强**：[12 §3](./12-user-data.md):81-97 那条理由（外部世界的说法 vs 已发生的事实）**与事务无关** ⇒ **持仓仍应从流水重算**，只是理由要换。第 3 条（记录键单射编码）只对留在 domain 的表有意义；第 4 条（domain 里没有 `global`）**已被 A.8.3 的退役结论取代** |
| 5 | [14 §5.1](./14-backtest.md):528-530 | *"……实现上都是 `createRegistry`，**不需要第三个原语**"* | ⚠️ **对 adapter 模式的行不成立。** `createRegistry`（`src/shared/registry.ts:52-92`）按**单个 `id`** 注册、没有多 route 的 all-or-nothing、**没有 `.replace()`**、没有 disposed 守卫；而 `llm.registerAdapter` 这三样**都有**（harness `packages/llm/llm/src/index.ts:300-311`、`:381-410`）。[14 §5.2](./14-backtest.md) 有 **8 行**是 adapter 模式，本次裁定的 **`FileStore` 注册面也是**（[A.6](#a6-注册语义--adapter-模板)）⇒ **需要第二个原语**。见 [§4 U-22](#4--待用户裁决) |
| 6 | [14 §16](./14-backtest.md)（"结果存储改为**插件化**"） | §16.1 两层分工 / §16.2 三条理由 / §16.3 *"服务面 = **回测插件的公开面之一**"* | ✅ **结论完全正确，而且现在更强** —— [A.5.2](#a52-目录布局) 的 `sessions/<executorSessionId>/{index.json,records.jsonl}` **就是** §16.1 那张两层表的文件版。⚠️ **只有一处措辞要对齐**：那个注册面应写在**核心的服务面**上（端口归核心，回测引擎只是消费者）。§16.2 的三条理由**逐字继续成立** |
| 7 | [05 §8](./05-data.md):223-232（"落盘位置与容量"） | 表格逐字：`~/.dsh/storages/dsh_invest.json`（或 sqlite）装 *"自选、持仓、成交、策略、布局、provider 配置"*，标 ❌（用户数据） | ⚠️ **要重写。** 按本次裁定：**自选、持仓、成交、provider 配置都不在那里**（在工作区目录或全局文件夹）；**布局也不在那里**（[D-13](./05-data.md#d-13) 已划给 `localStorage`，这一行在写下来时就已不准）。`~/.dsh/invest/cache/`（插件缓存）与 `~/.dsh/invest/blocks/`（行情段文件）两行**不受影响**，而且它们正是 [A.11 Q3](#a11-待用户确认四条) "全局文件夹"的**先例** |
| 8 | [11 §2.1](./11-layering.md):82 | *"它的两条日志路径都只是**入队** —— Cache 写入是 `tx.send(op)` 到**无界 channel**"* | **结论成立，依据要补精度**：无界通道对（`redis/cache.rs:344` / `sql/cache.rs:262`），但默认 `buffer_interval_ms = None` 时写会在 writer 任务里被真 `await`（`redis:676`+`:759-763`；`sql:299`+`:522-526`）；真正的无界风险只在**显式设了 `buffer_interval_ms`** 时出现。**`tx.send` 返回 `Ok` 时没有落盘**不变（`database.rs:400-401`；唯一 drain 屏障是 `close()`，`sql/cache.rs:568`）。⚠️ 本次裁定让这节的结论**第一次有了落点**：屏障落在 **journal 文件的 append** 上（[A.2.4](#a24--一条必须写清的边界文件即权威使屏障可做不自动使屏障成立)） |
| 9 | [11 §2.1](./11-layering.md):82 的行号 | `infrastructure/src/redis/cache.rs:1237-1248`、`sql/cache.rs:1068-1073` | **落在正确区域、不用改**（前者恰是 `send_command`、后者恰是 `add_order`）。但"无界"的证据行应补 `redis:344` / `sql:262` |
| 10 | [12 §5.1](./12-user-data.md):140-144 | `invalidRecords: 'backup-and-skip'` 的判断 | ✅ **成立**。本文升格为五条规则（[A.12.3](#a123-规则留档今天的主体是文件层但规则本身仍要守)），补出**两条硬限制**（只在 `per-record` 生效、`global` 槽永远 reject），★ 并指出一个**反转**：domain 时代"不在 `compatibleVersions` 里就丢弃"是**对派生数据**的设计，到了文件层**必须反过来**（不认识的版本**报错**，因为这是权威） |
| 11 | [08 §1.4](./08-engineering.md):58-79（"storage domain 的准确契约"） | 四条会把数据弄丢的规则 + 两条能力边界 | ⚠️ **要限定范围。** 这一节的**内容全部正确**（我逐条复核过：`global` 必须拒绝 `null`、version bump 会丢数据、per-record 键字符集、值必须 JSON 可序列化、没有多表事务、写路径先持久化再改内存），但**它管的是"我们用 domain 的时候"** —— 而我们现在**不用 domain 了**。⇒ 这一节应**保留但标为"若将来再用 domain 的前提"**，并且**其中两条要在文件层重新发明**："没有多表事务 ⇒ 只能一条写链"（文件层：自己设计原子性，[A.9 ①](#a9-四条我们得自己补的能力domain-白给文件不给)）与"写路径先持久化再改内存"（文件层：**不维护内存镜像**，[A.7.1](#a71-不需要-cache的确切含义三种机制只有一种要避免)） |
| 12 | [08 §1.4](./08-engineering.md):72-73 | *"写路径严格是「先等后端持久化 → 再改内存 → 最后发 `domain/changed`」"* | 这句说的是**宿主的表内存**，与我们的镜像**不是同一个内存**：`store.ts:170-173` 是 `memory.set(...)` **之后**才 `await persist(...)`，且**写失败不回滚内存**（`store.ts:19-21`、`:240-246`）。⚠️ 本次裁定之后这条**从"待办的差异"升级成"设计理由"**：[A.1.2 理由 3](#a12--我们不引入它的三条理由) |
| 13 | [D-13](./05-data.md#d-13) | *"**用户数据的落盘走 storage domain**，不自己写裸 JSON 目录"* | ⚠️ **前半句被本次裁定部分推翻**：**工作区产物就要写工作区目录**（这是你要的）。它的**本意仍成立**（不要各自发明存储、要有一条统一的落盘纪律），只是"统一"的载体从"domain"变成了"**核心定义的端口 + 默认本地文件实现 + 一个 IO 端口**"。后半句（`localStorage`）不受影响。处置：**不改 [D-13](./05-data.md#d-13)**，在 **[D-17](#d-17)** 里写明取代关系 |
| 14 | [AGENTS.md](../../AGENTS.md)「这是什么」段 | *"存储那一半**已经接进 `apply`**（走宿主 `storageDomain` 的可选注入，`/health` 回报三态）"* | ⚠️ **本次裁定之后这句要改**：domain 退役 ⇒ `storageDomain` 的注入要撤（`src/index.ts:240-241`），`/health` 改为回报**文件存储**的状态（[A.9 ③](#a9-四条我们得自己补的能力domain-白给文件不给)）。⚠️ AGENTS.md **不在**"只改这些"的落点里，所以本文**只列**，请你在接进实现时一并处置 |
| 15 | [13](./13-layout-state.md) 全篇 | 浏览器查看偏好的现状 | ✅ **不受影响**；它记录的是导航/路径/dataset 快照等已有键，窗口与页面布局仍未落盘 |
| 16 | [12 §4](./12-user-data.md):105-109 | 引 `stock-research-system` 的"**快照 + 时间线双写**" | ✅ **成立，而且现在有了可指的实现**：`server/src/services/historyService.ts:6-7` 逐字 *"去重会覆盖旧结果，因此额外保留一份「精简时间线」（每只股票最近 N 条 `{date,score,rating}`），否则用户无法回答'观点怎么变的'——只能看到最新一份快照。"*（容量与写盘失败不阻断在 `:215-228`）。⚠️ **一处指针更正**：那条逐字在 `historyService.ts:6-7`，不在 `:11-12`（`:11-12` 讲的是"读取走内存 store / 重复读会阻塞事件循环"）。⇒ 可把 `:6-7` 补进 12 §4 的出处列 |
| 17 | [10 §2](./10-reference-review.md) 与 [12 §4](./12-user-data.md) 对该项目的整体印象 | 它是"研究阶段与数据的诚实性"的参照（[10 §2.1](./10-reference-review.md):85-89） | ⚠️ **要补一条存储侧的定性**：它**不是**数据库方案，而是"**文件 + 原子 rename + 串行锁 + 上限 + 静默降级**"的一整套成文工程纪律（[A.13](#a13-字段设计的修正来自-stock-research-system-的存储实测)/[A.14](#a14-三条写盘约定工程纪律直接采纳)/[A.15](#a15--三档失败语义我们现在没有这条三分法)）。[10 §2](./10-reference-review.md) 记的是它的**方法学**，没记它的**存储路线** —— 而那恰好是对 [D-15](#d-15)/[D-16](#d-16)/[D-17](#d-17) 最直接的支持 |

---

## 4 · 待用户裁决

格式：**问题 → 我的推荐 → 不决定的后果**。

| 号 | 问题 | 我的建议 | 不决定的后果 |
|---|---|---|---|
| <a id="u-21"></a>**U-21** | ~~cache 的权威在哪~~ | ✅ **已裁定（2026-10）**：**第三条 —— 文件即权威**（[A.2](#a2--权威在哪--已裁定工作区与全局文件夹里的文件) / [D-16](#d-16)） | 已消解 |
| <a id="u-22"></a>**U-22** | **注册原语要不要补第二个（adapter 模式）** | **要**：多 route / all-or-nothing / `.replace()` / disposed 守卫在 `createRegistry` 上**做不到**（差异 5），而 `FileStore` 与 [14 §5.2](./14-backtest.md) 的 8 个面都要用它 | 每落一个 adapter 面现编一套。⚠️ 对**文件后端**尤其危险：`replace` 非原子 ⇒ **同一份日志的前半段与后半段写到两个后端** |
| <a id="u-23"></a>**U-23** | **会话与工作区两条分区轴的关系** | 写清"一个会话同时打开两个工作区时谁持有哪个实例"，并**禁止**"`workspaceId` 传空串表示全部" | 两个实例同时往同一个 `journal/orders-*.jsonl` 追加 ⇒ "一行一条"的假设失效 |
| <a id="u-24"></a>**U-24** | ~~`watchlist` 落 (a)/(b)~~ | ✅ **已裁定（2026-10）**：**(b) 全局文件夹下的一个文件**（§0.2 裁定第二条-1 / [A.7.2](#a72-已裁定的落点全局文件夹下的一个文件)） | 已消解 |
| <a id="u-25"></a>**U-25** | ~~`holding` 与 `providerConfig` 是否也移~~ | ✅ **已裁定（2026-10）**：**要移**，四张表全部离开 domain（§0.2 裁定第二条-2 / [A.8](#a8-investdomainspec-退役与它留下的四个洞)） | 已消解 |
| <a id="u-26"></a>**U-26** | **端口的"一行一条"（JSONL）是不是端口契约** | **是**（[A.4.4](#a44-一个待确认的形状决定)） | 每个后端各定一套"记录"的边界 ⇒ **换后端 = 改所有调用点**，与"允许别的插件调整"冲突 |
| <a id="u-27"></a>**U-27** | **"用哪个文件后端"由谁怎么选** | 本文**不定**：① 跟着工作区配置走；② 全局选一个；③ 按产物类型分别选 | 默认实现之外的后端**注册得进来但用不上** |
| <a id="u-28"></a>**U-28** | ★ **IO 端口要不要按用途分裂**（provider 只拿**只读**端口 / 文件存储拿**读写**端口） | **要分裂**（[A.10.3](#a103-端口要补的能力)）：类型上就限制 provider **不可能写文件**，让 [06 §5 红线 2](./06-plugin-contract.md) 继续"写在类型里" | 补"写"能力会扩大**整个** IO 端口的面，而它**同时**是 provider 拿到的端口 ⇒ **一个第三方 provider 就拿到了"能删用户工作区文件"的能力** |
| <a id="u-29"></a>**U-29** | **工作区文件夹的位置** + **要不要自动改 `.gitignore`** + **能不能被 git 共享**（三问相关，合成一条） | 位置 = **`<workspace path>/.dsh/invest/`**（你原话"工作区里对应的文件夹下"）；`.gitignore` = **只文档说明 + 首次写入提示一次**（不自动改用户的仓库文件）；共享 = **默认不共享**，但明确写出"可以被有意提交"，且**持仓/成交/自选不进共享路径** | 落地时无处可写；或写进用户仓库却没提醒 ⇒ **隐私**（成交额进 git 历史，提交后删不干净） |
| <a id="u-30"></a>**U-30** | **全局文件夹的位置** | **`~/.dsh/invest/`**（与 `blocks/` 同级，[A.11 Q3](#a11-待用户确认四条) 的先例） | 全局文件没有根 |
| <a id="u-31"></a>**U-31** | **只读工作区 / 权限失败：降级为"只读历史"还是报错** | **降级为只读历史** + 显式标注 + 写入路径**动作前拒绝** + **发单路径硬失败**（[A.11 Q5](#a11-待用户确认四条)） | 只读挂载/容器里的工作区会变成"整个面板不可用"，而它**能读** |
| **[D-17](#d-17)** | **`InvestDomainSpec` 是退役还是留一个极小用途**（你要求我自行判断，故**已定为 [D-17](#d-17) 而不是待裁项**） | ★ **已按你的指示自行判断并登记为 [D-17](#d-17)：整体退役**（[A.8.1](#a81-结论整体退役不保留) 三条理由）；两个留用候选逐条否掉（[A.8.2](#a82-两个留用候选的逐条评估都不建议)）。**若你不同意，改 [D-17](#d-17) 即可** —— 本行保留为"这个判断摆在明面上"的入口 | 留着一个装不下东西的 domain = 把失败面留在系统里而不换任何东西 |
| <a id="u-33"></a>**U-33** | ★ **"失败档位"是文件类型的属性还是调用点的属性** | **调用点的属性**（[A.15](#a15--三档失败语义我们现在没有这条三分法)）：同一份 journal，**研究/回测写它** ⇒ 第二档（不阻断但记账）；**发单路径写它** ⇒ 第三档（`append` 失败**必须硬失败**）。另附三条落地要求：① `FileStore` 显式选一种并发策略（建议"默认实现全同步 + 核心侧每根一条 promise 串行队列"，[A.14 ②](#a142-tmp--rename-不防丢更新必须显式选一种并发策略)）；② 每个 store 一条 `MAX_*` + 淘汰规则 + **达到上限时如实披露**（[A.14 ③](#a143-上限必须存在有明确出处超限时如实披露而非静默截断)）；③ **"读失败"绝不许折成"空数据"**（`watchlistService.ts:18-20` 的实证：半写 + 读侧 `catch` 降级成 `[]` ⇒ *"用户看到的就是「自选清单被清空了」"*） | 三档混成一档 ⇒ 要么"缓存坏了也弹错误"（噪音），要么"发单没记上日志却照发"（**那条一等保证失效**）；无上限 ⇒ 无界增长；读失败折成空 ⇒ 重演它踩过的那个坑 |

---

## 5 · 实施顺序（都**不改** `src/**`，只是排给后面）

1. **先定 [U-28](#4--待用户裁决)（IO 端口分不分裂）/ [U-29](#4--待用户裁决)（位置 + gitignore）/ [U-30](#4--待用户裁决)（全局根）/ [U-31](#4--待用户裁决)（只读）** —— 它们决定落地形状。
2. 定 [U-26](#4--待用户裁决)（端口契约）与 [U-27](#4--待用户裁决)（选后端的机制）。
3. 补 [U-22](#4--待用户裁决)（注册原语）—— 与 4 并行，是**独立**缺口。
4. **扩 IO 端口**（[A.10.3](#a103-端口要补的能力)）：补写/列举/删除 + 按 [U-28](#u-28) 分裂；
   **同时**加构建期断言：`node:fs` / `node:fs/promises` / `node:child_process`
   **只许出现在 IO 端口的实现文件**里（[B.2.3](#b23--我们缺的那条规则方向与已有的纯度门相反) 的硬版本）。
5. 定 `FileStore` 的必需清单，并**同时**写：① 注册点的形状再证（照 `face.ts:57-79`，含能力标签）；
   ② 必需清单测试（照 `tests/host/config.spec.ts:24-27`）；③ 围栏（在 IO 端口里，一次）。
6. **补四条能力**（[A.9](#a9-四条我们得自己补的能力domain-白给文件不给)）：原子写（两种协议）→ 版本戳与迁移（含"不认识的版本报错"）
   → 健康三态（粒度到**每个根**，`/health` 改口径）→ 往返自检（probe + 未知字段拒绝）。
7. 补**契约不得 import 实现**的构建期断言（[B.2.3](#b23--我们缺的那条规则方向与已有的纯度门相反)）
   与**每个配置字段至少有一个读取点**的门禁（[B.5.4](#b54-我们该补的一条)）—— 两者都可**立刻**加，不依赖上面任何一条。
8. **退役 domain**：撤 `ctx.inject(['storageDomain'], …)`（`src/index.ts:240-241`）、
   撤 `INVEST_DOMAIN` 与 `assertDomainSpec`（[`domains.ts:151-165`](../../packages/dsh-invest/src/host/storage/domains.ts)）、
   `/health` 换口径；`shape.ts` 里**可复用的部分搬去文件层**（`selfCheckDomain` 的思路，[A.9 ④](#a9-四条我们得自己补的能力domain-白给文件不给)）。
9. 最后才动"受影响文档"（[§3](#3--与既有文档的差异只列不改) 的差异 1~4、7、11、14、16、17）—— 它们的结论要等 1~4 定完。
10. **把 [A.13](#a13-字段设计的修正来自-stock-research-system-的存储实测) 的六组字段 + 两条同族补进记录形状**：
    `revision`/`lastChange`、`source`、`evidence`、配对原始计数、完整前后快照、**rollup 双写**（含"先重建 rollup 再截断"的顺序测试）、
    精简时间线、到期回填记录类型。
11. **落三档失败语义**（[A.15](#a15--三档失败语义我们现在没有这条三分法)）+ **三档对应的测试**
    （缓存坏 ⇒ 界面照常；台账坏 ⇒ 主流程继续但记账；配置坏 ⇒ 用户看得到"假保留"）。

---

## 6 · 推断清单

逐条给理由。

1. **工作区目录里 `journal/` / `state/` / `sessions/<executorSessionId>/` 的具体布局与命名** —— 推断（[A.5.2](#a52-目录布局)）。理由：`Workspace.path` 是**给定的**（`types.ts:63-72`），但"我们该在里面怎么摆"没有依据 ⇒ 按 [14 §16.1](./14-backtest.md) 的两层分工（索引/产物）+"删一次运行 = 删一个目录"设计。
2. **"重读文件即恢复"要求"容忍尾部截断"** —— 推断（[A.2.3 ②](#a23-三条后果)）。理由：nautilus 有 `Verifier` / `verify` 独立二进制（`event_store/README.md:44-45`）说明"文件自洽"是需要独立工具的事；我们从它该学的**不是 replay** 而是这一条。
3. **"不做 cache" 的可判定定义 = 不做"参与写路径的第二读源"** —— 推断（[A.7.1](#a71-不需要-cache的确切含义三种机制只有一种要避免)）。理由：你的原话给了两个动作，但它们需要一条判据才能被后续审查复用；我提的判据（"写失败时它需要被回滚/记账吗"）是从 `store.ts` 那两个失败面（`storageError` / `lastWriteError`，`store.ts:9-12`）反推的。
4. **端口的"一行一条"（JSONL）应当是端口契约** —— 推断（[A.4.4](#a44-一个待确认的形状决定)）。理由：不这样，"按范围读"的语义会随后端变；代价是钉死编码。
5. **`close` 应当是可选的** —— 推断（[A.4.2](#a42-逐条交代必需面与可选面)）。理由：nautilus 为满足 61 必需的 trait 真的长出了 `NoopAdapter`；但也可以反过来（"每个后端都能写 `return`"）⇒ 与 [U-26](#u-26) 同一批形状决定。
6. **`append` 的 fsync 时机应由调用方声明屏障点** —— 推断（[A.9 ①](#a9-四条我们得自己补的能力domain-白给文件不给)）。理由：harness **没有**现成的 append+fsync（`atomic.ts` 只有 `writeAtomic`）；而"每条都 fsync"会在回测产物上变成灾难，"从不 fsync"又会让 [A.2.4](#a24--一条必须写清的边界文件即权威使屏障可做不自动使屏障成立) 失效 ⇒ 只能由调用方指定。
7. **`watchlist` 需要一条"清理孤儿条目"的路径** —— 推断（[A.7.2](#a72-已裁定的落点全局文件夹下的一个文件) 代价 4）。理由：全局文件夹不为任何工作区的生死负责，所以"某只票来自已删工作区的聚合视图"这类残留需要显式清理；具体策略未定。
8. **文件记录的 schema 应当 `.strict()`（拒绝未知字段）** —— 推断（[A.9 ④](#a9-四条我们得自己补的能力domain-白给文件不给)）。理由：zod 的 object 默认 strip 未知键，而在"文件是权威"的前提下 strip 就是**静默丢数据**（与 [B.5.3](#b53-差别与谁更好) 同一条推理）。
9. **"`common` 与 `system` 该不该切开"的判据是"出现第二个装配实现"** —— 推断（[B.1](#b1-它的分层里有没有我们缺的一层)）。理由：nautilus 之所以切，是因为三个 runtime **共享同一个 kernel**（`architecture.md:580-581`、`:156-160`），而它们**同一进程内选一个**；我们今天的 kernel 只有 `apply()` 一处。
10. **"后端特有配置应归后端 config"** —— 推断（[A.1.1 ④](#a11-对照nautilus-的-cache-到底是什么)）。证据是"共享 config 被某个后端静默忽略"（`sql/cache.rs:299` 硬编码 0 vs `redis/cache.rs:676` 读配置），但 nautilus 自己也没把这条当纪律。
11. **`~/.dsh/invest/…` 是"全局文件夹"唯一有先例的落点** —— 推断（[A.11 Q3](#a11-待用户确认四条)）。证据是 [05 §8](./05-data.md):225-229 已有 `~/.dsh/invest/cache/` 与 `~/.dsh/invest/blocks/` + `resolveDshHome` / `dshHomePath` 存在；但**没有**"插件全局数据目录"的任何约定（[§7 第 6 条](#7--未找到清单不编造依据)）。
12. **"用户在 loader 行里拼错字段名"的最终表现** —— 推断（部分，[B.5.3](#b53-差别与谁更好)）。已核实的是 schemastery 的 object 解析器默认 `merge` 未知键且 `strict` 默认 `false`（`index.cjs:518-527`、`:256`）；**"宿主最终会不会报错"取决于宿主的调用点是否传了 strict，本文没有追到那一步**。
13. **"最近打开的 N 个工作区"可能不合法做 volatile** —— 推断/待核（[A.8.2](#a82-两个留用候选的逐条评估都不建议) 候选 B）。理由：volatile 快照深冻结、禁止 volatile 出现在数组里（[08 §1.5](./08-engineering.md):87-89）；单个 id 是标量（合法），数组**未找到**依据。
14. **`FileStore` 的并发策略应当是"默认实现全同步 + 核心侧每根一条 promise 串行队列"，重入合并留给场景** —— 推断（[A.14 ②](#a142-tmp--rename-不防丢更新必须显式选一种并发策略)）。理由：它给了三种策略且**都真的用了**（`withLedgerStoreLock` / 全同步 `atomicWriteJson` / `withWriteSection` 重入合并，出处逐条在同处）；但没有一条是"端口级"的答案。⚠️ 我们的写入路径**天然异步**（`storageDomain.put()` 与 IO 端口都是 `Promise`）⇒ **不能靠"反正很快"糊过去**，所以这是我给的组合建议而不是唯一解。
15. **"失败档位"是调用点的属性而不是文件类型的属性** —— 推断（[A.15](#a15--三档失败语义我们现在没有这条三分法)）。理由：同一份 journal 在"研究写它"与"发单路径写它"两种调用点上，**要的语义相反**（不阻断 vs 必须硬失败），所以档位不能钉在文件类型上。⚠️ 这是我自己推的，请你裁（[U-33](#4--待用户裁决)）。
16. **`holding` 的每次改动应当存"改动前后两份完整快照"** —— 推断/采纳（[A.13.2 ⑤](#⑤-外部说法的改动前后两份完整快照--不是-diff)）。理由：它是"外部世界的说法"，只存 diff 的话回滚要重放整条链，且出现 dispute 时无法自证；空间换"能直接回滚 + 能自证"。逐字依据来自它自己的字段（`before: HarnessPolicy; after: HarnessPolicy;`）。
17. **回测结果的净值/权益曲线必须带一个 rollup 段** —— 推断（[A.13.2 ⑥](#⑥-事实的不可从窗口重建的累计量rollup-有界序列--无界统计双写)）。理由：一旦序列有上限（[05 §8](./05-data.md) 已定"容量是要设计的"），"累计天数 / 最大回撤 / 夏普"就是**不可从窗口重建的量**，不双写就会在重启后**静默缩水**（它的注释两次用"静默"这个词）。具体字段要按我们的口径定，但**"双写 + 先重建再截断"这个形状**是可直接采纳的。
18. **journal 需要一种"可后填的记录类型"来表达到期回填** —— 推断（[A.13.3 ⑧](#a133-两条同族的一并采纳)）。理由：它为此**专门开了独立台账**并逐字写了理由（*"后者按股票代码去重……无法累积同一只股票的多次评级样本，不满足命中率统计的样本量要求"*，`outcomeTracker.ts:15-16`）；我们用 append-only 的"先记待评估、到期再 append 回填（不改原记录）"能达到同样效果，但**这条形状是我们的设计而不是它的**。

## 7 · "未找到"清单（**不编造依据**）

1. nautilus 里**没有** `enum CacheBackend` 或"内存/Redis/Postgres 三选一"的形状 —— 全仓 0 命中；"内存"就是 `database: None`。
2. nautilus 里**没有**"把已入队的写推下去并等它完成"的操作 —— `flush()` 都是**删数据**（`redis/cache.rs:1332-1334`），唯一 drain 屏障是 `close()`（`sql/cache.rs:568`）。
3. nautilus 的代码/文档里**没有**多写者或多实例的模型可抄（单线程核心 + 一进程一节点，`architecture.md:471-483`、[10 §4.3](./10-reference-review.md):391-392）。
4. **我们的文档里没有"cache 的权威在哪"的答案** —— 直到本次裁定（[A.2](#a2--权威在哪--已裁定工作区与全局文件夹里的文件)）。
5. **我们的门禁里没有"契约不得 import 实现"这条断言** —— [02 §6](./02-repo.md):250 的第五条静态自检**方向相反**。也没有"`node:fs` 只许出现在 IO 端口实现里"的断言。
6. **DSH 没有给"插件的全局数据目录"的 API** —— `home-paths` 只给 `resolveDshHome` / `dshHomePath` / `dshCachePath`（`packages/util/home-paths/src/index.ts:135,160,170`）；工作区里的 `.dsh/` 是**宿主的**（它自己往里面放 `skills/`），**我们没有可借用的插件子目录约定** ⇒ [A.5.2](#a52-目录布局) 的 `.dsh/invest/` 是我们自己定的一层，只借用宿主目录，不改它的其它内容。
7. **我们门禁里没有"每个配置字段至少有一个读取点"** —— 见 [B.5.4](#b54-我们该补的一条)。
8. **我们的文档里没有"跨工作区 vs 跨会话两条分区轴"的关系** —— 见 [B.3 要求 2](#b32-我们的是每工作区一个实例而宿主给的分区轴是会话)。
9. **我们门禁里没有"必需方法清单"的断言** —— 见 [B.4.3](#b43-结论) 第 3 条。
10. **harness 没有现成的 append + fsync** —— `atomic.ts` 只有 `writeAtomic`（整份替换）⇒ [A.9 ①](#a9-四条我们得自己补的能力domain-白给文件不给) 的 append 协议要自己写；**"什么时候 fsync"也没有依据**。
11. **单行 / 单文件 / 单目录的大小上限** —— [14 §13](./14-backtest.md) 的"未找到"清单第 10 条已把 `per-record` 单值上限列为落地前必验项；本文把上限问题**扩展到文件层**（行、文件、目录三个维度）。
12. **host `ctx.invest` 今天还不存在** —— `src/index.ts` 只有 `webServer` / `storageDomain` 两个 inject 回调；`grep -rn "provide("` 在 `src/` 下**只有** `src/client/index.ts:120` 一处。
13. **文件层"哪个后端"没有选择机制** —— 见 [U-27](#4--待用户裁决)。
14. **"最近打开的 N 个工作区"能不能做 volatile 数组** —— 见 [§6 第 13 条](#6--推断清单)。
15. **`stock-research-system` 的 store 文件到底是几个** —— 我的 grep 给出 **47 个不同的 `.json` 词**，但其中大量是**测试夹具**（`a.json` / `b.json` / `s4.json` / `kline_600519.json` / `corrupt.json` …）与 **Express 内部**（`res.json` 77 次 / `express.json` 4 次）；**明确可指的真实 store 只有 13 个**（[A.13.1](#a131-先把事实纠正过来它不是-sqlite它走的正是文件) 已列名）。「15 个」这个数字**我未能核实**，所以本文只写 13 个可指名的 + `DATA_CACHE_DIR` 下的缓存目录。
16. **`stock-research-system` 的 `.env.example:355-356` 是否真有那条 `source` 语义** —— **未复核**（该文件不在我读过的范围）⇒ [A.13.2 ②](#②-配置的来源标记-source-default--stored--区分读失败回落与真的生效了这份) 里已标为"未逐字复核"。
17. **我们自己的 store 上限的具体数值** —— 第 11 条已说"行 / 文件 / 目录三个维度都未找到依据"，这里补**具体是哪三处**：`journal/orders-*.jsonl` 的行数上限、`sessions/<executorSessionId>/records.jsonl` 的行数上限、`.dsh/invest/` 目录的**磁盘占用上限**。三者都无可参照的数值 ⇒ 落地前必须定（它的做法是"每个 store 一个 `MAX_*` 常量 + 淘汰规则 + 超限如实披露"，[A.14 ③](#a143-上限必须存在有明确出处超限时如实披露而非静默截断)）。

---

**一句话总结**：
**权威是文件** —— 工作区级产物在**工作区目录**下，`watchlist` 在**全局文件夹**下；
**所以我们既不用 cache 层（那是"从权威导出的投影"，我们没有要导出的东西），
也不用 event store 子系统（不需要"再捕获一份"），也不用宿主 storage domain（四张表全部移出，`InvestDomainSpec` 整体退役）**。
由此换来的是"隔离靠目录"与"格式版本归自己"，付出去的代价是**四条要自建的能力**
（原子写 / 版本戳与迁移 / 健康三态 / 往返自检）、**写进用户项目目录的副作用**，
以及**必须把 IO 端口扩大成"唯一一套 fs 访问"**（[A.10](#a10--io-端口是地基不许第二套-fs-访问) 的那条硬规则）。
该抄 nautilus 的只有**端口纪律**（`common` 层装什么、窄必需、遍历式构建期断言），
不抄它的**接口宽度**（`CacheDatabaseAdapter` 66 方法 / 61 必需）与**投影语义**。
⭐ **而"文件路线"不是我们退而求其次**：参照集里那个投资类应用
（`stock-research-system`，**核实的结论是它零 SQL、零 ORM、零迁移、走纯文件**）
是**自觉**选了这条路并给出了成文纪律 —— **六组我们漏掉的字段**（[A.13](#a13-字段设计的修正来自-stock-research-system-的存储实测)）、
**三条写盘约定**（[A.14](#a14-三条写盘约定工程纪律直接采纳)）、**三档失败语义**（[A.15](#a15--三档失败语义我们现在没有这条三分法)）
就是它替我们交过的学费。

## 8 · 追加（2026-10）：第 4 份调研（宿主自身）后的裁决

`references/deepseek-harness` **dsh-v0.2.1-alpha.2** @`d743267` 的存储布局调研回来后，
§4 里剩下的几条可以一次定掉。**每条都给了可逐字引用的依据，或明确标"我们的选择、无先例"。**

### 8.1 [U-29](#u-29) 定：**创建者自忽略**（不是我先前说的"只文档说明"）

先前我给的是"文档说明 + 首次提示一次"。现在有一个**可逐字引用的先例**，而且它比我那个方案好：

`references/deepseek-harness/packages/experimental/worktree/src/directory.ts:20` 逐字：

```ts
if (created) await fs.writeFile(path.join(root, '.gitignore'), '*\n', { flag: 'wx' });
```

**三条严格条件**（`README.md:37` 逐字 *"only when its allocation creates the pool; existing files and ignore rules are preserved."*）：
① **只有本进程创建了该目录**才写（`:13-19` 的 `mkdir` + `EEXIST` 分支）；② **`flag:'wx'`** ⇒ 已存在则 `EEXIST` 失败，**绝不覆盖、绝不追加**；③ 写的是**容器目录自己的自忽略文件**（内容 `*`），**不碰仓库根的 `.gitignore`**。

⇒ **我们照此办理**：在工作区里创建 `.dsh/invest/` 时，**只在这次真的由我们创建**的前提下，往 **`.dsh/invest/.gitignore`** 写一行 `*`。
**并且记明**：**"自动追加仓库根 `.gitignore`"在宿主里连先例都没有** —— 全仓 `grep gitignore` 里所有 `write|append|create|ensure` 命中，**除上面那一行，其余全是测试 fixture**。

### 8.2 [U-30](#u-30) 定：全局文件夹在 **`~/.dsh`** 下

`packages/util/home-paths/src/index.ts:124-130` 逐字：*"Precedence, highest first: an explicit configured path, `$DSH_HOME`, then `~/.dsh`. **The harness keeps all user data under one root.**"* ⇒ 我们**不新造第二个根**，全局自选放 `~/.dsh/invest/`。
⚠️ 两点注意：① 宿主还有**第二个根** `~/.agents`（技能用），**与本插件无关**；② `~/.dsh` 顶层实测**命名无规范**（`dsh-*` 前缀与裸名混用），且 `storages/`、`attachments/`、`profiles/` 等已被占用 ⇒ **我们要挑一个不撞名的目录**，并写进文档。

### 8.3 [U-31](#u-31) 定：不可写 = **响亮失败 + 显式只读态**（**无先例，我们的选择**）

宿主的做法是**构造期 fail-loud**：`session-persistence-jsonl/src/index.ts:1513-1521` 的 `assertUsableRoot()` **只把 `ENOENT` 当正常**（懒物化），其余一律抛。
**而它没有任何降级可抄**：四个 storage 包里 `EACCES/EPERM/EROFS/unavailable/degrad/readonly` **全部零命中**。

我们的选择（**不是照抄**，因为宿主的 fail-loud 会让整个插件装不上，而工作区只读是完全正常的状态）：
- **只读工作区 = 显式的只读态**（界面明说"这个工作区不可写"），**插件照常加载**；
- **写失败 = 响亮、可重试的错误**——**绝不**降级成"内存里生效"。
  理由引用 `stock-research-system` 那句逐字：*"写盘失败同样返回 ok=false —— 内存里生效而盘上没有，重启即丢失，属于**假保留**"*（`harnessPolicy.ts:215-216`）。

### 8.4 [U-23](#u-23) 定：两个分区轴各归其位（**宿主的架构注记直接支持我们**）

`references/deepseek-harness/.agents/notes/proposed/architecture/2026-07-24-domain-kv-storage-and-workspace.md:11` 逐字：

> **"Ownership belongs to the workspace — 'which sessions belong to this workspace' is not any single session's fact, so writing it into the session log is semantically wrong."**

而且 `:313` 把"从 `cwd` 派生归属"列为**已否决**，理由是 *"two sources of truth"*。
⇒ **工作区级数据按工作区分区，不按 session**；`sessionId` 只作为"当前视图"的输入（与 [04](./04-window-manager.md) 的 scope 模型一致）。

### 8.5 三条硬要求（每条都有逐字依据）

1. **★ append 失败必须回滚到旧长度。** `session-persistence-jsonl/src/index.ts:1329-1372` 逐字理由：*"the unchanged cursor will retry the batch; **leaving partial bytes would create duplicate sequence numbers**"*（写/sync 失败 → `truncate(before)` + fsync）。**这条直接适用于我们的交易日志**（append-only，且序号必须连续）。
2. **路径编码必须是两段式，不能一个函数干两件事。**
   - `projectKey(cwd)`（`src/format.ts:216-245`）= **有损**的可导航目录名（分隔符压成一个 `-`、非法字符转 `~XXXX`、截断到 251）；注释逐字：*"Separator replacement and truncation are **intentionally lossy**"* ⇒ **不是单射**。
   - `encodeSegment(name)`（`:188-214`）= **单射**文件名编码（特判 `.`/`..`，逐字 *"injectively over ALL JS (UTF-16) strings"*）。
   - ⚠️ **空串策略两派并存**：jsonl 版**抛错**，spill 版返回 `'~'`（`spill-local/src/store.ts:56`）。**我们选抛**（与 8.3 的 fail-loud 同向）。
3. **格式迁移必须有"归档 fixture + 三种归宿"的证明。** `session-projection-cache/README.md:130` 逐字：*"Every schema or domain-version change must prove its upgrade story … with an archived fixture of the previously shipped on-disk format under `tests/fixtures/` and test cases … proving the chosen disposition: **read-compat recovery (`compatibleVersions`), current-version rewrite, or backup-and-skip salvage.**"* ⇒ 我们每加一个文件格式版本，都要在 `tests/fixtures/` 里留下**上一版的真实文件**。

### 8.6 两条补充

- **同一份数据可以有两种耐久档位，且要分别声明。** 宿主同包内就有对照：附件对象 **fsync**（`attachment-local/src/index.ts:309-388`），而变体缓存 **只 `rename`、不 fsync**（`request-image.ts:160-169`）。⇒ 我们的**交易日志要 fsync 档**，**回测产物/缓存类可以是 rename 档**——**逐项写明，不许一个"都 fsync"糊过去**。
- **`single` vs `per-record` 之争对我们已无意义**：宿主实际分布 **3:1 偏 `single`**，唯一 `per-record` 是投影缓存，且**只有价值描述、没有决策检查表**。我们既然**退役 domain**（[D-17](#d-17)），这条不需要回答。

### 8.7 补记：IO 端口这个地基的编号（**M1d-3**）

15 §A.10 说"文件存储端口建在**同一个 IO 端口**之上，不许第二套 `fs` 访问"，
但**那个 IO 端口在此之前没有编号**——它是交接时口头带过来的工作项（`M1d-3`）。
现在把它正式记下，因为 §8.6 的耐久档位、§8.5 的 append 回滚、A.5 的路径围栏
**全都挂在它上面**：

| 项 | 内容 | 为什么它必须先做 |
|---|---|---|
| **出站 HTTP 围栏** | provider 只能经由注入的出站端口发请求（不许 `fetch` 直连） | 否则"换数据源"会绕过超时/重试/凭据 |
| **本地文件读围栏** | 现有 `ProviderPorts` 的读路径：词法 → `isFile` → `realpath` → 分隔符感知比较 | 用户文件 provider 的越权读全靠它 |
| **本地文件写/列举/删** | **新增 `FileStorePorts`**（**独立于 `ProviderPorts`**，见 §4 [U-28](#u-28) 的裁决） | provider 只读；写能力只给文件存储 |
| **原子写 + fsync** | rename 档 / fsync 档**分开声明**（§8.6） | 交易日志与产物的耐久要求不同 |

⚠️ 图上把它标成"出自委派方的更正 + 未编号引用"是对的；**本节之后它就有编号了**，
后续引用一律写 `M1d-3`，并且**不许再出现第二个 IO 端口实现**（这是 §A.10 的红线）。

