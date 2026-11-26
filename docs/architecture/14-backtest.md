# 14 · 回测引擎（设计稿：`dsh-invest-backtest`）

> ## 现状校正（2026-11-27）
>
> **本文标题里的 `dsh-invest-backtest` 包不存在，`ctx.backtest` 服务面也不存在。**
> 当前的回测是**核心里的 host 动作 + 一份引擎注册表**，paper/live 是另一条（已落地的）执行链：
>
> | 职责 | 当前的实现 |
> |---|---|
> | 工作区文件回测 | host 动作 `backtest.run` / `backtest.engines` / `backtest.estimate`（接线 `src/index.ts:4892-4981`）；执行体 `src/host/backtest/index.ts` 读 `<workspace>/backtest/<name>/spec.json` 与 `data/` 下的 `.csv` / `.jsonl`，调 **Pine 指标引擎**算信号，写确定性 `result.json`，并尽力把摘要追加进 `chart.json.reports[]` |
> | 回测引擎注册面 | `ctx.investBacktestEngines`（`src/host/backtest/engines.ts` + 契约 `src/shared/backtest/engines.ts`；提供点 `src/index.ts:2776-2786`）；内置 `builtin:simple` 只覆盖**已注册的 venue** |
> | 回测执行会话 | `execution.kind === 'backtest'`（`shared/trading/types.ts`）；`POST /trading/backtest/sessions` 把引擎结果落成一条**建出来即 `stopped`** 的 Executor Session（`host/trading/runtime.ts:1735-1796`），不占账户，账本归属 `sim:<id>` |
> | paper / live 执行 | `host/trading/`（执行器注册表、订单门、风控、审批、订单与持仓台账、执行会话、`audit.jsonl`）+ `packages/core` / `packages/session` / `packages/api` 的执行器内核包（`packages/client` 是对应的浏览器半）+ provider 的 `execution` 切面（`shared/invest/manifest.ts:352-384`） |
>
> 所以：
> - **独立回测引擎包、`ctx.backtest`、§5 的 12 个注册面、§9 的 `backtestRuns` 表、§6 的 `ctx.jobs` 生命周期、§10 的席位**，全部是**设计稿**（未落地）。
> - §0–§16 保留，作为那份设计稿的参考：nautilus 对照、防前视论证、确定性、生命周期都仍有价值。但凡是"包已存在 / 服务已注册 / 表已建"的表述，一律按"**未落地**"读；下文关键处也逐条点明。
> - **当前实现没有 as-of 裁剪**：它把 `data/` 里的文件整份读入再跑脚本，所以 §4 的防前视论证是**目标**，不是现状。
> - `U-18`（`paper` / `live` 由谁实现）已定：**paper 是核心内置的模拟执行器，testnet/live 由 provider 的 `execution` 切面提供**（`host/trading/executors.ts:1-8`）。`D-05`（回测引擎是独立子插件）的**形态**被现状取代，但其"能力要有位子"的判据仍成立。

> 这份文件是 [11 §4](./11-layering.md) 「回测引擎」那一行的**设计稿细化**：
> 把「跑一次回测」需要的组件、契约、扩展点、生命周期、落盘与验收写到**照着敲代码**的粒度。
> （当前代码只实现了其中极小的一个子集，见文首校正与 §3.1 的现状对照。）
>
> **不重新论证的三条前提**（设计前提；第一条的**形态**已被现状取代 —— 现在没有
> `dsh-invest-backtest` 这一级，见上。冲突时仍以它们描述的**边界**为准，不以包名为准）：
> - **层级**：回测引擎是**第二个插件层级**（`dsh-invest` 核心 → `dsh-invest-backtest` → `dsh-invest-ai-trader`），
>   见 [11 §3](./11-layering.md) 与 [02 §2.5](./02-repo.md)。[02](./02-repo.md) 的树把它标成
>   「**二级**」、[11](./11-layering.md) 的树把它画在核心的**第一层子插件**那一格 ——
>   **两处说的是同一件事**（"二级" = 核心之下第一级），本文两个写法都出现时按此理解。
> - **交易环节的形状**：一套策略 × 三种执行器（backtest / paper / live），
>   见 [11 §2](./11-layering.md)。
> - **决策**：`D-05`（回测引擎是子插件，[11 §3](./11-layering.md#d-05)）、
>   `D-12`（三段生命周期，[11 §1](./11-layering.md#d-12)）、
>   `U-11`（已定：两个 `@deepseek-ai/dsh-client-ui-*` peer，[COMPATIBILITY §1](../../COMPATIBILITY.md#u-11)）、
>   `U-18`（`paper`/`live` 由谁实现，[11 §8](./11-layering.md#u-18)）、
>   `U-19`（策略载体：先做数据，[11 §8](./11-layering.md#u-19)）。
>
> **这一篇有一处必须偏离参照项目，而且理由不是口味**：nautilus 一个进程**只能跑一个回测**
> （§7.2）；我们**按工作区一个插件实例**，因此能并发跑多个工作区的回测。差异清单见 [§13](#13--与既有文档的差异)。

## 0 · 取材约定与术语

下文用短名引用取证源。**短名 → 完整路径**（凡「抄来的机制」都给短名 + 行号，按此表还原）：

| 短名 | 完整路径 | 是什么 |
|---|---|---|
| `nt/backtest-config.rs` | `references/nautilus_trader/crates/backtest/src/config.rs` | `BacktestRunConfig` / `BacktestVenueConfig` / `BacktestDataConfig` / `BacktestEngineConfig` |
| `nt/backtest-engine.rs` | `references/nautilus_trader/crates/backtest/src/engine.rs` | `BacktestEngine` 与主循环（4591 行） |
| `nt/backtest-node.rs` | `references/nautilus_trader/crates/backtest/src/node.rs` | `BacktestNode`（批量与流式装载） |
| `nt/backtest-exchange.rs` | `references/nautilus_trader/crates/backtest/src/exchange.rs` | `SimulatedExchange`（撮合引擎的宿主） |
| `nt/backtest-exec-client.rs` | `references/nautilus_trader/crates/backtest/src/execution_client.rs` | `BacktestExecutionClient` |
| `nt/backtest-data-client.rs` | `references/nautilus_trader/crates/backtest/src/data_client.rs` | `BacktestDataClient` |
| `nt/backtest-result.rs` | `references/nautilus_trader/crates/backtest/src/result.rs` | `BacktestResult` 与 `CanonicalBacktestResult` |
| `nt/backtest-data-iterator.rs` | `references/nautilus_trader/crates/backtest/src/data_iterator.rs` | 回测的 `BacktestDataIterator`（薄封装） |
| `nt/data-iterator.rs` | `references/nautilus_trader/crates/data/src/replay/iterator.rs` | **真正的排序与 tie-break 都在这里** |
| `nt/matching-engine.rs` | `references/nautilus_trader/crates/execution/src/matching_engine/mod.rs` | `OrderMatchingEngine` |
| `nt/fill.rs` | `references/nautilus_trader/crates/execution/src/models/fill.rs` | `FillModel` trait 与 11 个实现 |
| `nt/fee.rs` | `references/nautilus_trader/crates/execution/src/models/fee.rs` | `FeeModel` trait 与枚举 |
| `nt/latency.rs` | `references/nautilus_trader/crates/execution/src/models/latency.rs` | `LatencyModel` trait 与 `StaticLatencyModel` |
| `nt/margin-model.rs` | `references/nautilus_trader/crates/model/src/accounts/margin_model.rs` | `MarginModelAny`（`Standard` / `Leveraged`） |
| `nt/exec-client-trait.rs` | `references/nautilus_trader/crates/common/src/clients/execution.rs` | `ExecutionClient` trait |
| `nt/virtual-clock.rs` | `references/nautilus_trader/crates/common/src/clock/virtual.rs` | `VirtualClock` |
| `nt/msgbus.rs` | `references/nautilus_trader/crates/common/src/msgbus/mod.rs` | `MESSAGE_BUS`（`thread_local` 单例） |
| `nt/sandbox-exec.rs` | `references/nautilus_trader/crates/adapters/sandbox/src/execution.rs` | `SandboxExecutionClient` |
| `nt/analyzer.rs` | `references/nautilus_trader/crates/analysis/src/analyzer.rs` | `PortfolioAnalyzer` 与默认注册的指标集 |
| `nt/backtest-docs/` | `references/nautilus_trader/docs/concepts/backtesting/` | 该版本的文档（**证据优先级低于代码**） |
| `H/` | `references/deepseek-harness/` | 宿主 |
| `jobs-types.ts` | `H/packages/jobs/jobs/src/types.ts` | `JobSpec` / `JobHandle` / `JobHooks` |
| `jobs-local.ts` | `H/packages/jobs/jobs-local/src/index.ts` | 注册表实现（并发上限、取消、迟到写入） |
| `tool-jobs.ts` | `H/packages/jobs/tool-jobs/src/index.ts` | 唯一挂 controller 的地方 |
| `tool-workflow.ts` | `H/packages/workflow/tool-workflow/src/index.ts` | **最佳先例**：`ctx.jobs.start` 的接线 |
| `workflow-record.ts` | `H/packages/workflow/tool-workflow/src/record.ts` | 进度与日志映射到 ring |

我们的既有代码（**只读，用来对齐命名**）：

| 短名 | 完整路径 |
|---|---|
| `time.ts` | `packages/dsh-invest/src/shared/market/time.ts` |
| `series.ts` | `packages/dsh-invest/src/shared/market/series.ts` |
| `result.ts` | `packages/dsh-invest/src/shared/market/result.ts` |
| `registry.ts` | `packages/dsh-invest/src/shared/registry.ts` |
| `market-data.ts` | `packages/dsh-invest/src/host/service/market-data.ts` |
| `domains.ts` | `packages/dsh-invest/src/host/storage/domains.ts` |
| `shape.ts` | `packages/dsh-invest/src/host/storage/shape.ts` |
| `store.ts` | `packages/dsh-invest/src/host/storage/store.ts` |
| `scope.ts` | `packages/dsh-invest/src/client/invest/scope.ts` |

**版本声明**：nautilus_trader 的一切引用都是 **v2.0.0rc7**
（`references/nautilus_trader/version.json` 的 `message: "v2.0.0rc7"`、
`python/pyproject.toml:3` 的 `version = "2.0.0rc7"`）。
deepseek-harness 的行号取自本机 checkout。**不写版本的引用半年后就是错的**（[AGENTS.md](../../AGENTS.md)）。

术语：

| 术语 | 含义 |
|---|---|
| **Executor Session（一次回测）** | 一次"策略 × 数据 × 场地配置"的执行，产出**一条可序列化记录** |
| **executor（执行器）** | 订单意图 → 成交的组件。设计稿里是 `backtest` / `paper` / `live` 三个实现（[11 §2](./11-layering.md)）；**当前代码里** `TradingExecutor` 只有 paper / testnet / live 三种 `mode`，回测是**执行会话的一种 `kind`**（`execution.kind === 'backtest'`，建出来即 `stopped`），不是执行器 |
| **as-of** | 读取的时间基准，`{kind:'latest'}` 或 `{kind:'at',t}`（`time.ts:108-110`） |
| **knowledgeTime** | "我们何时知道"；as-of 裁剪按它取版本（[05 §3.1](./05-data.md)） |
| **fidelity（fidelity 档）** | 撮合的仿真程度（bar / tick / L2）。**这是本引擎的核心旋钮**，见 [§3](#3--最小组件清单) |

---

## 1 · 它是什么、在哪一级

> ⚠️ **本节是设计稿。** 下面这个包**不存在**；当前的回测形态见文首校正表。

**设计稿里的 `dsh-invest-backtest` 是一个独立的 DSH 插件包**，双半，与核心同构
（[06 §0](./06-plugin-contract.md) 的最小形状；[02 §2.5](./02-repo.md) 的命名与依赖规则）：

```
packages/dsh-invest-backtest/        ← 未落地：仓库里没有这个目录
├─ package.json          name: "dsh-invest-backtest"；peer 只有 dsh-invest（+ 两个 UI 基线包，U-11 已定）
├─ cordis.patch.yml
├─ src/index.ts          host 半：ctx.backtest 服务面（策略/模型/指标注册表 + 跑一次 + 结果查询）
└─ src/client/index.ts   client 半：结果视图注册 + 「回测」全页面板 + 侧栏图标
```

### 1.1 核心只提供什么，它提供什么

| 层 | 提供 | 不提供 |
|---|---|---|
| **核心** `dsh-invest` | 数据面（provider 契约 / 文件与湖 / as-of 服务层）、storage domain（四张表）、宿主外壳（窗口管理器 / 席位 / locale / prefs）、**以及当前那个最小的回测动作与引擎注册表**（`host/backtest/`） | 策略契约、撮合、账本、评估指标的**可插拔面**（设计稿里归回测引擎） |
| **回测引擎** `dsh-invest-backtest`（设计稿） | 策略契约、执行器契约、撮合、账本与净值、评估指标、**跑一次的生命周期**、结果记录 | 不下单、不碰凭据、不直连数据源（[06 §5](./06-plugin-contract.md) 红线 2） |
| **AI 交易引擎** `dsh-invest-ai-trader`（设计稿） | 策略的搜索/生成/迭代 | 不自己实现评估、不自己造撮合（[11 §5](./11-layering.md) 三条硬依赖） |

**现状对照**：核心"不知道回测存在"这句已经**不成立** —— 它自带三个回测动作
（`src/index.ts:4923-4981`）与一份引擎注册表（`ctx.investBacktestEngines`）。
它仍然**没有**设计稿要的那几个可插拔面：`StrategySpec` 契约、撮合模型、fidelity 档、
指标注册表 —— 这些今天根本不存在，不是"在别处"。所以设计稿要解决的问题
（下面 1.2）并没有被现状回答。

### 1.2 为什么「回测引擎」必须独立成包（而不是核心里的一个文件夹）

[02 §2.5](./02-repo.md) 那条理由在回测上是最锋利的：

> **同一进程内的文件夹可以偷偷 import 核心内部，于是"公开服务面够不够用"这个问题永远得不到回答。**

回测要用的核心能力恰好是数据面最深的一组：`asOf` 裁剪的唯一入口、`PanelResult` 的等长 null 对齐、
覆盖判定、单飞与缓存。如果它在核心内部，它一定会直接 `import` `host/service/market-data.ts` 的内部结构，
于是**"子插件能不能只靠公开面取一段历史"这个问题永远不会被回答** ——
而那个答案正是 [07 M6](./07-trust-and-roadmap.md) 的验收要找的东西。

⚠️ **现状恰好证实了这条担心**：今天的回测执行体就住在核心内部
（`src/host/backtest/index.ts`），它连数据面都没走 —— 直接 `readFile` 工作区里的
CSV/JSONL（`:279-310`）。"子插件能不能只靠公开面取一段历史"这个问题，今天
**仍然没有被回答**。

### 1.3 它对外暴露两个服务面（名字是设计稿）

> ⚠️ **未落地。** `ctx.backtest` 不存在；下面是设计稿。

| 半 | 服务名 | 内容 |
|---|---|---|
| host | `ctx.backtest` | 策略注册（`StrategyDescriptor`）、模型注册（§5）、**跑一次**（`run(spec) → ExecutorSessionHandle`）、结果查询、指标清单 |
| client | `ctx.backtest` | 结果视图注册（净值曲线 / 指标卡 / 成交明细）、"在画布上开一个回测窗口"、`openRun(executorSessionId)` |

**现状与回测相关的两个真实服务面**（设计稿落地时应当与它们对齐，而不是另起一套名字）：

- `ctx.investBacktestEngines`：`register` / `get` / `list` / `find(sources)` / `subscribe`
  （`host/backtest/engines.ts:14-21`；提供点 `src/index.ts:2776-2786`）；
- `ctx.investIndicatorEngines`：指标引擎（Pine 等），回测与信号脚本共用同一个。

**两侧同名是 [D-06](./03-core-plugin.md#d-06) 的推广**（[11 §3](./11-layering.md) 规则 1）：
一个插件既是消费者也是提供者，`ctx.invest` 如此，`ctx.backtest` 也如此。

⚠️ **`ctx.backtest` 的 host 半与 client 半是两个不同的半**，靠 [11 §3](./11-layering.md) 规则 3 的两样东西
共同保证顺序：`dsh.client.inject`（**包级到达顺序**）与动态 `ctx.inject(['backtest'], cb)`（**服务可用性**）。
两者不是一回事，也互相替代不了。

---

## 2 · 与三种执行器的关系

### 2.1 一套策略 × 三种执行器：契约由**谁**定义

> ⚠️ **现状与本节结论相反，先读这段。** 订单类型（`OrderIntent`）就在核心
> （`shared/trading/types.ts:382-400`），执行器契约在 private 内核包
> `packages/core/dsh-invest-executor`，provider 通过 manifest 的 `execution` 切面
> 注册真实执行器（`shared/invest/manifest.ts:352-384`，投影见
> `host/invest/execution.ts:22-52`）。原因是核心还要承担订单门、风控、审批、
> 台账与审计（`host/trading/order-gate.ts`），这些都必须认识"订单"。
> 所以下面这条"契约不该进核心"的判断**没有落地**；`U-18` 也已定：
> **paper 核心内置，testnet/live 由 provider 的 `execution` 切面提供**。
> 本节保留，作为那条设计路线的记录。

[11 §2](./11-layering.md) 已定下形状，并留下一个必须回答的问题：

> **如果三者都实现同一契约，那个契约本身该不该成为核心的服务面？**

**（设计稿的）判断：不该。契约归回测引擎（第二级），但必须由核心给它一个"位子"。**

三条理由，逐条给依据：

1. **契约的消费者只有交易环节的插件。** `live`（`U-18` 现已定：由 provider 的
   `execution` 切面提供）与 `paper` 都建在同一套执行链上；核心的其它子插件
   （`home` / `market` / `watchlist` / `asset` / `pine` / `executor-context`）
   **一个都不需要它**。把契约放核心，等于让核心认识"订单"这个概念 ——
   而 [07 §1](./07-trust-and-roadmap.md) 与 `D-11` 的边界当时是**核心不碰凭据、不下单**，
   它连"订单"这个词都不该有类型（[11 §5](./11-layering.md) 的表：AI 引擎"执行它批准的意图"
   依赖的是执行器，不是核心）。⚠️ 这条前提已被现状推翻：核心今天不但有"订单"类型，
   还有订单门与风控。
2. **契约的*唯一*实现者与*唯一*验证者都在回测引擎里。** [11 §8.2](./11-layering.md) 的选项 (c)
   之所以被否，理由逐字是"**契约没有实现就无法验证**"。契约必须与它的第一个实现同包，
   否则改契约的成本高到没人改。
3. **但"位子"必须在核心。** 判据是 [D-11b](./01-scope.md#d-11b) 那条：
   *一个新插件能否只靠已公开的服务面把这件事做完？* `live` 插件要做的两件事 ——
   **取数**（核心的数据面）与**记账**（核心的 storage domain）—— 核心都已经给了。
   所以 `live` 不需要核心多一个"执行器"槽位；它需要的是
   **交易相关的用户数据表**（[12 §5](./12-user-data.md) 点名的"订单意图 + `unknown`"那张缺口表），
   而那件事已经记在 `U-20` 上。**这就是"契约不必进核心"能成立的全部理由。**
   ⚠️ 现状补一句：真实的下单路径今天由 `host/trading/order-gate.ts` 串起来，
   执行器槽位就是 `executorRegistry`（`host/trading/executors.ts`）。

⇒ 设计稿的落地形状（**未落地**：`dsh-invest-backtest/src/shared/executor.ts` 不存在）：

```ts
// dsh-invest-backtest/src/shared/executor.ts —— 契约在第二级，不出这个包（设计稿）
export interface Executor {
  readonly id: 'backtest' | 'paper' | 'live' | (string & {})
  /** 提交订单意图。回测里是同步撮合；实盘里是"入队 + 结果未知"（[11 §2.1]）。 */
  submit(intent: OrderIntent): void
  /** 撤销一个未成交意图。 */
  cancel(intentId: string): void
  /** 截至 T 的账本快照。 */
  ledger(): LedgerSnapshot
}
```

### 2.2 nautilus 的对照（**自己核实的行号**）

| 事实 | 逐字证据 |
|---|---|
| **`ExecutionClient` trait 只有 8 个方法没有默认实现**，其余全部有默认实现 | `nt/exec-client-trait.rs`：trait 体 `:105-507`。**必需**的恰好 8 个：`is_connected` `:106`、`client_id` `:107`、`account_id` `:108`、`venue` `:109`、`oms_type` `:110`、`get_account` `:111`、`start` `:200`、`stop` `:212`（**逐行数过**） |
| **三种执行方式共用同一个 trait** | 回测：`nt/backtest-exec-client.rs:141` 的 `impl ExecutionClient for BacktestExecutionClient`；沙箱（模拟盘）：`nt/sandbox-exec.rs:575` 的 `impl ExecutionClient for SandboxExecutionClient`；实盘：`crates/adapters/*/src/execution*.rs`（如 `adapters/binance/…`、`adapters/interactive_brokers/src/execution/core.rs:914`） |
| **backtest 与 sandbox 共用同一个撮合实现** | 回测：`nt/backtest-exchange.rs:40-41` 引入 `matching_engine::{OrderMatchingEngine, config::OrderMatchingEngineConfig, inflight::InflightOrders}`，`:163` 的字段 `matching_engines: IndexMap<InstrumentId, OrderMatchingEngine>`，`:497` 构造 `OrderMatchingEngine::new(...)`；沙箱：`nt/sandbox-exec.rs:46` 引入同一个 `matching_engine::{OrderMatchingEngine, …}`，`:73` 的文档逐字 `The SandboxExecutionClient simulates order execution using the OrderMatchingEngine`，`:150` 的 `config.rs` 有 `to_matching_engine_config()` |

⚠️ **精确化一条**：`OrderMatchingEngine` 在 v2.0.0rc7 里**不是 trait，而是一个 struct**
（`nt/matching-engine.rs:92` 的 `pub struct OrderMatchingEngine`）。所以"backtest 与 sandbox 共用同一 trait"
这个说法**不成立**；成立的、也是更值钱的那句是：**它们共用同一个具体的撮合实现**。
（前一轮口径里的"共用 `OrderMatchingEngine` trait"是**错的**，本文更正。）

### 2.3 "不支持"的两种语义 —— **两层，别混**

这是前一版口径里最容易被误用的一条，必须分层写：

**第一层：客户端能力层（`DataClient` / `ExecutionClient` 的默认方法）—— 打 WARN 后返回 `Ok`。**

- 助手逐字：`H` 之外的在 `crates/common/src/clients/mod.rs:37-42`：
  ```rust
  fn log_not_implemented<T>(client_id: ClientId, _cmd: &T) {
      log::warn!(
          "Handler not implemented: client {client_id}, command {}",
          type_name::<T>()
      );
  }
  ```
- 用法：`nt/exec-client-trait.rs:261-263` 的 `submit_order` 默认体是
  `log_not_implemented(self.client_id(), &cmd); Ok(())`；`:271`、`:281`、`:306`、`:316`、`:326`、
  `:336`、`:346`、`:376`、`:397`、`:418`、`:498`（`calculate_commission` 返回 `Ok(None)`）都是同一形状。
- ⇒ **"不支持"在这里是一个 WARN，调用方拿到 `Ok(())` 后什么都不知道。**

**第二层：订单类型层（撮合）—— 不是 WARN，是拒绝或取消。**

`nt/matching-engine.rs:3246-3254` 对 `OrderType` 做**穷尽 match，没有 `_ =>` 分支**：

```rust
match order.order_type() {
    OrderType::Market => self.process_market_order(order),
    OrderType::Limit => self.process_limit_order(order),
    OrderType::MarketToLimit => self.process_market_to_limit_order(order),
    OrderType::StopMarket => self.process_stop_market_order(order),
    OrderType::StopLimit => self.process_stop_limit_order(order),
    OrderType::MarketIfTouched => self.process_market_if_touched_order(order),
    OrderType::LimitIfTouched => self.process_limit_if_touched_order(order),
    OrderType::TrailingStopMarket => self.process_trailing_stop_order(order),
    OrderType::TrailingStopLimit => self.process_trailing_stop_order(order),
}
```

"不支持"的真实形态是**四种**，逐条给行号：

| # | 情形 | 形态 | 证据 |
|---|---|---|---|
| 1 | 订单是 reduce-only，但场地配置关了 `use_reduce_only` | **reject** | `nt/matching-engine.rs:3200-3210`：`"Reduce-only orders are not supported by this matching engine"` → `generate_order_rejected` |
| 2 | 市价单的触发价已在市场里，且 `reject_stop_orders`（**默认 true**，`nt/backtest-config.rs:306-307` 与 `:467-468` 两处都是 `#[builder(default = true)]`） | **reject** | `nt/matching-engine.rs:3969-3985`：`"…stop px of … was in the market: bid=…, ask=…, but rejected because of configuration"` |
| 3 | reduce-only 而该单**会增仓** | **cancel**（不是 reject） | `nt/matching-engine.rs:5032-5040`：`log::warn!("Canceling REDUCE_ONLY {} as would increase position", …)` → `self.cancel_order(&order, None)` |
| 4 | bar 的 `PriceType::Mark` | **warn + return**（既不是 reject 也不是 cancel，静默跳过这根 bar） | `nt/matching-engine.rs:1930-1937`：`"Cannot process bar for {} with \`PriceType::Mark\`, mark price bars are not supported for bar execution"` |

**我们的取舍：取 Python 侧的 `NotImplementedError` 语义，不取 Rust 的 WARN+Ok。**

理由不是"严格更好"，而是**静默的失败在这里一定变成错误的确定感**：

- 我们的执行器契约是给**三个**实现共用的（§2.1），而 `live` 那条路上"我以为我下了单、
  其实什么都没发生"是**最贵的一类错**（[11 §2.1](./11-layering.md)：`unknown` 是一等状态，
  "错误的确定感比明确的不知道危险得多"）。
- 落到类型上：`Executor` 的方法**不返回 `void`**，而是返回
  `Result<Accepted, NotSupported>`；`NotSupported` 是一个**可枚举的、要显示给人看的**值
  （例："本场地不支持 GTD"），而不是一条日志。
- ⚠️ **但这不等于"回测里所有不支持都必须中断"**：撮合层的四种情形（上表）**照抄 nautilus 的形态** ——
  reject / cancel / 跳过都是**结果的一部分**（它们出现在成交明细与指标里），
  而"这个能力不存在"是**配置期就该炸的事**。两层的分界线是：
  **配置/契约层不存在的能力 ⇒ 抛（早）；运行期遇到的非法订单 ⇒ 落成一个成交类事件（晚）。**

### 2.4 `close_position` 在 v2 里**不是**订单类型（口径更正）

前一版把"整仓平仓"当成一种订单类型来讨论。**在 v2.0.0rc7 里它不是**：

| 事实 | 证据 |
|---|---|
| 全仓 `ClosePosition` 作为一种订单类型：**未找到** | `crates/` 下没有该类型；`OrderType` 的 9 个取值见 `nt/matching-engine.rs:3246-3254` |
| 它只是一个**参数字符串** | `crates/common/src/messages/execution/mod.rs:48`：`pub const PARAMS_CLOSE_POSITION: &str = "close_position";`（上方注释是 *"Parameter indicating that a conditional order should close the whole position at trigger time."*） |
| `Strategy::close_position` 只是**提交一张显式数量的 reduce-only 市价单** | `crates/trading/src/strategy/mod.rs:1119-1162`；它的文档逐字 `Closes a position by submitting a market order for the opposite side.` |
| "由场地决定平仓量"的语义由**白名单**控制，且默认空 | `crates/live/src/node/config.rs:207` 的 `full_position_exit_venues: Vec<Venue>`，`#[builder(default)]` ⇒ 默认 `vec![]`。⚠️ **它不在 `crates/risk/` 下** —— 上一轮说的 `risk/config.rs:60-64` **路径与行号都不对**（`crates/risk/src/config.rs` 不存在；`RiskEngineConfig` 在 `crates/risk/src/engine/config.rs`） |
| **回测与沙箱对 `PARAMS_CLOSE_POSITION` 零命中** | `grep -rn "close_position\|CLOSE_POSITION" crates/backtest/ crates/adapters/sandbox/` 无输出（本机核实） |

⇒ **两条分开写**：文档里"有条件单可以在触发时平掉整仓"这句话是**意图**；
代码现实是"`PARAMS_CLOSE_POSITION` 这个 tag 只在 live 的 execution client 白名单里被认"，
**回测引擎根本不看它**。我们要抄的是**代码现实**（[AGENTS.md](../../AGENTS.md) 证据优先级第 3、4 条）。

---

## 3 · 最小组件清单

### 3.1 要跑通一次回测，最少需要什么

**十项**（每一项都标"能不能砍"）：

| # | 组件 | 它的唯一职责 | 能不能砍 | nautilus 对照 | 我们的做法 |
|---|---|---|---|---|---|
| 1 | **标的（Instrument）** | 精度 / 最小变动 / 乘数 / 交易日历 | **不能** | 撮合校验精度用 `nt/matching-engine.rs:1472-1488`（`check_price_precision` / `check_size_precision`） | 契约层已有 `InstrumentId`（`ids.ts`）+ `Listing`（[05 §2](./05-data.md)）；**精度与 tick 是新增字段** |
| 2 | **时钟（Clock）** | "现在几点"必须可注入 | **不能** | `nt/virtual-clock.rs:48-53` 的 `VirtualClock`；回测**强制**它是 `VirtualClock`（`nt/backtest-engine.rs:2214-2215` 的 `.expect("BacktestEngine requires VirtualClock")`） | 我们**不需要**独立的 Clock 类：as-of 已经是一个参数（`time.ts:108-110`）。见 [§4](#4--防前视与时间最重要的一节) |
| 3 | **数据游标（Iterator）** | 按确定顺序吐数据点 | **不能** | `nt/data-iterator.rs`（真正的 heap 与 tie-break）+ `nt/backtest-data-iterator.rs`（薄封装） | 我们的是 `SeriesCursor`：`(instrumentIds, resolution, range, asOf) → 迭代器`，见 [§4.4](#44-我们的形状seriescursor) |
| 4 | **账本（Ledger）** | 成交 → 持仓 → 净值 | **不能** | `Portfolio`（`crates/portfolio`）；[12 §4](./12-user-data.md) 已引"衍生账户与持仓状态" | 复用核心的 `fills` / `holdings` 语义（[05 §3.4](./05-data.md) 的"持仓是 `fills` 的物化缓存"）—— **但回测的账本是内存里的，落不落盘另说**（§9） |
| 5 | **撮合（Matching）** | 订单意图 → 成交 | **不能** | `nt/matching-engine.rs:92` | 我们的是 `MatchingModel`（§5 扩展点 1） |
| 6 | **成本（Fee）** | 手续费 / 印花税 / 过户费 | **不能**（nautilus 强制显式：`nt/backtest-config.rs:531-535` 逐字 *"Required when building engines from this config, including an explicit zero-fee model; node build fails without one"*） | `nt/fee.rs:124-133`（6 个内建 + Python 逃生口） | `CostModel` 注册表；**必须显式给零费率基线**（[12 §4](./12-user-data.md) 已引同一条 nautilus 结论） |
| 7 | **滑点/成交模型（Fill）** | "限价单会不会成交" | **不能** | `nt/fill.rs:48-68` 的 `FillModel` trait；**11 个内建**：`nt/fill.rs:1466-1478` | `MatchingModel` 的一部分；默认照 `DefaultFillModel`（§3.3） |
| 8 | **进度与取消（Jobs）** | 长任务可观察、可停 | **不能** | —（宿主能力） | `ctx.jobs`，见 [§6](#6--一次运行的生命周期) |
| 9 | **结果统计（Statistics）** | 净值曲线 + 指标 | **不能** | `nt/analyzer.rs` 的 `PortfolioAnalyzer` | `MetricProvider` 注册表（§5 扩展点 5） |
| 10 | **结果容器（Result）** | 一次运行的完整产出 | **不能** | `nt/backtest-result.rs:94-114` 的 `BacktestResult`；`get_canonical_result()` `nt/backtest-engine.rs:1372` | 我们的 `BacktestRecord`（§9） |
| — | **事件总线** | 组件间通信 | **不抄** | `MessageBus` 是 `thread_local` **单例**（`nt/msgbus.rs:111-112`），这正是"一个进程只能跑一个回测"的根因（§7.2） | **实例内订阅表**，不是全局总线 |
| — | **订单模拟器（OrderEmulator）** | 模拟条件单 | **可砍** | `crates/execution/src/order_emulator/` | v1 不做；条件单直接由 `MatchingModel` 处理 |
| — | **事件存储（event store）** | 可重放的持久日志 | **可砍** | `crates/event_store/` | 不做；我们的可复现靠确定性（§8），不靠重放 |
| — | **超时字段（timeout_*）** | 连接/对账/组合超时 | **可砍** | `BacktestEngineConfig` 的 `timeout_connection` 等 6 个（`nt/backtest-config.rs:101-115` 一带，`timeout_connection` 在 `:101`） | 回测里没有真实的 IO 对手方，**一个都不需要** |
| — | **Parquet / 目录装载** | 从 data catalog 批量读 | **可砍** | `nt/backtest-node.rs` 的 catalog 路径 | 我们的数据面是 as-of 服务层，**不引入第二种数据装载方式** |
| — | **analysis 包的独立门面** | 指标计算 | **部分可砍** | `crates/analysis` 是独立 crate，`crates/portfolio` 只是门面 | 我们**不**分两个包：指标注册表与账本同包，因为指标的唯一消费者就是结果页 |
| — | **Node 的流式装载** | 大数据集分批 | **v1 可砍** | `chunk_size` 是"流式开关 + 单批上限"，唯一消费点 `nt/backtest-node.rs:177-180 → run_streaming(446) → stream_chunks(547) → take_aligned_chunk(610)`；`MAX_BACKTEST_CHUNK_SIZE = 1_000_000`（`nt/backtest-config.rs:60`）；跨块 `next_start = end` 保证时钟连续（`nt/backtest-node.rs:589`），块边界按 `ts_init` 对齐（`:623-631`） | v1 一次载入；分片只做**让出**（[§7](#7--执行位置)），不做流式 |

**现状对照（2026-11-27）**：当前 `host/backtest/` 只实现了这张表的一个极小子集 ——

| # | 这张表要求 | 当前实现 |
|---|---|---|
| 1 | 标的精度 / tick / 乘数 / 日历 | 没有：CSV/JSONL 只有 6 列 `time,open,high,low,close,volume`（`host/backtest/index.ts:44`） |
| 2 | 可注入时钟 | 没有：整份文件读完再算，时间只是 bar 的 `time` 列 |
| 3 | 数据游标 | 没有：`sortedUnique` + `sliceRange` 一次性切完（`:497-508`） |
| 4 | 账本 | 内存里的全仓进出（`simulate`，`:558-599`）；落成执行会话时成交写 `transactions` 类 journal（`transaction.csv`），账本归属 `sim:<id>` |
| 5 | 撮合 | "信号变化后的**下一根开盘**成交，全仓进、全仓出"（`:551-557` 的注释） |
| 6 | 成本 | 固定 0 手续费 |
| 7 | 滑点/成交 | 成交价 = 下一根开盘价 |
| 8 | 进度与取消 | 没有：`backtest.run` 是同步 host 动作 |
| 9 | 指标 | 5 个写死的键：`finalEquity / totalReturnPct / maxDrawdownPct / sharpe / trades`（`BacktestMetrics`，`:105-111`） |
| 10 | 结果容器 | `result.json`（`:822-829`）；另有执行会话的 `result.json`（`runtime.ts:374-400`） |

⇒ 所以 §3 剩下的讨论（fidelity 档、成本模型、撮合模型、bar→tick 合成、默认值陷阱）
**全部是设计稿**，不要照着它们假设代码里已经有这些旋钮。

### 3.2 一个必须写下来的结构差别：`BacktestEngine` vs `BacktestNode`

| | 它是什么 | 证据 |
|---|---|---|
| `BacktestEngine` | **独占一个 kernel**（时钟、cache、msgbus、portfolio 都在它里面） | `nt/backtest-engine.rs:99-104` 的字段（`kernel: NautilusKernel` …） |
| `BacktestNode` | 只持 `configs: Vec<BacktestRunConfig>` + `engines: AHashMap<String, BacktestEngine>` + `disposed: bool` | `nt/backtest-node.rs:57-61` |

并且：**Rust 层的 node 没有 `add_strategy`** —— 只有 Python 绑定转发（`crates/backtest/src/python/node.rs:243-253`）。
⇒ 套到我们身上：**"跑一次"是引擎的事，不是调度器的事**；
调度器（如果有）只做"排队 + 结果索引"，**不持有策略**。设计稿里的 `ctx.backtest.run(spec)` 就是引擎面，
设计稿里的 `ai-trader` 想批量跑就自己循环（这也让它天然复用同一份排队与并发上限，§6）。

### 3.3 默认值陷阱（**照它抄，但要知道这些默认是什么**）

| 组件 | 默认值 | 证据 |
|---|---|---|
| **fill model** | `DefaultFillModel::default() = Self::new(1.0, 0.0, None)` ⇒ 限价单**必然成交**、**零滑点** | `nt/fill.rs:312-315` |
| **fill model 的短路** | `event_success` 对 `probability <= 0.0` 返回 false、`>= 1.0` 返回 true ⇒ **默认配置下不消耗随机数** | `nt/fill.rs:205-216` |
| **latency model** | **默认没有**（`latency_model: Option<LatencyModelHandle>`）；且**唯一消费者**在 `nt/backtest-exchange.rs:886-905`，**只在 `use_message_queue = true` 时参与** | `nt/backtest-config.rs:301`；`nt/backtest-exchange.rs:886` |
| **fee model** | 默认**没有**，但**构建期强制要求显式给**（含零费率） | `nt/backtest-config.rs:531-535` |
| **margin model** | 默认 `LeveragedMarginModel`（`margin_model: Option<MarginModelAny>`） | `nt/backtest-config.rs:522-523`；`nt/margin-model.rs:133-136`（`Standard` / `Leveraged` 两个） |
| **`reject_stop_orders`** | **true** | `nt/backtest-config.rs:306-307`、`:467-468` |
| **统计指标** | 默认注册 **20 个**：`nt/analyzer.rs:75-99`（`MaxWinner`/`AvgWinner`/`MinWinner`/`MinLoser`/`AvgLoser`/`MaxLoser`/`Expectancy`/`WinRate`/`ReturnsVolatility`/`ReturnsSkewness`/`ReturnsKurtosis`/`ReturnsAverage`/`ReturnsAverageLoss`/`ReturnsAverageWin`/`SharpeRatio`/`SortinoRatio`/`TailRatio`/`ProfitFactor`/`RiskReturnRatio`/`LongRatio`，**逐个数过是 20 个**） | 同上 |
| **最大回撤** | **实现了但默认不注册** —— `MaxDrawdown` 类型在 `crates/analysis/src/statistics/max_drawdown.rs:50`，而全仓**没有** `register_statistic(Arc::new(MaxDrawdown…))`；它只被 `CalmarRatio` 内部使用（`calmar_ratio.rs:83` 的 `MaxDrawdown::new()`） | `nt/analyzer.rs:75-99` vs `calmar_ratio.rs:25,83` |

⚠️ **最后一条是本文最实用的一条教训**：**"实现了"不等于"默认有"**。
我们的指标注册表必须把"默认集"写成一份**有名字的清单**（`DEFAULT_METRICS`），
并且结果页要能回答"为什么没有最大回撤？"—— 答案必须是"它不在默认集里，点这里加入"，
而不是一片空白。

### 3.4 两个"别抄"的坑

1. **`liquidity_consumption` 在纯 bar 回测里基本无效。**
   bar 执行只允许 L1（`nt/matching-engine.rs:1891-1894`：`if !self.config.bar_execution || self.book_type != BookType::L1_MBP { return; }`），
   而 `liquidity_consumption` 只在 **L2+** 生效（`nt/matching-engine.rs:2466`：`if self.config.liquidity_consumption && self.book_type != BookType::L1_MBP`）。
   ⇒ 我们的 fidelity 档必须**显式声明**"这一档能不能吃流动性"，不能让用户开一个不起作用的开关。
2. **`size == 0` 的一次 visit 仍然推进 `LastPrice`。**
   `nt/matching-engine.rs:2093-2096`：`if size.is_zero() { self.core.set_last_raw(price); return true; }`
   —— 即"零成交量的价格点仍然改变最后成交价"。
   而四次 visit 的量分配在 `BarTickSizes::from_volume`（`nt/matching-engine.rs:7788-7852`），
   **余数全部给 close**（`:7841-7852` 的 `close_increments = increments - (path_increments * 3)`），
   且量不足一个 increment 时**归零**（`:7811-7818` 的 `0 => 四个零`）。
   ⇒ **我们明说"不抄这条"**：`size == 0` 的 visit **不改变**最后成交价。
   理由：它是"合成 tick"的副作用，不是市场事实；照抄会让"最小变动单位大于 `bar.volume/4` 的低价股"
   产生一串假的最后价。**这一条要写进 [§12](#12--测试与验收) 的验收。**

### 3.5 bar → tick 的合成（我们抄它的形状，不抄它的数）

nautilus 的 bar 执行（**代码**，不是文档）：对每一根 bar
**按 4 个价格点合成 4 次 L1 更新**，顺序由 `bar_adaptive_high_low_ordering` 决定
（默认 `Open → High → Low → Close`）—— 文档 `nt/backtest-docs/bar-execution.md` 写得很清楚，
且代码里 `bar_adaptive_high_low_ordering` 是 `nt/backtest-config.rs` 的字段。

⚠️ **同一条文档里的一个硬约束值得逐字抄下来**（`nt/backtest-docs/bar-execution.md`）：

> For execution simulation, each bar's initialization timestamp (`ts_init`) must represent the
> **close of the interval**. This prevents the complete bar from becoming visible before it formed.

这条**正好是我们 as-of 方案的一个特例**（§4）：它用"约定 + 人工检查"来防止一根 bar 提前可见；
我们把它变成**游标在结构上做不到**（§4.4）。**同一个目的，两种强度。**

---

## 4 · 防前视与时间（**最重要的一节**）

### 4.1 问题的形状

前视偏差（look-ahead bias）的三个来源已在 [05 §7](./05-data.md) 列清：

| 来源 | 05 的哪一节保证 |
|---|---|
| 用事后才知道的成分/退市/上市 | §2 带 as-of 的 `Universe` |
| 用事后修订的复权因子/财报 | §3 双时间 + §5 规则 1 |
| **用当日收盘价在当时做出决策** | §6 as-of 裁剪的**唯一入口** |

前两条是**数据面**的保证；第三条是**运行纪律**。而 [05 §5.1②](./05-data.md) 已经给了一句判词：

> 散着写的时候，每加一个新指标/新执行器都会有人忘记那条规则，而漏一次的后果是
> **回测结果变好**（偷看未来总是让曲线更漂亮），于是没人会去查。

**本文要论证的是：第三条也能从"运行纪律"变成"数据契约的性质"。**

### 4.2 nautilus 怎么做（**代码**核实）

| 机制 | 逐字证据 |
|---|---|
| **虚拟时钟** | `nt/virtual-clock.rs:48-53` 的 `VirtualClock { time: AtomicTime, timers: BTreeMap<…>, timer_queue: BinaryHeap<ScheduledTimeEvent>, callbacks: CallbackRegistry }`；回测**强制**它是 `VirtualClock`（`nt/backtest-engine.rs:2214-2215`） |
| **时钟单调** | `nt/virtual-clock.rs:85-88`：`assert!(to_time_ns >= from_time_ns, "Invariant: time must be non-decreasing, …")` —— 时钟**只能向前**，所以"回到过去取数"在结构上不可能 |
| **时钟由数据推进** | `nt/backtest-engine.rs:909-919`：`let ts_init = data.ts_init(); … if ts_init > self.last_ns { self.advance_time_impl(ts_init, &clocks)?; }` —— **时钟跟着数据走**，不是数据跟着时钟走 |
| **排序主键是 `ts_init`**（不是 `ts_event`） | `nt/data-iterator.rs:363-364`：`fn replay_key(data: DataRef<'_>) -> ReplayKey { let ts = data.ts_init();` |
| **bar 合成 tick** | §3.5 |

⇒ **它的模型是**：一个（且只有一个）虚拟时钟 + 一个时间序的数据流 + "时钟永远跟着当前数据点"。
**防前视靠的是"当前时刻"这个单一事实源**：任何组件问"现在几点"都得到同一个答案。

### 4.3 我们的方案：**固定 as-of 取数**，让防前视成为**数据契约的性质**

我们**已经有** as-of 这个原语（`time.ts:108-122`）：

```ts
export type AsOf =
  | { readonly kind: 'latest' }
  | { readonly kind: 'at'; readonly t: EpochMs }
```

而 `time.ts:101-107` 的文件注释已经定了它的语义与**它为什么是必填的**：

> 每一次读取都必须显式给出它 —— 见文件头。两种取值的取舍写在这里：
> - `latest`:盯盘用。它**不是**默认值,只是两种选择里的一种;
> - `at(t)`:复盘与回测用。"截至 t 我知道什么"。

**论证：把「固定 as-of」当成回测的*唯一*取数方式，前视就从"纪律"变成"契约的性质"。**

```
一个回测 Executor Session 的取数形状：
    for each cursor step t_i:
        request = { instrumentIds, resolution, range, asOf: asOfAt(t_i) }   ← as-of 是**参数**
        panel   = marketData.query(request)                                  ← 唯一入口，已裁剪
        signal  = strategy.decide(panel, ledger)                             ← 策略只看得见 panel
```

四条推论，逐条给实施点：

**① 策略拿不到"未来"不是因为它守规矩，而是因为类型上它拿不到。**

`decide(panel, ledger)` 的 `panel` 是 `PanelResult`，而 `PanelResult` 是
**as-of 裁剪之后**的产物（[05 §6](./05-data.md)：*"as-of 裁剪只有一个入口。任何绕过它的读取都是 bug，
用类型系统堵（例：内部结构体不导出，只有 query() 返回裁剪后的结果）"*）。
策略没有第二个入口 —— 它没有 `fetch`、没有 `marketData`、没有 provider 注册表。
**这是 [06 §5](./06-plugin-contract.md) 红线 2 在回测上的具体形态。**

**② "信号在第 i 根确认、在第 i+1 根成交"变成游标的自然行为。**

[05 §5.1②](./05-data.md) 要求它是一个**带 `asOf` 的迭代器**。在固定 as-of 下这更简单：
游标在第 i 步给出的 `panel` 的最后一根 bar 是第 i 根；策略产出的订单意图
**只能**在第 i+1 步的 as-of 下成交（因为成交也走同一个 `t_i`）。
**不需要 `pendingEntry` 这种布尔位** —— 位是"记得别这么做"，而游标是"做不到"。

**③ 缓存键天然可复现。**

`time.ts:124-134` 的 `asOfKey()` 逐字写着：

> 缓存键**必须**含它:不含 as-of 的缓存会让一次回测拿到另一代数据 ——
> 这是最隐蔽的一类错误,因为它只在数据被修订之后才显形。

⇒ **同一个 Executor Session 的每一次取数都带同一个 as-of**，所以"这次回测用了哪一代数据"是
**可以从缓存键里读出来的**。nautilus 那边需要用 `CanonicalBacktestResult` 的 blake3 摘要来证明
（§8.3），我们能**从键上证明**。

**④ 工作区维度不破坏它，反而加强它。**

[05 §10.1②](./05-data.md) 的"缓存绝不能跨工作区命中"与 as-of 是同一条纪律的两个轴：
**工作区（数据边界）× as-of（时间边界）**。两个轴都必须进缓存键（`asOfKey` 是其中一轴）。

### 4.4 我们的形状：`SeriesCursor`

```ts
// 设计稿：dsh-invest-backtest/src/shared/cursor.ts（该包不存在）
/**
 * 回测的数据游标。**它是本次 Executor Session 唯一的取数入口**：
 * 每一步都携带一个固定的 asOf，所以"截至 t 我知道什么"这句话有唯一答案。
 */
export interface SeriesCursor {
  /** 当前步的时间（= 本次取数的 asOf.t）。 */
  readonly t: EpochMs
  /** 当前步的横截面（等长 null 对齐，见 [05 §5.1①]）。 */
  readonly panel: PanelResult<Bar>
  /** 前进一步。没有下一步时返回 false（**不是抛**：正常结束不是异常）。 */
  advance(): boolean
  /** 只读的进度：已消费 / 总数。**这是 `updateProgress` 的唯一输入**（§6）。 */
  readonly progress: { readonly done: number; readonly total: number }
}
```

**三条不变量**（每条都要写成测试）：

1. **`t` 单调不减**，且 `advance()` 之后 `panel` 里**没有一根** `eventTime > t` 的 bar。
   （对照 nautilus 的 `assert!(to_time_ns >= from_time_ns)`，`nt/virtual-clock.rs:85-88`。）
2. **同一步的两次取数返回同一份数据**（`asOf` 相同 ⇒ 缓存键相同 ⇒ 命中）。
3. **游标之外拿不到数据**：`SeriesCursor` 的实现只在 `dsh-invest-backtest` 包内，
   不导出给策略；策略只看得到 `panel`。

### 4.5 与 nautilus 的差别：**代价逐条写清**

| 维度 | nautilus v2.0.0rc7 | 我们（固定 as-of） |
|---|---|---|
| **时间的事实源** | 一个**虚拟时钟**（可被任何组件读到"现在几点"） | **没有全局"现在"**；每一步的 `t` 是**显式参数** |
| **推进方式** | 时钟跟着数据走（`nt/backtest-engine.rs:909-919`） | 游标自己就是"数据的步进器"；没有第二个东西需要同步 |
| **防前视的强度** | **强，但是"当前的"**：组件只要问 `clock.now()` 就拿到正确时刻 —— 但如果**缓存**不带时刻，仍然会拿到新数据 | **强，而且是"结构性的"**：未来数据在**缓存键**层面就不可达（`asOfKey` 是键的一部分） |
| **复现实验的方式** | 跑两遍，比对 `get_canonical_result()` 的 blake3 | 跑两遍逐位比对 **+ 读缓存键就能说出用了哪一代数据** |
| **代价 ①：多一次 as-of 的传递** | 无（时钟是环境） | **每个取数点都要传 asOf**。这正是 `time.ts` 刻意做的："把它做成一个**必填参数**，而不是一个全局开关 —— 全局开关的表现是'忘了传就默认读最新'，而那个默认值在回测里恰好是最坏的一个"（`time.ts:13-14` 逐字，**它已经为这条代价买了单**） |
| **代价 ②：策略不能问"现在几点"** | 能（`clock.timestamp_ns()`） | **不能**。这看似是限制，其实是 [11 §2](./11-layering.md) 那条判断的一个实例：*"策略代码里能不能找到「现在是不是在回测」这种分支？能找到就说明做错了"* —— 一个能问时钟的策略**必然**会开始写 `if (clock.isVirtual)`。所以**这条代价是我们想要的** |
| **代价 ③：定时器** | `VirtualClock` 有 `timer_queue: BinaryHeap<ScheduledTimeEvent>`（`nt/virtual-clock.rs:51`），定时器在时钟推进时按序触发 | **v1 不做定时器**：策略只能按游标步进被调用（`decide` 每步一次）。这砍掉了"策略在两根 bar 之间自己醒来"的能力 —— 代价明确，收益是**没有第二个时间源**。将来要做，形态是"游标在 `advance()` 时把到期的定时器事件一并交给策略"，**而不是**引入一个独立的 Clock |
| **代价 ④：一次 Executor Session 的取数次数** | 数据已经在内存里（`add_data`），取数是数组访问 | 我们每次 `query` 要过服务层（缓存/单飞/覆盖判定）。**冷启动的第一遍会慢**。对策：Executor Session 开始时把 `(instrumentIds, resolution, range, asOf=t_0)` 的**整段**预取一次（`range` 是区间，不是 `last: N`），于是 as-of 裁剪发生在**内存里的同一份数据**上 —— 缓存键仍然含 as-of，但只打一次上游 |

### 4.6 这一节的可证伪判据

> **"防前视是数据契约的性质"这句话，能不能用一个用例证伪？**

能，而且只有一条：

```
把 asOf = t_5 那次 query 的**上游数据**改掉（例如把 t_5 之后的复权因子从 1.0 改成 2.0），
再跑同一个 Executor Session。
断言：t_0..t_5 的所有历史点**逐位不变**。
```

如果这条过了，说明"未来数据的改动**在结构上无法影响**历史决策"；
如果没过，说明某处绕过了 as-of 裁剪（或缓存键漏了 as-of）。
**这条是 [07 M6](./07-trust-and-roadmap.md) 那条验收（"故意用未来数据写一个用例，回测必须报错而不是静默通过"）的实现形态。**
见 [§12](#12--测试与验收) 第 3、4 条。

---

## 5 · 扩展点表

> ⚠️ **未落地：下面 12 个注册面一个都不存在。** `ctx.backtest.matching` / `.fees` /
> `.slippage` / `.latency` / `.metrics` / `.views` / `.strategies` / `.fidelities` /
> `.equity` / `.calendars` / `.universes` 都不是服务名。与回测相关的真实注册面只有两个：
> - `ctx.investBacktestEngines`（`host/backtest/engines.ts:14-21`：`register` / `get` /
>   `list` / `find(sources)` / `subscribe`；契约 `shared/backtest/engines.ts`）；
> - `ctx.investIndicatorEngines`（指标引擎，Pine 等；回测与信号脚本共用）。
>
> **指标也不是注册表**：当前 5 个指标由 `host/backtest/index.ts` 直接算
> （`BacktestMetrics`，`:105-111`），没有 `MetricProvider`、没有 `DEFAULT_METRICS`、
> 没有顺序表。下文的 `ctx.backtest.*` 一律按设计稿读。

**这一节回答**：每种可注册物 → 注册在哪个服务面 → 冲突语义 → disposer，
并说明**为什么选 `systemPrompt.section()` 模式还是 `llm.registerAdapter` 模式**。

### 5.1 两个模式的区别（先定判据）

| | `systemPrompt.section()` 模式 | `llm.registerAdapter()` 模式 |
|---|---|---|
| 形状 | **具名条目 + 中央优先级表** | **一个能力多实现 + 路由** |
| 注册项 | `{name, order, …}` | `(providers[], impl)` |
| 冲突 | **同层同名抛** | **任一 route 已被占 ⇒ `DUPLICATE_ADAPTER`（all-or-nothing）** |
| 顺序 | **升序排序，同 order 用 name 的 code-unit 序** | 无（路由是查表，不是排序） |
| 中央清单 | 有（`SECTION_ORDERS`） | 无 |
| disposer | **"exact Cordis effect disposer"** | 可调用 disposer **+ `.replace()`** |
| 依据 | `H/packages/core/system-prompt/src/index.ts:50-67`（`PromptSection` 的字段与排序注释）、`:131-168`（`SECTION_ORDERS` 中央表）、`:474-486`（`section()` 的四条校验：非有限 order 抛、`this.layers.effect` 返回 exact disposer） | `H/packages/llm/llm/src/index.ts:300-311`（`AdapterRegistrationHandle.replace()` 的注释：*"The candidate set is validated in full first — a conflict with another adapter, an invalid name, or bad provider metadata throws and leaves the current routes untouched — and the swap itself is one synchronous section, so no request can observe a gap."*）、`:381-410`（`registerAdapter` 实现） |
| 底层原语 | `NamedEntries.insert`（**重复诊断函数由调用方注入**，`H/packages/core/scope/src/store.ts:36-53`） | 同上 + `ScopedLayers.effect`（`:226-240`） |

**判据（一句话）**：**"同时只能有一个实现"的能力用 adapter 模式；"可以有很多个、需要确定顺序"的能力用 section 模式。**

顺带一条：我们自己的 `createRegistry`（`registry.ts:52-92`）与宿主的 `NamedEntries` **同构** ——
同样的"同 id 抛错 + 返回 disposer + 通知逐 listener 隔离"。所以下面每个"注册在哪个服务面"的答案，
实现上都是 `createRegistry`，**不需要第三个原语**。

### 5.2 ★ 可注册物总表

| # | 可注册物 | 模式 | 服务面 | 注册项 | 冲突语义 | disposer | 为什么这个模式 |
|---|---|---|---|---|---|---|---|
| 1 | **成交/撮合模型** | **adapter** | `ctx.backtest.matching` | `(models: string[], impl: MatchingModel)`，route 例 `'cn-equity:T+1'` | 任一 route 已占 ⇒ `DUPLICATE_MATCHING_MODEL`（**all-or-nothing**） | 可调用 disposer **+ `.replace(models)`** | **一次 Executor Session 只能有一个撮合**。两个实现同时生效在语义上无意义（谁决定成交？） |
| 2 | **成本模型（费率）** | **adapter** | `ctx.backtest.fees` | `(routes: string[], impl: FeeModel)`，route 例 `'SSE:equity'` | 同上 | 同上 | 同上；且 **费率必须显式**（nautilus 的构建期强制，`nt/backtest-config.rs:531-535` 逐字 *"including an explicit zero-fee model"*） |
| 3 | **滑点/冲击模型** | **adapter** | `ctx.backtest.slippage` | `(routes: string[], impl: SlippageModel)` | 同上 | 同上 | 它是"一个价格变换函数"，同一条 route 上两个实现必然打架 |
| 4 | **延迟模型** | **adapter** | `ctx.backtest.latency` | `(routes: string[], impl: LatencyModel)` | 同上 | 同上 | 同上。⚠️ **抄 nautilus 的一条形状约束**：`LatencyModel` 的方法全是 `&self`（`nt/latency.rs:27-41` 一带，`LatencyModelHandle(Rc<dyn LatencyModel>)` `:43`）⇒ **实现不能持有 RNG**。这是对的：延迟抽随机数会让"同输入同结果"失效（§8） |
| 5 | **数据源（给回测换源）** | **不新开面** | ⚠️ **`ctx.invest` 的 provider 注册表**（`[05 §4]`、`[06 §5]` 红线 2） | 复用核心的 `ProviderDescriptor` | 核心的规则（同 id 抛） | 核心的 disposer | **回测绝不能有第二个取数入口**。想给回测换数据源 = 注册一个 provider（[06 §7.1](./06-plugin-contract.md) 的"唯一出口"） |
| 6 | **结果统计指标** | **section** | `ctx.backtest.metrics` | `{name, order, compute(ctx)}` | **同层同名抛** | exact effect disposer | 指标**可以有很多个**，且**顺序是结果页的显示序** ⇒ 需要中央顺序表。照 `SECTION_ORDERS` |
| 7 | **报告/图表渲染** | **section** | client 半 `ctx.backtest.views` | `{name, order, component}` | 同层同名抛 | exact effect disposer | 同 6；且它是 client 侧，**必须能在 `visible === false` 时停**（[06 §2.3](./06-plugin-contract.md)） |
| 8 | **策略载体** | **section** | `ctx.backtest.strategies` | `{name, order, descriptor}` | 同层同名抛 | exact effect disposer | 策略是**开放集**（[11 §8.3](./11-layering.md) 的 `U-19`：代码形态是数据形态的超集），且结果页要按名列出 ⇒ 需要顺序 |
| 9 | **fidelity 档（仿真档位）** | **section**（**闭集**） | `ctx.backtest.fidelities` | `{name, order, capabilities}` | 同层同名抛 | exact effect disposer | 它是**闭集**（bar / tick / L2），但因为"档位能不能吃流动性"这类能力要**声明**（§3.4 坑 1），所以做成带中央顺序表的条目而不是枚举 |
| 10 | **净值/权益曲线口径** | **adapter** | `ctx.backtest.equity` | `(routes: string[], impl: EquityModel)` | 同上 | 同上 | "净值怎么算"一次 Executor Session 只能有一个答案（复权口径、分红再投、币种折算） |
| 11 | **交易日历** | **adapter** | `ctx.backtest.calendars` | `(venues: string[], impl: TradingCalendar)` | 同上 | 同上 | 一个 venue 只能有一份日历；两份会让"半日市"变成两个答案 |
| 12 | **`Universe` 规则** | **section** | `ctx.backtest.universes` | `{name, order, resolve(asOf)}` | 同层同名抛 | exact effect disposer | 成分股规则是开放集（沪深300 / 自定义）；**`resolve` 必须带 asOf**（[05 §2](./05-data.md)：*"universe 必须带 as-of 语义"*） |

**表里没有的、也不该有的**：❌ 时钟（§4 不需要）、❌ 事件总线（§7.2 用实例内订阅表）、
❌ 存储后端（设计稿里回测结果进核心的 domain，§9；**现状是文件，见 §9 的现状块**）、
❌ 订单类型枚举（**闭集**，不做注册面 ——
新订单类型是"改撮合"，那是一次版本升级，不是一个可插拔项）。

### 5.3 每个注册面的三条共同纪律

1. **注册必须包在 `ctx.effect` 里**（[06 §5](./06-plugin-contract.md) 红线 5），
   否则 HMR 之后第二次激活会抛 `already registered`。
   disposer 的语义是宿主的：**body 立即执行、返回的 disposer 逆序执行、幂等、fiber 卸载时自动跑**
   （`H/vendor/cordis/src/fiber.ts:402-418` 的注释逐字：*"`execute` runs immediately; the disposers it
   produces are collected and run (in reverse order) either when the returned disposer is called or when
   the fiber unloads, whichever comes first. Calling the disposer twice is a no-op."*）
2. **id 必须带命名空间前缀** `<插件短名>:<局部 id>`（[06 §2.1](./06-plugin-contract.md)）。
   回测引擎自己注册的用 `backtest:`，子插件用 `aitrader:` 等。
3. **能力探测，不比版本号**（[06 §4](./06-plugin-contract.md)）：
   `if (!backtest.features.includes('matchingModel')) return`。

### 5.4 一个必须写下来的差别：nautilus 的四个模型家族**没有注册表**

**四个模型家族全部只是结构体字段直传**（没有名字、没有注册表、没有冲突语义）：

| 家族 | 持有形状 | Send? | 证据 |
|---|---|---|---|
| fill | `Rc<RefCell<dyn FillModel>>` | **!Send** | `nt/fill.rs:100`：`pub struct FillModelHandle(Rc<RefCell<dyn FillModel>>);` |
| latency | `Rc<dyn LatencyModel>` | **!Send** | `nt/latency.rs:43`：`pub struct LatencyModelHandle(Rc<dyn LatencyModel>);` |
| fee | `Rc<dyn FeeModel>`（同一形状） | **!Send** | `nt/fee.rs:65` 一带 |
| margin | `Arc<dyn MarginModel + Send + Sync>` | **Send + Sync** | `nt/margin-model.rs:28,64` |

消费点数量（**这个数字很值钱**，它说明"可插拔面有多窄"）：

| 模型 | 消费点 | 证据 |
|---|---|---|
| fill | **6 处** | `nt/matching-engine.rs` 内多处（`set_fill_model` `:569`、`fill_limit_inside_spread_or_false` `:575` 等） |
| fee | **唯一 1 处** | `nt/matching-engine.rs:5750` 一带 |
| latency | **唯一 1 处** | `nt/backtest-exchange.rs:886-905`（且**只在 `use_message_queue = true` 时参与**） |

⇒ **两个结论**：

1. **"用接口替代 `Rc` 互持"在同一个项目里有内部证据**：它的 venue / exec-client / engine 互相用
   `Rc<RefCell<>>` 持有（`nt/backtest-engine.rs:292-316` 一带），而 margin model 却用
   `Arc<dyn … + Send + Sync>`。**同一个项目证明了两种形状都可行。**
   我们取后者（接口 + `Send + Sync`），因为我们要在工作区之间并发跑（§7.2）。
2. **消费点这么少 ⇒ 我们的注册面不必做得更重**：`createRegistry` + 一个 `resolve(fidelity, venue)` 就够，
   **不需要**做一套插件级的能力协商。

### 5.5 `run_analysis` 的教训：**一个开关如果只控制一行日志，它就不该是一个配置字段**

`nt/backtest-engine.rs:2319-2323`：

```rust
if !self.config.run_analysis {
    return;
}

log_portfolio_performance(&self.kernel.portfolio.borrow().analyzer());
```

⇒ 它**只控制一行日志**，**不影响结果里的统计**（`get_result()` 走的是
`self.kernel.portfolio.borrow().statistics()`，`nt/backtest-engine.rs:1343`）。
我们的对应字段必须**名字说实话**：要么它真的控制"算不算指标"，要么它叫 `verbosePreRun`。
**这是本文要抄的一条最便宜的教训。**

---

## 6 · 一次运行的生命周期

> ⚠️ **现状（2026-11-27）：当前回测不经过 `ctx.jobs`，没有进度环、没有取消。**
>
> - `backtest.run` 是一条 host 动作，`run()` 内同步跑完（读 spec → 读数据 → Pine →
>   模拟 → 写 `result.json` → 追加报告），失败以带 `code` 的 Error 表达
>   （`bad-args` / `engine-missing` / `script-error`；`host/backtest/index.ts:19-24` 与 `:172-180`）。
> - 另一条路把回测落成执行会话：`POST /trading/backtest/sessions`（`host/trading/routes.ts:258`）
>   用引擎结果建一条 `kind: 'backtest'`、状态**直接 `stopped`** 的 Executor Session；
>   结果写进会话的 `result.json`，成交同时写 `transactions` 类 journal（`transaction.csv`），
>   账本归属 `sim:<executorSessionId>`（`host/trading/runtime.ts:1735-1796`）。
>
> 所以 §6.1–§6.7 的 `ctx.jobs` 语义、进度行、取消、`done` 契约全部是**设计稿**。
> 下面的宿主行号仍然是对的（那是 `ctx.jobs` 的真实契约），但它们描述的是**将来**接线时的约束。

**设计稿：全部照 `ctx.jobs` 的语义写**（`jobs-types.ts:104-158`）。逐段：

### 6.1 提交 → 排队

```
client 半：用户点「跑一次」
   ↓  ctx.invest / ctx.backtest 的一条 RPC（走 U-07 的 HTTP 面，或 client→host 的服务调用）
host 半：ctx.backtest.run(spec) → { executorSessionId, jobId }
```

**排队与并发上限是宿主给的，不是我们写的**：

| 事实 | 逐字证据 |
|---|---|
| 必须有 controller 挂上，否则 `start` 抛 | `jobs-local.ts:207-210`：`if (!this.servesOwner(owner)) { throw new Error('background jobs unavailable: no job controller serves this agent (load @deepseek-ai/dsh-tool-jobs in its composition)') }`；挂载点是 `tool-jobs.ts:246-247` 的 `ctx.jobs.attachController('tool-jobs')` |
| **每 owner 并发上限 10** | `jobs-local.ts:35`：`const DEFAULT_MAX_CONCURRENT_JOBS_PER_OWNER = 10` |
| owner 是 `SessionId` | `jobs-types.ts` 的 `JobSpec.owner?: SessionId`；注释逐字：*"Owning session. Access is fenced by it, and the owner's live Agent must be the one currently registered under that id: its disposal cancels and awaits the job."* |
| `run(job)` **同步**返回 hooks | `jobs-types.ts`：*"Start the work after preflight and synchronously return its hooks."* |

⚠️ **上限 10 是"每 owner"**，所以"同一会话里点 11 次"会失败。这条**必须显示给人**：
第 11 次要给出"你已经有 10 个回测在跑"的可断言文案，而不是一个裸异常
（[AGENTS.md](../../AGENTS.md) 的数据态约定）。

### 6.2 `ctx.backtest.run()` 的形状（设计稿；**照 `tool-workflow` 接线**）

`tool-workflow.ts:269-312` 是最佳先例，逐字结构：

```ts
const jobs = ctx.get('jobs')                       // ① 可选服务一律 ctx.get()，不用静态 inject
if (jobs === undefined) throw new Error('…')        // ② 缺席 = 响亮地说出来
const jobId = jobs.start({
  kind: 'backtest',                                 // ③ kind 必须先在 JobKindMap 里声明合并
  label: `${spec.strategyName} · ${spec.universe}`,
  owner: parent.id,                                 // ④ SessionId
  run: (job) => {
    // ⑤ 同步启动；同步抛错 ⇒ 注册表什么都没登记，调用方拿到一个普通错误
    const run = engine.start(spec)
    const done = run.result.then(async (result): Promise<JobOutcome> => {
      try { await run.dispose() } catch (e) { ctx.logger.warn(…) }   // ⑥ done 绝不 reject
      return jobOutcomeOf(result, spec.strategyName, maxResultChars)
    })
    return {
      cancel: (reason?: string) => { run.cancel(reason ?? 'backtest job killed') },
      done,
    }
  },
})
```

`kind` 的声明合并逐字照 `tool-workflow.ts:35-39`：

```ts
declare module '@deepseek-ai/dsh-jobs' {
  interface JobKindMap {
    backtest: 'backtest'
  }
}
```

### 6.3 进度：**一行字符串 + log 通道**

**这是宿主契约里最容易做错的一处**：

| 事实 | 逐字证据 |
|---|---|
| **进度是一行字符串，不是百分比结构** | `jobs-types.ts` 的 `JobHandle.updateProgress`：*"Replace the live progress line (`3/10`, the current phase)."* |
| 大输出走 `append(text, {channel})` | `jobs-types.ts` 的 `JobHandle.append`：*"Append one chunk to the output ring. Offsets advance by the chunk's UTF-8 byte length; an empty chunk is dropped without waking observers."* |
| UI 侧渲染的是这一行 | `H/packages/client/ui-jobs/src/client/JobListAction.tsx:82-84`：`function jobDetail(job) { return job.progress ?? job.detail }` |

**照 `workflow-record.ts:36-54` 映射**：

```ts
// 设计稿：dsh-invest-backtest 的进度映射（该包不存在）
run.on('backtest/phase', (info, title) => {
  active.get(info.id)?.updateProgress(title)                     // 一行：阶段名
  active.get(info.id)?.append(`▸ ${title}\n`, { channel: 'log' })
})
run.on('backtest/trade', (info, fill) => {
  active.get(info.id)?.append(formatFill(fill) + '\n', { channel: 'log' })   // 明细走 log
})
```

**两条纪律**：

1. **进度行必须是"人能读的一句话"**，例 `已处理 1,284 / 3,600 根日线（茅台 2020-01-02 → 2020-06-30）`。
   **不要**塞 JSON、不要塞百分比（契约里没有这个结构）。
2. **明细绝不进进度行**。一次 5 年日线的回测有 ~1200 个交易日 × N 个标的，
   全部塞进 `append` 会把 ring 打满（默认保留 256 KiB，`jobs-local.ts:38` 的
   `DEFAULT_RETAIN_BYTES = 256 * 1024`；结算后只留 16 KiB，`:41`）。
   ⇒ **只 append "发生了什么"（成交、阶段切换、警告），不 append "每一步"**。逐笔明细进结果记录（§9）。

### 6.4 取消：**两层，缺一不可**

| 层 | 谁做 | 逐字证据 |
|---|---|---|
| **注册表层（只标记）** | `job.cancel(reason)` + `job.status = 'stopping'` | `jobs-local.ts:458-470` 的 `killJob`：注释逐字 *"Cancel first so a throw leaves lifecycle state unchanged."*；*"Last writer wins on purpose: the detail reports the latest kill intent."* |
| **生产者层（真停）** | **范例**：`H/packages/shell/tool-bash/src/background.ts:99-128` 的 `AbortController` + `process.kill()` | — |

⇒ **我们的 `cancel` 必须真的 abort**：

```ts
cancel: (reason?: string) => {
  controller.abort(reason ?? 'backtest job killed')   // ← 真停的唯一入口
}
```

**不配合的代价（宿主明说）**：`jobs-local.ts:664-680` 的 `cancelForTeardown`，
逐字注释 *"A throwing cancel force-fails the record and reports a possible orphan"*，
日志文案逐字 *"cancel threw during teardown; job record forced failed and **work may be orphaned**"*。
⇒ 我们的 `cancel` **不许抛**：abort 是同步的、幂等的，worker 的回收由 `done` 负责（见下）。

**取消后的迟到写入会被记录并丢弃**（这是宿主的保证，不是我们的）：

- 输出：`jobs-local.ts:511-522` 的 `appendRing`：`if (job !== undefined && isTerminal(job.status)) { if (writer === 'producer') this.selfCtx.logger.warn(...); return }`
- 进度：`jobs-local.ts:560-566` 的 `updateProgress`：同样的 `warn` + `return`

⇒ **我们的生产者不需要自己检查"是不是已经取消了"**，但**必须**在 `done` 里释放资源
（见 §6.5），否则 `stopping` 会一直挂着。

### 6.5 `done`：**绝不 reject**

| 事实 | 逐字证据 |
|---|---|
| `JobHooks.done` 的契约 | `jobs-types.ts`：*"Resolves after the producer releases its resources, not merely when work finishes. **Must not reject**; the runtime converts a rejection to `failed`."* |
| 注册表侧的收敛 | `jobs-local.ts:246-253`：`hooks.done.then(outcome => outcome, (error) => { this.selfCtx.logger.warn('jobs: job … producer done promise rejected (producer contract violation)…'); return { status: 'failed', detail: String(error) } })` |
| 参考实现的写法 | `tool-workflow.ts:295-297` 的 `try { await run.dispose() } catch { ctx.logger.warn(...) }` —— **`done` 的 body 自带 try/catch** |

**我们的 `done` 的三段**：

```
1. await worker.terminate()（或 subprocess 的 close）       ← "releases its resources"
2. 把结果记录落盘（§9）                                      ← 唯一的必做副作用
3. return { status, detail }                                 ← 正常结束/取消/失败
```

⚠️ **第 2 步失败怎么办？** —— `done` 仍然**不 reject**；返回
`{ status: 'failed', detail: '回测已完成，但结果没能存下来：<原因>' }`。
理由：`status: 'succeeded'` 是一个**承诺**（"结果在 §9 的那张表里"），
存不下就不能承诺（[13 §14.3](./13-layout-state.md) 的"不许撒谎"是同一条纪律）。

### 6.6 结果落盘 → 详情页

```
done 之前：写 BacktestRecord（§9）
done 之后：client 半的 roster 流已经知道这个 job 结算了
            ↓ 用户点「查看」
           ctx.backtest.getRun(executorSessionId) → BacktestRecord → 结果视图（§10）
```

**为什么详情页不走 job 的 output ring**：ring 是**环形 + 会被裁剪**的
（`DEFAULT_RETAIN_BYTES` / `DEFAULT_SETTLED_RETAIN_BYTES`，`jobs-local.ts:38,41`），
而结果记录是**持久**的。**两件事，两个容器。**

### 6.7 生命周期全景图

```
提交
 │  run(spec)  ← 同步；同一个 spec 的重复提交按 §8.4 幂等
 ▼
ctx.jobs.start({kind:'backtest', owner: sessionId, run})
 │  ├─ 前置：必须有 controller（tool-jobs）；每 owner 上限 10
 │  ├─ run(job) 同步返回 {cancel, done}
 │  ▼
排队 ──(上限满)─→ 抛（不是排队等待！宿主没有队列）──────────→ 显示"已有 10 个在跑"
 │
 ▼
跑
 │  ├─ updateProgress('正在取数 / 正在撮合 / 正在算指标')     ← 一行
 │  ├─ append(成交明细, {channel:'log'})                      ← 有界
 │  └─ controller.signal 在每一步被检查（§7.3 的让出点）
 │
 ├──(用户按两次停止)──→ job.cancel(reason) → controller.abort(reason)
 │                          ↓
 │                     注册表置 stopping（不改终态）
 │                          ↓
 │                     worker/subprocess 真的停 → done resolve
 │
 ▼
结算
 │  ├─ 写 BacktestRecord（输入 + 结果 + 状态 + version）
 │  └─ done → JobOutcome{status: 'succeeded'|'failed'|'cancelled'}
 │
 ▼
详情页
    ctx.backtest.getRun(executorSessionId) → 净值曲线 / 指标 / 成交明细
```

---

## 7 · 执行位置

> ⚠️ **未落地**：下面三个方案（worker / 子进程 / 分片让出）都**没有**被采用。
> 当前 `backtest.run` 在 host 主线程同步跑完（`host/backtest/index.ts` 的 `run`），
> 没有让出点、没有取消；回测执行会话那条路也是一次性算完再落盘。

**三选一：worker / 子进程 / 分片让出。** 三条先例（都来自宿主，可直接引）：

| 方案 | 先例 | 逐字证据 |
|---|---|---|
| **全新 Node 子进程** | `H/packages/ptc-runtime/ptc-runtime-node/src/index.ts:156,240`（传 `AbortSignal`） | `:156-161`：`const signal = spec.signal === undefined ? controller.signal : AbortSignal.any([spec.signal, controller.signal])`；`:240`：`handle = this.ctx.subprocess.spawn({ argv: …, cwd: spec.cwd, env, stdio: {…}, graceMs: this.config.graceMs, signal })` |
| **`node:worker_threads`** | `H/packages/session/session-persistence-jsonl/src/migration-verifier.ts:140` | `:135,140`：`signal?.throwIfAborted()` → `const worker = new Worker(entry, options)` |
| **分片让出** | `H/packages/api/session-controller/src/list.ts:139-160` | `:139,146,150-152`：`let yieldDeadline = performance.now() + this.workSliceMs`；`if (performance.now() >= yieldDeadline) { await scheduler.yield(); signal?.throwIfAborted(); yieldDeadline = … }` —— **让出点就是取消检查点** |

### 7.1 判断：**v1 用分片让出，不引入 worker/subprocess**

三条理由：

1. **回测的主要成本是数据面的 IO 与撮合的纯计算，而两者都已经在 host 主线程之外**：
   IO 走 provider（HTTP），撮合是 CPU 密集但**可分片**（每个 bar / 每个标的是一片的自然边界）。
   `session-controller/src/list.ts` 的先例正是同一个形状（一个长循环 + deadline + 让出）。
2. **worker/subprocess 的代价是"数据要序列化过边界"**。我们的 `Bar[]` 是紧凑的数值数组，
   但一次 5 年 × 300 标的的日线过 `postMessage` 或 stdio 会**复制一遍**，
   而分片让出是**零拷贝**的（同一份 `SharedArrayBuffer` 或同一份普通数组）。
3. **取消语义最干净**：让出点紧跟 `signal?.throwIfAborted()`（照 `list.ts:150-152`），
   于是"取消"= 下一个让出点抛 `AbortError`，**没有孤儿**。
   worker/subprocess 需要多一层"terminate 是否真的完成"的等待（`done` 的第 1 步，§6.5）。

### 7.2 ★ 但我们必须偏离 nautilus 的一处：**它一个进程只能跑一个回测**

这是本文最重要的一条结构性发现：

| 事实 | 逐字证据 |
|---|---|
| **一个进程只能跑一个回测** | `nt/backtest-node.rs:353-360`：<br>`anyhow::ensure!(configs.len() <= 1, "Only one run config per BacktestNode is supported (kernel MessageBus is a thread-local singleton)")` |
| **根因** | `nt/msgbus.rs:111-112`：`thread_local! { pub(super) static MESSAGE_BUS: RefCell<Option<Rc<RefCell<MessageBus>>>> = const { RefCell::new(None) }; … }` —— **每个线程一个、只能初始化一次** |
| `BacktestNode` 本身是**为批量设计的**（`configs: Vec<BacktestRunConfig>` + `engines: AHashMap<String, BacktestEngine>`） | `nt/backtest-node.rs:57-61` |
| 互相持有的形状 | `nt/backtest-engine.rs:105` 的 `venues: IndexMap<Venue, Rc<RefCell<SimulatedExchange>>>`；`:292-316` 一带 |

⇒ **"它想做批量，但它做不到并发"** —— `Vec` 只能在**同一线程上串行**跑完一个再跑下一个
（每个引擎 `dispose()` 之后下一个才能初始化 msgbus）。

**我们必须偏离，而理由不是口味：**

| 我们的形状 | 它换来什么 |
|---|---|
| **一个工作区一个回测引擎实例**（[05 §10.1①](./05-data.md) 已经要求"数据源注册表每工作区一份"） | 每个实例持有**自己的** `cache` / `portfolio` / `cursor` / `metrics` |
| **事件分发用实例内订阅表，不是全局总线** | 没有"每线程一个单例"这个约束 ⇒ **可以并发** |
| **一个实例是一个 `ctx.isolate` 子树** | 服务解析按 isolate label 走（`H/vendor/cordis/src/context.ts:109-125` 的 `isolate(name, label?)`；解析在 `H/vendor/cordis/src/reflect.ts:233-241`；真实用例 `H/packages/subagent/subagent/tests/working-directory.spec.ts:96`） |
| **契约要求实现是 `Send + Sync`**（照 nautilus 的 margin model，`nt/margin-model.rs:28,64`） | 实例之间可以真正并行，不是因为"我们信任实现" |

⇒ **于是我们能同时跑多个工作区的回测，它做不到。这是本节唯一一处"我们的形状比参照项目更强"的地方**，
而且它**不是**因为我们更聪明：是因为我们不把事件总线做成线程级单例。

⚠️ **但这不等于 v1 就要真并发**：v1 可以"一次跑一个 run，但不同的 run 属于不同的工作区实例"。
真正要守住的不变量是：**任何状态都不许住在模块级单例里**。
判据（可 grep）：`src/**` 里除 `shared/` 的纯常量之外，**不许有 `let`/`const` 的可变模块级状态**。

### 7.3 让出点的实现形状（照 `list.ts`）

```ts
const WORK_SLICE_MS = 8                      // 一个帧预算的余量

async function runSlices(cursor: SeriesCursor, signal: AbortSignal): Promise<void> {
  let deadline = performance.now() + WORK_SLICE_MS
  while (!cursor.done) {
    signal.throwIfAborted()                  // ← 让出点之外的第二次检查（每步）
    stepStrategy(cursor)
    const t = cursor.t                                              // 进度是一行
    job.updateProgress(`已处理 ${cursor.progress.done} / ${cursor.progress.total} 根（截至 ${fmt(t)}）`)
    if (performance.now() >= deadline) {
      await scheduler.yield()
      signal.throwIfAborted()                // ← 让出点就是取消检查点
      deadline = performance.now() + WORK_SLICE_MS
    }
  }
}
```

**两条纪律**：
1. **`yield` 之后必须紧跟 `throwIfAborted()`**（`list.ts:150-152` 逐字如此）——
   否则"让出期间被取消"会被吞掉。
2. **`WORK_SLICE_MS` 要可注入**（我们的 `frame-batch.ts:22-24` 同一条纪律：
   *"调度器必须注入"*）—— 否则"每 N 毫秒让出一次"这条性质只能在真浏览器里被验证。

### 7.4 什么时候升级到 worker/subprocess

**触发条件（写成判据，不写成"以后再优化"）**：

| 触发条件 | 升级到 | 为什么 |
|---|---|---|
| 一次 run 的**单步**（一个 bar 的横截面撮合）超过 ~50ms | **worker_threads** | 让出已经救不了"一步太长"；`migration-verifier.ts:140` 是现成范式 |
| 需要跑**不可信的第三方策略代码** | **子进程**（+ 权限围栏） | worker 与主线程共享进程（可以读到凭据）；子进程才能真正隔离。`ptc-runtime-node` 就是为此存在的（`:156,240` 传 `AbortSignal` + `ctx.subprocess.spawn`） |
| 需要 **CPU 并行**（多标的 × 多参数） | **worker pool** | 分片让出是并发的**反面**；它是"一次只做一点" |

**v1 的立场**：不做。写了触发条件，就不会在需要时重新论证。

---

## 8 · 确定性

> ⚠️ **现状（2026-11-27）**：工作区回测（`backtest.run`）的 `result.json` 确定性靠三件事 ——
> 输出里**没有"现在"**（无时间戳、无随机 id）、键序固定、指标/净值/成交统一按 6 位小数取整
> （`host/backtest/index.ts:13-14,58-59`）；文件走临时文件 → fsync → rename
> 的原子写（`:697-726`）。**没有**规范字节表示、没有 blake3 digest、没有
> `first_divergence`、没有 `randomSeed` 字段。§8.4 那套 digest 机制是设计稿。
> §8.1 的"随机种子是 run 字段"同样未落地 —— 当前模拟里没有随机数，
> 所以"同输入同结果"今天成立，但它是靠**没有随机源**，不是靠种子。
> （回测执行会话的 `result.json` 里有一个 `asOf: now`，那是落盘时刻的出处字段，
> 不参与任何计算，见 `runtime.ts:374-400`。）

**这一节回答**：时钟、随机种子、迭代顺序各自怎么保证可复现；
**所有**会引入不确定性的点列出来。

### 8.1 三条各自怎么保证

| 维度 | nautilus | 我们 |
|---|---|---|
| **时钟** | `VirtualClock`（`nt/virtual-clock.rs:48`），且回测**强制**是它（`nt/backtest-engine.rs:2214-2215`）；单调断言 `:85-88` | **没有时钟**：时间是游标的参数（§4.4）。**结构上更强**：一个不存在的量不可能不确定 |
| **随机种子** | `random_seed: Option<u64>` **只是 fill model 的构造参数**（`nt/fill.rs:169`），**不是任何配置字段** —— `crates/backtest/`、`crates/adapters/sandbox/`、`crates/system/` **grep `random_seed` 全未找到**（本机核实）。不设 ⇒ `StdRng::from_rng(&mut rand::rng())` 走 **OS 熵**（`nt/fill.rs:238-255` 的 `default_std_rng`），注释逐字 `StdRng::from_rng(&mut rand::rng()) // dst-ok: outside madsim runtime` | **`randomSeed` 是一等 run 字段**（必填或有显式默认），并且**进结果记录**（§9）。理由：`random_seed` 当构造参数意味着"同一次 run 换个提交路径就可能换种子"，而它是**输入**的一部分 |
| **迭代顺序** | 见 §8.2 | 见 §8.2，**并且我们把它写成契约** |

⚠️ **更正上一版口径**：`random_seed` **不是** `BacktestEngineConfig` /
`BacktestVenueConfig` / `BacktestRunConfig` 的字段。**它是 fill model 的构造参数。**

### 8.2 排序：**顺序 = 注册顺序**，必须写成契约

nautilus 的 tie-break 是**三层**，逐层给证据：

| 层 | 规则 | 逐字证据 |
|---|---|---|
| 1 | 主键 **`ts_init`**（**不是 `ts_event`**！） | `nt/data-iterator.rs:363-364`：`fn replay_key(data: DataRef<'_>) -> ReplayKey { let ts = data.ts_init();` |
| 2 | 相等时按 **流优先级 = 注册顺序** | `nt/data-iterator.rs:148-158`：`self.next_priority_counter += 1; let sign = if append_data { 1 } else { -1 }; sign * self.next_priority_counter` |
| 3 | 再相等时按**流内 stable sort 的插入序** | `nt/data-iterator.rs:457-478` 的 `impl Ord for HeapEntry`：`self.key.cmp(&other.key).then_with(|| self.priority.cmp(&other.priority)).then_with(|| self.index.cmp(&other.index)).reverse()` |
| 跨 venue | **`IndexMap` 的插入序** = `add_venue` 顺序 | `nt/backtest-engine.rs:105`：`venues: IndexMap<Venue, Rc<RefCell<SimulatedExchange>>>`；消费点 `:2079-2103`（`self.venues.iter()` 收集 `active_venues` 后按序处理） |

⇒ **我们的契约（逐条写死）**：

```
回测里的数据与 venue 的处理顺序 = 注册顺序，不是名字排序。
  · 数据流：addStream 的顺序（同名替换保留原优先级 —— 照 nt/data-iterator.rs:148-151 的
    "Named replacements retain their original priority"）
  · 标的：universe 里 instrumentIds 的**数组序**（[05 §5.1①] 的等长 null 对齐已经保证
    "长度与顺序与请求的 instrumentIds 一致"）
  · 场地：addVenue 的顺序
```

**为什么必须写成契约**：因为**两种顺序都"对"**。两个人拿不同的注册顺序会得到**不同但都可辩护**的结果，
而"回测结果能拿来比较"是 [11 §4](./11-layering.md) 里回测引擎必须提供的东西之一。
**一条没写下来的顺序，就是一个半年后会变成 bug 的特性。**

配套两条：
- **禁止按 `Map`/`Set`/`Object.keys` 的迭代序决定语义**（`Object.keys` 对整数键有特殊顺序，
  这是"看起来稳定、实际上改写一个键就变"的典型）。
- **结果记录里必须存下注册顺序**（§9 的 `inputs.order`），否则"两次跑出不同结果"无法定位。

### 8.3 它会引入不确定性的**全部**点（逐条处置）

前一版只列了"随机种子"，这是不够的。下面**13 条**（nautilus 侧的取证 + 我们的处置）：

| # | 不确定源 | nautilus 的事实（证据） | 我们的处置 |
|---|---|---|---|
| 1 | **`UUID4` 用 OS 熵** | `crates/core/src/uuid.rs:60-87`：`pub fn new()` → `new_bytes()` → `rand::rng().fill_bytes(&mut bytes)` | **`executorSessionId` 由我们在结果记录里显式存**，并且它**不参与**任何语义；结果比对时**排除**它（§8.4） |
| 2 | **`use_random_ids`** | `nt/backtest-config.rs` 的场地字段（凡 `use_random_ids` 为真则订单/持仓 id 随机） | **默认 false，且我们不做这个开关**（订单 id 必须可按位置复现） |
| 3 | **`run_id`** | `nt/backtest-engine.rs:807` 的 `self.run_id = Some(UUID4::new())` | 同 1 |
| 4 | **`machine_id` / `trader_id`** | `BacktestResult` 的字段（`nt/backtest-result.rs:95-96`） | **不进结果记录**（它们是部署属性，不是回测输入） |
| 5 | **墙钟** | `run_started = Some(UnixNanos::from(nanos_since_unix_epoch()))`（`nt/backtest-engine.rs:808`）；`elapsed_time_secs` 进结果（`nt/backtest-result.rs:104`） | **不进结果记录**（"跑了多久"不是回测的产出；进度条自己会说） |
| 6 | **日志时间戳** | 回测里被特意改成静态：`logging_clock_set_static_mode(); logging_clock_set_static_time(start_ns.as_u64())`（`nt/backtest-engine.rs:829-830`） | 照抄：日志时间戳用**游标时间**，不用墙钟 |
| 7 | **哈希容器迭代序** | `AHashMap` / `AHashSet` 在多处（如 `nt/backtest-engine.rs:106-108` 的 `has_data` / `has_book_data` / `has_book_processed`） | **任何进结果的东西先排序**；契约里禁用哈希容器迭代序（§8.2） |
| 8 | **fill model 的 RNG** | OS 熵（`nt/fill.rs:238-255`） | `randomSeed` 是 run 字段（§8.1） |
| 9 | **latency model 的 RNG** | **不可能有**：方法全 `&self`（`nt/latency.rs:43` 的 `Rc<dyn LatencyModel>`） | 照抄：延迟模型的接口**不许** `&mut self` |
| 10 | **并发线程数** | 单线程（`Rc`/`!Send` 贯穿） | **v1 单 run 单线程**；真并发时"结果按 run 隔离"，同一 run 内部不许并行（否则归约顺序不确定） |
| 11 | **浮点归约顺序** | 未找到它对此的保证 | **契约**：所有跨标的/跨时间的归约必须**按 §8.2 的顺序**，且**禁止** `Promise.all` 式的乱序归约 |
| 12 | **`dispose_on_completion`** | `nt/backtest-config.rs:1118-1119` 的字段（默认 true） | 不抄；它是内存管理，不是语义 |
| 13 | **`CanonicalBacktestResult` 的"噪声排除"** | `nt/backtest-engine.rs:1373-1376` 的 doc 逐字：*"This projection excludes host, process, random identity, wall-clock, and elapsed-time noise."* | **照抄这个思路**：我们的 `BacktestRecord` 分两段 —— `inputs` / `results`（**参与逐位比对**）与 `provenance`（**不参与**：executorSessionId、机器、时间、耗时） |

### 8.4 ★ "同一份输入跑两次结果逐位相同"怎么落地

**它需要三个东西**，缺一不可：

1. **一个规范的字节表示**：照 `CanonicalBacktestResult`（`nt/backtest-result.rs:116-120` 的
   *"Versioned deterministic projection of observable backtest state."*）。
   它的四件套值得**逐个抄**：
   | 件 | 逐字证据 |
   |---|---|
   | 版本化 + 校验 | `nt/backtest-result.rs:178-201` 的 `from_slice`：`validate_document` → `canonicalize_document` → `ensure!(normalized == document, "canonical backtest result violates the version 1 encoding rules")` → `ensure!(canonical == bytes, …)` |
   | 紧凑 UTF-8 JSON（无尾随数据） | `:205-213` 的 `to_bytes` |
   | **digest** | `:215-223`：*"Returns `blake3:` followed by the 32-byte BLAKE3 digest as 64 lowercase hex digits."* |
   | **首处分歧**（不是"相等/不相等"） | `:231-235` 的 `first_divergence`；`CanonicalResultDivergence` 用 **RFC 6901 JSON Pointer**（`:123-131`） |
2. **归一化**：`from_state` 里先 `sort()` 三个 id 列表（`nt/backtest-result.rs:237-240`：
   `state.actor_ids.sort(); state.strategy_ids.sort(); state.exec_algorithm_ids.sort();`）
   ⇒ 我们照做：所有 id 列表**进结果前排序**。
3. **两段划分**：`inputs` + `results` 参与比对，`provenance` 不参与（上表 #13）。

**为什么 digest 比"逐字段比较"值钱**（我们的用途）：

- **去重**：同一个 `(inputs, randomSeed)` 的两次 run 得到同一个 digest ⇒ 第二次不必重跑，
  直接把第一次的记录指过去。**这是免费的缓存，而且它的键是内容。**
- **可比性**：用户改了一个参数，digest 变了 —— 界面上"这两次回测是不是同一次"这个问题
  有**一个字符串**的答案（`nt/backtest-result.rs:215-223` 的形态）。
- **可复现声明**：结果页显示 digest 的**前 12 位**，用户可以在 issue 里贴它。

⚠️ **一个必须说的限制**：`CanonicalBacktestResult` **在 nautilus 里没有导出到 Python**
（`crates/backtest/src/python/result.rs` 里没有它）—— 也就是说**它自己并没有让用户用上这个能力**。
我们要**导出**（设计稿里它是 `ctx.backtest` 的返回值之一 —— 当前回测结果里没有 digest）。

另外，`BacktestResult` 是 `#[derive(Debug, Serialize)]`（`nt/backtest-result.rs:85,94`）
—— **只有 `Serialize`，没有 `Deserialize`**。⇒ **它是单向的**：能写出、不能读回。
这恰好说明"它没打算被当成一条可恢复的记录"（§9）。

### 8.5 确定性的**边界**：什么不保证

写下来，免得被当成万灵药：

- **不保证跨版本相同**。改了撮合规则、改了指标定义、改了默认 fidelity，
  同一份输入会给出不同结果。**这是特性**：不 bump 版本而改变结果才是灾难。
  ⇒ 结果记录里必须有 `engineVersion`，并且**digest 的语义是"同一版本内"**。
- **不保证跨平台逐位相同**（浮点）。v1 的实际立场：**同一台机器、同一个版本内逐位相同**；
  跨平台比较用**容差**（且容差要显示出来，不要假装精确）。
- **不保证"多次取数"的同一性**：如果策略在一步里查了两次同一个 as-of，
  两次都命中同一份缓存（§4.4 不变量 2）。**若上游在这一步之内被修订**，
  我们必须靠 `asOfKey` 的缓存命中把它挡住 —— 这是**必须测**的一条。

---

## 9 · 结果落盘

> ⚠️ **现状（2026-11-27）：没有 `backtestRuns` 表，回测记录不进核心 storage domain。**
> 今天有两套落盘，都不是本文设计的 `BacktestRecord`：
>
> | 路径 | 落哪 | 内容 |
> |---|---|---|
> | 工作区文件回测（`backtest.run`） | `<workspace>/backtest/<name>/result.json` | `{name, source, scriptHash, metrics, equity, trades}`；并尽力把摘要追加进 `chart.json.reports[]`（`host/backtest/index.ts:821-839`） |
> | 回测执行会话 | `<workspace>/.dsh/invest/strategies/<slug>/sessions/<session>/` | `result.json`（`schemaVersion: 1`、`data` 数据窗口、`metrics` 指标、`lastTransactionSeq`，`runtime.ts:374-400`）+ `transaction.csv` / `position.csv` / `events.jsonl` / `audit.jsonl`（`journal.ts` 的 `JournalKind` 四类）。另有工作区级 `<workspace>/.dsh/invest/audit.jsonl` 记账户/策略/凭据事件（`runtime.ts:1615-1719`） |
>
> 两条路都**不写** `fills` / `holdings` 表 —— 与 §9.4 的结论一致，但**不是**靠
> `backtestRuns.results.fills` 实现的（那张表不存在）。
> 所以 §9.2 的 `BacktestRecord` 形状、§9.3 的键、§9.5 的版本对齐、§14/§16 的
> 存储插件化，全部是**设计稿**。

### 9.1 一次回测 = **一条可序列化的记录**

按 [12 §1](./12-user-data.md) 的三个判据分类：

| 判据 | 这次回测的答案 |
|---|---|
| **这份数据是谁说的？** | **我们算的**（`fills` 是"已发生的事实"、`holdings` 是"外部世界的说法"、回测记录是**我们的计算产物**） |
| **它能不能被推翻？** | **不能**（输入定了、引擎版本定了，结果就定了）。但它**可以被重算** —— 所以它必须能被删除并重建 |
| **如果没有它，会出什么错？** | 用户**看不见历史回测**，也就无法比较"改了这个参数之后是变好还是变坏"——而那是回测的全部价值 |

⇒ **它是一张新表**（[12 §5](./12-user-data.md) 的缺口清单要补上它）：

⚠️ **未落地：`backtestRuns` 表不存在，`backtestRecord` 校验器也不存在。**
下面只是设计稿的形状（`dsh-invest-backtest/src/host/storage/` 这个路径也不存在）。

```ts
// 设计稿：dsh-invest-backtest/src/host/storage/  —— 注册进核心的 domain（[06 §5 红线 3]）
backtestRuns: domainTable<RunKey, BacktestRecord>(backtestRecord)
```

⚠️ **它必须进核心的 `INVEST_DOMAIN`，不是自己开一个 domain。** 依据：

- [06 §5](./06-plugin-contract.md) 红线 3：*"用户数据必须落核心的 domain。自选、持仓、成交、策略配置是跨插件共享的；
  你写进自己的存储，别的插件看不见"* —— 设计稿里回测记录要被 `ai-trader` 读、要被资产页引用、
  要被结果视图渲染，**三个消费者**。
- [05 §3.4](./05-data.md) 第 1 条：*"一个 domain 是为了共享一条写链"*。
  回测记录与 `fills` 必须在同一条写链上（见 §9.4）。

### 9.2 形状：三段

```ts
/** 一次回测的完整记录。它就是 [§8.4] 那个"规范字节表示"的来源。 */
export interface BacktestRecord {
  /** 记录自己的格式版本。语义见 §9.5。 */
  version: number

  // ── ① 输入：参与逐位比对 ───────────────────────────────────
  readonly inputs: {
    /** 策略的**数据形态**（[U-19]：先做数据）。 */
    readonly strategy: StrategySpec
    /** 标的与频率。顺序有意义（[§8.2]）。 */
    readonly universe: { readonly instrumentIds: readonly InstrumentId[]; readonly resolution: Resolution }
    /** 时间区间。**半开** `[from, to)`，避免"两天都算"这类差一错误。 */
    readonly range: { readonly from: EpochMs; readonly to: EpochMs }
    /**
     * ★ 本次 Executor Session 的**唯一** as-of 基准（§4）。
     * 取数时每一步用 `asOfAt(cursor.t)`，而 `cursor.t` 的起点与步长由它决定。
     */
    readonly asOf: AsOf
    /** 成本模型的 route（[§5.2] #2）。**必须显式**，含零费率。 */
    readonly fees: { readonly route: string; readonly params: Readonly<Record<string, number>> }
    /** 滑点与成交模型的 route（[§5.2] #1、#3）。 */
    readonly slippage: { readonly route: string; readonly params: Readonly<Record<string, number>> }
    readonly matching: { readonly route: string; readonly fidelity: string }
    /** 延迟模型 route；`null` = 无延迟（照 nautilus 的默认）。 */
    readonly latency: { readonly route: string; readonly params: Readonly<Record<string, number>> } | null
    /**
     * ★ 随机种子。**一等输入**，不是实现细节（[§8.1]）。
     * `null` = 这份记录**放弃了逐位复现**（界面上要说出来）。
     */
    readonly randomSeed: number | null
    /**
     * ★ 注册顺序快照（[§8.2]）。没有它，"两次跑出不同结果"无法定位。
     */
    readonly order: { readonly dataStreams: readonly string[]; readonly venues: readonly string[] }
  }

  // ── ② 结果：参与逐位比对 ───────────────────────────────────
  readonly results: {
    /** 净值曲线。键是游标时间（[§8.2]：整数键的顺序问题 ⇒ 用**有序数组**，不用对象）。 */
    readonly equity: readonly { readonly t: EpochMs; readonly value: number }[]
    /** 指标快照。**按名排序**（[§8.2]）。 */
    readonly metrics: readonly { readonly name: string; readonly value: number | null }[]
    /** 成交明细。**按 (t, 标的序, 序号) 排序**。 */
    readonly fills: readonly BacktestFill[]
    /** 本次 Executor Session 实际用到的指标集（回答"为什么没有最大回撤"，[§3.3]）。 */
    readonly metricSet: string
    /** 引擎的语义版本。digest 的语义只在同一版本内（[§8.5]）。 */
    readonly engineVersion: string
    /** 规范字节的 blake3（[§8.4]）。 */
    readonly digest: string
  }

  // ── ③ 出处：**不**参与逐位比对 ─────────────────────────────
  readonly provenance: {
    readonly executorSessionId: string
    readonly startedAt: number
    readonly finishedAt: number | null
    /** 结算状态。与 `ctx.jobs` 的终态同形。 */
    readonly status: 'succeeded' | 'failed' | 'cancelled'
    /** 失败/取消时的可读原因（[§6.5]：`succeeded` 是一个承诺）。 */
    readonly detail?: string
  }
}
```

### 9.3 键怎么按工作区分区

**这是本文最"我们自己定义"的一处**，必须写清我们做了什么创新：

> ⚠️ **宿主里没有任何插件按 workspace 分区数据。** 唯一近似是 session 日志用
> `projectDir(root, cwd)`（`H/packages/session/session-persistence-jsonl/src/format.ts:254-269`），
> 而 Workspace 注册表自己是一张 `workspaces` 表（`H/packages/workspace/workspace/src/spec.ts:76-83`）。
> **所以"按工作区给用户数据分区"这一层是我们定义的。见 [05 §10](./05-data.md) 的四条强制后果。**

按 [05 §10.1④](./05-data.md) 的**唯一**可行方案（domain 是模块加载期静态声明的，不能动态建 domain）：

```
记录键 = <单射编码后的 workspaceId> + 分隔 + <记录局部 id>
```

而 [13 §3.2 第 3 条](./13-layout-state.md) 已经**点名了一个现存的 bug**：

> ⚠️ **用户数据表目前还没有"工作区"这一段。** `watchlistKey(instrument, venue)`（`domains.ts:63-65`）
> 与 `holdingKey`、`fillKey`、`providerKey` 的复合键里**没有 workspace** …
> 必须加进 `toRecordKey(...parts)`（顺序有意义），否则两个编码体系会开始互相渗透。

**所以回测记录的键必须一次做对**（不要重犯四张表的错）：

> ⚠️ **未落地**：没有 `backtestRunKey`，也没有加表；下面仍是设计稿。
> 现状的"键"是文件路径：工作区回测按 `<name>` 分目录（`host/backtest/index.ts:37-41` 的
> `NAME_RE` 挡住穿越），执行会话按 `strategies/<slug>/sessions/<session>` 分目录
> （`runtime.ts:592-596` 的注释与 `sessionDirOf`）。

```ts
/**
 * 回测记录的键。**workspaceId 是第一个 part**，因为 [05 §10.1④] 要求
 * "删一个工作区 = 按前缀删记录"，而前缀只能是第一个 part。
 */
export function backtestRunKey(workspaceId: string, executorSessionId: string): string {
  // keyOf(...parts) 与四个既有键走同一入口（domains.ts:95-98）：
  //   JSON.stringify(parts) → UTF-8 → 十六进制，再 recordKey() 校验字符集（shape.ts:61-66）
  return keyOf('backtestRun', workspaceId, executorSessionId)
}
```

**四条推论**：

| # | 推论 | 依据 |
|---|---|---|
| 1 | **删一个工作区 = 按前缀删记录**（不是删 domain） | [05 §10.1④](./05-data.md) 逐字 |
| 2 | **`workspaceId` 必须是第一个 part**（顺序有意义） | 同上；[13 §3.2 第 3 条](./13-layout-state.md) 逐字"必须加进 `toRecordKey(...parts)`" |
| 3 | **"全部工作区"是一个聚合视图，不是一个空 workspaceId** | [05 §10.3](./05-data.md) 逐字：*"`global` 是'全部工作区'，不是'没有工作区'"* |
| 4 | **回测记录*不进* `global`：它天然属于一个工作区** | 它的输入（universe、数据源、成本模型）全是工作区级的（[05 §10.4](./05-data.md)：`providerConfig` 是"必须按工作区分区、否则功能不成立"的那张） |

### 9.4 与 `fills` / `holdings` 的关系：**回测的成交不进 `fills`**

**现状与这条结论一致，但实现方式不同**：两套回测落盘都不写 `fills` / `holdings` 表 ——
工作区回测把成交写进 `result.json` 的 `trades`，执行会话回测写进 `transaction.csv` 台账
（账本 `sim:<id>`）。所以"回测的模拟成交归回测自己的容器"这条边界今天成立，
只是那个容器**不是** `backtestRuns.results.fills`（那张表不存在）。

**设计稿的结论如下**（它依赖一张不存在的 `backtestRuns` 表）：

| 表 | 装什么 | 回测的成交进不进 |
|---|---|---|
| `fills` | **真实**成交流水（[12 §2.3](./12-user-data.md)："已发生的事实"，权威、只追加） | **不进** |
| `holdings` | **外部世界在某时刻的说法**（[12 §2.4](./12-user-data.md)） | **不进** |
| `backtestRuns.results.fills` | **模拟**成交 | **进这里** |

三条理由：

1. **"权威"这个词在 [12 §1](./12-user-data.md) 的判据里是"谁说的"**：`fills` 是**外部世界**说的
   （成交回报），回测的成交是**我们的模型**说的。混在一起，`holding` 的对账就没有对象了
   （[12 §3②](./12-user-data.md)：*"对账这件事要求'我们的数'与'他们的数'同时存在"*）。
2. **口径不同**：回测里一笔"成交"的语义随 fidelity 变（bar 上的一笔可能是合成了 4 次的量，§3.5）；
   真实成交没有这个歧义。
3. **生命周期不同**：回测记录**可以被删掉重跑**（§9.1 判据 2），`fills` 只能追加（[12 §2.3](./12-user-data.md)）。

⇒ 界面上要有**两套账本视图**：资产页（`dsh-invest-asset`）看真实持仓，回测详情页看模拟持仓。
**长得一样、数据源不同** —— 这正是 [11 §6](./11-layering.md) 那句
*"界面长得一样，用户才会相信这三者是同一件事的三种跑法"* 的落地。

### 9.5 版本与迁移（**引 [13 §10](./13-layout-state.md) 的纪律**）

> ⚠️ **未落地**：没有加 `backtestRuns` 表，所以 `INVEST_DOMAIN.version` 仍是
> `1`（`domains.ts` 的 `defineInvestDomain({ version: 1, … })`）、没有 bump、
> 也没有 `compatibleVersions` 迁移要写。下面"第四处版本号"是设计稿。

[13 §10.1](./13-layout-state.md) 说清了**三处版本号别混**，我们这是**第四处**，所以要**显式对齐**：

| # | 版本号 | 在哪 | 谁判定 | 它管什么 |
|---|---|---|---|---|
| 1 | 键级 `v1` | `localStorage` 键 | 我们 | 布局格式（[13 §10.1①](./13-layout-state.md)） |
| 2 | payload `version` | `ScopeLayout.version` | 我们 | 布局迁移链（同上 ②） |
| 3 | **domain `version`** | `INVEST_DOMAIN.version`（`domains.ts:153`）+ `compatibleVersions` | **宿主** | **所有**用户数据表（同上 ③） |
| 4 | **`BacktestRecord.version`** | 记录里 | **我们** | **回测记录自己的形状**（本文新增） |

**四条纪律**：

1. **`BacktestRecord.version` 与 domain `version` 是两个东西，绝不共用一个常量**
   （[13 §10.1](./13-layout-state.md) 的判词逐字：*"永远不要让布局的 version 与 domain 的 version
   共用一个常量/一份定义 … 共用会诱使人'顺手一起改'"*）。
   它们 bump 的时机完全不同：domain 是"表结构变了"，记录版本是"这条记录的形状变了"。
2. **⚠️ 第 3 处（domain version）是最危险的一处。**
   [05 §3.4](./05-data.md) 逐字：*"`per-record` 后端只接受 `version ∪ compatibleVersions` 里列出的记录版本，
   **不在列表里的记录会被直接丢弃（不是报错）**"*；而 [13 §10.5](./13-layout-state.md) 说得更狠：
   我们的四张表**刻意不给** `invalidRecords: 'backup-and-skip'`（`shape.ts:119-120`：
   用户数据是权威数据，不给这个开关）⇒ 坏记录会让**整次 open 拒绝**。
   ⇒ **加 `backtestRuns` 表 = bump domain version = 必须同时写 `compatibleVersions` 或迁移。**
3. **`BacktestRecord.version` 的 bump 判据照抄 [13 §10.3](./13-layout-state.md)**：
   | 情形 | bump？ |
   |---|---|
   | 新增**可选**字段且有缺省 | **不 bump** |
   | 既有字段的**含义**变了 | **必须** |
   | 字段**删除或改名** | **必须**（删除可靠白名单，**改名必须**） |
   | 字段的**类型/取值域**变了 | **必须** |
4. **载入时逐字段白名单重建**（[13 §7](./13-layout-state.md) 的三条总纪律）：
   未知字段**丢弃**（旧版本的临时字段不该诈尸）；字段缺失/类型不对（**非结构性**）⇒ 降级到默认；
   结构性错 ⇒ **整条记录**回落成"不可读"（**不删除**，[13 §10.4 第 3 条](./13-layout-state.md)）。

### 9.6 nautilus 的对照：**它的输入不可序列化，结果只有单向**

| 事实 | 逐字证据 |
|---|---|
| **`BacktestRunConfig` 没有 serde** | `nt/backtest-config.rs:1087-1099`：`#[derive(Debug, Clone, bon::Builder)]` + `pub struct BacktestRunConfig`。**全文件 `grep -c Serialize` = 0** |
| 同样没有的还有三个 | `BacktestEngineConfig`（`:75-76`）、`BacktestVenueConfig`（`:445-447`）、`BacktestDataConfig`（`pyo3::pyclass` 属性在 `:799`，struct 在 `:805`），**全都只有 `Debug, Clone, bon::Builder`** |
| Python 侧只有构造器 + getter | `crates/backtest/src/python/config.rs:877` 起的 `impl BacktestRunConfig` 全是 `#[new]` / `#[getter]`；**`to_dict` / `from_dict` / `__reduce__` / pickle 全未找到**（`grep` 无输出） |
| **结果只有 `Serialize`，没有 `Deserialize`** | `nt/backtest-result.rs:85`：`#[derive(Debug, Serialize)]`；`:94` 的 `pub struct BacktestResult` |
| **但同 crate 的另两个 config 是 serde 的，且带了两个值得抄的修饰符** | `RiskEngineConfig`：`crates/risk/src/engine/config.rs:42-45` 的 `#[derive(Debug, Clone, Deserialize, Serialize, bon::Builder)]` + `#[serde(default, deny_unknown_fields)]`；`DataEngineConfig`：`crates/data/src/engine/config.rs:35-37` 同形 |

⇒ **两个结论**：

1. **"一次回测是一条可序列化的记录"在它那里做不到**（输入没有 serde，结果只有单向）。
   **这不是我们要抄的东西，是我们相对它的改进之一。**
2. **`#[serde(default, deny_unknown_fields)]` 这个组合直接抄**：
   **缺字段给默认**（前向兼容：旧记录在新版本里能读）+ **多字段报错**（后向诚实：
   新记录在旧版本里**响亮地失败**，而不是静默丢掉那些不认识的字段）。
   它是 [13 §7](./13-layout-state.md) "白名单重建"的**声明式版本**，
   而我们已经有 `selfCheckDomain`（`shape.ts` 的模块加载期往返自检）做同一件事的**校验式版本**。
   ⇒ 两者**并存**：声明负责运行时宽容度，`selfCheckDomain` 负责"TS 接口加了字段但 schema 忘了"
   （[07 §7 第 1 条](./07-trust-and-roadmap.md) 那条最便宜的裁决）。

---

## 10 · UI 形态

> ⚠️ **现状（2026-11-27）：没有"回测列表页 + 侧栏图标 + 详情页"这套席位。**
> 当前的回测入口是**交易工作台的启动器弹窗**：
> `session-launcher.tsx` 有 `live` / `backtest` 两种模式（默认停在 `live`，
> 回测是用户的显式选择；`session-launcher.tsx:1-16` 与 `:458` 的 `dsh-invest-backtest-card`），
> 跑完打开一条 `kind: 'backtest'` 的执行会话 —— 由 `session-workspace.tsx` 读会话的
> `result.json` 与 journal 渲染；`trading-workspace-page.tsx:79` 注明回测留在底页，
> 不压进页面栈。
>
> 所以：§10.1 的 `main` + `sidebar.panellist` 配对、§10.2 的 `StateDot` 进度行、
> §10.3 的 owner/sessionId 矛盾，全部是**设计稿**。当前回测同步完成（或立即落成
> `stopped` 的执行会话），没有 job，也就没有 owner 问题。
> §10.2 关于 `StateDot` 与 `ui-jobs` 的宿主事实仍然正确，只是**没有回测在用它**。

### 10.1 两个页面落在哪个席位（设计稿）

**照 `ui-schedule` 的先例**（它把"左栏图标 + 全页"配成一对）：

| 件 | 席位 | 逐字依据 |
|---|---|---|
| **回测列表页**（全页中央面板） | `main`，`key: 'dsh-invest-backtest'` | `H/packages/client/ui-layout/src/client/index.ts:69-73`：`'main': { kind: 'keyed'; scope: 'root' }`；导航是服务：`ILayout.selectPanel(panelId)`（`H/packages/client/ui-layout/src/client/service.ts:26-32`，逐字 *"Select a global central panel without changing the current Session."*） |
| **左栏入口图标** | `sidebar.panellist` | `H/packages/client/ui-sidebar/src/client/contract/slots.ts:30-34`：`'sidebar.panellist': { kind: 'list'; scope: 'root'; … }`，逐字 *"Global panel icons. Each list id addresses the matching main panel; the sidebar owns the button and resolves its label from list metadata."* |
| **成对的注册** | 两处一起注册 | `H/packages/client/ui-schedule/src/client/index.ts:167-183`：先是 `ctx.slots.inject('main', …)` 注册 `TaskManagerPage`（`:167-176`），再是 `ctx.slots.inject('sidebar.panellist', …)` 注册 `TaskManagerIcon`（`:177-183`）—— **`id` 与 `key` 都是 `PANEL_ID`，这是"配对"的机械保证** |

**详情页（净值曲线 / 指标 / 成交明细）落在哪？两条路，看 §10.3 的裁决结果：**

| 路 | 席位 | 优点 | 缺点 |
|---|---|---|---|
| **A. 也在 `main` 里**（列表页内部导航） | `main` 的一个内部视图 | 不需要 sessionId；`tab.meta` 式导航（[13 §2.1](./13-layout-state.md) 的 `Tab.meta`） | 不能"一边看盘一边看回测" |
| **B. 在会话作用域的右侧栏 tab** | `sidebar.right.pane.tab`（**scope: 'session'**） | **拿得到 `sessionId`**（`H/packages/client/ui-sidebar-right/src/client/contract/slots.ts:59-64`：`{ kind: 'keyed', scope: 'session', … }`）⇒ §10.3 的矛盾消失 | 右侧栏窄（净值曲线要能看） |
| **C. 一个**窗口**（[04](./04-window-manager.md) 的窗口类型）** | `shell.overlay` 或画布 | 能并排、能浮 | ⚠️ [10 §4](./10-reference-review.md) 里 `canvas` 是独立插件；窗口的 `scope` 又是 `session`/`global`（[06 §2.1](./06-plugin-contract.md)），**绕不开同一个 owner 问题** |

### 10.2 进度视觉：`StateDot` + 一行文本（**没有进度条组件**）

**这是一个硬事实，必须写下来**：

> **宿主没有进度条组件。** 视觉语言是 `StateDot` 的 `ongoing` 旋转点 + 一行文本。

逐字证据：`H/packages/client/ui-primitives/README.md:55` 的 `StateDot` 行：

> `StateDot` | Solid green `done`, amber `warning`, red `error`, and neutral-grey `idle` marks in a 10px slot,
> plus a tertiary-grey 14px rotating `ongoing` loader whose animations pin to document time zero on mount
> and on every animation restart, such as a list reorder, so every visible loader rotates in phase.
> `aria-hidden`, so the render site owns the name. `appearance="step"` shows a filled check for completion
> and a hollow pending circle.

而两个包 `@deepseek-ai/dsh-client-ui-primitives` / `-dockkit` 是**基线模块**，可直接 import
（`H/packages/client/web/src/platform.ts:8-14` 的 `PLATFORM_MODULES`，两者都在列）。

⇒ **我们的进度视觉（照 `ui-jobs`，不要发明第二个）**：

```
● 回测 · 茅台 2020 全年 · 已处理 1,284 / 3,600 根         [停止]
↑ StateDot ongoing                                    ↑ 两段式确认
```

**四条纪律**：

1. **`StateDot` 是 `aria-hidden`**（逐字见上）⇒ **渲染点的人负责给无障碍名**。
   我们的行必须有一个 `aria-label`（例 `'回测进行中：已处理 1284 / 3600 根'`）。
2. **进度文本 + 状态文本都要可断言**（[AGENTS.md](../../AGENTS.md)：*"每个状态都要有可断言的文本，
   不要只靠视觉（转圈 vs 空白在测试里长得一样）"*）。
3. **`ongoing` 的动画会"pin to document time zero"** —— 所以列表重排不会让点不同步。
   我们**不要**给它包一层自己的动画（那会打破这个性质）。
4. **`ongoing` 只在 `job.status === 'running'` 时用**；`stopping` 用什么？
   `ui-jobs` 的答案逐字在 `JobListAction.tsx:93-96`（注释：*"`stopping` and `killed` share the attention color: both mean the work ended (or is ending) on request rather than on its own."*）与 `:97-105` 的 `dotState()`（`'stopping' → 'warning'`、`'killed' → 'warning'`）。
   **我们照抄**。

### 10.3 ★ owner / sessionId 矛盾（**必须摆出来，不替你们选**）

**矛盾**：

| 一侧 | 事实 | 证据 |
|---|---|---|
| `main` 是 **root scope** | `H/packages/client/ui-layout/src/client/index.ts:69-73`：`'main': { kind: 'keyed'; scope: 'root' }` | 逐字 |
| ⇒ **`main` 里的组件拿不到 `sessionId`** | `PropsRuntime<K>` = `OwnerOf<K> & KeyPropsOf<K> & SlotInjectFace<…> & ScopeStandardProps<ScopeOf<K>>`（`H/packages/client/ui-slots/src/index.ts:251-260`）；而 `ScopeStandardProps` 只对 `'session'` / `'session-maybe'` 加 `SessionStandardProps`（`:242-247`）⇒ **`scope: 'root'` 的席位拿不到 `sessionId`** | 逐字 |
| `ctx.jobs.start` 的 `owner` 要 **`SessionId`** | `jobs-types.ts` 的 `JobSpec.owner?: SessionId`；注释逐字 *"Owning session. Access is fenced by it, and the local owner's live Agent must be the one currently registered under that id"* | 逐字 |
| ⚠️ 而且 **client 半根本没有 `start`** | `IJobs` 只有 `state` / `watchRows` / `observe` / `kill`（`H/packages/api/job-controller/src/client/service.ts:49-76`） | 逐字 |

⇒ **三个候选，各自的代价（列为待裁决，本文不选）：**

| 候选 | 怎么做 | 代价 |
|---|---|---|
| **(a) 用全局 `useSessions` 取"当前会话"** | `useSessions` 是**全局标准 prop**（`H/packages/client/ui-session/src/client/index.ts:156-161` 把它声明在 `GlobalStandardProps` 上），所以 `main` 里的组件**能**用它 | ⚠️ **但 `SessionListState` 里没有"当前会话"这个字段** —— 它是 `{ ids, byId, phase, projectionsBySession }`（`H/packages/api/session-controller/src/client/sessions/service.ts:57-66`），**逐字段核过，没有 `current` / `selectedId` / `activeId`**。⇒ 这条路要么"我们自己挑一个"（例如 `ids[0]`），**那是错的**（会话列表按活动时间排序，不是"当前"）；要么另找"当前会话"的真源（**未找到**：`ctx.uiWorkspace` 的契约只有 `startSession` / `open` / `searchSessions`，`H/packages/client/ui-workspace/src/client/contract/slots.ts:243-255`）。**⇒ 这条路目前走不通，除非先补一个"当前会话"的服务** |
| **(b) 把回测页面留在会话作用域：`sidebar.right.pane.tab`** | 席位契约逐字是 `scope: 'session'`（`H/packages/client/ui-sidebar-right/src/client/contract/slots.ts:59-64`）⇒ 组件自动拿到 `sessionId`（`SessionStandardProps.sessionId`，`H/packages/client/ui-session/src/client/index.ts:163-170`） | ⚠️ **右侧栏窄**（净值曲线 / 成交明细要横向空间）；而且 [11 §6](./11-layering.md) 的"回测页应当长得和模拟盘/实盘一样"要求一个**整页**；右侧栏里做不出"三栏并排" |
| **(c) owner 另择** | 例如 `owner: undefined`（**未拥有**的 job，任何调用方都能看；`jobs-types.ts` 的注释逐字 *"Omitting the owner creates an unowned job, open to any caller until service disposal"*） | ⚠️ **这不是"绕过一个参数"，是放弃一层围栏**：owner 同时是**访问栅栏**（`JobSpec.owner` 的 doc 逐字 *"Access is fenced by it"*）与**生命周期绑定点**（*"its disposal cancels and awaits the job"*）。无主 job 在会话销毁时**不会被取消** ⇒ 用户关掉会话，回测还在跑，而**没有任何界面能停它**（roster 是按会话订阅的：`watchRows(sessionId)`，`service.ts:56-60`） |

**第四条路（本文补的，标（推断））**：**让 host 半决定 owner，client 只提交 executorSessionId。**
设计稿里的 `ctx.backtest.run(spec)` 是 **host 半**的服务（§1.3，未落地），而 host 半的调用上下文里**有** sessionId
（它来自一次 RPC / 一次会话内的 agent 调用）。⇒ client 半不需要知道 owner，
它只需要 `(executorSessionId) → 订阅进度`。**推断理由**：`ui-jobs` 的 `kill` 也是"client 只传 sessionId + jobId"
（`service.ts:73-76`：`kill(sessionId, id)`），**owner 的解析发生在 host 侧**（`jobs-local.ts:206`
的 `this.resolveOwner(spec.owner)`）。所以"client 不必知道 owner"这个形状**在宿主里已经存在**。
⚠️ 但它需要一次**设计确认**：`ctx.backtest.run` 的调用方到底是谁（agent？界面？HTTP？），
决定了"RPC 上下文里有没有 sessionId"。**这一条列为待裁决。**

---

## 11 · 我们的形状 vs 它的形状（一张表）

**这一节是给实现者看的**：哪些照抄、哪些必须偏离、哪些明确不抄。

| # | 维度 | nautilus v2.0.0rc7 | 我们 | 判据 |
|---|---|---|---|---|
| 1 | **并发跑多个回测** | ❌ 一个进程一个（`nt/backtest-node.rs:353-360`：`configs.len() <= 1`，根因 `nt/msgbus.rs:111-112` 的 thread_local 单例） | ✅ **每工作区一个实例**（§7.2） | 不能抄：单例是它的架构根 |
| 2 | **输入可序列化** | ❌ `BacktestRunConfig` 无 serde（`nt/backtest-config.rs:1087`） | ✅ **一等要求**（§9.2） | 不抄，是我们的改进 |
| 3 | **结果可读回** | ❌ 只有 `Serialize`（`nt/backtest-result.rs:85`） | ✅ **记录可读回**（§9.5） | 不抄 |
| 4 | **确定性产物** | ✅ `CanonicalBacktestResult` + blake3 + `first_divergence`（`nt/backtest-result.rs:116-235`）—— **但没导出 pyo3** | ✅ **抄，并导出** | **抄**（§8.4） |
| 5 | **配置修饰符** | ✅ `#[serde(default, deny_unknown_fields)]`（`crates/risk/src/engine/config.rs:42-45`、`crates/data/src/engine/config.rs:35-37`） | ✅ **抄**（§9.6） | **抄** |
| 6 | **排序 tie-break** | ✅ 三层（`ts_init` → 注册顺序 → 插入序，`nt/data-iterator.rs:363,148-158,457-478`） | ✅ **抄，并写成契约**（§8.2） | **抄** |
| 7 | **"不支持"的语义** | 客户端层 WARN+Ok（`clients/mod.rs:37-42`）；撮合层 reject/cancel（§2.3 四情形） | ✅ **分层照抄形态，但契约层取 `NotImplementedError` 语义**（§2.3） | 部分抄 |
| 8 | **订单类型穷尽 match** | ✅ 9 个取值无 `_ =>`（`nt/matching-engine.rs:3246-3254`） | ✅ **抄**：我们的 `OrderKind` 也做穷尽 match | **抄** |
| 9 | **模型可插拔的形状** | ❌ 无注册表，结构体字段直传（§5.4）；`Rc<RefCell<dyn>>` 三个 + `Arc<dyn Send+Sync>` 一个 | ✅ **名字 + params 注册表**；契约要 `Send + Sync`（照它的 margin model） | 一半抄 |
| 10 | **默认填充模型** | `DefaultFillModel(1.0, 0.0, None)`（限价必成、零滑点，`nt/fill.rs:312-315`） | ✅ **抄数值，但在结果记录里显式写出**（§9.2 的 `slippage.params`） | **抄** |
| 11 | **零费率必须显式** | ✅ 构建期强制（`nt/backtest-config.rs:531-535`） | ✅ **抄** | **抄** |
| 12 | **指标默认集** | 20 个（`nt/analyzer.rs:75-99`）；**最大回撤实现了但不注册**（§3.3） | ✅ **抄"默认集是一份有名字的清单"这个形状，并让结果页能解释缺席** | **抄形状** |
| 13 | **`run_analysis` 只控一行日志** | ⚠️ `nt/backtest-engine.rs:2319-2323` | ❌ **不抄这个反例**：我们的开关名字要说实话（§5.5） | 不抄 |
| 14 | **`size == 0` 仍推进 LastPrice** | ⚠️ `nt/matching-engine.rs:2093-2096` | ❌ **明确不抄**（§3.4） | 不抄 |
| 15 | **`liquidity_consumption` 在 bar 档无效** | ⚠️ `nt/matching-engine.rs:1891-1894` + `:2466` | ⚠️ **不抄这个坑**：fidelity 档必须声明"能不能吃流动性" | 不抄 |
| 16 | **`close_position` 是订单类型** | ❌ 它不是（`crates/common/src/messages/execution/mod.rs:48` 只是个 tag 常量） | ✅ **我们的订单意图里没有"整仓"这种类型**；它是"一张显式数量的 reduce-only 单" | 按代码现实 |
| 17 | **进度/取消** | —（无对应物） | ✅ `ctx.jobs`（§6） | 宿主能力 |
| 18 | **bar 时间戳约定（`ts_init` = 区间收盘）** | ✅ 文档硬约束（`nt/backtest-docs/bar-execution.md`） | ✅ **抄，但用游标从结构上保证**（§4） | **抄，且更强** |

---

## 12 · 测试与验收

**每条一句、可执行，并指定验证层**（照 [AGENTS.md](../../AGENTS.md) 的三条验证链分工：
`pnpm run test` = 行为 / `verify` = 产物 / `tests/client` = 渲染）。

### 12.1 确定性与顺序（**最重要的一节**）

| # | 断言 | 层 | 怎么测 |
|---|---|---|---|
| 1 | ★ **同一份输入跑两次，`results` 段逐位相同** | 单测 | 两次 `run(spec)` → 比较规范字节（不是比较对象）；用 `inputs` + `results` 两段，**排除 `provenance`**（§8.4） |
| 2 | ★ **digest 稳定且敏感**：同输入同 digest；改 `randomSeed` / 改一个成本参数 / 改 `universe` 顺序 ⇒ digest **必变** | 单测 | 照 `nt/backtest-result.rs:1513-1518` 的用例形态（`assert_eq!(digest.len(), "blake3:".len() + 64)` + `assert_ne!`） |
| 3 | ★ **`first_divergence` 指到正确的 JSON Pointer** | 单测 | 造两份只差一个字段的规范文档 → 断言 pointer 字符串逐字相等（`nt/backtest-result.rs:231-235` 的形态） |
| 4 | ★ **顺序 = 注册顺序，不是名字排序** | 单测 | 用**同一个** `universe` 但**倒序**的 `instrumentIds` 注册两次 ⇒ 结果**不同**（这条断言"顺序有意义"）；再用**名字反序**但注册顺序相同的两次 ⇒ 结果**相同**（这条断言"不是按名字排"） |
| 5 | **跨 venue 顺序 = addVenue 顺序** | 单测 | 两次注册顺序相反的 venue，断言处理顺序（在成交明细的 `t` 相同时按 venue 序） |
| 6 | **任何进结果的列表都排过序** | 单测 | 用 `Object.keys` 迭代序会被打乱的输入（整数样键）跑两次 ⇒ 结果相同；并对 `metrics` / `fills` 断言"按契约的键单调" |
| 7 | **`randomSeed = null` 时界面说出来** | 单测（jsdom）+ 文案 | §9.2 的注释要求"界面上要说出来"；对照 [AGENTS.md](../../AGENTS.md) 的"每个状态都要有可断言的文本" |

### 12.2 防前视（§4 的可证伪判据）

| # | 断言 | 层 | 怎么测 |
|---|---|---|---|
| 8 | ★ **把未来数据改掉不影响历史点** | 单测 | `asOf = t_5` 那次 query 的上游数据里，把 `t_5` 之后的复权因子从 1.0 改成 2.0（用假 provider）⇒ `t_0..t_5` 的所有 `equity` 点**逐位不变**（§4.6） |
| 9 | ★ **游标的 `panel` 里没有 `eventTime > t` 的 bar** | 单测 | 每一步断言 `max(eventTime) <= cursor.t` |
| 10 | **游标 `t` 单调不减** | 单测 | 断言 `t_{i+1} >= t_i`（对照 `nt/virtual-clock.rs:85-88` 的断言） |
| 11 | **同一步两次取数返回同一份数据** | 单测 | 在一步里查两次 ⇒ 假 provider 的上游**只被打一次**（单飞），且两份结果深度相等 |
| 12 | **缓存键含 as-of** | 单测 | 两次 `asOf` 不同、其余完全相同的 query ⇒ **两次**都打上游（`time.ts:124-134` 的判词） |
| 13 | **缓存键含工作区** | 单测 | 两个工作区、同一标的同一频率 ⇒ 各打一次上游（[05 §10.1②](./05-data.md) 的"错了不会报错"那条） |
| 14 | **策略拿不到第二个取数入口** | **构建期 + 类型** | 构建期纯度门（[02 §6](./02-repo.md) 第五条自检，设计稿）：未来的回测引擎包 `src/**` 里**不许出现** `fetch(` / `node:fs` / `host/providers` 的直接 import；类型上 `StrategyDescriptor.decide` 的入参只有 `(panel, ledger)` |

### 12.3 生命周期与取消（§6）

| # | 断言 | 层 | 怎么测 |
|---|---|---|---|
| 15 | ★ **取消后 N 毫秒内不再有进度更新，且 worker 已终止** | 单测 | 假 `scheduler`（注入，§7.3）：`cancel()` → 推进一个 work slice → 断言 ① `signal.aborted === true`；② 之后**零** `updateProgress` 调用；③ `done` 已 resolve |
| 16 | **取消是幂等的** | 单测 | 连按两次 `cancel()`（`JobHooks.cancel` 契约逐字 *"Must be synchronous, idempotent"*，`jobs-types.ts`）⇒ 第二次无异常、状态不变 |
| 17 | **`cancel` 不抛** | 单测 | 在"worker 已经死掉"的状态下 `cancel()` ⇒ 不抛（否则宿主的 `cancelForTeardown` 会打 *"work may be orphaned"*，`jobs-local.ts:672-680`） |
| 18 | **`done` 绝不 reject** | 单测 | 让 `dispose()` 抛 ⇒ `done` 仍 resolve 成一个 `JobOutcome`（`tool-workflow.ts:295-297` 的形态） |
| 19 | **`succeeded` 必须意味着结果已落盘** | 单测 | 让存储写失败 ⇒ `done` 返回 `{status:'failed', detail:'回测已完成，但结果没能存下来：…'}`（§6.5；[13 §14.3](./13-layout-state.md) 的"不许撒谎"） |
| 20 | **第 11 个并发 job 得到可断言文案** | 单测 | 假 jobs registry 报"每 owner 上限 10" ⇒ 界面文本里出现"你已经…"（不是裸异常） |
| 21 | **进度是一行、明细走 log** | 单测 | 断言 `updateProgress` 的入参**不含换行**；`append` 只在"成交/阶段/警告"时被调 |
| 22 | **ring 不会被打满** | 单测 | 一次 1000 步的 run ⇒ 断言 `append` 的总字节数 < 一个上限（并断言**逐笔明细不在 ring 里**） |
| 23 | **没有 controller 时响亮地失败** | 单测 | 不挂 `tool-jobs` ⇒ `jobs.start` 抛（`jobs-local.ts:207-210` 的原文串），我们把它转成可读文案 |

### 12.4 组件与扩展点（§3、§5）

| # | 断言 | 层 | 怎么测 |
|---|---|---|---|
| 24 | **同 route 二次注册抛 all-or-nothing** | 单测 | 两个 `MatchingModel` 抢同一 route ⇒ 第二个抛 `DUPLICATE_MATCHING_MODEL`，且**第一个仍然在位**（"leaves the current routes untouched"） |
| 25 | **`.replace()` 是一次同步交换、不留缝** | 单测 | 在 replace 前后各查一次 route ⇒ 中间没有"查不到"的时刻（照 `registerAdapter` 的注释） |
| 26 | **所有注册返回 exact effect disposer，且幂等** | 单测 | 每个注册面各一条：调两次 disposer 无异常；fiber 卸载后注册表为空（`fiber.ts:402-418` 的语义） |
| 27 | **指标默认集是一份有名字的清单** | 单测 | 断言 `DEFAULT_METRICS` 的**长度与名字逐字**；并且 **`maxDrawdown` 不在默认集里**（照 nautilus 的事实，§3.3）—— 这条是"我们知道自己抄的是什么"的证据 |
| 28 | **结果页能解释指标缺席** | 单测（jsdom） | 结果记录里 `metricSet` 不含 `maxDrawdown` ⇒ 页面出现"未计算最大回撤（不在默认集里）"这样一句**可断言文本** |
| 29 | **Fidelity 档声明了能不能吃流动性** | 单测 | bar 档的 `capabilities.liquidityConsumption === false`，且试图打开时**抛**（§3.4 坑 1） |
| 30 | **`size == 0` 的 visit 不改变最后价** | 单测 | 造一根 `volume` 不足 4 个 increment 的 bar ⇒ 断言四个 visit 里 size 为 0 的那些**没有**改 `lastPrice`（§3.4 坑 2，**这条断言的是"我们不抄"**） |
| 31 | **成本模型必须显式** | 单测 | 不配 fees 的 spec ⇒ `run` **抛**（照 `nt/backtest-config.rs:531-535`） |

### 12.5 落盘与版本（§9）

| # | 断言 | 层 | 怎么测 |
|---|---|---|---|
| 32 | **记录键含 workspace 且 workspace 是第一个 part** | 单测 | `backtestRunKey('ws-A', 'r1')` 的**反解**（`fromRecordKey`，`shape.ts:77-83`）逐 part 相等；并断言"按前缀删 `ws-A`"**不影响** `ws-B` 的记录 |
| 33 | **round-trip 稳定** | 单测 | `record` → 规范字节 → 读回 → 再写字节 ⇒ **逐字节相同**（照 `nt/backtest-result.rs:1433-1437`：紧凑与 pretty 只有前者合法） |
| 34 | **逐字段白名单重建** | 单测 | 造一份含未知字段的旧记录 ⇒ 未知字段**不出现**在重建结果里；含非法字段（非结构性）⇒ 降级到默认；结构性错 ⇒ 整条不可读**但磁盘上那份还在**（[13 §7、§10.4](./13-layout-state.md)） |
| 35 | **domain version 一 bump 而不声明 compatibleVersions ⇒ 记录被丢弃** | 单测（**故意的**） | 这条断言宿主的行为（`[05 §3.4]` 逐字），存在的意义是**提醒实现者"bump 必须配套"** |
| 36 | **`BacktestRecord.version` 与 domain version 不共用常量** | **构建期/静态检查** | 一条 lint 断言：两个常量不同名、不同模块（[13 §10.1](./13-layout-state.md) 的纪律） |
| 37 | **回测的成交不进 `fills`** | 单测 | 跑一次 run ⇒ 断言 `fills` 表**零新增**（§9.4） |

### 12.6 UI（§10）

| # | 断言 | 层 | 怎么测 |
|---|---|---|---|
| 38 | **列表页 + 侧栏图标成对注册** | `pnpm run verify` | 照 [AGENTS.md](../../AGENTS.md) 的"产物接对没有"：`main` 与 `sidebar.panellist` 两处注册的 `key`/`id` **逐字相同**（`ui-schedule` 的形态，`index.ts:167-183`） |
| 39 | **二次挂载守卫** | 单测（jsdom） | 同一页挂载两次 ⇒ 席位只被画一遍（`entrySeated` 读原始账本 `slots.entries(name)`，[AGENTS.md](../../AGENTS.md) 的"二次挂载守卫"） |
| 40 | **进度行有 `aria-label`** | 单测（jsdom） | `StateDot` 是 `aria-hidden`，所以断言渲染行**自己**有可读名字（§10.2 第 1 条） |
| 41 | **`visible === false` 时零定时器** | 单测（jsdom，假定时器） | 详情页不可见 ⇒ 断言轮询/动画全部暂停（[06 §2.3](./06-plugin-contract.md) 契约） |
| 42 | **owner/sessionId 矛盾有一条可执行的分支** | 单测（jsdom） | 一旦 §10.3 被裁决，这条断言"选中的那条路"的行为（例：若选 (b)，断言组件**拿到了** `sessionId`）；**在裁决前这条用例先 skip 并写明原因** |

### 12.7 一条"真实浏览器"的验收

| # | 断言 | 层 |
|---|---|---|
| 43 | **真机跑一次完整回测**：真 `dsh web` + Playwright —— 点「跑一次」→ 看到 `StateDot ongoing` + 一行进度 → 点两次「停止」→ 进度停止且按钮回到平静态 → 再跑一次 → 详情页画出净值曲线与指标；全程**无 `pageerror`、无 console error** | **e2e** |

**依据**：jsdom 复现不了 `StateDot` 的动画、ring 的实时流、以及 `main` 席位的真实挂载
（[13 §15 第 18 条](./13-layout-state.md) 的同一条理由）。

---

## 13 · 与既有文档的差异

逐条说明**我改了哪个口径、为什么**。**冲突时以 [11](./11-layering.md)（层级）与
各主题篇里的裁定（`D-xx` 锚点）为准。** 下面的表里凡"我改它"的地方，都是某篇内部自相矛盾、
我必须选一条，并在这里交代。

1. **「二级插件」这个说法的口径统一。** [11 §3](./11-layering.md) 的三级树把回测引擎画在
   **核心的第一层子插件**那一格，而 [02 §2.5](./02-repo.md) 的树把它标成「**二级**」。
   **我的处理**：[§0](#0--取材约定与术语) 的术语表说明两者说的是同一件事
   （"二级" = 核心之下第一级）。**理由**：核心是第 1 级（`D-04`），所以它的直接子插件是第 2 级 ——
   这是计数的起始点不同，不是两个模型。⚠️ **这条不新增决定**，只是把两个写法对上。
   ⚠️ **2026-11 复核**：[11 §3](./11-layering.md) 已改成「核心 + 平级插件」，
   三级树与 `dsh-invest-backtest` 这个包都不再成立；本节只作为当时的记录读。

2. **`OrderMatchingEngine` 在 v2.0.0rc7 里*不是 trait*，是一个 struct。**
   上一轮口径里有"backtest 与 sandbox 共用同一 trait"的说法。**代码核实**：
   `nt/matching-engine.rs:92` 是 `pub struct OrderMatchingEngine`，全仓 `grep "trait OrderMatchingEngine"`
   **无输出**。**我的处理**：[§2.2](#22-nautilus-的对照自己核实的行号) 改成
   **"它们共用同一个具体的撮合实现"**（`nt/backtest-exchange.rs:163,497` 与 `nt/sandbox-exec.rs:46,73`）。

3. **"不支持 = 打 WARN 后返回 Ok" 只适用于客户端能力层，不适用于订单类型层。**
   **我的处理**：[§2.3](#23-不支持的两种语义--两层别混) 分成两层写，并给出订单类型层的**四种**真实形态
   （reject ×3、cancel ×1、warn+return ×1）与逐条行号。
   **理由**：两层的失败形态完全不同，混成一句会让实现者把"reject 一张非法订单"写成"打条日志继续跑"。

4. **`risk/config.rs:60-64` 这条引用是错的。** 上一轮给的 `full_position_exit_venues`
   证据路径与行号都不对（`crates/risk/src/config.rs` **不存在**）。
   **代码核实**：该字段在 `crates/live/src/node/config.rs:207`，是 `NodeConfig` 的字段，
   `#[builder(default)]` ⇒ 默认 `vec![]`。**我的处理**：[§2.4](#24-close_position-在-v2-里不是订单类型口径更正) 更正。

5. **`close_position` 不是订单类型。** **我的处理**：同上一节；
   我们的订单意图里**不引入**"整仓"这个类型（按代码现实，不按文档意图）。

6. **`random_seed` 不是配置字段。** 上一轮有"`BacktestRunConfig` 有 `random_seed`"的暗示。
   **代码核实**：它是 fill model 的构造参数（`nt/fill.rs:169,576` 等），
   `crates/backtest/` / `crates/adapters/sandbox/` / `crates/system/` **grep 全未找到**。
   **我的处理**：[§8.1](#81-三条各自怎么保证) 更正，并把 **`randomSeed` 提为我们的一等 run 字段**。

7. **`BacktestRunConfig` *不可序列化*（不是"可序列化但没说"）。**
   上一轮口径里 §9 的问题"`BacktestRunConfig` 是否可序列化"得到了明确答案：
   **不能**（`nt/backtest-config.rs` 的 `grep -c Serialize` = **0**；四个 struct 全部只有
   `Debug, Clone, bon::Builder`）。**我的处理**：[§9.6](#96-nautilus-的对照它的输入不可序列化结果只有单向)
   把它写成**我们相对它的改进之一**，而不是"我们也要这样做"。

8. **★ "顺序 = 注册顺序"必须写进契约（本文新增）。** [11](./11-layering.md) 与 [05](./05-data.md)
   都没有定过"数据流与 venue 的处理顺序"。**我的处理**：[§8.2](#82-排序顺序--注册顺序必须写成契约)
   把它写成三条 + 一条禁令，并进 [§12.1](#121-确定性与顺序最重要的一节) 的验收。
   **理由**：nautilus 的 tie-break 是**三层**且**每一层都是"注册/插入序"**
   （`nt/data-iterator.rs:363,148-158,457-478`），而"两种顺序都'对'"正是最坏的一类不确定性。
   ⚠️ 这条**不新增决定**（没有任何既有文档规定过它），它是**补齐**。

9. **`ctx.backtest` 的服务面清单细化（设计稿，未落地）。** [11 §4](./11-layering.md) 给的是四条一句话
   （策略注册 / 跑一次 / 结果查询 / 评估指标）。**我的处理**：[§1.3](#13-它对外暴露两个服务面名字是设计稿)
   分成 host/client 两半各三条，并在 [§5.2](#52--可注册物总表) 给 12 个注册面的完整表。
   **理由**：11 是层级文档，它不该承载注册面清单；而"哪张表在哪个服务面"是实现前必须拍板的东西。

10. **`Executor` 契约*不进核心*（本文给出判断与理由）。** [11 §8.2](./11-layering.md) 把它列为
    待裁决（`U-18`：`paper`/`live` 由谁实现）。**我的处理**：[§2.1](#21-一套策略--三种执行器契约由谁定义)
    回答"契约该不该成为核心的服务面"这个问题：**不该**，并给三条理由（消费者只有交易环节、
    实现与验证都在第二级、但"位子"已由数据面与 storage 提供）。
    ⚠️ **这不改变 `U-18` 的待裁决状态**（谁**实现** `paper`/`live` 仍然待裁决）；
    它只回答"契约**放在哪**"。两者不同，不要混。

11. **`backtestRuns` 是 [12 §5](./12-user-data.md) 缺口清单里新补的一张表。**
    [12 §5](./12-user-data.md) 列的缺口是"tab 列表 / dashboard 状态 / 订单意图 + unknown /
    已确认空 / 工作区级注册表状态"。**我的处理**：[§9.1](#91-一次回测--一条可序列化的记录)
    补上第六个缺口（**回测记录**），并按 [12 §1](./12-user-data.md) 的三个判据论证它为什么是一张表。
    **理由**：`U-19`（策略载体：先做数据）已经意味着"一次回测的输入是可序列化的数据"，
    而"可序列化的输入"必然要有个地方落 —— 12 的那份清单是在 `U-19` 之前写的。

12. **回测的成交*不进* `fills`（本文新增的边界）。** [12 §2.3](./12-user-data.md) 定 `fills` 是
    "已发生的事实"、权威、只追加。**我的处理**：[§9.4](#94-与-fills--holdings-的关系回测的成交不进-fills)
    明确"回测的模拟成交进 `backtestRuns.results.fills`"，并给三条理由（谁说的 / 口径 / 生命周期）。
    ⚠️ 这条会**改 12 的一个隐含读法**（"成交都进 `fills`"），落地时要同步改 12 §2.3 的一句话。

13. **`size == 0` 仍推进 LastPrice 这条：我们明确*不抄*（本文新增）。**
    它是 §3.4 的坑 2，进 [§12.4](#124-组件与扩展点35) 第 30 条验收。

14. **fidelity 档要声明"能不能吃流动性"（本文新增）。** 依据是 `nt/matching-engine.rs:1891-1894` 与
    `:2466` 那对约束（bar 只允许 L1，而 `liquidity_consumption` 只在 L2+ 生效）。
    **我的处理**：[§5.2](#52--可注册物总表) 第 9 行 + [§12.4](#124-组件与扩展点35) 第 29 条。

15. **`run_analysis` 的反例（本文新增）。** [§5.5](#55-run_analysis-的教训一个开关如果只控制一行日志它就不该是一个配置字段)。
    它不改任何既有口径，是一条"抄之前先看它到底做了什么"的实例
    （[AGENTS.md](../../AGENTS.md) 证据优先级第 3、4 条）。

16. **`#[serde(default, deny_unknown_fields)]` 与我们的 `selfCheckDomain` 并存（本文新增）。**
    [07 §7 第 1 条](./07-trust-and-roadmap.md) 与 [12 §5.1](./12-user-data.md) 的 `selfCheck()` 是**校验式**的
    （模块加载期往返自检）。**我的处理**：[§9.6 第 2 条](#96-nautilus-的对照它的输入不可序列化结果只有单向)
    说明两者管的是不同的事（运行时宽容度 vs 编译期/加载期的字段同步），**并存**。

### "（推断）"清单（本文所有推断，逐条给理由）

| # | 位置 | 我推断了什么 | 理由 |
|---|---|---|---|
| 1 | [§7.3](#73-让出点的实现形状照-listts) | `WORK_SLICE_MS` 可注入 | 我们的 `frame-batch.ts:22-24` 同一条纪律（"调度器必须注入"），据此推广到回测的分片调度器 |
| 2 | [§9.3](#93-键怎么按工作区分区) | `backtestRunKey` 的第一个 part 是 workspaceId | [05 §10.1④](./05-data.md) 要求"删一个工作区 = 按前缀删记录"，而 `toRecordKey` 的 part 顺序有意义 ⇒ 前缀只能是第一个 part |
| 3 | [§9.5](#95-版本与迁移引-13-10-的纪律) | `BacktestRecord.version` 是"第四处版本号" | [13 §10.1](./13-layout-state.md) 列了三处（键级 / payload / domain），回测记录的形状版本不属于其中任何一处，但它必须存在 |
| 4 | [§10.2](#102-进度视觉statedot--一行文本没有进度条组件) | `stopping` 复用 `ui-jobs` 的 attention 色 | `JobListAction.tsx:93-96` 的注释与 `:97-105` 的 `dotState()` 逐字是 `'stopping' → 'warning'`；但那是它的选择，我们照抄是"减少两个界面之间的差异"，不是被契约要求 |
| 5 | [§10.3](#103--owner--sessionid-矛盾必须摆出来不替你们选) | 第四条路（host 半决定 owner） | `ui-jobs` 的 `kill` 已经是"client 只传 id，owner 在 host 侧解析"（`service.ts:73-76` + `jobs-local.ts:206`）。推广这条形状**需要一次设计确认**（RPC 上下文里有没有 sessionId），所以它是推断而不是结论 |
| 6 | [§3.1](#31-要跑通一次回测最少需要什么) | `Instrument` 的"精度与 tick"是新增字段 | 契约层现有 `ids.ts` 的 `InstrumentId` 是身份标识；撮合要校验精度（`nt/matching-engine.rs:1472-1488`），而我们的 `Instrument` 目前没有这两个字段 —— 这是**缺口**，不是既有决定 |
| 7 | [§7.2](#72--但我们必须偏离-nautilus-的一处它一个进程只能跑一个回测) | "v1 可以一次跑一个 run，但状态不许住模块级单例" | 我自己划的 v1 边界；`D-11b` 的判据支持"位子必须在"，但不要求 v1 就真并发 |
| 8 | [§8.5](#85-确定性的边界什么不保证) | 跨平台用**容差**而不是逐位 | 浮点的跨平台一致性没有取证；"同一台机器逐位相同"是可测的，跨平台不是 |

### "未找到"清单（**不编造依据**）

| # | 想知道 | 结论 |
|---|---|---|
| 1 | 全仓 `ClosePosition` 作为一种*订单类型* | **未找到**（`crates/` 下无该类型；`OrderType` 的 9 个取值见 `nt/matching-engine.rs:3246-3254`）。它是一个参数字符串 `PARAMS_CLOSE_POSITION`（`crates/common/src/messages/execution/mod.rs:48`） |
| 2 | `crates/risk/src/config.rs` | **该文件不存在**（`crates/risk/src/` 下是 `lib.rs` / `sizing.rs` / `engine/{config,mod,tests}.rs` / `python/**`）。上一轮的行号引用作废 |
| 3 | `random_seed` 在 `crates/backtest/`、`crates/adapters/sandbox/`、`crates/system/` | **全未找到**（本机 grep 无输出）。它只在 `crates/execution/src/models/fill.rs` 与 `crates/execution/src/python/fill.rs` |
| 4 | `BacktestRunConfig` 的 serde | **未找到**（`grep -c Serialize crates/backtest/src/config.rs` = **0**）。也**未找到** `to_dict` / `from_dict` / `__reduce__` / pickle |
| 5 | `CanonicalBacktestResult` 的 pyo3 导出 | **未找到**（`crates/backtest/src/python/` 下没有它的绑定）⇒ 它的能力只对 Rust 调用者存在 |
| 6 | 客户端"当前会话 id"的真源 | **未找到**。`SessionListState` 是 `{ ids, byId, phase, projectionsBySession }`（`H/packages/api/session-controller/src/client/sessions/service.ts:57-66`）—— **逐字段核过，没有 `current`/`selectedId`/`activeId`**；`ctx.uiWorkspace` 的契约只有 `startSession`/`open`/`searchSessions`（`H/packages/client/ui-workspace/src/client/contract/slots.ts:243-255`）。这正是 [§10.3](#103--owner--sessionid-矛盾必须摆出来不替你们选) 候选 (a) **走不通**的原因 |
| 7 | 宿主是否有进度条组件 | **未找到**（`H/packages/client/ui-primitives/README.md` 的组件表里没有；`StateDot` 的 `ongoing` 是"点"，不是条）。见 [§10.2](#102-进度视觉statedot--一行文本没有进度条组件) |
| 8 | nautilus 对**浮点归约顺序**的保证 | **未找到**（本文 [§8.3](#83-它会引入不确定性的全部点逐条处置) 第 11 条自己定契约） |
| 9 | nautilus 里 `dispose_on_completion` 对**结果**的影响 | **未找到**（它的 doc 只说"drop data and state"，`nt/backtest-config.rs:1115-1119`）⇒ 我们不抄它 |
| 10 | 宿主 storage domain 的 `per-record` 单值上限 | **未找到**（[05 §3.2](./05-data.md) 早就把这条列为"需要先验证的事"与 [07 路线图](./07-trust-and-roadmap.md) 的第一批验证项）。⚠️ **它直接影响 [§9](#9--结果落盘)**：一条 `BacktestRecord` 里可能有几万条成交明细，**如果单值有上限，就必须把成交明细拆成第二种表** —— 这是落地前必须验证的一条 |

---

## 14 · 裁决（2026-10 已定；原为"待裁决"）

> ⚠️ **前提已变**：本节六条都建立在"回测引擎是独立包 `dsh-invest-backtest`"之上，
> 而那个包**未落地**（见文首）。逐条对一遍当前代码：
> `BU-1`（席位）未落地；`BU-2`（插件化存储）未落地；`BU-4`（注册面）未落地；
> `BU-5`（定时器）未落地；`BU-6`（`randomSeed` 可空并在界面说明）未落地 ——
> 当前结果里既没有 `randomSeed` 也没有 `engineVersion`/`digest`。
> 只有 **`BU-3`** 以另一种形式成立：**paper 是核心内置的模拟执行器，
> testnet/live 由 provider 的 `execution` 切面提供**（`host/trading/executors.ts:1-8`）——
> 仍然是"模拟执行器与真实券商分开"，只是不在同一个回测包里。

原先这一节列了 **BU-1..BU-6** 六条"本文不自作主张"的问题。用户已授权"**按你推荐的来**"，
所以逐条定掉，并写下理由 —— 理由比结论重要，因为下一个改这里的人需要知道当时排除了什么。

| # | 结论 | 理由 / 被排除的选项 |
|---|---|---|
| **BU-1** | **列表页在 `main`（全局、不需要 owner，它只读历史）；"跑一次"与"详情"留在会话作用域的席位**（那里有 `sessionId`，作业 owner = 该会话） | 这是 §10.3 的候选 **(b) + 第四条推断**。它同时满足两个约束：**全局回测历史**（跨会话可比）与**作业必须属于某个会话**（否则按 owner 分账的 `ctx.jobs` 无法启动、也没人能取消）。被排除的：全塞进右侧栏（做不出三栏并排）；只挂 `main` 且由 host 凭空决定 owner（宿主**没有**"当前会话"服务面 —— §10.3 已逐字段核过 `SessionListState`）。⚠️ 与我早前"最省"的建议（全部放会话席位）相比，这一条**更好**：它不牺牲全局历史。 |
| **BU-2** | **已消解，不需要决定** —— 见 [§16](#16--追加2026-10结果存储改为插件化bu-2-因此消解) | 用户裁定"这部分也应该插件化，默认提供基于本地文件的存储"。于是核心 domain 只装**索引**，大块产物走**可插拔存储端口** ⇒ "一条记录会不会撑爆"这个问题不再存在。`backtestFills` 表**不建**。 |
| **BU-3** | **回测引擎自带 `backtest` + `paper`；`live` 独立成插件** | 前两者共用同一个撮合实现、同一条数据路径（nautilus 的 `sandbox` 与 `backtest` **共用 `OrderMatchingEngine`** 但各自持有场地对象），差别只在"数据从历史来还是从实时来"；而 `live` 多出的是**凭据、审计、T3 授权**——那是量级不同的东西，不该与模拟执行器同包。 |
| **BU-4** | **做成注册面，不是闭集枚举** | `queue_position`（`nt/backtest-config.rs:510-513`）证明"更细的保真档"是**真实需求**而不是理论需求。闭集意味着第三方插件想加 "L2 + 队列位置" 必须改我们；注册面则照 §5 的 `systemPrompt.section` 模式（内置档给**中央优先级表**，第三方按名字扩展）。 |
| **BU-5** | **终局必须有定时器**（原倾向"不进 v1"**作废**） | 用户已定"**先不考虑 v1/v2，等把最终目标定下来再拆分**"。而"策略无法在两根 bar 之间醒来"会让**网格/挂单类策略根本表达不出来** —— 那是能力缺失，不是排期问题。分期时再决定它排在哪一批，但**架构上必须留位**。 |
| **BU-6** | **`randomSeed` 可空，但 `null` 必须在界面上说出来** | 多数策略不需要它；但**悄悄给默认值会让"逐位复现"变成一句空话** —— 用户以为可复现，实际每次不同（不设种子时 nautilus 走 **OS 熵**，见 §8.2）。所以：字段可空 + 界面上显式标注"本次结果不可逐位复现"。 |

**剩下真正还要外部输入的**（不在本节，因为不是我们能定的）：
- **`per-record` 单值上限**（[§13 未找到 #10](#未找到清单不编造依据)）—— 现在**只影响索引记录**（很小），所以不再是阻塞项；但存储端口要按"可能很大"来设计。
- **`git` 跟踪状态**：`packages/` 整棵树尚未被 git 跟踪（M0 重构中途），正式开工前建议先落一个提交。

---

## 15 · 实施顺序（M6 的拆格；设计稿）

> ⚠️ **未落地**：这一节的格与出口条件都按"回测引擎是独立包、暴露 `ctx.backtest`"
> 写的。当前 M6 的形态与验收见 [07 §6 M6](./07-trust-and-roadmap.md)。

**照 [07 M6](./07-trust-and-roadmap.md) 的验收倒推**（它的验收是
*"**故意**用未来数据写一个用例，回测必须报错而不是静默通过"*）：

| 格 | 内容 | 出口条件 |
|---|---|---|
| **M6.0** | 契约层：`StrategySpec` / `OrderIntent` / `BacktestRecord` / `SeriesCursor` 的**形状**（纯类型，零宿主依赖，100% 覆盖） | 类型与 [§9.2](#92-形状三段) 逐字段一致；`assertSizes` 式的自检函数在位 |
| **M6.1** | `SeriesCursor`：as-of 取数 + 单调性 + 同一步幂等 | [§12.2](#122-防前视4-的可证伪判据) 第 8–13 条全绿（**这一步就把防前视测掉**） |
| **M6.2** | `MatchingModel` + `CostModel` + 一个 fidelity 档（bar） | [§12.4](#124-组件与扩展点35) 第 24–31 条；含 `size==0` 那条"不抄"的断言 |
| **M6.3** | 账本 + 净值 + 指标注册表（默认集是一份有名字的清单） | [§12.4](#124-组件与扩展点35) 第 27、28 条 |
| **M6.4** | `ctx.jobs` 接线：进度一行、明细走 log、取消真 abort、`done` 不 reject | [§12.3](#123-生命周期与取消6) 第 15–23 条全绿 |
| **M6.5** | `BacktestRecord` 落盘 + 版本 + 白名单重建 | [§12.5](#125-落盘与版本9) 第 32–37 条；**前置：BU-2 的容量测量** |
| **M6.6** | 规范字节 + blake3 + `first_divergence` | [§12.1](#121-确定性与顺序最重要的一节) 第 1–3 条（**"逐位相同"在这里被证明**） |
| **M6.7** | client 半：列表页 + 侧栏图标 + 进度视觉 + 详情页 | [§12.6](#126-ui10) 第 38–41 条 |
| **M6.8** | **真机 e2e** | [§12.7](#127-一条真实浏览器的验收) 第 43 条 |
| **M6.9** | 下一级能用**只用服务面**写出一个最小 AI 引擎（[11 §7](./11-layering.md) 的验收） | ⚠️ **这一步是 [11 §7](./11-layering.md) 钉死的**：M6 的验收里必须有它，否则"回测引擎暴露 `ctx.backtest`"这件事没被证明 |

**M6 的验收（照 [07](./07-trust-and-roadmap.md) 原文，加上本文的两条）**：

1. **故意用未来数据写一个用例，回测必须报错而不是静默通过。**
   ⇒ 实现形态是 [§12.2](#122-防前视4-的可证伪判据) 第 8 条（**改未来数据，历史点逐位不变**）+
   第 9 条（**游标的 panel 里没有未来 bar**）。
2. ★（本文补）**同一份输入跑两次，`results` 段逐位相同**（[§12.1](#121-确定性与顺序最重要的一节) 第 1 条）。
3. ★（本文补）**下一级只用 `ctx.backtest` 写出一个最小 AI 引擎**（[11 §7](./11-layering.md)）。

## 16 · 追加（2026-10）：结果存储改为**插件化**，BU-2 因此消解

> ⚠️ **未落地**：没有"可插拔结果存储"端口，也没有索引表。当前产物就是
> `result.json` 文件（工作区回测）与会话目录里的 `result.json` + journal
> （见 §9 的现状块）。这一节保留作设计稿。

> 用户裁定：**"要不要拆 `backtestFills` 表"这件事，实际上这部分也应该插件化。
> 我们可以默认提供一个基于本地文件的存储。"**

这条**取代**了 §14 里 BU-2 的框法。原先的问法是"核心 domain 的 `per-record` 单值上限是多少、
会不会撑爆、要不要拆表"——那个问法**预设了核心的表必须装下产物**。改成插件化之后：

### 16.1 两层分工（这才是正确的切法）

| 层 | 装什么 | 落在哪 |
|---|---|---|
| **索引**（小、结构化、要能查询） | 运行 id / 工作区 / 状态 / 输入哈希 / 摘要指标 / **指向产物的指针** | **核心的 storage domain**，一张小表，"列出我跑过的回测"就是这张表上的查询 |
| **产物**（大、格式会演进） | 净值曲线、成交明细、逐 bar 诊断、日志 | **可插拔的"结果存储"端口**；默认实现 = **本地文件**（一次运行一个目录/文件，按工作区分区） |

### 16.2 为什么这比"拆表"更好（三条，不止"大"）

1. **`per-record` 上限不再是问题**：索引记录天然很小，产物根本不进 domain。
2. **★ 格式演进不必动 domain 的 `version`**。检索 [05 §10.1](../architecture/05-data.md) 的约束：
   domain 版本是**全局**的，**两个工作区的表结构不能各自演进**。把"净值曲线的字段、逐 bar 诊断的粒度"
   压在核心表里，等于每次改格式都要动全局版本；放到独立存储后，**格式版本是那个插件自己的事**。
3. **它天然是"一个能力、多个实现"**：本地文件是默认，sqlite / parquet / 对象存储各是一个插件 ——
   正好照 §5 的 `llm.registerAdapter` 模板（**一个后端实现，冲突即抛，候选集整体校验后原子替换**）。

### 16.3 对 §5 的表的影响：注册面从 **12 个变成 13 个**

新增一行：**结果存储后端**（模式 = `llm.registerAdapter`；服务面 = 回测插件的公开面之一；
冲突 = 同一后端名重复即抛；disposer = 可调用 disposer）。

### 16.4 与 `ctx.jobs` 的边界（别混）

`ctx.jobs` 是**实时视图 + 取消**，**不是存储**：它是进程内的（重启即丢），且输出环**有界、满时 `lossy`**。
所以**产物必须由 §16.1 那个存储端口落盘**，绝不能依赖 job 的 output ring。

