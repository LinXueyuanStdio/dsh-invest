# 05 · 数据基础架构

> 这是核心的**主要部分**。窗口管理器决定"看得见什么"，数据层决定"能不能相信它"。
> 投资软件里，界面的错误是可忍的，数据的错误是不可逆的。
>
> **核实时点 2026-11-27**：文中标"目标/设计"的段落是尚未落地的设计；
> 标"现行/已落地"的段落逐条对过代码（路径见各节）。

## 1 · 分层：目标五层，当前五块

> 核实时点 **2026-11-27**。本节先写目标（设计），再写当前实现（代码）。

### 1.1 目标（设计稿）

```
      子插件 / 界面 / agent / 用户脚本
                    │
        ┌───────────┴────────────┐
        │  ⑤ 服务层 查询规划 · 缓存 · 订阅扇出 · as-of 裁剪
        ├────────────────────────┤
        │  ④ 存储层 双时间时序 · 横截面索引 · 事件表 · 主数据
        ├────────────────────────┤
        │  ③ 归一化层 单位 · 币种 · 时区 · 复权 · 缺失语义
        ├────────────────────────┤
        │  ② 采集层 Provider 契约 · 能力矩阵 · 调度 · 退避 · 质量
        ├────────────────────────┤
        │  ① 契约层 src/shared/**（纯类型，双半共享）
        └────────────────────────┘
```

**依赖只向下**。归一化层不知道数据从哪来（B 公开端点还是 C 用户自建），
服务层不知道数据存在哪（内存 / 段文件 / 远端）。这条是"BC 两条数据源并存"能成立的唯一原因：
数据源是采集层的**插件**，不是贯穿全栈的条件分支。

### 1.2 当前实现（2026-11-27）

上图的 ③④ 两层（归一化、双时间存储）**没有**按那个形状落地，⑤ 也只有骨架。
真正在跑的是下面这几块，各有自己的落点：

| 块 | 现在是什么 | 代码 |
|---|---|---|
| **契约层** | `shared/invest/` 的 venue manifest（七切面 + `quote`）+ dataset + scene；纯类型与纯函数，双半共享 | `src/shared/invest/{manifest,dataset,scene,identity,stream,timeframe,validation}.ts` |
| **注册运行时** | `ctx.invest`（`InvestSeam`）：venue / dataset / scene 三张表；一次注册是一个事务（整批校验、投影，再一次性提交） | `src/host/invest/runtime.ts` |
| **选源** | Router：目录选源 + 场景仲裁（`bars:history[:<plane>]`）；单飞与命中计数只在这里 | `src/host/invest/router.ts`、`bars-selection.ts`、`src/host/invest/scenes/` |
| **取数/出站** | HostFeed：校验 → LRU → 单飞 → 上游 → 解析 → 缓存；出站经代理与并发闸 | `src/host/feed/` |
| **长连接** | **唯一** WebSocket `/dsh-invest/mux`；行情/私有/dataset/detail/执行/报价都是它的 kind | `src/host/mux/`（`server.ts`、`broker.ts`、`kinds/`） |
| **行情湖** | 本地 Parquet part + SQLite 索引/热表，可回填、可压实 | `src/host/lake/` |
| **滚动缓存** | `bars.sqlite`：每序列最近 20 000 根 | `src/host/feed/bars-cache.ts` |

✅ **M0 的旧实现已删除（2026-12-05）**：`host/providers/**`（`ProviderDescriptor` + 能力矩阵）与
`host/service/market-data.ts`（选源→缓存→回声校验）当年就不在 `src/index.ts` 的 import 图里，
只剩自己的测试引用；现在连测试一起删了。`shared/market/coverage.ts` **保留**：它是双半共享的
覆盖判定模型，仍被 `host/storage/records.ts` 与 `client/invest/types.ts` 以类型引用，并有自己的
用例。新 provider 一律按 §4 的 manifest 契约写。

## 2 · 标识模型（全篇最不可返工的一节）

```
Instrument（可寻址实体，稳定 id，永不复用）
   ├─ Listing × N   (venue, code, currency, validFrom, validTo)
   └─ 衍生轴（仅衍生品） underlying / expiry / strike / right
```

- **`InstrumentId` 是内部生成的不可读 id**（ULID 或 UUIDv7），不是股票代码。
  代码会被复用（退市后重新分配）、会变更（改代码、迁板）、
  同一只股票在两地的代码不同（A+H）。**把代码当主键，时间轴上必然有边界出错。**
- **`Listing` 承载"在哪个市场用什么代码交易"**，带有效区间。
  「600519 在沪市」是一个 listing；「贵州茅台」是一个 instrument。
- **检索**是另一件事：`code / name / 拼音首字母 / ISIN` 都只是**别名索引**，
  不是身份。用户输入"茅台"要能命中，命中的结果是 `InstrumentId`。
- **横截面索引**（`panel` 查询的性能前提）：`(venue, assetClass, asOf) → InstrumentId[]`，
  由 `Universe` 规则生成。universe 必须**带 as-of 语义**——"今天的沪深300成分"
  和"2020-01-02 的沪深300成分"是两个不同的集合，用错就是幸存者偏差。

**当前实现（2026-11-27）**：上面这段的**类型**在 `src/shared/market/ids.ts`
（`Instrument` / `Listing` / `InstrumentId` / `ListingId`，文件头逐字写了同一套理由）；
但**线上身份键**是另一份：`src/shared/invest/identity.ts` 的
`InstrumentRef = (venue, family, contract, symbol)` → `marketKey()`，行情、湖、mux
全部按它寻址。**别名检索、横截面索引与 `Universe` 仍是设计稿**（没有运行期代码）。

## 3 · 时序存储：目标双时间，当前单时间 + 块索引

### 3.1 目标（设计）

```
点 = (instrumentId, resolution, eventTime, knowledgeTime)
```

同一根 bar 被修订时**追加一个新版本**，不覆盖旧版本。
`asOf` 查询 = 「对每根 bar，取 `knowledgeTime ≤ asOf` 的最新版本」。
这就是 [01 §1-B](./01-scope.md) 里的知识时间，也是回测不偷看未来的唯一实现方式。

**现状：行情这一半已经按"单时间 + 信封 `revision`"做了，事件类还没做**（§9 U-03）。
代码里仍标着待裁（[U-03](#u-03)）：`Bar` 上**没有** `knowledgeTime`
（`src/shared/market/series.ts` 的文件头逐字解释了"一次响应要么整份来自同一代数据、
要么整份不算数"），知识时间只在响应信封上（`asOf` / `revision`）；
湖的 Parquet 有 `rev` / `kt` 两列，`dataFor` 对每一行恒写 `-1`
（`src/host/lake/types.ts` 的 `COMMON_COLUMNS` 与 `dataFor`）。

### 3.2 当前的物理布局（U-10 的结论已落地）

旧稿在三个候选里推荐 C。**结论是 C 的一种具体实现：Parquet 分块段文件 + SQLite 索引/热表**，
依赖 `hyparquet` / `hyparquet-writer`（`packages/dsh-invest/package.json`）。

| | 方案 | 结论 |
|---|---|---|
| A | 每根 bar 一条 storage-domain 记录 | ❌ 一年全市场分钟线 ≈ 十亿级记录，domain 层会先死 |
| B | 每 `(instrument, resolution)` 一个文件 | ❌ 小文件地狱（A 股 5000+ 标的 × 多分辨率） |
| **C** | **分块段文件 + 块索引** | ✅ 现行：大块顺序写、读只碰需要的块、可独立清理 |

具体形状（`src/host/lake/`）：

- **湖根**：`$DSH_HOME/invest/lake`，全局一份（`paths.ts` 的 `lakeRoot`）。湖里是
  用户下载下来的历史，不随工作区走。
- **序列身份**：`SeriesKey = (venue, marketType, symbol, kind, tf)`（`types.ts`）——
  身份由显式字段给出，不从 `instrumentId` 反解。
- **part 文件**：`part-<from>_<to>.parquet`，文件名里带覆盖区间（`paths.ts` 的
  `partName` / `PART_PATTERN`）；列式，公共列 `instrumentId` / `rev` / `kt`。
  覆盖段是**闭区间**，相邻按 `+1` 合并（`segments.ts`）—— 不吸收 bar 间距容差，
  否则恰好缺一根 bar 的两个 part 会被并成一段、那个洞永远补不上。
- **不可变 + 压实**：part 写后不改；压实走 `compact.ts` / `sweep.ts`。
- **元数据与索引**：`<lakeRoot>/_state/invest.sqlite` 放**权威状态**
  （下载意图、结算、完成、抑制、缺口断言），`<lakeRoot>/_cache/` 放**可删可重建**的
  索引与热表（`series_state` / `hot_bars` / `indicator_cache` / `series_part`）。
  两者刻意分库：缓存版本不符就改名重建，状态库这么做等于静默删掉用户的下载意图。
  热表每序列保留 500 根（`HOT_BARS`）。

### 3.3 什么放哪（现行）

| 数据 | 落点 | 为什么 |
|---|---|---|
| 自选、设置、图表文档、账户、策略、执行会话、引导画像 | **工作区 / 全局文件夹下的文件**（§8） | 小、要事务、要能被人肉检查；权威是文件（[15 D-17](./15-cache-and-architecture.md#d-17)） |
| 行情时序（bar / funding / OI） | 湖的 Parquet part | 大、只追加、按区间读 |
| 湖的权威状态（意图 / 结算 / 完成 / 抑制 / 缺口断言） | `_state/invest.sqlite` | 小、要事务、**丢了不能重算** |
| 行情热缓存（20 000 根/序列） | `$DSH_HOME/invest/cache/bars.sqlite` | "删了能重新拉回来"，全局一份 |
| 标的目录索引 | `$DSH_HOME/invest/cache/catalog.sqlite` | 交易所的公开事实，全局一份 |
| dataset 帧快照（最后一次成功投递） | `$DSH_HOME/invest/cache/datasets.sqlite` | 冷 topic 先有东西可画；按 topic 键、有界（256 条 / 24 MiB / 7 天），删了下次订阅再拉 |
| 场景选择样本（pin / 排除 / 熔断计数） | `$DSH_HOME/invest/selection.sqlite` | 可重建；pin 是可再设的偏好 |
| 原始 HTTP 响应 | **不落盘**（HostFeed 内存 LRU） | 是缓存不是数据，且新鲜度由 `asOf` 说清 |

**判据**：用户**意图** → 文件（要事务、要备份、要能人读）；
"删了能重新拉回来" → cache；"删了就没了且很大" → 湖。

**目录的读写分工**：刷新只由协调器的后台定时任务发起（provider 注册时排首轮，
之后按市场节奏）；页面请求只读 `catalog.sqlite`，`/catalog/warm` 只回报进度、
不排队。预测市场按**全部活跃事件**建目录（事件自带 market 记录，一次 keyset 遍历
就能同时拿到标的与它的事件），因此它的 slot 上限与读取超时都比交易所目录高一档，
一次刷新是分钟到小时级，期间旧的一代继续服务搜索。

**刷新时点**：基础周期由市场时钟与 `history.caps.timeframes` 决定（日 / 周 / 月更，
落在对应交易日的最后一个交易时段收盘 + delay）；每个 slot 按 id 取确定性错峰，
同一上游交易所的源共享刷新窗口与并发预算。连续几代 digest 相同就把下一次推远
（1 → 2 → 7 → 30 个周期，30 天封顶，预测市场 24 小时封顶）。内容没变的提交只
更新时点，不建 generation、不重建 FTS、不写冷库；冷库归档由 gc 承担。

### 3.4 旧 storage-domain 的四条决定（代码仍在，已不承载用户数据）

> ⚠️ **[15 D-17](./15-cache-and-architecture.md#d-17) 已裁定 `INVEST_DOMAIN` 整体退役**，
> 用户数据改存文件（§8）。截至 2026-11-27 **实现未完全撤除**：`host/storage/domains.ts`
> 仍声明 `INVEST_DOMAIN`（`name: 'dsh_invest'`、四张表、`layout: 'per-record'`），
> `apply` 仍 `ctx.inject(['storageDomain'])` 打开它（`src/index.ts`），`/health.storage`
> 仍报三态；但**没有任何用户数据写进去**（唯一的 `InvestStore` 使用点是 open 与 status）。
> 下面四条保留下来，因为它们是"一个 domain / per-record / 派生物 / 记录键"的决策记录，
> 第 3 条的**单射编码**至今仍是 `host/storage/records.ts` 的现行实现。

1. **一个 domain、四张表、`layout: 'per-record'`。**
   一个 domain 是为了共享**一条写链** —— storage domain 不给跨表事务，全序是它能给的
   最强保证，而"先记流水、再更新持仓"需要的正是全序。
   `per-record` 而不是默认的 `single`：单文档布局每次写入重写整个 unit
   （dsh-git 实测 96 KB，其中 64% 是缓存），而且整文件重写会**掩盖读-改-写**，
   换到 per-record 之后如果还挤在同一个 key 上，两个写者就会真的互相覆盖。
2. **`positions` 是 `fills` 的物化缓存；`holdings` 不是。** 既然没有跨表事务，"改一笔成交"
   与"改一行持仓"之间必然有一个可能崩溃的窗口。把**我方持仓**定义成派生物，那个窗口就
   退化成"缓存略旧"（重算即自愈，`derivedFromRevision` 是判断依据），而不是"账实不符"。
   ⚠️ **2026-10 更正**：这一节原先只用了一个 `holdings` 名字，于是它同时指"我方派生"
   与"场所快照"，两者认识论地位相反（[12 §3](./12-user-data.md) 说的是后者）。现在分成
   两个实体：`positions`（我们算的）与 `holdings`（他们说的），差额是必须显式呈现的
   对账残差（[18 §4.7](./18-domain-relations.md)）。
   这是本项目处理"没有事务"的通用手法：**把需要原子性的东西降级成可以重算的东西**。
   （文件时代这两个概念仍在，只是载体变成 `position.csv` / `transaction.csv` 与
   `reconcile/snapshot` 事件，见 [12 §2](./12-user-data.md)。）
3. **记录键必须单射编码。** `per-record` 的键就是介质上的标识符，受 `[a-zA-Z0-9_-]+` 限制，
   而我们的复合键含 `:`、`@`、路径分隔符。把非法字符直接替换**不是单射**：
   `a@b` 与 `a-b` 会撞进同一个键，而撞键的表现是**两条记录互相覆盖**。
   实现是 `JSON.stringify(parts)` 再十六进制编码（`[0-9a-f]` 是合法键字符集的子集）。
   ⚠️ 编码刻意**不用 `Buffer`**：本仓库给 `src/**` 设了 `types: []`（浏览器半共享同一份
   `tsconfig`），所以 `node:*` 在类型层就不可见 —— 那条约束拦下的正是"host 半顺手引入
   一个 node 依赖、再被共享模块带进浏览器产物"。
4. **domain 里没有 `global`。** 偏好归 `Config`（schemastery，唯一会出现在设置页的路径），
   数据归表。顺带完全绕开宿主那条"global 的 schema 必须拒绝 `null`，否则与'从未写过'
   的哨兵无法区分"的陷阱 —— 我们根本没有那个哨兵。

**版本策略（若将来还有 domain 会丢数据）**：`per-record` 后端只接受 `version ∪ compatibleVersions`
里列出的记录版本，**不在列表里的记录会被直接丢弃（不是报错）**。所以 bump `version`
必须与 `compatibleVersions` 或迁移同时落地。

<a id="d-02"></a>
## 4 · 采集层：现行契约是 venue manifest

**现行契约**（2026-11-27）是一份 `VenueManifest`：**一个身份 + 可选切面**。
provider 提交 manifest，注册运行时同时产出只读元数据、取数 `Venue` 与能力投影
（`src/host/invest/runtime.ts`）。没有第二张注册表，也没有旧表适配器。

```ts
interface VenueManifest {
  readonly id: VenueId;                       // 'sse' / 'binance' / 'ccxt.coinbase'
  readonly plugin?: string;                   // 提供它的 npm 包名，只用于归属/诊断
  readonly display: LocalizedText;            // 双语必填
  readonly markets: readonly MarketDecl[];    // detail-only 源允许为空
  readonly facets: Facets;                    // 全部可选，至少一个
}
```

八个**可选**切面（`src/shared/invest/manifest.ts`）—— 七切面之外还有 `quote`：

| 切面 | 交什么 | 生命周期归谁 |
|---|---|---|
| `catalog` | `list(market, port) → SymbolRow[]` | 核心（目录缓存 + 湖优先） |
| `history` | `fetch(HistoryQuery, port) → BarPage` | 核心（Router / 湖） |
| `snapshot` | `read(port) → SnapshotPage` | 核心 |
| `stream` | `connect(init) → ConnectionDriver` | **Hub**（连接复用、退订、重连） |
| `lake` | `create(port) → VenueDriver` | **湖同步器**（回填 / 压实） |
| `execution` | 执行器工厂 + 交易所适配器 + 凭据字段 | **按工作区 × 账户实例化** |
| `detail` | 新闻 / 公告 / 简况（按 section 隔离） | 核心（详情面板，见 [06 §6.6](./06-plugin-contract.md#66--标的详情数据面manifest-的-detail-切面)） |
| `quote` | 批量报价 `quote(ids, port)` | 核心（自选/资产报价） |

> ⚠️ `quote` 在 `Facets` 里，但**不在** `InvestRuntime.features` 的能力清单里
> （`host/invest/runtime.ts` 的 `FEATURES` 没列它）。provider 用 `features.includes('quote')`
> 探测会永远拿到 false；要判断有没有报价面，看 `venueObjects()` / 实际读一次。

规则：

- **能力判定在执行点，不在注册期编一张大表**。注册期只做纯数据校验
  （`shared/invest/validation.ts`：id 形状、双语、`marketKey` 不重复、`caps.markets ⊆`
  声明的市场、周期能翻成 Vela、detail-only 的空 `markets` 不许带市场轴切面）；一次读不被
  任何候选覆盖时，Router 回 `not-covered` —— 一条**可重试的失败说明**，不是异常。
- **凭据只由 provider 自己持有**，核心只给缝：`ctx.invest.credentialStore(...)` 造一份
  provider 自己的凭据存储，`ctx.invest.credentials` 收窄宿主的凭据服务；核心不落盘
  provider 密钥（[06 §6.8](./06-plugin-contract.md#68--凭据与提供商配置provider-自己读写)）。
- **交易通道也不在核心里**：下单是 `execution` 切面，由 provider 包提供
  （`integrations/` 里的券商/交易所插件）。核心只认识执行器与适配器的契约。
- **不把唯一真源绑在某条内部链上**（例如带 Authorization 的同花顺 Pipeline）：那样插件
  只在装了那条链的机器上活着。它只能做第二个 provider。

> ✅ **M0 的"能力矩阵全覆盖判定"已删除（2026-12-05）**：`host/providers/**` 与
> `host/service/market-data.ts` 连测试一起移除。`shared/market/coverage.ts` 只留类型与
> 纯判定函数（`cellCovers` / `providerCovers` 等），不再有 provider 注册表或选源服务。
> "C 类 = 用户自建 HTTP/文件源"**仍未落地**；今天能装的数据源全是 `integrations/` 里的
> provider 包。

### 4.1 采集调度（当前分工）

目标里的"一个调度器反查能力矩阵→合并→扇出"没有按那个形状出现，而是拆成三处，
各管一件事：

- **订阅扇出**：连接复用与退订在 `host/mux/broker.ts`（按身份引用计数、宽限期、
  `lastTtlMs`），上游生命周期在 `host/invest/hub/`（manifest 的 `stream` 切面）。
  浏览器只发语义 need（`price` / `bars` / `orderbook` / `quote-batch` …），
  页面内先按身份合并，再由 broker 折成一份上游（`client/mux/needs.ts`）。
- **回填与缺口**：`host/lake/scheduler.ts` 是**无队列**调度器 —— 每 tick 从事实
  （覆盖索引 + 尝试日志）重新派生 work，跑完立刻写回事实；退避、熔断窗口、
  发布配额令牌桶、缺口断言（`missing_data_checks.csv`）与完成/结算都在这一层。
  没有队列文件，也没有"已排但还没做"的半状态。
- **读单飞**：`host/feed/flight.ts`，键是规范化后的
  `(venue, ticker, timeframe, from, to, limit, session)`；命中计数只有 `RouterStats` 一处。

**质量检查**落在两处：上游数据折进 `Bar` 之前由 `normalizeBars` 去重/排序
（`host/feed/index.ts`）；覆盖层面的"乱序/重复/跳空"由湖的 `checks.ts` 与
`segments.ts` 判。复权因子不自洽、跨源时区错位这类**跨源**质量检查**还没有**。

### 4.2 实时入口（2026-11 现状）：唯一 WS `/dsh-invest/mux`

**浏览器与本机之间只有一条 WebSocket：`/dsh-invest/mux`**（`shared/mux/wire.ts` 的
`MUX_PATH`；服务端 `host/mux/server.ts`）。旧的 `/dsh-invest/market`、`/ws`、`/stream`、
`/detail/ws` **均已删除**，不要再按它们写集成。

- **kind 目录**（`KIND_IDS`）：`bars` / `orderbook` / `ticker` / `trades` / `markPrice` /
  `fundingRate` / `liquidations` / `bidsAsks`（行情八种）/ `balance` / `orders` /
  `positions` / `myTrades`（私有）/ `dataset` / `detail` / `exec-view` / `exec-journal`
  （执行会话）/ `quotes`。注册权只在核心：provider 的扩展点是 dataset，不是传输 kind
  （`host/mux/kinds/index.ts` 的文件头写了这条）。
- **三条不变量**：控制帧优先于数据帧；失败是帧（不断连接）；ack 先于数据
  （`host/mux/server.ts`）。行情身份里**含工作区**（`marketIdentity`）——
  不同工作区可以给同一 venue 配不同代理，共用上游会让一边看到另一边的数据。
- **行情上游**仍是 manifest 的 `stream` 切面（交易所 WS 优先）；没有 stream 切面的源
  退化成轮询（`host/feed/live.ts` 只剩这个"按间隔读 bars"的退化实现）。
- **HTTP 仍然在**：历史、目录、标的元数据、日历还是普通路由
  `GET /dsh-invest/data/:venue/{bars,calendar}`、`/catalog/*`、`/detail/*`、`/lake/*`；
  WS 只承载"持续变化"的那部分。
- **监控**：`/health.mux` 报 socket 数、订阅数、丢弃帧；`/health.stream` 是 Hub 的账本
  （topic/slot/上游/重连），两项都不是形容词而是计数。

**图表这一侧（2026-10 起，仍然有效）**：

- **控制器要显式传 `live: true`**（Vela 缺省 `false`：不传它既不订阅尾巴、指标也不跟
  tick 重跑，图停在下发那一刻）。推送经 mux 的 `bars` kind；**连不上 mux**（宿主没有
  `registerUpgrade`、中间层拦 WS）时，适配器自己回退 `getBars({limit:2})` 轮询，
  连上后自动停 —— 推送是加速，不是可用性的前提（`client/chart/market-stream.ts`）。
- **最新价能不能真的动，取决于 HostFeed 的两条细节**：
  1. **缺省窗口的 `to` 取到 bar 的最后一毫秒**，不是开盘时刻 —— 交易所把 `endTime`
     恰好吃在开盘上时**不含**那根（实测 Binance），于是窗口里最新的永远是上一根
     已收盘的 bar，图上根本没有形成中的蜡烛；
  2. **含形成中那根的窗口只缓存 1 秒**（已收盘窗口永久命中）。鉴于此前的键是"按
     bar 取整的窗口"，轮询会在整整一个周期里拿到同一份快照 —— 表现就是"最新价是
     静态的、`asOf` 却一直在走"。
- **往左翻历史要自己接住**：Vela 0.10.8 不会因为平移去取历史 —— 补历史只有
  `EngineOrchestrator.backfillHistory` 一处（`src/core/engine/EngineOrchestrator.ts:1035`），
  渲染器与交互层都不调 `loadRange`。控制器在视图贴到最老一根时把深度翻倍后下发
  `setMarket({ bars })`，走 Vela 的 depth-only 路径（不重载市场、不重跑指标、视图保持），
  更老的数据按块 prepend；到创世点（最老一根不再前移）就记住不再请求。适配器同时把
  `limit` 夹到路由的 5000 根上限 —— Vela 的补历史按 `CHUNK_BARS + 1` 根一块要
  （`CHUNK_BARS = 10_000`，即 10001 根；`:86`、`:1045`），原样发出去会被路由按
  `bad-args` 拒掉。
- **标的枚举也走宿主**：`GET /data/:venue/symbols?limit=&offset=` 由 HostFeed 去交易所
  取目录（Binance `exchangeInfo`、Coinbase `/products`、Hyperliquid `meta`）并缓存
  一小时，一页最多 2000 行、回 `{ symbols, total, offset, limit, nextOffset }`。
  预测市场的全量目录有十几万行，整份塞进一个响应会把页面拖死。
  浏览/搜索标的走 `/catalog/search`（宿主索引）；这条枚举路由只服务**按需求目录**的
  场景（预测市场的同事件 outcome、e2e 探针）。图表适配器**故意不实现** Vela 的
  `listSymbols` —— 那个名字会让 Vela 在 `registerProvider` 时就把整份目录拉下来建索引，
  而我们的标的一律带 `VENUE:` 前缀，索引只剩自动补全一个用途。选中一行写的是
  `BINANCE:BTCUSDT`（provider 名即前缀）。
- **标的元数据**：`GET /data/:venue/symbol?ticker=` 从**同一份**目录缓存里查
  （最小价格变动在解析目录时就抓好：Binance `PRICE_FILTER.tickSize`、Coinbase
  `quote_increment`、Hyperliquid `szDecimals`），不额外打上游。客户端据此实现
  `getSymbolInfo()`（`syminfo.*`、价格轴小数位）；宿主实现没有这个能力时回 404，
  引擎自己兜底 —— 「不知道精度」比「猜一个精度」好。
- **历史分页**：`getBarsProgressive` 从最新一页往回拉，每页 `onBatch` 一次累计快照
  （冷标的先画出最新一屏，再补历史）。`getCalendar` 对 24×7 的源返回整段开市；
  `resolveSymbolIcon` 是纯客户端的 Ledger CDN；`configure` 是空操作 —— 凭据、代理、
  限速都在宿主侧。
- **还没做的口径**：`range.session` 仍被忽略（内置源都是 24×7）；接股票/期货源时
  要同时补「路由的 session 参数」与真实的交易所日历。

## 5 · 归一化层：四条不可妥协的规则

1. **价格以不复权为准，复权因子单独存。**
   永远不落盘"复权后价格"——它是衍生物，存下来就再也无法随因子修订而重算。
   界面上显示复权价是**渲染期**的事。
2. **一切金额带币种，跨币种必须显式换汇。**
   汇率本身是一条 series（`venue` 之外的一个虚拟 instrument），有 as-of 语义。
3. **一切时间存 UTC epoch ms**，`venue` 的时区只用于日历与展示。
   交易日历是**一等数据**：时段、集合竞价、半日市、临时休市。
4. **缺失有语义，不要用 0 代替**：
   `no-trade`（停牌/无成交）≠ `volume = 0`；
   `not-covered`（数据源没有）≠ `null`（有源但该字段为空）。
   这三个在界面与回测里必须是三种不同的东西。

单位（股 vs 手、元 vs 分、成交量 vs 成交额）在契约层声明一次，
在归一化层统一到一种内部单位，**不做隐式换算**。

### 5.1 两条从参照项目上升为**核心规范**的约定

它们都来自第二轮评审（[10 §3.6](./10-reference-review.md)），而且都不是风格问题：

**① 横截面一律「等长 null 对齐」。**
`PanelResult.rows` 的长度与顺序**与请求的 `instrumentIds` 一致**，缺席的标的也占一行
（`bar: null` + `error` 说明原因）。反面做法是只返回有数据的行（ragged）——
那会把"这一格为什么空"从一个**可回答的问题**变成"这一行不存在"，而后者在界面上
只能渲染成空白，用户无法区分"没数据"与"加载失败"。等长对齐还消掉了消费方按 id
重新 join 的需要（那个 join 在有重复 id 或缺行时会静默出错）。
配套的类型约束是 `bar: Bar | null` 而不是 `bar?: Bar` —— **`null` 与 `0` 是两件事**。

**② 无未来函数的「游标」语义。**
"信号在第 i 根确认、在第 i+1 根成交"这条规则必须是一个**带 `asOf` 的迭代器**
（游标），而不是散落在每个函数里的一个 `pendingEntry` 布尔。
理由：散着写的时候，每加一个新指标/新执行器都会有人忘记那条规则，而漏一次的后果是
**回测结果变好**（偷看未来总是让曲线更漂亮），于是没人会去查。
游标把"你只能看到截至 T 已知的东西"变成**结构上做不到**，而不是"记得别这么做"。

## 6 · 服务层：查询、缓存、扇出

- **选源**：`host/invest/router.ts` 把一次目录/历史/报价读取折成**一个开放信封**；
  候选来自目录，K 线再经场景仲裁（`host/invest/scenes/` + `bars-selection.ts`，
  候选按**可互换分组**分面成 `bars:history:<plane>`：同一分组里的源要能回答同一批
  请求，分组由 provider 在 `history.caps.planes` 里声明，缺省是市场键；`synthetic`
  的源不进分组）。所有失败折成封闭码表
  `bad-args / not-covered / rate-limited / upstream-error / cancelled`；`stale` 是载荷标记，
  不是错误。
- **单飞（single-flight）**：`host/feed/flight.ts`，键是规范化后的
  `(venue, ticker, timeframe, from, to, limit, session)`；"同一个查询此刻打了几次上游"
  只有 `RouterStats` 一处能回答。
- **分级载体**：HostFeed 内存 LRU（热，进程内）→ 行情湖 Parquet（温，盘上、可回填）
  → `bars.sqlite`（滚动 20 000 根/序列，只在上游失败时读、不回填）→ 远端（冷）。
- **dataset / scene 的分级载体**：浏览器 IndexedDB（`dsh-invest:datasets`，页面重开先画
  上次的数据）→ reader 正缓存（内存，TTL = provider 的 `cacheTtlMs`，≥5s）→
  hub 的 `last`（内存，30s）→ `datasets.sqlite`（盘上，最后一次成功投递的数据，按
  `workspace + via + dataset + params` 与载荷版本存）→ 上游。
  新 topic 的第一个 sink 先拿到盘上那一份（标 `stale`），上游首份数据到了覆盖 —— 进程重启、
  换浏览器、上游退避时页面不再从骨架开始，也不会把旧值冒充成新值。
- **新鲜度信封**：成功是 `{ ok: true, data, asOf, stale? }`，失败是
  `{ ok: false, code, message }`（`DataResult`）。界面据此说"延迟/缓存于几分钟前"，
  而不是假装实时。
- **as-of 只有一个入口**（目标）：内部结构体不导出，只有 `query()` 返回裁剪后的结果。
  ⚠️ **现状只做了一半**：`asOf` 在信封上，行情是单时间（[U-03](#u-03)），
  **固定 `asOf` 的裁剪切面还不存在** —— 绕过它现在不需要特意做什么，因为还没有可绕过的东西。

### 6.1 只读取数面 `ctx.investReads`（2026-12）

事件提醒（`packages/dsh-invest-schedule`）不直接碰 provider、也不解析 instrument 串：
core 在 host 侧把两条既有读路折成同一份只读结果，作为 `ctx.investReads` 提供。

| 方法 | 底层 | 返回 |
|---|---|---|
| `dataset(id, params?, { workspace?, signal? })` | `host/invest/datasets/read.ts` 的 `DatasetReader.read` | `InvestReadResult<unknown>`：成功 `{ ok, data, asOf?, stale? }`，失败 `{ ok:false, code, message, retryable? }` |
| `detail(section, { venue, ticker, market?, locale?, limit?, cursor? }, { workspace?, signal? })` | `host/detail/service.ts` 的 `DetailService.read` | 同上；`not-covered` 原样保留 |
| `hasDataset(id)` / `hasDetail(section)` | 注册表投影 | 布尔；用于「这个部署有没有这个源」的降级判断 |

契约在 [`src/shared/invest/reads.ts`](../../packages/dsh-invest/src/shared/invest/reads.ts)，
实现是 [`src/host/invest/reads.ts`](../../packages/dsh-invest/src/host/invest/reads.ts)。
消费方只 `import type`，不 import provider、不拼 URL；失败是返回值而不是异常。

**这是 event-alert 的取数口，也是数据 sdk 卡以后的收口处。** 新消费方不要再
`fetch('/dsh-invest/datasets/...')` 或自己读 `detail` 路由；需要新的读能力时先扩
这个方法面，而不是在插件里长第二条取数链。注意它**不**做缓存：缓存、单飞、退避仍
分别归 `DatasetReader` 与 `DetailService`，否则同一份上游会被记两本账。

### 6.2 行情订阅面 `ctx.investMarketWatch`（2026-12）

价格预警要盯已收盘 K 线，但插件不能自己建 WS/轮询。core 把 `liveSourceFor(root)`
（manifest 流 → Hub，其余 → `liveRegistry` 共享轮询）与 `feed.bars` 折成 host 面：

| 方法 | 作用 |
|---|---|
| `supports({ venue, ticker, timeframe, session? }, { workspace? })` | 结构校验：周期有 Vela 写法、venue 已注册、caps 覆盖；永久失败在创建时就拒绝 |
| `read(subject, { workspace?, limit? })` | 一次只读；给 arm 播种/状态页，`stale` 的 bar 不能用来穿线 |
| `subscribe(subject, onEvent, { workspace?, signal? })` | 订阅 bar；`closed` 如实透传，轮询源恒 `false` |

周期只接受契约层 `1m / 5m / 15m / 30m / 60m`（日线要按 session 判收盘，v1 不做）。
`read`/`subscribe` 都按 `workspace ?? process.cwd()` 取 root，与 executor 盯盘、浏览器
推送共享同一条上游。契约在
[`src/shared/invest/market-watch.ts`](../../packages/dsh-invest/src/shared/invest/market-watch.ts)，
实现是 [`src/host/invest/market-watch.ts`](../../packages/dsh-invest/src/host/invest/market-watch.ts)。
消费方只 `import type`；失败是 `MarketWatchError` 或 `supports` 的返回值，不是静默空表。

### 6.3 预警事件流 `ctx.investAlertStream` 与 mux `alerts` kind（2026-12）

价格预警的命中/定义变化/状态转换不经过行情 bars：core 提供一条通用的
`ctx.investAlertStream`，schedule 负责 publish，mux 的 `alerts` kind 只订阅它：

| 面 | 作用 |
|---|---|
| `ctx.investAlertStream.publish({ type, alertId, at, payload })` | `hit` / `changed` / `status`；返回投递条数 |
| `ctx.investAlertStream.subscribe({ alertId? }, listener)` | 空 key = 全部；没有历史/补发 |
| mux kind `alerts` | `delivery: journal`；key `{ alertId? }`；同一 key 共用一条 broker ref |

agent 订阅走 executor session 已有的 `subscribe` action（`kind: 'alerts'`，
`key: { alertId? }`），由 `MuxSessionSubscriptions` 把帧折成 inject 投递；
浏览器走 `ctx.invest.alerts.subscribe`。价格预警页面直接合并事件里的
`view`/`status`/`hit`，首读之外不再发 HTTP，没有 10 秒轮询。事件日志仍是
`price_hits`，mux 不承担回放。

## 7 · 为什么这些决定是回测的前置条件

回测对数据层有三个硬要求。任何一个不满足，回测结果就是**假的**：

| 前视偏差来源 | 设计里的对策 | 现状（2026-11-27） |
|---|---|---|
| 用了事后才知道的成分/退市/上市 | §2 带 as-of 的 `Universe` | ❌ 未实现（`Universe` 仍是设计） |
| 用了事后修订的复权因子/财报 | §3 双时间 + §5 规则 1 | ❌ 未实现（[U-03](#u-03)；湖预留 `rev`/`kt` 恒 `-1`） |
| 用了当日收盘价在当时做出决策 | §6 as-of 裁剪的唯一入口 | ⚠️ 只有信封上的 `asOf` |

现状还有一条更要紧的事实：**核心的回测（`host/backtest/`）读的是工作区里的
CSV/JSONL**（`<workspace>/backtest/<name>/data/`，结果写 `result.json`），不经过
Router、湖或 mux。所以上面三条保证今天靠的是"用户给的输入文件 + 回测自己的游标"，
不是数据层。把回测接到数据面之前，这张表就是一张**待兑现的清单**，不是既成事实。

<a id="d-13"></a>
## 8 · 落盘位置与容量

> ⚠️ **口径变更（2026-10 裁定，2026-11-27 按代码核实）**：用户数据**不再**进
> `~/.dsh/storages/` 下的 storage domain —— 权威是**工作区目录 / 全局文件夹下的文件**
> （[15 §0.2](./15-cache-and-architecture.md)、[15 D-17](./15-cache-and-architecture.md#d-17)）。
> 旧的"四张表都进 domain"那行**已作废**，保留在 §3.4 作决策记录。
> 下面每个路径都能在代码里找到构造点。

| 路径 | 内容 | 可否删 |
|---|---|---|
| `<workspace>/.dsh/invest/watchlist.json`（+ `.bak`） | 工作区自选。原子写 + revision CAS + 坏文件不覆盖（`host/watchlist/store.ts`） | ❌ |
| `$DSH_HOME/invest/watchlist.json` | 全局自选（同一套 store，另一个根） | ❌ |
| `$DSH_HOME/invest/settings.json` | 数据源、交易所连接与账户派生配置（除 proxy 外） | ❌ |
| `<workspace>/.dsh/invest/settings.json` | 只留 proxy；首次读取时把旧的整份文件拆到全局 | ❌ |
| `<workspace>/.dsh/invest/charts/<slug>/chart.json` | 图库：一份图一个目录；`charts/index.json` 是可重建的索引 | ❌（索引 ✅） |
| `$DSH_HOME/invest/accounts.json` | 全机共享的账户集合（受管账户按 `connectionId` 指向全局连接） | ❌ |
| `<workspace>/.dsh/invest/{strategies,allocations}.json` | 策略、分配 | ❌ |
| `<workspace>/.dsh/invest/executor-sessions/<id>/` | 每个执行会话：`session.sqlite`、`checkpoint.json`、`result.json`、`position.csv`、`transaction.csv`、`events.jsonl`、`session.log` 等 | ❌ |
| `$DSH_HOME/invest/cache/bars.sqlite` | 行情滚动缓存（全局一份）：按 `(symbol,source,tf,t)` 保留最近 20 000 根。**写者是 live recorder，读路径只读、不回填**（I-09） | ✅（上游重拉） |
| `$DSH_HOME/invest/lake/` | 行情湖（全局一份）：`part-*.parquet` + `_state/invest.sqlite`（权威状态）+ `_cache/`（可重建索引/热表） | ⚠️ `_cache` ✅；part 可删但重建很贵；`_state` ❌ |
| `<workspace>/backtest/<name>/` | 回测：`spec.json`、`data/`、`result.json` | ❌（用户结果） |
| `$DSH_HOME/invest/selection.sqlite` | 场景选择样本、pin / 排除（`host/invest/scenes/stats.ts`） | ⚠️ 可删，pin 与学习结果会丢 |
| `$DSH_HOME/invest/{onboarding,profile}.json` | 引导状态与投资画像（全局，不随工作区） | ❌ |
| `$DSH_HOME/invest/cache/catalog.sqlite` | 标的目录索引（交易所的公开事实，全局一份） | ✅ |
| `<workspace>/.dsh/invest/client.log`、`$DSH_HOME/invest/logs/*.jsonl` | 浏览器 / host 诊断日志 | ✅ |

容量是**要设计的**，不是"硬盘很大"：全市场分钟线按年增长是 GB 级。
湖用**不可变 part + 压实**（`host/lake/compact.ts`、`sweep.ts`）来控总量，
part 按时间窗独立删除；采集只做"下载意图 / 订阅覆盖到的序列"，
默认 `perTick` 只发 3 个请求（`host/lake/scheduler.ts`）—— **不做全市场预拉**。

## 9 · 裁决与仍待裁决

**已裁决（并已落地）**

1. <a id="u-10"></a>**段文件格式** → **Parquet part + SQLite 索引**（不引自研二进制、
   也不是 sqlite 分片）。理由见 §3.2；代价是 `hyparquet` / `hyparquet-writer` 两个依赖
   与一套自己的覆盖/压实代码。
2. <a id="u-03"></a>**双时间的范围** → **v1 行情只做单时间 + 信封上的 `revision`**；
   Parquet 预留 `rev` / `kt` 两列。**事件类数据的真双时间仍未做**，所以这条只结了
   行情那一半（`src/shared/market/series.ts` 仍把这个决定写成"待裁"）。

**仍待裁**

3. <a id="u-15"></a>**汇率与多币种是否进 v1**：**未实现**。`fx` 只作为一个市场家族
   存在于身份枚举里（`MARKET_FAMILIES`），没有汇率 series，也没有跨币种组合净值换算。
   跨币种持仓今天只能按"各自币种分别呈现"。

## 10 · 按工作区分区（2026-11-27 按代码核实）

> 你的裁定仍然成立：**每个工作区可以有独立的数据源、dashboard 状态等等。**
> 它把数据面从"一层"变成"两轴"：**工作区（数据边界）× 作用域（视图）**。
> 载体已经从 storage domain 换成**工作区目录**（[15 D-17](./15-cache-and-architecture.md#d-17)），
> 下面逐条按现在的代码写"哪些实现的是哪一半"。

### 10.1 四条强制后果

**① 数据源与行情缓存按工作区实例化（已落地）。**
不是"每工作区一份注册表"（`ctx.invest` 的注册表仍是一份进程级的），而是**每工作区一份取数栈**：
`settings` 按根缓存（`host/settings/runtime.ts` 的 `stores` / `feeds` 两个 Map 都以
`root` 为键）、`HostFeed` 按根重建、`bars.sqlite` 按 `<workspace>/.dsh/invest/cache` 分开。
所以"A 工作区配的源在 B 工作区生效"在**设置层**不会发生。

**② ★ 缓存绝不能跨工作区命中（已落地，且是三处键）。** 这条比①更硬，而且**错了不会报错**：
A 工作区的自建源可能指向 `~/a/bars.csv`，B 工作区指向 `~/b/bars.csv`，两者**标的与频率完全相同**。
如果缓存键只是 `venue|requestKey|rangeKey`，B 工作区的请求会命中 A 工作区的数据 ——
数字都对、格式都对、**只是来自另一个项目**。现在的三处键都带工作区/根：

| 层 | 分区方式 | 代码 |
|---|---|---|
| 行情推送（mux） | 身份里含 `workspace` | `host/mux/kinds/market.ts` 的 `marketIdentity` |
| dataset / scene 推送 | topic 键 `workspace\0via\0dataset\0canonicalParams` | `shared/invest/dataset.ts` 的 `datasetTopicKey` |
| 实时订阅注册表 | 键含 `root` | `host/feed/live-registry.ts` 的 `LiveKey` |
| 盘上缓存 | 按 `<workspace>/.dsh/invest/cache` 分实例 | `src/index.ts` 的 `barsCacheFor` |

**③ 「全部工作区」不是空工作区，也不是聚合视图 —— 现状是一份独立文件。**
设计说 `global` scope 要扇出到多个工作区再聚合；**今天没有这条聚合**。
全局自选是 `$DSH_HOME/invest/watchlist.json` 的**另一份文档**（`watchlistStoreFor`
按 `scope.kind` 选根），不是各工作区的并集。所以"全局"与"工作区"在这里是
**两个数据边界**，不是"一个视图看全部"。要改成聚合视图，得另做（见 10.3）。

**④ 存储不再靠记录键分区（已作废）。**
domain 时代只能"一个 domain + 记录键前缀"，那条约束随 D-17 一起失效：
现在删一个工作区就是删它的目录（`<workspace>/.dsh/invest/`），
工作区之间**可以各自演进文件版本**（每个文件的 `schemaVersion` 是自己的事）。

### 10.2 缺失的槽位：`global` 记录

> ⚠️ **已作废（2026-10）**：`INVEST_DOMAIN` 整体退役、用户数据改存文件，所以「补 `global` 槽位」
> **不再需要**。理由见 [15 A.8.3](./15-cache-and-architecture.md#a83--对-05-102-的处置那条补-global-槽位已作废)；
> 下面保留原文作决策记录。

宿主的 `defineDomain` **支持 `global`**（`storage/storage-domain/src/spec.ts:34-72` 的 `DomainSpec.global`），
宿主自己的工作区 domain 就是"**一个 global 单例 + 每工作区一条表记录**"：

```ts
defineDomain({
  name: 'workspace', version: 2,
  global: { schema: workspaceDomainState, initial: {…} },     // workspaceIds 权威顺序 + 归档集 + 置顶集
  tables: { workspaces: domainTable<WorkspaceId, WorkspaceRecord>(workspaceRecord) },
})
```

我们的 `INVEST_DOMAIN` **没有声明这个槽位**，当时要补 —— 它要装的是**注册表级**状态
（不是"某个工作区的数据"，而是"这些工作区之间的关系"）。注意宿主**已经**自己存了工作区顺序
（`workspaceIds`），所以**我们不要复制一份顺序** —— 那会成为第二个真源，且必然漂移。
（这条"不要第二份真源"的判据在文件时代同样有效：全局文件只装**确实不属于任何工作区**的东西。）

### 10.3 聚合视图要逐项定义（设计稿，未实现）

"全部工作区"是产品要求，但**聚合语义必须逐项写下来**，否则实现时会各写各的。
**下面这张表今天没有消费者**：没有跨工作区扇出的服务面，也没有聚合端点。

| 内容 | 跨工作区怎么合 |
|---|---|
| 自选 | **合并 + 去重**，并标明来源工作区（否则"这只票是谁的"说不清） |
| 持仓 / 组合 | **合并**，但**不能合并同一标的的成本**（两个工作区里的 600519 是两笔独立的持仓） |
| 行情 | 取**任一可用源**；若同一标的有多个源，按确定性规则选（不能按迭代顺序） |
| 数据源健康 | **逐工作区**呈现，不聚合（"哪个源坏了"是工作区级的事实） |
| tab 列表 | **不聚合**：`全部工作区` 有**它自己的** tab 列表（见 [04 §2.3](./04-window-manager.md)） |
| 未分组会话 | **不进聚合**：它没有工作区，那是"没有归属"而不是"所有工作区" |

最后两行是这个设计的边界：**`global` 是"全部工作区"，不是"没有工作区"。**
现状与这条边界相反（10.1 ③），所以实现聚合视图时**先要决定全局自选是否改成聚合**；
在那之前，全局文件与工作区文件是两份并列的权威，不要当成一个视图的两种入口。

### 10.4 与 `providerConfig` 的关系（回到 [12](./12-user-data.md)）

数据源是工作区的属性，不是用户的属性 —— 这条结论不变，但**已经没有 `providerConfig` 表**：
provider 的配置由 provider 自己实现（`ctx.invest.provideProviderConfig`），核心只把它投影成
`/dsh-invest/provider-config` 与 `provider.list/configure` 动作；读取多一层工作区 `.env`
（**工作区 `.env` > 启动环境 > 全局凭据域**），保存永远写全局凭据域
（[06 §6.8](./06-plugin-contract.md#68--凭据与提供商配置provider-自己读写)）。
所以"按工作区分区"落在**读取时传入的 `workspaceRoot`** 上，而不是记录键。
