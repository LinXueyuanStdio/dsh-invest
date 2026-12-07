# 12 · 用户数据：认识论分类，以及它们现在的落点

> 这份文件回答两个问题：**为什么按"这份数据是谁说的、能不能被推翻"来分类**，
> 以及**这些数据现在落在哪**。
> 落点按 **2026-11-27** 的代码核实：`INVEST_DOMAIN` 已决定整体退役
> （[15 D-17](./15-cache-and-architecture.md#d-17)），权威是**工作区 / 全局文件夹下的文件**。
> [05 §3.4](./05-data.md) 里的"一个 domain、四张表"是 storage-domain 时代的**设计记录**，
> 不是现状；本文 §2 逐类给现在的载体。

## 1 · 依据不是"页面清单"，而是**认识论分类**

先说清楚这份依据**不是**什么。它**不是**"把界面上的东西列一遍，每样建一张表"——
那种做法会立刻产出十几张表（自选、持仓、成交、委托、资金、资讯、图表配置、指标、
画布…），而且每加一个界面就要加一张表，边界永远说不清。

真正在用的判据是三个问题：

1. **这份数据是谁说的？**（用户 / 我们算的 / 外部世界）
2. **它能不能被推翻？**（随时可改 / 只能追加 / 会被下一次对账推翻）
3. **如果没有它，会出什么错？**（错得看得见，还是错得没人知道）

这三个问题的答案把数据分成四类，而**四类恰好对应四种写模式**。
**分类仍然成立，但"一类 = 一张表"已经不成立**：四类现在分别落在文件、provider 自己的存储、
执行会话台账与对账事件里。

### 四条要求 → 四类数据（曾经的"四张表"）

| 要求（来自哪条决定） | 推出的类别 | 现在的载体（2026-11-27） |
|---|---|---|
| **自选是这件产品的重点**（你原话） | 用户的**意图** | `<workspace>/.dsh/invest/watchlist.json` 与 `$DSH_HOME/invest/watchlist.json`（同一套 store） |
| 数据源 **C = 用户自建 HTTP/文件源**（[D-02](./05-data.md#d-02)） | 用户的**配置** | provider 自己的存储，经 `ctx.invest.provideProviderConfig` 投影；凭据在官方凭据域 / 工作区 `.env`。⚠️ C 类源本身**未落地**（[05 §4](./05-data.md#d-02)） |
| 信任模型 **T3 才能实盘**，而实盘的前提是有一本账（[07](./07-trust-and-roadmap.md)） | 已发生的**事实** | 执行会话目录的 `transaction.csv`（一行一单）+ `events.jsonl` / `audit.jsonl`（追加） |
| **持仓必须可对账**（nautilus 的实证，见 §3） | **外部世界的说法** | 对账时拉取的场所快照（`reconcile/snapshot` 事件）+ 差额报告；**不是一张独立表** |

### 四类 × 三个判据

| 类别 | 谁说的 | 能不能被推翻 | 写模式 | 不加它会怎样 |
|---|---|---|---|---|
| **意图**（自选） | **用户** | 随时可改 | 整份文件的原子替换 + revision CAS | 产品没有入口 —— 用户点名的重点直接缺失 |
| **配置**（数据源） | **用户** | 随时可改 | provider 自己实现；核心只投影 | 需要 Key 的源无法配置 |
| **事实**（成交/订单） | **已发生的事实** | **不可改**，只能追加或冲正 | `events.jsonl` 追加；`transaction.csv` 一行一单、只改状态列 | 账错了**且没人能发现**：持仓与盈亏都算得出来，但没有任何东西能证明它们 |
| **外部说法**（场所持仓） | **外部世界（券商）的说法** | 会被下一次对账推翻 | 对账时现拉，落成 `reconcile/*` 事件 | 对账差异永远无法被表达（见 §3） |

规律：**越往下，越不可改、越需要留痕。** 所以"事实"是唯一只追加的那一类，
而"外部说法"是唯一"与我们的计算可能冲突"的那一类。

## 2 · 逐类论证（含现在的载体）

### 2.1 自选 —— 用户的**意图**

- **为什么必须有**：它是你明确点名的重点（"重要的部分是自选"）。一个投资插件没有自选，
  等于一个编辑器没有文件列表。
- **为什么是"意图"而不是"行情"**：它存的是 `instrumentId` + 分组/排序 + 备注，
  **绝不存价格**。价格是数据面的事（[05](./05-data.md)），存进来就会立刻面对
  "谁负责刷新它、过期了算什么"这一串问题。
- **现在的载体（2026-11-27）**：`watchlist.json` 文件，不是表。
  工作区一份 `<workspace>/.dsh/invest/watchlist.json`，全局一份
  `$DSH_HOME/invest/watchlist.json`，由**核心**持有（`host/watchlist/store.ts`）：
  原子写（tmp → fsync → rename）、原子备份（`.bak`）、提交前按 `revision` 重读做 CAS、
  **坏文件永不覆盖**（主文件一坏，本次进程拒绝任何提交；恢复入口是用户修好文件后再点重试）。
  子插件只能通过 `ctx.invest.watchlist` 加列/动作/详情页，拿不到第二份数据。
- **分区**：按工作区；**全局是一份独立的文件，不是各工作区的并集**
  （[05 §10.1 ③](./05-data.md)）。

### 2.2 provider 配置 —— 用户的**配置**

- **为什么必须有**：C 类数据源是"用户自建的 HTTP/文件源"（[D-02](./05-data.md#d-02) 的 B+C 方案）。
  ⚠️ **C 类本身仍未落地**：`host/providers/user-file.ts` 有一份 CSV 读取实现，但 `apply`
  不接线（[05 §4](./05-data.md#d-02)）。今天能配的是 provider 包的 Key / 端点。
- **现在的载体（2026-11-27）**：**没有 `providerConfig` 表**。配置由 provider 自己实现，
  经 `ctx.invest.provideProviderConfig({ id, label, fields, read, write })` 注册，
  核心只把它投影成 `/dsh-invest/provider-config` 与 `provider.list/configure` 动作
  （`shared/provider-config.ts`、`host/invest/provider-config.ts`）。
- ⚠️ **秘密本身不进核心文件。** 读取顺序是 **工作区 `.env` > 启动环境 > 全局凭据域**，
  保存永远写全局凭据域（`host/trading/workspace-credentials.ts`、`host/trading/credentials.ts`）。
  这条不是洁癖：我们的文件是**明文可读的**，把 token 写进去等于把它写进一个
  任何插件、任何备份都可能读到的地方。
- **分区**：按工作区 —— 落在**读取时传入的 `workspaceRoot`**（`read(workspaceRoot?)` /
  `write(values, workspaceRoot?)`），不再靠记录键。

### 2.2.1 账户与交易所连接 —— 全机共享的**配置**

账户（`accounts.json`）与交易所连接（`settings.json` 的 `exchanges` / `exchangeSources`）
是全机的：连接过 Binance 之后，任何工作区看到的都是同一批受管账户。落点：

- `$DSH_HOME/invest/accounts.json`
- `$DSH_HOME/invest/settings.json`（`general` / `replay` / `builtins` / `custom` /
  `exchanges` / `exchangeSources`；**不写 proxy**）
- `<workspace>/.dsh/invest/settings.json` 只留 `proxy`

首次读取时把旧的整份工作区 `settings.json` 拆开：非 proxy 字段进全局（仅当全局文件
尚不存在），proxy 写回工作区，旧文件改名 `.bak`。当前工作区的 `accounts.json` 也只在
全局文件不存在时迁入，原文件改名 `.bak`。策略、归因与执行会话仍是工作区级。

工作区根恰是 `$DSH_HOME` 的父目录时（把家目录当工作区，而 `DSH_HOME=~/.dsh`），
上面两个文件是**同一个文件**。拆分存储对真实路径做判定，命中时退回单文件读写；
否则「先写完整设置、再写只有 proxy 的一份」会把 `exchanges` / `exchangeSources` 冲掉。

### 2.3 成交与订单 —— 已发生的**事实**

- **为什么必须有**：持仓与盈亏**必须是算出来的**（nautilus：`Portfolio` "Maintains
  **derived** account and position state"）。要算，就得有输入；输入就是成交。
- **现在的载体（2026-11-27）**：执行会话目录
  `<workspace>/.dsh/invest/executor-sessions/<id>/`，四类流水各有自己的写模式
  （`host/trading/journal.ts` 的文件头逐字写了这条）：
  - `events.jsonl` / `audit.jsonl`：**append-only**，每次追加都 fsync；
  - `transaction.csv`：**一行一单**（订单状态变化时重写该行，而不是追加中间态）；
  - `position.csv`：持仓快照**追加**（权益由读侧按当时价格重算，不存权益曲线）。
- **"只追加"这条硬约束现在怎么落**：事实的不可改靠**事件流 + 订单台账** ——
  已成交的事实不会因为用户改配置而变化；纠正它的方向是**追加**一条反向记录或一条对账处置，
  而不是把原来那一行改掉。改原记录的后果是"账平了，但没人知道它曾经不平"。
  ⚠️ 今天代码里**没有**专门的"冲正"入口：能被改的是 `transaction.csv` 的订单行状态，
  对账处置写成 `reconcile/*` 事件（`host/trading/executor-session-reconcile.ts`）。
- **订单意图不是另一张表**：`intent` / `partial` / `unknown` 是执行会话事件流的一等状态
  （`host/trading/order-state.ts` 的 `OrderStatus` 从流水折出来，**没有第二份持久化**）。
  §5 原先"还缺一张订单意图表"的缺口因此已有表示，只是形态是事件流。

### 2.4 场所持仓 —— 外部世界的**说法**

- **为什么它不能被成交推出来而省掉**：这是四类里**唯一容易被人主张合并掉的**，
  所以论证要写足（§3）。
- **现在的载体（2026-11-27）**：**没有 `holdings` 表**。对账时按需向交易所拉一份快照
  （`snapshot?` / `reconcile` / `openOrders`），把场所侧的订单、持仓、余额作为
  `reconcile/snapshot` 事件追加进该执行会话的事件流；差异按 policy 逐条给处置
  （`host/trading/executor-session-reconcile.ts`）。
- **按事件留历史，不覆盖**：所以"三个月前那笔对账差异"仍能查到（它在 `events.jsonl` 里）。

## 3 · 为什么"持仓"必须与"成交"分开（这份文件最重要的一节）

如果持仓只能由成交推出，会遇到三件事，每一件都足够推翻"合并掉它"的想法：

**① 外部活动存在。** nautilus 的实盘文档专列一节讲这个：交易所的回报里会出现
**不是本系统下的单**（它们用 `VENUE` tag 标记"在别处下的单"、用 `RECONCILIATION` tag
标记"为了对齐差异而合成的单"）。你的持仓可能来自别处 —— 手机 App、券商的网页、另一个系统。

**② 对账是常态，不是异常。** 同一份文档：启动时与运行中都要反复把本地状态对齐到交易所回报。
对账这件事**要求"我们的数"与"他们的数"同时存在**；合并成一张表的那一刻，对账就没有对象了。

**③ 导入是第一天就会发生的功能。** 用户第一次打开这个插件时，手上已经有持仓了。
我们不可能要求他把历史成交一笔笔补进来 —— 只能让他导入一份对账单。

所以"场所持仓"的语义是**"外部世界在某时刻的说法"**，而派生持仓是"我们根据成交算出的数"。
两者**并存**，差异**显式呈现**（这正是 [07](./07-trust-and-roadmap.md) T3 里对账那一条的落点）。

⚠️ **命名（2026-10，2026-11 按代码复核）**：本文这一节里的"场所持仓"指**交易所快照**；
我方派生持仓叫 `position`。两者不是同一份数据的两个写法 —— 前者是外部事实
（对账事件 `reconcile/snapshot` 里的快照），后者是缓存（`position.csv` + 由成交重算）。
组合视图同时给出两者与差额，见 [18 §4.7](./18-domain-relations.md)。

## 4 · 参照项目的证据

| 结论 | 出处 |
|---|---|
| 持仓与账户是**派生**状态，不是被存下来的真源 | nautilus `Portfolio`："Maintains **derived** account and position state"；`risk → portfolio` 依赖边 |
| ⚠️ **v2 改写**：事件存储才是**持久权威**，Cache 只是**写穿投影**（"the cache is a write-through projection, **not the source of truth**"，`docs/concepts/event_sourcing.md:9-10`）—— 我先前引的是旧口径 | 教训同 §3：**引用一个项目的"真源"时，要引它版本的当前说法** |
| 外部活动与对账是**必须有表示**的一等概念 | nautilus 实盘文档：`VENUE` / `RECONCILIATION` tag；`OrderRejected.reconciliation` 字段；`generate_mass_status` 等对账钩子 |
| 用户配置要显式给"零费率基线"这类**显式缺省**，不能靠"没配就是 0" | nautilus 回测文档："Fees belong to the venue configuration, not to instruments. Each venue needs an explicit `fee_model`, including an explicit zero-rate model" |
| 快照 + 时间线**双写**（同一份东西既要"现在是多少"也要"怎么变成现在这样"） | `stock-research-system` 评审（[10 §2](./10-reference-review.md)）。⚠️ 我曾在会话里把它记成 dsh-quant 的，**是错的** —— 2026-10 复审确认 dsh-quant 里没有这个概念（见 [10 §3.0](./10-reference-review.md)） |

最后一条值得单独说：场所快照（"现在是什么"）与成交时间线（"怎么变成这样的"）的关系
正是"双写"的一个实例 —— **不是冗余，而是回答两个不同的问题**。

<a id="u-20"></a>
## 5 · 依据不足的地方：我们已经知道**还缺**什么（2026-11-27 复核）

这一节是这份文件存在的第二个理由。上面四类是按"认识论分类"推出来的，
但架构澄清**暴露了五类没有现成归宿的状态**。逐条按现在的代码复核：

| 缺的 | 为什么必须有 | 状态（2026-11-27） |
|---|---|---|
| **tab / 页面布局（按工作区）** | 这是**最高频**的一份状态："我上次在这个项目里开了哪些 tab"。不同工作区各有一份 | ⚠️ **仍未落盘**：页面栈（`ctx.invest.pages`）只在内存里，窗口几何也没有持久化；只有一级导航的顺序/显隐进了 `localStorage`（`dsh-invest:nav:v1`）。现状见 [13](./13-layout-state.md)：布局尚未落盘 |
| **dashboard 状态（按工作区）** | 哪些 widget、时间范围、绑定标的 | 无。倾向与页面布局同一份状态（生命周期一样），仍未定 |
| **订单意图 + `unknown` 状态** | nautilus 的实盘实证：命令可能"已到交易所但结果不知道"，本地终态**不等于**交易所确认；只记成交会给系统**错误的确定感** | ✅ **已有表示，但不是一个表**：`intent` / `partial` / `unknown` 是执行会话事件流的一等状态，由 `host/trading/order-state.ts` 折出（论证见 [11 §2.1](./11-layering.md)） |
| **回测记录** | 这是**第六类**：既不是意图也不是事实，而是"**我试过什么、结果如何**" | ✅ **已落地为工作区文件**：`<workspace>/backtest/<name>/{spec.json,data/,result.json}`（`host/backtest/`），没有索引表、也没有"可插拔结果存储"端口 —— 早先"domain 装索引 + 外部产物"的决定随 D-17 一起作废 |
| ⚠️ **回测成交不进账本** | 回测成交是**模拟的**，与真实成交（"已发生的事实"）**认识论地位相反**：前者可以随手重跑覆盖，后者不可改。混在一起会让"这本账能不能信"失去答案 | ✅ 物理上已经分开：回测结果在 `backtest/`，账本在 `executor-sessions/`。见 [14 §9.4](./14-backtest.md) |
| **"已确认空" vs "还没取"** | nautilus v2 把这两件事**分开**：缺口是独立 API，并用 `record_empty_coverage` 记录"已确认空"区间 | ✅ **湖那一层已落地**：覆盖解析器区分 `missing` / `unknown` / `verified-empty`，人工断言写 `<venue>/<marketType>/missing_data_checks.csv`（`host/lake/checks.ts`、`coverage.ts`）。⚠️ **但 `PanelResult` / bars 信封仍表达不了这个区分**，消费者只看到 `bar: null` |
| **工作区级注册表状态**（顺序 / 归档 / 固定） | 左上角下拉框的**顺序**是权威数据 | ✅ **不需要我们存**：宿主的工作区 domain 已经权威地存了顺序；复制一份会成为第二真源（[15 A.8.2 候选 B](./15-cache-and-architecture.md#a82-两个留用候选的逐条评估都不建议)）。`INVEST_DOMAIN` 已**决定**退役（D-17；实现未完全撤除，见 [05 §3.4](./05-data.md)），不用再补 `global` 槽位 |

另外两处"有位置但还没定"的：

- **证据/引用层**（**`stock-research-system`** 的 `SourceRef` / `AcquisitionPath` / `Evidence`（[10 §2](./10-reference-review.md)）—— ⚠️ 同上，我曾在会话里误记为 dsh-quant 的），可信度独立于
  LLM 自评）：它是**数据面**的东西（一条行情/资讯的来源与可信度），所以位置在 [05](./05-data.md)，
  不在用户数据里 —— 但"用户对某条证据的采纳/否定"是用户数据，那一半还没设计。
- **工作区删除**：文件时代它已经简单了 —— 删一个工作区就是删 `<workspace>/.dsh/invest/`。
  但**全局文件夹里的数据不会因此变小**（全局自选、引导画像、`selection.sqlite` 里的 pin），
  所以需要一条"清理孤儿"的路径（[15 A.7.2 代价 4](./15-cache-and-architecture.md#a72-已裁定的落点全局文件夹下的一个文件)）。

### 5.1 历史：storage domain 的三条形状约束（已逐条取证，随 D-17 退役）

> 这一段是 storage-domain 时代的取证记录，保留是因为它解释了"为什么文件实现要自己补
> 原子写 / 版本与迁移 / 健康三态"（[15 A.9](./15-cache-and-architecture.md#a9-四条我们得自己补的能力domain-白给文件不给)）。
> **它不再是现行约束**：`INVEST_DOMAIN` 已决定整体退役，用户数据不写 domain。

| 约束 | 事实 | 出处 |
|---|---|---|
| `layout` 缺省是 **`single`**（整个 unit 一个 JSON 文档，落在 `~/.dsh/storages/<name>.json`） | `per-record` 是为"记录大、稀疏、可单独丢弃"的 unit 准备的，且它**按记录**做版本检查 | `storage/storage-domain/src/spec.ts:34-50`；`storage/storage-json/src/single-unit.ts:22-34`、`src/index.ts:71-75` |
| **`global` 与 `tables` 可以并存** | 宿主的工作区 domain 就是 `global`（顺序/归档/置顶/未完成变更标记）+ `tables.workspaces` | `workspace/workspace/src/spec.ts:57-84` |
| 还有两个我们没用的槽位 | `compatibleVersions`（旧版本记录仍可读）与 `invalidRecords: 'backup-and-skip'`（**为"可丢弃的派生数据"准备的**：坏记录备份后跳过，而不是让整个 domain 打不开） | 同 `DomainSpec`：`:44-56` |

第三条值得单独想一下：当时的四张表**都不是**派生数据（它们是用户数据），所以**不该**用
`backup-and-skip` —— 坏记录应该让人知道，而不是被静默跳过。这条纪律**在文件实现里延续**：
`watchlist.json` / `chart.json` 的坏文件都**不覆盖**、并把原因说到界面上
（`host/watchlist/store.ts` 的四条纪律），正是同一个判断。

## 6 · 明确**不进**用户数据的

| 不进的东西 | 归属 | 理由 |
|---|---|---|
| 密钥、token、券商密码 | 官方凭据域 / 工作区 `.env`（provider 自己的存储只留引用） | 我们的文件是**明文可读的** |
| 行情、K 线、成交明细、财报 | **数据面**（[05](./05-data.md)），有 provider、有缓存、有湖 | 它们是"世界的状态"，不是"用户的意图" |
| 派生量（持仓盈亏、绩效、指标） | **算出来的，不存** | 存了就要面对"它和输入不一致时信谁"——答案永远该是"重算" |
| 布局的**像素值**之外的 UI 偏好（主题、语言） | 宿主偏好（`configForms` volatile 字段） | 它们不属于某个工作区，也不该被备份/同步到别的工作区 |
| 一级导航的顺序与显隐 | 浏览器 `localStorage`（键 `dsh-invest:nav:v1`） | UI 编排而不是用户数据；不属于某个工作区/账号，清缓存即丢（[13](./13-layout-state.md)） |

最后一条与 provider 配置形成对照：**偏好是"这台机器上的我"，provider 配置是
"这个工作区里的我"。** 混在一起会导致"我换个项目，数据源跟着变了"或者反过来
"我换个项目，主题没跟着变"。

---

**一句话总结这份依据**：分类不是按界面切的，是按**"这份数据是谁说的、能不能被推翻"**切的。
按这条判据自查（2026-11-27）：**订单意图、回测记录、"已确认空"、工作区注册表状态**都已经有了
归宿；**还缺的是 tab/页面布局的落盘**（现状见 [13](./13-layout-state.md)），以及
**`PanelResult` 那一层对"已确认空 / 还没取"的表达**。它们都记在 §5，不假装已经齐了。
