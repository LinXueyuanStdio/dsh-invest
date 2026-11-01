# 11 · 层级与架构

> 这一篇是**修正稿**：它推翻了 [01](./01-scope.md) 里那张生命周期图与
> [07](./07-trust-and-roadmap.md) 里 M6/M7 的并列关系。
> 冲突时**以本篇为准**，另两篇已按它改写。

<a id="d-12"></a><a id="d-14"></a>
## 1 · 生命周期是**三段**，不是四段

```
发现 ──→ 研究 ──→ 交易
```

**回测 / Paper trading（模拟仓）/ online trading（实盘）都在交易环节里** ——
它们不是阶段，是**同一件事的三种执行方式**。**AI 交易引擎也在交易环节里**。

[01](./01-scope.md) 之前的画法是错的，错在两点：

| 错的画法 | 为什么错 |
|---|---|
| 把「回测/模拟」画成横切、有一个箭头回到「发现」 | 暗示"回测是一种跨阶段的元活动"。实际上它就是交易的一种跑法 —— 跑历史数据而已 |
| 把「AI 交易引擎」与「回测」并列挂在末梢 | 暗示两者是同一层的兄弟。实际上 **AI 引擎建在回测引擎之上**，是下一级 |

## 2 · 交易环节的内部结构：**一套策略 × 三种执行器**

交易环节里真正需要被架构固定的，是下面这五个概念的关系：

```
        ┌──────────────────────────────────────────────┐
        │  策略 Strategy                                │
        │  decide(截至 T 的数据, 当前账本) → 订单意图[]   │
        │  —— 纯:不碰 IO、不读时钟、不知道自己在哪种执行里 │
        └───────────────────────┬──────────────────────┘
                                │ 订单意图（同样的形状）
        ┌───────────────────────┴──────────────────────┐
        │  执行器 Executor（三种实现，同一契约）           │
        │  · backtest  历史数据撮合                       │
        │  · paper     实时行情 + 虚拟账本                │
        │  · live      真实券商（T3 信任，见 07）          │
        └───────────────────────┬──────────────────────┘
                                │ 成交
        ┌───────────────────────┴──────────────────────┐
        │  账本 Ledger        成交 → 持仓 → 净值         │
        │  （持仓是派生物，见 05 §3.4）                    │
        └───────────────────────┬──────────────────────┘
                                │
        ┌───────────────────────┴──────────────────────┐
        │  评估 Evaluation     收益 / 风险 / 过拟合        │
        │  DSR · PBO · Walk-Forward（防过拟合三件套）      │
        └──────────────────────────────────────────────┘
```

**「策略与执行器分离」是这一节的全部价值。** 判断有没有做对只需一个问题：

> **策略代码里能不能找到「现在是不是在回测」这种分支？**

能找到就说明做错了。因为一旦策略知道自己在哪种执行里，三种执行给出的就会是
**三个不同的东西**，而"回测过了所以模拟盘也差不多"这个推论就彻底失去依据 ——
那是整个交易环节唯一能让用户建立信任的东西。

推论：**执行器契约由交易环节提供，且只提供一次**。三种执行是同一契约的三个实现，
不是三套代码。回测撮合的那些现实约束（T+1 次日开盘成交、涨跌停不可成交、整手、
佣金印花税）属于 **backtest 执行器**，不属于策略。

### 2.1 实盘比回测多出来的**一个状态**：结果未知

这条来自 [`nautilus_trader`](./10-reference-review.md) 的实盘文档，而它**修正了我的设计**
（我原先的账本模型只有"意图 → 成交/拒绝"）：

> Transport errors, timeouts, disconnects, … usually leave the venue **outcome unknown**.
> **NautilusTrader does not guarantee exactly-once delivery** for submit, modify, or cancel.
> **Local terminal state is not venue confirmation.**
> **Persistence gap**: A process failure can thus occur **after the venue receives an order
> but before the local order and origin become durable**.

所以实盘执行器必须比回测多三样东西，而它们在回测里**恰好都是空的**：

| 多出来的 | 它是什么 | 为什么回测不需要 |
|---|---|---|
| **`unknown` 订单状态** | "可能已到交易所，但结果不知道" —— 一个**一等状态**，不是异常 | 回测里发出去就一定有确定结果 |
| **对账（reconciliation）** | 启动时与运行中反复把本地状态对齐到交易所回报；外部来源的订单（`VENUE` tag）与为对齐差异而合成的订单（`RECONCILIATION` tag）都要能表达 | 回测里没有"外部活动" |
| **先写日志再发单** | 因为存在"交易所收到了、本地还没落盘"的窗口，所以**意图必须先持久化**，否则崩溃后既不知道发过什么、也无法对账 | 回测没有跨进程边界 |
| ⚠️ **但 nautilus 自己并没有解决这条** | 2026-10 本地复核：它的两条日志路径都只是**入队** —— Cache 写入是 `tx.send(op)` 到**无界 channel**（`infrastructure/src/redis/cache.rs:1237-1248`、`sql/cache.rs:1068-1073`），event store 的文档逐字写着 *"Capture is **asynchronous**, not an acceptance gate on dispatch."*（`docs/concepts/event_sourcing.md:110-111`）。它的 fail-stop（`event_store/src/writer/halt.rs:19-25`）只是"坏了就别再交易"，**不是发单前的持久化屏障** | **所以这条没有先例可抄：我们必须自己给 fsync / 屏障语义** |

> **2026-10 收紧**（[15](./15-cache-and-architecture.md) 复核）：上面这条结论**成立**，但"无界 channel"
> 的说法太宽 —— 无界通道的**建点**在 `crates/infrastructure/src/redis/cache.rs:344` 与
> `sql/cache.rs:262`；而**默认 `buffer_interval_ms=None` 时，写入会在 writer 任务里被真 `await`**
> （`redis/cache.rs:676` + `:759-763`，`sql/cache.rs:299` + `:522-526`）⇒ 无界风险只在**显式设置**它时出现。
> **不变的那条**才是关键：`tx.send` 返回 `Ok` **不代表落盘**（`database.rs:400-401`），
> 唯一的 drain 屏障是 `close()`（`sql/cache.rs:568`）。所以"没有发单前的持久化屏障"这个判断**依然成立**。


**这条对 [07](./07-trust-and-roadmap.md) 的 T3 是硬要求**，不是"实现细节"：
一个只有 `submitted / filled / rejected` 三态的账本，在实盘上会给出**错误的确定感** ——
而在这个领域里，错误的确定感比明确的"不知道"危险得多。


**2026-10 本地复核（v2.0.0rc7）后的三处更正**：

1. **「结果未知」在 v2 里已有原生实现，形状比我们从文档推的更完整 —— 照抄它。** 三段式：
   ① **订单状态**用 `OrderStatus::Submitted`（定义即 "awaiting acknowledgement"），并且它**被
   `is_open()` 刻意排除、被 `is_inflight()` 收入** —— 它的注释逐字警告：只看 `is_open()` 去过滤
   交易所报表，会把挂单**静默丢掉**，所以必须用 `is_open() || is_inflight()`
   （`crates/model/src/enums.rs:1444-1445`、`:1469-1474`、`:1506-1510`）。
   ② **一等策略** `SubmissionRecoveryPolicy { ResolveLocally（默认）, RetainUnresolved }`
   （`crates/live/src/execution/submission.rs:41-51`）—— 默认那条会按超时**本地判成**拒绝/撤销，
   所以"结果未知要当一等状态"等价于**永选 `RetainUnresolved`**。
   ③ **独立诊断事件** `SubmissionRecoveryExhausted`，它的注释逐字说明 *"This diagnostic is **not an
   order event** and does not change order status … exhaustion does not establish a venue outcome."*
   ⇒ **"重试用尽"不等于"交易所拒绝了"**，这两件事必须在类型上分开（我们上一版把它们混在一起了）。
   另外它**把未决提交做成关机错误**（`live/src/node/mod.rs:2549-2553`）—— "不能假装干净退出"。

2. **⚠️ "Cache 是运行时唯一真源"在 v2 已被文档明确改写。** 现在的说法是 *"The event store is the
   durable authority for state-affecting history. The **cache is a write-through projection, not the
   source of truth**."*（`docs/concepts/event_sourcing.md:9-10`）。
   我们先前在 [12](./12-user-data.md) 里引的是**旧口径**，已一并更正。
   （`Portfolio` 的"派生状态"仍然成立：`docs/concepts/portfolio.md:3`。）

3. **`Environment` 的位置也要精确化**：它**不在** node/kernel crate，而在
   `crates/common/src/enums.rs:200-204`，是 `NautilusKernelConfig` 的字段
   （`crates/system/src/config.rs:88`）并被传到 `Trader`（`system/src/trader.rs:110-111`）。
   **但我们要引用的那条结论仍然成立**：`StrategyConfig` 全文件 `grep -c environment` = **0**，
   `DataActorConfig` 只有三个字段（`crates/common/src/actor/data_actor.rs:124-131`）——
   **策略依然不知道自己在哪种执行环境里**。

<a id="d-05"></a>
## 3 · 插件层级是**三级**

```
DSH 宿主（harness）
└─ packages/dsh-invest ················ 核心：数据基础架构 + 窗口管理器
   ├─ dsh-invest-canvas ··············· 第一级
   ├─ dsh-invest-board ················ 第一级
   ├─ dsh-invest-dashboard ············ 第一级
   └─ dsh-invest-backtest ············· 第一级：交易环节的地基
        └─ dsh-invest-ai-trader ······· 第二级：**建在回测引擎之上**
```

四条规则：

1. **每一级都可以暴露服务面。** 一个插件既是消费者也可以是提供者 ——
   `dsh-invest` 对子插件暴露 `ctx.invest`，`dsh-invest-backtest` 对下一级暴露
   `ctx.backtest`。这在 [06](./06-plugin-contract.md) 里写成一条通则。
2. **下一级不 import 上一级的实现**，只 `import type` + 动态 `ctx.inject`。
   红线不变，只是现在它约束的是**每一对相邻级别**。
3. **层级由两样东西共同表达**：`dsh.client.inject`（**包级到达顺序**）保证
   上一级的浏览器半先到；动态 `ctx.inject(['backtest'], cb)`（**服务可用性**）
   保证 activate 时服务在位。两者不是一回事，也互相替代不了。
4. **同一级之间不许横向依赖。** 核心不知道 `backtest` 存在，`backtest` 不知道
   `ai-trader` 存在 —— 这是 [02 §3 铁律 2](./02-repo.md)（"核心永不 import 子插件"）
   往下的推广。

## 4 · 每一层提供什么

| 层 | host 服务面 | client 服务面 | 依赖 |
|---|---|---|---|
| **核心** `dsh-invest` | `ctx.invest`：`series` / `panel` / `events`、provider 注册、存储三态 | `ctx.invest`：窗口类型 / widget / 数据视图 的注册表 + 工作空间 | DSH 宿主 |
| **回测引擎** `dsh-invest-backtest` | `ctx.backtest`：策略注册、**跑一次**、结果查询、评估指标 | `ctx.backtest`：结果视图注册、"在画布上开一个回测窗口" | 核心 |
| **AI 交易引擎** `dsh-invest-ai-trader` | 提议 / 授权 / 执行（T3） | 提议与授权的界面 | **核心 + 回测引擎** |

**回测引擎是"交易环节的地基"**，所以它必须提供、且只提供一次这些东西：

- **策略契约**（`StrategyDescriptor`）—— 上面那个 `decide` 的形状；
- **执行器契约**（`Executor`）—— 三种实现共用；`backtest` 实现由它自带，
  `paper` / `live` 可以由它自带或由更靠下的插件提供（见 §8 待裁决）；
- **账本与净值**（成交 → 持仓 → 净值，持仓是派生物）；
- **评估指标**，含防过拟合三件套（DSR / PBO / Walk-Forward）；
- **结果的可比性保证**：同一策略在三种执行器下的输出**结构相同** ——
  这是"回测结果能拿来和模拟盘比较"的前提。

> **详细规格见 [14](./14-backtest.md)**：上面这五条各自怎么落地（防前视的 as-of 论证、
> 最小组件清单、12 个注册面的冲突语义与 disposer、照 `ctx.jobs` 的运行生命周期、
> 结果记录与按工作区分区、验收清单）都写在那一篇。

## 5 · 为什么 AI 交易引擎**必须**是第二级

用户的这句话是这一篇的起点：**「AI 交易引擎是建立在回测引擎之上的新插件」**。
顺着它推，三条依赖都是硬的：

| AI 引擎要做的事 | 它必须依赖谁 | 自己实现会怎样 |
|---|---|---|
| **验证**它生成的策略 | 回测引擎的评估 | 自己再实现一遍 DSR/PBO/Walk-Forward —— 那是最容易做错、也最不该有第二份实现的东西 |
| **执行**它批准的意图 | 执行器（回测/模拟/实盘三选一） | 自己造一套撮合规则 ⇒ 与回测结果不可比，整个"先回测再上实盘"的链条断掉 |
| **取数** | 核心的数据面 | 绕过服务面直连数据源 ⇒ 缓存/限速/as-of/审计五个正确性一起失效（[06 §5 红线 2](./06-plugin-contract.md)） |

所以 AI 引擎自己**只该做一件事**：*AI 怎么产生与改进策略*（搜索、生成、按回测结果迭代）。
其余全部复用。这条约束同时解释了为什么 M7 不能和 M6 并行 —— 见 §7。

## 6 · 窗口管理器怎么看这三段

窗口管理器**不关心**生命周期分段（[04](./04-window-manager.md) 只管容器）。
变的是"投资"面板里的分段与交易面板内部的模式：

```
投资
├─ 研究
└─ 交易
   ├─ 回测      ← 策略 + 历史 + backtest 执行器 + 评估
   ├─ 模拟盘    ← 策略 + 实时 + paper 执行器
   └─ 实盘      ← 策略 + 实盘 + live 执行器（T3）
```

**三者的界面应当长得基本一样**（同一套策略选择器、同一套账本与净值、同一套评估图），
差别只在于"执行器是哪一个"与"现在有没有真实风险"。这不是美学要求：
界面长得一样，用户才会相信"这三者是同一件事的三种跑法"。

## 7 · 对路线图的影响

[07](./07-trust-and-roadmap.md) 的 M6/M7 原来是并列的两格，现在被层级钉死成**串行**：

- **M6（回测引擎）必须先做，并且必须暴露 `ctx.backtest`** —— 它不只是"一个子插件"，
  它是第二级的地基。所以它的验收里要多一条：**下一级能只用服务面写出一个最小 AI 引擎**
  （哪怕只是"调用回测、读结果、给一个建议"）。
- **M7（AI 交易引擎）依赖 M6 完成**，且它的验收里要多一条：
  **它不 import 回测引擎的任何实现**（构建期纯度门 + 类型检查双重守）。

## 8 · 待你裁决

1. ~~**「复盘」去哪了。**~~ ✅ **已裁定并落地（2026-10）：彻底删掉「复盘」作为阶段。**
   你给的判断是：它太宽泛、没有具体工作流，只是一个名字，**属于用户自己的任务类型**，
   而不是架构上需要考虑的点。所以它既不做成并列的第四阶段，也不做成一条反馈环
   （那条"回测 / 模拟 / 实盘 → 复盘 → 改策略 → 再跑"是我为它**过度建模**出来的流程）。

   落地内容：`LIFECYCLE_STAGES` 的第四段 `review` 已删（[`stages.ts`](../../packages/dsh-invest/src/shared/stages.ts)），
   `/dsh-invest/stages` 回三段，界面渲染三段，构建期 marker 与 6 处断言同步改完。
   记在 [D-14](#d-14)。归因记录这类产出物将来由复盘类的**窗口/插件**承载。

2. <a id="u-18"></a>**`paper` 与 `live` 执行器由谁实现。** 三个选项：
   (a) 全部由回测引擎自带 —— 简单，但回测引擎会变成"整个交易层"，
       与"它是交易环节的地基"这个定位冲突；
   (b) 回测引擎带 `backtest` + `paper`，`live` 由独立的 broker 适配插件提供 ——
       我倾向这个（`live` 是唯一涉及 T3 与凭据的东西，它本来就该单独授权与单独审计）；
   (c) 三个都拆成独立插件，回测引擎只提供契约 —— 最干净但最重，
       而且"契约"没有实现就无法验证。

3. <a id="u-19"></a>**策略的载体是什么。** `decide(context) → OrderIntent[]` 是**代码**（子插件注册的策略），
   还是**数据**（用户在界面上配的规则，例如均线交叉 + 参数）？
   我建议**两者都要，但先做数据**：数据形态的策略能被非程序员使用、能被 AI 生成、
   能被序列化进回测记录；代码形态的策略（子插件）是它的超集。
