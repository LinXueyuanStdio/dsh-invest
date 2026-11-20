# 18 · 领域关系：策略、运行、账户、组合与数据源

> 这一篇回答一个问题：**在量化金融里，`strategy` / `Executor Session` / `account` / `portfolio` /
> `data source` / `provider` / `engine` 这七个词分别是什么，谁引用谁，谁派生自谁。**
>
> 它推翻的是实现里的一处混用（2026-10）：`Portfolio` 曾同时是**策略容器**、**账户集合**、
> **会话挂载点**和**配置归属**，而界面把「策略」直接映射成 `Portfolio`
> （`docs/trading/ui.md` 0.2、`src/host/trading/strategy-document.ts:4`）。
> 与 [11](./11-layering.md) 冲突时：**生命周期与插件层级以 11 为准；领域实体的含义以本篇为准。**
>
> 迁移**不考虑兼容**：旧 `portfolios.json`、旧字段一概不读、不迁移、不双写。
> 谁的数据需要留下，谁自己导出。

## 1 · 先说结论

七个词**不在一个平面上**：

```
接入层（端口）      数据侧: provider ─→ data source（能力声明）
                    交易侧: account（资金/权限/通道边界）+ executor（执行适配器）
                          │
决策层（纯函数）     strategy：decide(as-of 数据, 当前持仓) → 订单意图
                          │
实例层（有状态）     Executor Session：把「一个 strategy + 一个执行目标 + 一段数据 + 一份风控快照」
                          │           绑成一次不可变尝试，产出 journal
账本层               order → fill → position（按 book 归属）
                          │
视图层（派生，不落盘）portfolio：投资组合 = 账本的一个切片
```

四句话：

1. **`portfolio` 是投资组合，是组合/账本视图** —— 它由 `fill`/`holding`/价格**算出来**，
   不拥有账户、不拥有 Executor Session、不可写、不产生订单。它是「我现在持有什么、风险多大」。
2. **`strategy` 是决策者** —— 纯的、可版本化的、不知道自己会在回测还是实盘里跑。
3. **`account` 是执行层的资金与权限边界** —— 它属于券商/交易所那一侧的事实，
   不属于策略，也不携带数据源。
4. **`Executor Session` 是唯一把上面几者绑在一起的记录** —— 它是「一次尝试」，不是配置容器。

`engine` **不是实体**，它是「这次运行由谁执行」的实现名词，且有三种互不相干的东西
（见 §5）。把它放进实体关系里，是这个词今天最大的混乱来源。

## 2 · 每个词的正确定义

### 2.1 Strategy（策略）：决策者

| 项 | 内容 |
|---|---|
| 是什么 | 一个**可版本化**的决策规则：给定截至 `t` 的数据与当前持仓，产出订单意图（或目标持仓） |
| 不是什么 | 不是资金账户、不是持仓账本、不是回测实例、不是数据源 |
| 存什么 | `id` / `slug` / `name` / 说明 / 标签 / 声明的数据源 / **策略级约束** / agent 会话绑定 |
| 不存什么 | 账户列表、Executor Session 列表、当前 Executor Session、账户余额、持仓 |
| 文档 | `strategies/<slug>/strategy.md`（人/AI 可编辑的正文，不是可执行代码） |
| 硬约束 | 策略代码里**不能**出现「现在是不是回测」这种分支（[11 §2](./11-layering.md)） |

「策略级约束」是**只能收紧、不能放宽**的那一层：账户限额是外包络，策略限额是内层。
两者的合成规则见 §4.4。

### 2.2 Executor Session（运行）：一次尝试

| 项 | 内容 |
|---|---|
| 是什么 | 策略在一个**执行目标**上的一次运行；有开始/结束，有 journal，有结果 |
| 引用谁 | `strategyId`（必需）、执行目标（必需）、`sessionId`、风控快照 |
| 产出 | `events` / `transactions` / `positions` / `audit` 四本 journal + `result.json`；**当前**状态（paper 的现金/持仓/总市值）在 `checkpoint.json`，历史在两张 CSV；`protective-orders.json`、`approvals.json` 也在该 Executor Session 目录里 |
| 目录 | `strategies/<strategySlug>/sessions/<executorSessionSlug>/` —— 一次 Executor Session 的账本、保护单、待审批、审计全部在这个目录里，工作区根没有它们 |
| 不可变 | 已停止的 Executor Session 不再改；重跑 = 新建一个 Executor Session，而不是改旧的 |

执行目标是 **tagged union**，不是「账户 + 模式 + 种类」三个平行字段：

```ts
// 落盘形状：Executor Session 只记执行目标
type ExecutorSessionExecution =
  | { kind: 'backtest'; initialCash: number; engineId?: string }
  | { kind: 'paper' | 'testnet' | 'live'; accountId: string };

// 新建 Executor Session 的输入：paper 不带账户，带执行器与起始资金
type CreateExecutorSessionExecution =
  | ExecutorSessionExecution
  | { kind: 'paper'; executorId: string; initialCash: number; leverage?: number };
```

**回测没有账户。** 回测的账本是 Executor Session 自己的模拟账本（`book = "sim:<executorSessionId>"`），
起始资金是 `initialCash`，不由任何真实账户的余额决定。

**paper 的账户属于 Executor Session。** 新建 paper Executor Session 时调用方只给执行器与起始资金；
host 在同一步生成该 Executor Session 专用的纸面账户（id `paper:<executorSessionId>`），落盘的
`execution` 仍然是 `{ kind: 'paper', accountId }`。这个账户是内部执行件：
不出现在 `/trading/state` 的账户列表、账户页或 `account.create` 动作里。
`testnet/live` 才绑定用户长期管理的账户。

### 2.3 Account（交易账户）：资金与权限的边界

| 项 | 内容 |
|---|---|
| 是什么 | 一个**资金与权限的边界**：testnet/live 是外部世界的事实；paper 是 Executor Session 自带的本地账本容器（创建 Executor Session 时生成） |
| 存什么 | `executorId` / `mode` / 凭据引用 / 硬限额 / 默认风控模式 / 余额快照 |
| 不存什么 | **数据源**、策略、Executor Session 列表、组合 |
| 生命周期 | testnet/live 长期存在；paper 账户由创建 Executor Session 时生成，随 Executor Session 存在（隐藏，不进账户页）。删 testnet/live 账户不删策略，删策略不删账户 |

账户**不拥有** Executor Session。Executor Session 引用账户，账户不反向引用 Executor Session（否则「账户里有什么」就是第二份
权威状态，正是 [08 §5](./08-engineering.md) 那条反模式）。唯一的例外是 paper：
它的账户是 Executor Session 的**执行件**，由 host 在创建 Executor Session 时生成、id 从 executorSessionId 派生；用户不管理它，
也不改变 testnet/live 的长期账户模型。

<a id="d-19"></a>
### 2.4 Portfolio（投资组合）：账本的一个切片

| 项 | 内容 |
|---|---|
| 是什么 | **派生视图**：把 `fill`（成交）+ 持仓快照 + 价格，按某个维度切出来的持仓、现金、盈亏 |
| 存什么 | **什么都不存。** 没有文件、没有表、没有 CRUD |
| 切片维度 | `account`（这个资金账户现在持有什么）/ `strategy`（这个策略在各账户上的合并头寸） |
| 能不能下单 | **不能。** 组合是结果，不是决策者；下单只能来自 strategy / 人 |
| 与 fill 的关系 | `fill` 是事实，`portfolio` 是它的一个投影；两者冲突时永远信 `fill` 并**重算** |

所以「投资组合」在系统里只有一个身份：**`GET /trading/portfolios` 的返回**。
它没有 id 分配器、没有 revision、没有创建/删除接口 —— 那些都是「把它当实体」的症状。

一个组合视图**可以**同时含多个策略、多个账户（合并视图）；这正是它作为视图的意义：
组合回答的是「风险敞口是多少」，而敞口天然是跨策略、跨账户的。

### 2.4b Position（持仓）与组合的关系：状态 vs 函数

`position` 与 `portfolio` 不是同层的两个实体，而是**状态**与**它的估值**：

```
账本 fill ──派生──→ position（逐 (book, instrument) 的有符号数量 + 成本）
                        │
                        │ 按 scope 选取 + 按 mark 价估值
                        ▼
                   portfolio（视图）= 一组 position 的标量函数
```

组合层的每个数都是**标量函数**，不是字段：`equity = cash + Σ signed notional`、
`net = Σ signed notional`、`gross = Σ |signed notional|`、`weight = notional / equity`。
它们必须每次从「持仓向量 + 价格」重算；写进任何表里都是第二份权威。

五个必须显式声明的定义（不声明就会「算错而看不出来」）：

| # | 定义 | 不声明的后果 |
|---|---|---|
| 1 | **净额层级**：场所按 `(account, instrument)` 净额，策略之间不净额 | 两个策略一多一空同一标的，账户净额 0 但各自有风险；组合层会以为「没有敞口」 |
| 2 | **持仓来源**：我们的 `fill` 派生 vs 场所快照 | 两者之差就是**对账残差**；没有残差字段，差异只能靠人眼比 |
| 3 | **估值口径**：`asOf` + mark 来源（last / close / 成本兜底） | 拿旧价或成本冒充最新价，盈亏会静默撒谎 |
| 4 | **计价货币与 FX**：多币种不能直接相加 | 组合权益是一个被加错的数，而且看不出来 |
| 5 | **现金是不是一项持仓** | 不进权重分母，权重就永远不等于 100% |

本仓库今天的选择：净额在账户内（`book = account`）；持仓来源分两路（account 切片取
场所快照，strategy 切片取我方成交）；mark 取场所快照的 `markPrice`，没有时退回成本价
（与 `HoldingView` 同口径）；单币种（每个 venue 自带 `currency`，跨币种换算**未实现**）；
现金独立成字段，不进 `positions`。

### 2.5 Provider 与 Data source：实现与能力

| 词 | 是什么 | 不是什么 |
|---|---|---|
| **provider** | 一个**适配器**：把一个上游协议（HTTP/WS/文件/券商）翻译成内部契约。它是代码，由插件注册 | 不是「某个市场」 |
| **data source** | 一份**能力声明**：这个 provider 能服务哪些 `venue × assetClass × resolution × field`，freshness 是什么，要不要凭据，限速多少 | 不是适配器本身 |

关系是 `provider 1 ── N data source`：一个适配器可以声明多个市场/资产类；一个数据请求
先按能力声明筛选、再落到某个 provider。**「新增一个市场」= 新增一条能力声明 + 适配器**，
不是新增一个 `switch` 分支。

今天仓库里这条关系是**分裂的**，本篇不假装它已经统一：

- `ctx.invest` 把 `manifest` 投影成展示用的目录元数据（`host/sources/project.ts` → `shared/sources.ts` 的 wire 形状）；
- 取数经 `host/invest/router.ts`，`/data/:venue/*` 只是它的 unary 门面；
- `host/providers/**` 与 `host/service/**` 有完整的能力声明与 as-of 缓存，但**还没接进 `apply`**。

三者合一属于 [17](./17-data-source-plugins.md) 与 [05](./05-data.md) 的范围。本篇只钉死一条
**归位规则**：**数据源只属于数据平面**。账户不写数据源，策略只声明自己消费哪些源，
Executor Session 只把「这次实际用了哪个源」记进 `provenance`（快照，不参与任何账本计算）。

### 2.6 Order / Fill / Position：账本

| 对象 | 认识论地位 | 能不能改 |
|---|---|---|
| `OrderIntent` | 意图 | 不可改；状态推进用新事件表达 |
| `fill` | **已发生的事实** | 只能追加；纠错用冲正 |
| `position` | 派生 | 随时可从 fill 重算 |

每条 fill 都属于一个 **book**：`book = accountId`（paper/testnet/live）或
`sim:<executorSessionId>`（backtest）。回测成交因此**永远不会**落进真实账户的账本。

## 3 · 关系（基数与依赖方向）

```
Strategy 1 ──── N Executor Session
Executor Session      N ──── 1 执行目标
  ├─ testnet/live：N ──── 1 用户账户（长期）
  └─ paper：        1 ──── 1 Executor Session 专用纸面账户（创建 Executor Session 时生成，隐藏）
Executor Session      1 ──── 1 book（accountId 或 sim:<executorSessionId>）
book     1 ──── N fill ──── N:1 position（按 instrument 派生）
Portfolio  =  f(fill, holding, price)，按 {account | strategy} 切片
Account  ──X──  Strategy        （没有边：账户不知道策略）
Account  ──X──  DataSource      （没有边：资金边界不是数据边界）
Strategy ──1 ── N DataSource    （只声明消费，不拥有）
```

依赖方向（谁能 import 谁）：

```
strategy ─→（看不见）execution / account / portfolio
Executor Session ─→ strategy（by id）、account（by id，仅实盘类）、provider（provenance 快照）
portfolio─→ fill / holding / price（只读）
```

## 4 · 不变量

这五条可以被 reviewer 直接检查，违反任意一条都是领域错误，不是风格问题。

### 4.1 策略不知道自己在哪种执行里

策略的输入里没有「模式」，也没有账户。回测与实盘的差别**全部**在 Executor Session 的执行目标与
executor 上。（原样继承 [11 §2](./11-layering.md) 的判据。）

### 4.2 账户不含数据源，组合不含账户

两者的字段表里出现 `dataProviderId` / `accountIds` 就是回归。数据源归数据平面，
账户归执行平面，组合是视图。

### 4.3 回测无账户、无真实账本

`execution.kind === 'backtest'` 时：不需要 `accountId`，不读账户余额，成交进
`sim:<executorSessionId>` 账本。`testnet/live` 必须有用户账户的 `accountId`；`paper` 的
`accountId` 只能指向该 Executor Session 创建时生成的纸面账户（`paper:<executorSessionId>`），不能是用户账户。
这三种实盘类执行的账户 `executorId` 都必须支持对应模式。

### 4.4 限额只能收紧，不能放宽

```
effective = tighten(account.limits, strategy.riskLimits)
```

- 数值上限（单笔/单日/持仓/杠杆/滑点）：取 **min**；
- `symbolAllowlist`：策略为空 ⇒ 用账户的；两者都非空 ⇒ **取交集**；交集为空 ⇒ 拒绝创建 Executor Session；
- `reduceOnlyWhenStale`：任一为 true 即 true（更保守）。

旧实现有一处**展示与生效不一致**：`riskLimitsSnapshot` 存的是策略声明的原值
（`strategy.riskLimits ?? account.limits`），而订单门用的是 `stricterLimits` 合成后的值。
于是详情页可能画出一个比实际生效**更宽**的上限 —— 用户以为许可比真实的大。
迁移后快照存**合成后**的值，`effectiveLimits` 仍对当前账户再取一次 min（账户可能后来被收紧）。

风控规则是**单选**的：`Strategy.riskRuleId` 只存一个 id，硬上限与规则自己的字段都在
`Strategy.riskRuleConfig` 里；账户不携带 limits。内置规则是 `full-access`（执行配置的
硬上限，不额外问人）与 `human-approval`（执行同一份 limits，通过后每单转人批）。
插件可以通过 `ctx.investRiskRules` 注册自定义规则（例如应用层的自动审查）；规则返回
allow / ask / deny，ask 由规则自己的 `resolveAsk` 收口。

创建 Executor Session 时冻结 `riskRuleId`，启动时对当前注册表再解析一次；规则不在册 →
`risk-rule-missing`，Executor Session 停在 `created`/`paused`。界面弹窗让用户**显式选择**是否降级为
`human-approval`，绝不静默换规则。回测不下单，只冻结规则 id，不需要规则实例。

人批只在订单门真的返回 `ask` 时请求：agent 回合内优先用 `ctx.userQuestions`
（宿主 `ask_user_question` 的同一个服务），没有 answerer 时回退 `ctx.approval`；
HTTP/UI 下单仍用待审批队列。两者都 fail closed，且 agent 永远拿不到 `approval.decide`。

### 4.5 组合是视图：不落盘、不可写、不拥有任何东西

组合没有创建接口，没有 revision，没有 `accountIds`。它每次被读时重算；账本变了，
组合就跟着变。

### 4.6 position 是状态，portfolio 是函数

组合没有自己的持仓表；`PortfolioView.positions` 里的每一行都是「某 position 在某一刻
按某个 mark 价的估值」。一旦给组合建表存「当前持仓」，`fill` 与 `position` 就有了
第三份权威，而对账残差再也说不清。

### 4.7 对账残差必须显式

account 切片同时给出两样东西：场所快照的持仓，和我方 `fill` 派生的持仓。
差额写进 `reconciliation`，不合并、不取其一。合并的那一刻，「这本账能不能信」就没有答案了。

### 4.8 组合不合并币种

跨币种相加需要一个汇率来源与一个 as-of；今天没有，所以组合**只对单币种账户给出
`equity`**，跨币种账户的 `equity` 留空（界面画 `—`），不拿 1:1 冒充。

## 5 · `engine` 一词三义（必须分开命名）

| 名字 | 是什么 | 输入 → 输出 | 归属 |
|---|---|---|---|
| **indicator engine**（指标引擎） | 指标/信号脚本执行器（pine/vela），服务面 `investIndicatorEngines` | 脚本 + bars → plots/markers | 图表侧，`IndicatorEngine` |
| **backtest engine** | 撮合与成本模型 | bars + 成本参数 → 成交与权益曲线 | 回测侧，`BacktestEngine` |
| **execution adapter**（executor） | 真实/模拟下单通道 | 订单意图 → 成交/拒单 | 交易侧，`TradingExecutor` |

「回测引擎插件」「AI 交易引擎」是**插件**的名字，不是实体的名字。契约面里不要再出现
裸 `engine` 这个名字去指代三者之一。

因子引擎**不在**这张表里：它要的是面板（标的 × 时间）与横截面排序，不是一根序列；
把指标引擎改名成因子引擎只会让契约名不副实（见 [`shared/indicator/engine.ts`](../../packages/dsh-invest/src/shared/indicator/engine.ts) 的文件头）。

## 6 · 线上契约与文件（迁移后的形状）

| 通道 | 形状 |
|---|---|
| HTTP | `GET /trading/state` → `{ accounts, strategies, executorSessions }`；`/trading/strategies[...]`；`GET /trading/portfolios`（只读） |
| HTTP | 策略切片 NAV `GET /trading/strategies/:id/nav?from&to&maxPoints` |
| HTTP | 归因表 `GET / PUT /trading/allocations`（整表 CAS 替换） |
| HTTP | `GET /trading/risk-rules` 只读列出 `{id, version?, label?, description?, builtin?}`；策略创建/修改只收一个 `riskRuleId` |
| HTTP | 策略正文 `GET/PUT /trading/strategies/:id/document`；文件表 `GET /trading/strategies/:id/files` |
| HTTP | 挂载 `POST /trading/strategies/:id/attach|detach` |
| 文件 | `strategies.json`（策略集合，CAS）；`accounts.json`（账户集合）；`allocations.json`（归因表） |
| 文件 | 行情缓存 `cache/bars.sqlite`（单文件 SQLite 行存，主键 `(symbol, source, tf, t)`，每条序列滚动保留最近 20 000 根；NAV 的 mark 从这里的收盘价推导）+ `cache/symbols/<venue>.json`（标的目录的落盘副本，不是 K 线） |
| 文件 | `strategies/<slug>/strategy.md`、`strategies/<slug>/sessions/<slug>/…` |
| 动作 | `strategy.*`、`account.*`、`session.*`、`trade.*`、`trigger.*`、`protective.*`、`approval.list`（只读）、`portfolio.list|status`（只读）、`allocation.*`、`audit.list`、`settings.*`、`source.list|configure`、`network.egress_ip`、`backtest.engines|estimate`。**没有人类专属动作**；唯一不由 agent 决定的是风控要求的那次审批结论（见 mvp2 §10.4） |

`GET /trading/portfolios` 的每一项：

```ts
interface PortfolioView {
  id: string;                    // 'acct:<accountId>' | 'strat:<strategyId>'
  scope: { kind: 'account'; accountId: string } | { kind: 'strategy'; strategyId: string };
  label: string;
  asOf: number;
  cash?: number;                 // 只有 account 切片有：策略不拥有资金
  equity?: number;               // 跨币种账户留空，不拿 1:1 冒充（§4.8）
  positions: PortfolioPosition[];
  exposure: { net: number; gross: number };   // Σ signed / Σ |signed|
  // 只有 account 切片有：场所快照 vs 我方成交派生的差额（§4.7）
  reconciliation?: readonly { instrumentId: string; oursQty: number; venueQty: number; diffQty: number }[];
  realizedPnl: number;
  unrealizedPnl: number;
}

interface PortfolioPosition {
  instrumentId: string;
  qty: number;                   // 有符号：负数是空头
  avgPrice: number;              // 有符号成本（空头为负）
  markPrice: number;             // 没有行情时等于 avgPrice（与 HoldingView 同口径）
  notional: number;
  unrealizedPnl: number;
  weight: number;                // account 用 equity 作分母，strategy 用 gross；分母 0 → 0
}
```

## 7 · 迁移对照（as-is → to-be）

| 旧 | 新 | 说明 |
|---|---|---|
| `Portfolio` 类型 | `Strategy` | 类型、解析器、API、界面文案一起改；文件 `portfolios.json` → `strategies.json` |
| `Portfolio.accountIds` | 删除 | 账户来自 Executor Session：`executorSessions.map(s => s.execution.accountId)` |
| `Portfolio.activeAccountId` | 删除 | 没有「当前账户」：每个 Executor Session 自己带账户 |
| `Portfolio.activeExecutorSessionId` | 删除 | 从 executorSessions 派生（最近一个未停止的） |
| `Portfolio.sourceIds` | `Strategy.sourceIds` | 语义不变：策略消费哪些源 |
| `TradingAccount.dataProviderId` | 删除 | 数据源归数据平面 |
| `TradingAccount.portfolioId` | 删除 | 账户不反向引用策略 |
| `ExecutorSession.portfolioId` | `ExecutorSession.strategyId` | |
| `ExecutorSession.accountId` | `execution.accountId`（仅实盘类） | 回测没有该字段 |
| `ExecutorSession.executionMode` | `execution.kind` | `backtest` 也是一个 kind |
| `ExecutorSession.kind` | 删除 | 由 `execution.kind` 派生 |
| `ExecutorSession.dataProviderId` | `provenance.providerId` | 只是快照，不参与账本 |
| `executorSession.riskLimitsSnapshot` | 合成后的限额 | §4.4，不再是「策略值覆盖账户值」 |
| `POST /portfolios` | `POST /strategies` | |
| `PUT /portfolios/:id/strategy` | `PUT /strategies/:id/document` | |
| `GET /portfolios/:id/files` | `GET /strategies/:id/files` | |
| `addAccountToPortfolio` / `removeAccountFromPortfolio` / `setActiveAccount` | 删除 | 不再有「策略挂账户」这个动作 |
| `GET /trading/portfolios` | 新增（只读） | 组合作为视图 |

## 8 · 明确不做

| 不做 | 为什么 |
|---|---|
| 组合的创建/编辑/删除 | 组合是视图；可写的组合是第二个账本 |
| 组合的 UI 页面 | 属于 [02 §2.5](./02-repo.md) 规划的 `dsh-invest-portfolio` 插件；本篇只给只读服务面 |
| 组合构建（signal → 目标权重 → 订单） | 量化里这是一层独立能力；现在决策是「agent/人直接给订单意图」，先留位不实现 |
| 多个 Executor Session 并发共用一个账户 | 当前是单账本（每账户一本），并发会让两笔 Executor Session 各自以为拥有全部限额；这是**已知限制**，不是领域规则，等 allocation/sub-account 落地再放开 |
| **account 切片的 NAV 序列** | strategy 切片的 NAV 已落地：行情缓存里的收盘价 + 该策略各 Executor Session 的成交 → `navSeries()`（`GET /strategies/:id/nav`），每个点都是「填到 t 的成交 + t 之前的 mark」重算出来的。account 切片仍缺**场地权益**的历史快照，拿我方成交冒充账户净值会把外部活动算丢，所以先不做 |
| **NAV 的抽样频率** | 取决于缓存里最小的周期（盯盘按 1m 落盘），曲线分辨率就是分钟级；更细需要行情侧配合，未做 |
| **多币种 / FX** | 见 §4.8：没有汇率来源就不合并，宁可 `equity` 留空 |
| **allocation 接进 UI / portfolioViews** | 归因表本身已落地：`allocations.json` + 校验（份额 (0,1]、同标的份额和 ≤1、id 必须存在）+ `GET / PUT /allocations` + 纯函数 `buildAllocatedPortfolio()`。它**不进** `portfolioViews`（组合仍只有 account/strategy 两种切片），也没有编辑界面；消费方是将来的组合插件 |
| provider 三处合并 | 归 17/05；本篇只禁止账户携带数据源 |

## 9 · 验收

- 类型层：`Strategy` 没有 `accountIds`；`TradingAccount` 没有 `dataProviderId`/`portfolioId`；
  `ExecutorSession` 没有 `accountId`/`executionMode`/`kind`/`dataProviderId`。
- 行为层：回测 Executor Session 不传账户也能创建；限额合成取 min/交集；`/trading/portfolios` 的
  account 切片与账户持仓一致、strategy 切片等于该策略各 Executor Session 成交的合并。
- 反例层：策略限额大于账户限额时，生效值等于账户限额（不是策略限额）。
- 组合层：`exposure.net/gross` 等于持仓行的有符号求和；account 切片给出 venue 快照与
  我方派生两份持仓的差额（`reconciliation`）；权重分母为 0 时不产生 NaN。
- 形状层：组合行只有一份（`PortfolioPosition`）；`HoldingView` 只是适配器输出，
  不允许被当成组合行直接传播。
- 文档层：`docs/trading/ui.md` 的术语表与 [02 §2.5](./02-repo.md) 的包描述不再把
  `Portfolio` 当策略。
- NAV 层：`GET /strategies/:id/nav` 的点按成交与 mark 的时间并集生成；无 mark 的标的
  按成本估值；坏 journal / 坏 mark 行只丢那一段，不把整条序列变空。
- 归因层：`allocations` 的份额和为 100% 以内、id 必须存在；`buildAllocatedPortfolio`
  只切持仓与未实现盈亏，不复制 cash/equity/realizedPnl。
- 风控规则层：策略只存一个 `riskRuleId` 和一份 `riskRuleConfig`；Executor Session 启动时规则缺失 → `risk-rule-missing`
  且 Executor Session 仍为 `created`/`paused`，界面只能经用户确认降级为 `human-approval`；规则自己执行
  `riskRuleConfig.limits`，不再有隐式核心层。
