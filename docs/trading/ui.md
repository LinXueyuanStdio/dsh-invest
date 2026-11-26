# 交易界面：逐页规格

这份文件回答一个问题：**交易相关的每个页面应该长什么样**。

它是对一次真实设计会话的整理：81 条用户输入从「重新设计交易页面」一路收敛到
「逐页和参考稿对比」，散落在聊天里；这里把它们按页面归位，补上布局、元素、
状态和验收，变成可以照着实现、照着验收的规格。

## 0. 口径

### 0.0 界面不是更高级的权限（2026-10 修订）

同一批能力有两个入口：界面上的按钮，和 agent 的 `invest_action`。**没有「只有界面能做」的动作**
—— 建账户、建策略、写 `strategy.md`、挂载、改上限与风控模式、拉/复位总闸、resume、对账、
配置数据源，agent 都能做。界面存在的理由是可读性与人的最终控制，不是权限位。

唯一不由 agent 产生的是**风控要求的那次审批结论**：human-approval（或插件规则返回
`ask`）的 Executor Session 上，agent 发起的订单停在宿主 `ask_user_question` 面板里等人批准；
HTTP/UI 发起的订单进入待审批队列。没有 live agent 或没有可用的人机界面时 fail closed。
所以本规格里凡是写「人工确认」的地方，指的是**审批**这一件事，不是「人才能点这个按钮」。

### 0.1 证据与优先级

| 来源 | 位置 | 地位 |
|---|---|---|
| **用户输入**（81 条） | 会话 `session-3e1a3d3b`，逐条对应见附录 A/B | **最高**。它是否定过参考稿的 |
| **参考稿** | [`trading-page-redesign.html`](./trading-page-redesign.html)、[`mvp2/index.html`](../mvp2/index.html) | 视觉与布局的依据，**但它是草稿** |
| **截图** | [`connect-account.png`](./connect-account.png)、[`setting-accounts.png`](./setting-accounts.png)、[`place-order-panel.png`](./place-order-panel.png)、[`place-order-panel2.png`](./place-order-panel2.png)、[`hint.png`](./hint.png) | 局部形态的依据 |
| **现有实现** | `packages/dsh-invest/src/client/**` | 只说明「现在是什么样」，**不构成需求** |

三条冲突时的裁决：

1. 用户输入和参考稿冲突 → **以用户输入为准**（例如面包屑的点击行为：草稿是
   「左文字去目标页、右箭头开菜单」，用户最后改成「整块点开菜单」）。
2. 参考稿和截图冲突 → 以**截图**为准（截图是用户看过之后要的形态）。
3. 三者都没有 → 空着，不要编。本文档不给没有依据的数字（间距、圆角、字号）。

> 参考稿里的数字全是 mock：`$10,248.06`、`Executor Session #12`、`2026-10-19T08-02-11`
> 都是示意。**不要**把这些写进实现或断言里。

### 0.2 术语

| 界面用词 | 模型里的东西 | 说明 |
|---|---|---|
| **策略** | `Strategy` | 一等实体：`id` / `slug` / `name` / `description` / `tags` / `sourceIds` / `riskRuleId` / `riskLimits` / `attachedSessionId`。目录 `strategies/<slug>/` 与正文 `strategy.md` 都属于它。**不携带账户**（账户不是策略的属性） |
| **组合** | `PortfolioView` | **投资组合 = 账本切片的派生视图**：`GET /trading/portfolios`，`scope = account\|strategy`，没有 id 分配、没有文件、没有 CRUD。它回答「现在持有什么、敞口多大」，**不是**容器，也不拥有账户或 Executor Session（[18](../architecture/18-domain-relations.md) §2.4） |
| **Executor Session / 运行实例** | `ExecutorSession` | 一次执行：`strategyId` + `execution`（回测带 `initialCash`；paper/testnet/live 落盘时带 `accountId`）。新建 paper Executor Session 只给执行器 + 起始资金，host 在同一步生成该 Executor Session 的纸面账户。一个策略可以有多个 Executor Session |
| **决策记录** | 决策 feed | 右侧栏里的信息流：一条理由 + 一张卡片 |
| **日志** | 事件流 / 交易记录 | 右侧栏第二个页签 |
| **回测引擎** | `ctx.investBacktestEngines` 注册表 | 界面上只显示引擎名字，不显示标识符 |

### 0.2.1 策略、组合与 Executor Session（2026-10 定稿，覆盖此前「策略 1:1 组合」方案）

- **策略不绑账户。** 账户是执行层的资金边界；一次 Executor Session 才把「策略」与「执行目标」
  绑在一起。策略页上的账户列表是从它的 Executor Session 反查出来的视图。
- **Executor Session 的执行目标是 tagged union**：`{kind:'backtest', initialCash}` 或
  `{kind:'paper'|'testnet'|'live', accountId}`。新建 paper Executor Session 的输入是
  `{kind:'paper', executorId, initialCash, leverage?}`：一个 Executor Session 一个纸面账户，
  创建 Executor Session 时生成、隐藏，不继承别的 Executor Session。回测没有账户，也不写真实账本。
- **落地形态**：`strategies.json` 一份集合；`strategies/<slug>/strategy.md`；Executor Session 目录
  `strategies/<slug>/sessions/<slug>/`。组合没有文件。
- **接口面**：策略走 `/trading/strategies/:id/*`（`document`、`files`、`attach|detach`）；
  `/trading/portfolios` 是**只读派生视图**（策略详情与将来的组合插件读它）。
- **NAV**：策略切片的净值/盈亏曲线由「成交 + mark 观测」派生
  （`GET /trading/strategies/:id/nav`）；account 级 NAV 聚合仍需要场地权益的历史快照，未做。
  Executor Session 页的账户市值曲线是 `position.csv` 里的持仓快照（`GET /trading/sessions/:id/equity`），不是 account 级 NAV。
- **归因**：`allocation`（一笔持仓按份额拆给多个策略）是**服务面**
  （`GET / PUT /trading/allocations` + 校验），不进 `portfolioViews`，也还没有编辑界面。
- **不做兼容迁移**：旧 `portfolios.json` 不读、不拆分、不双写；旧 Executor Session 的
  `portfolioId`/`accountId` 字段不被接受。需要保留的数据由用户自己导出。

### 0.3 页面清单

| # | 页面 | 形态 | 入口 |
|---|---|---|---|
| **P1** | 策略列表 | 页面（默认页） | 进入交易工作区；面包屑「策略」 |
| **P2** | 策略详情 | 页面 | 点策略名；面包屑的策略 segment |
| **P3** | Executor Session 详情 | 页面 | 点任意 Executor Session 行；面包屑的 Executor Session segment |
| **M1** | 新建策略 | 模态（5 步向导） | Header「新建策略」 |
| **M2** | 运行新实例 | 模态 | Header「运行新实例」、策略行「Executor Session」 |
| **M3** | 手动下单 | 抽屉 + 首次风险模态 | Executor Session 页 Header「手动下单」 |
| **P4** | 设置 · 交易账户 | 设置对话框里的一个页签 | 图表页设置入口 |
| **P5** | 图表页 | 页面 | invest tab 默认页；含自选面板 |

工作区**外壳**（单行 Header、面包屑、表格工具条、文案、路径、数据态）不属于任何
单页，见 0.4。

### 0.4 共用框架

#### 单行 Header

**Header 只有一行。** 左边面包屑，右边动作组；页面正文里**不再**出现
「Trading Portfolio & Executor Session workspace」这类大标题行，也不重复放动作按钮。

> 依据：输入 41（第一行的标题与按钮不要了，合并到下面）、42（「非要搞成两行
> header 吗！」）。

动作组里，`● Session attached` 徽标在最左，动作按钮在右：

```
策略                                                        + 新建策略
策略 / BTC Breakout ⌄                          ● Session attached   编辑策略   运行新实例
策略 / BTC Breakout ⌄ / Executor Session #12 ⌄              ● Session attached   + 手动下单
```

（这三种状态出自输入 44 的原文。）

- 徽标只在「策略已 attach 到当前 agent session」时显示；没有 attach 就不画，
  不画成灰色。
- 动作按钮**随路径变化**，列表页是「新建策略」；策略页是「编辑策略 + 运行新实例」；
  Executor Session 页是「手动下单」。回测 Executor Session 没有「手动下单」（见 P3）。
- `Session attached` 放右上不是第二行的理由：它和动作按钮同属「当前上下文」。

#### 面包屑 = 状态机

面包屑是**导航控件**，不是标题：

| 所在页 | 结构 | 可交互 |
|---|---|---|
| P1 列表 | `策略` | 当前页，纯文本 |
| P2 详情 | `策略` / `⟨策略名⟩ ⌄` | 「策略」可点回列表；segment 点开策略菜单 |
| P3 Executor Session | `策略` / `⟨策略名⟩ ⌄` / `⟨Executor Session 名⟩ ⌄` | 同上；Executor Session segment 点开该策略的 Executor Session 菜单 |

规则：

1. **整个 segment 都可点，点了就开菜单**（输入 45 放宽了输入 44 的「左文字 / 右
   箭头」两段式）。不做「点文字跳转、点箭头开菜单」。
2. 菜单项是「名字 + 副行」：策略的副行是 `slug · N executor sessions`，Executor Session 的副行是
   `slug · 状态`；当前项打勾。
3. 菜单是**导航**，不是表单。不用原生 `<select>`：原生 select 把「当前在哪」
   和「改一个值」混成同一件事，而且无法给选项放副行。
4. 图标用第三方图标库（Lucide），不自绘箭头/三角（输入 46）。
5. 打开/关闭：点 segment 开，再点关；点外部关；`Esc` 关；选中后导航并关闭。
6. 列表页的「策略」是 `aria-current="page"`；详情/Executor Session 页的当前段也是。

> 输入 48 的「面包屑里 executor sessions 下拉框位置不对」，指的是 segment 必须落在它该在的
> 位置（策略段之后），不能浮在左边或脱离分隔符。

#### 表格与工具条

**工具条统一放在表格标题的右侧**，一行放完；左边只留标题。

```
┌ Runs 2 ───────────────── [搜索] [Filter] [Newest] [7D] [Columns] [Auto] [⟳] [↓] [⋯]
```

- 必备：搜索、Filter、排序、日期范围、Columns、Auto（自动刷新）、刷新、导出、
  更多——**都在右边**（输入 57、62、63）。
- 不允许把「Runs 2」「一个策略可以有多个 Executor Session · 点击 Executor Session 查看运行状态」
  「策略 3 strategies · 3 executor sessions」这类计数或说明句做成**单独一行**（输入 59、64）；
  标题行保留「策略」两个字，但高度要收（输入 65）。卡片头就是一行（输入 60）。
- 工具按钮要么能用，要么不画。画一个 `aria-disabled` 的假按钮不算「有」。
- 策略列表、策略详情的 Runs 表、Executor Session 文件表共用这一套；行数少的表（如 About）
  不硬塞。

**表格规则：**

- 缺失值写 `—`，不写 `0`、不写空白。`0` 是「真的是零」，`—` 是「读不到」。
- 空表给一句可断言的空态文案，不画一行空白。
- 文件表的列固定为 **Name / Size / Updated**（输入 55：`Name Description Type Updated`
  改成 `Name Size Updated`）。**所有**文件表都按这条来，包括策略目录与 Executor Session 目录。
- PnL 带正负号与颜色；数量不带货币符号、不分组。

#### 文案与语言

- **界面不出现代码标识符**：`ctx.investBacktestEngines` 这类名字只在代码里，界面
  说「回测引擎」（输入 74：你的界面里还留着 `ctx.investBacktestEngines`，人类优化
  一点）。引擎、数据源、风控都显示人能读的 label。
- 新增文案进 `src/client/i18nZh.ts` / `i18nEn.ts`，两份都要有；Executor Session 详情这类
  有大量状态的页面，每个状态都要有可断言的文本（转圈和空白在测试里长得一样）。
- 中文、英文都要能读；不要把中文塞进只显示英文的地方（如状态胶囊）。

#### 路径显示

策略与 Executor Session 的目录是页面上的**一等信息**，出现在列表副行、详情文件区、Executor Session 页：

```
strategies/<strategy-slug>/strategy.md
strategies/<strategy-slug>/sessions/<slug>/
```

- Executor Session 的目录在**策略目录之下**，不是与 `strategies/` 平级的 `sessions/<strategy>/<slug>`
  （输入 54 明确否定了 `sessions/eth-mean-reversion/2026-10-19T12-14-41`，要求重想整体
  目录结构；参考稿也画成 `strategies/btc-breakout/sessions/...`）。
- 页面上显示路径时用同一套字符串，列表、详情、Executor Session 页**不能**三处不一样。

#### 数据态

沿用仓库的[数据态约定](../../AGENTS.md)：

- **展示面**（列表、详情、Executor Session 页）：读不到数据也要 fail open 出骨架，不压成空白；
  失败给**可重试**的说明，重试点跟着失败点走。
- **编辑面**（账户弹窗、向导）：读不到就只说「正在读取」并给重试，不把默认值画成
  「当前值」。
- 每一次读取都必须落到「数据」或「可重试的失败说明」，不落进永恒的转圈。

---

## 1. P1 策略列表

**职责**：一屏看清「有哪些策略、每个策略下有哪些 Executor Session」，并能进详情、直接 Executor Session。

**默认页。** 进入交易工作区先到这里。

```
┌ 策略 ──────────────────────── [搜索] [Filter] [排序] [Columns] [⟳] [↓] [⋯] ┐
│                                                                          │
│ Strategy / Executor Session          Data sources   Trading accounts  Risk   Runs  Last │
│ ▾ BTC Breakout ●Running  BINANCE       Paper · Main      Human  2     12m  │  [▶ Executor Session]
│    ↳ Executor Session #12 ●Running    —             —                      12m  +$248 │  [Open]
│    ↳ Executor Session #11 ●Stopped    —             —                      4h   +$112 │  [Open]
│ ▸ ETH Mean Reversion     BINANCE       Paper · Main      Human  0     yest │  [▶ Executor Session]
│ ▸ Multi-venue Basis      BINANCE …     Paper · Main …    Auto   1     2h   │  [▶ Executor Session]
│                                                                          │
└──────────────────────────────────────────────────────────────────────────┘
```

元素：

| 区域 | 元素 | 内容 / 行为 |
|---|---|---|
| Header | 面包屑 | `策略`（当前页） |
| Header | 动作 | `+ 新建策略` → M1 |
| 卡片头 | 标题 | 「策略」，一行；**不写** `N strategies · N executor sessions` |
| 卡片头右 | 工具条 | 见 0.4；搜索、Filter、排序、Columns、刷新、导出、更多 |
| 父行 | 展开箭头 | 折叠/展开该策略的 Executor Session 子树 |
| 父行 | 名字 | 可点 → P2；同级跟状态胶囊 |
| 父行 | 副行 | `strategies/<slug> · N executor sessions` |
| 父行 | Data sources | 数据源 chips；无则 `—` |
| 父行 | Trading accounts | 账户 chips；无则 `—` |
| 父行 | Risk | 风险模式；一个策略下多种模式时全部列出 |
| 父行 | Runs | Executor Session 数量 |
| 父行 | Last | 最后活动时间 |
| 父行 | 行尾 | `▶ Executor Session` → M2 |
| 子行 | 名字 | `↳ <Executor Session 名>`，可点 → P3；跟状态胶囊 |
| 子行 | 副行 | `strategies/<slug>/sessions/<slug>` |
| 子行 | Data sources / Accounts | 一律 `—`：Executor Session 不另带一份配置，继承策略；写 `—` 比复制父行的 chips 更不容易误读 |
| 子行 | Duration / PnL | 聚合指标；读不到 `—` |
| 子行 | 行尾 | `Open` → P3 |

交互与状态：

- **默认折叠**。搜索命中某个 Executor Session 时，自动展开它的父行——否则会出现「搜索说命中、
  界面上找不到」。用户手动点过的展开/折叠优先于搜索的自动展开。
- 搜索匹配策略名、slug、Executor Session 名、Executor Session slug；两种空态分开：一个策略都没有 vs 搜索
  无命中。
- 排序：按最后活动时间（`Last activity`）。排序状态要能被看见（`aria-pressed`）。
- `▶ Executor Session` 与策略行尾的 Executor Session 是同一个入口，打开 M2（默认「实时 / 模拟盘」，回测在
  弹窗里显式选）。输入 66 要求「点击运行新实例后应该出一个弹窗，允许回测类运行」
  ——所以 Executor Session 不是一键直跑，也不因为要回测就跳过弹窗。
- 点击整行不导航（行里有展开箭头和按钮）；只有名字、Executor Session、Open 导航。

验收：

1. 进交易工作区落在 P1；Header 只有一行。
2. 点策略名进 P2；点 Executor Session 名进 P3；面包屑同步。
3. 搜索一个 Executor Session 名，父行自动展开且命中行可见。
4. 工具栏按钮都在右侧一行内；没有 `3 strategies · 3 executor sessions` 这类句子。
5. 读不到数据时有可重试说明，不是空白。

---

## 2. P2 策略详情

**职责**：看清一个策略「是什么、配置了什么、跑过哪些 Executor Session、正文写了什么」。

```
┌ Runs 2 ───────────── [搜索] [Filter] [Newest] [7D] [Columns] [Auto] [⟳] [↓] [⋯]
│ Executor Session          Status   Type  Account   Risk   Started  Duration  PnL  Orders  Trades  Session
│ Executor Session #12      Running  live  Paper      Human  …        …         …    …       …       ●
│ Executor Session #11      Stopped  …     Paper      Human  …        …         …    …       …       —
├────────────────────────────────────────────────┬──────────────────────────────┐
│ strategies/btc-breakout                  [main] │ About              Updated … │
│ Name          Size      Updated                 │ [B] BTC Breakout             │
│ 📁 sessions/      2 executor sessions    12m ago                 │     ● Running  Human approval│
│ 📄 strategy.md 1.1 KB   12m ago                 │     strategies/…  2 executor sessions     │
│                                                 │ 描述                         │
│ ┌ strategy.md ─────────────────── 路径 ───────┐ │ tags                         │
│ │ # BTC Breakout                              │ │ Configuration                │
│ │ 正文 …                                      │ │   Data sources  [BINANCE]…   │
│ │ （或「正在读取」/「读取失败 + 重试」）        │ │   Accounts      [Paper]…     │
│ └─────────────────────────────────────────────┘ │   Risk mode     Human        │
│                                                 │     Hard limits · 单笔 · 每日 │
└────────────────────────────────────────────────┴──────────────────────────────┘
```

规则：

- **第一行是 Runs 表**，不是策略卡片（输入 50）。策略卡片的信息挪进右栏 About。
- 下面是 **GitHub repo 式两栏布局**：左「文件列表 + `strategy.md` 预览」，右 About
  （输入 47）。文件条的路径是 `strategies/<slug>`，带 `main` 标记。
- **Configuration 合并进 About**（输入 51），不再单独成卡。
- **Hard limits 合并进 Risk mode 行**（输入 49），作为 Risk mode 下方一行灰字：
  `Hard limits · Order $1,000 · Daily $10,000 · Allowlist BTC/USDT, ETH/USDT`。
  不单独做卡片，也不单独占一个区块。
- About 的内容顺序：身份（首字母方块、名字、状态、风险模式、路径、Executor Session 数）→ 描述
  → tags → Configuration（Data sources / Accounts / Risk mode + Hard limits）。
- **文件表列 = Name / Size / Updated**（输入 55）。目录行（`sessions/`）的 Size 写
  `N executor sessions` 这类人话，不写字节数。
- Runs 表的列：Executor Session / Status / Type / Account / Risk / Started / Duration / PnL /
  Orders / Trades / Session。行可点 → P3。
- `strategy.md` 三态：读取中（可断言文案）、就绪（显示路径 + 正文）、失败（错误
  文案 + 重试）；没有读取接口时明说「暂不可读」，不要留空白正文。
- Header：`策略 / <策略名> ⌄` + `● Session attached` + 编辑策略 + 运行新实例。

**编辑策略（模态）**：

- Header 的「编辑策略」打开的是 **`strategy.md` 编辑器**：一个大文本框 + 路径 + 取消
  / 保存。不改名称、数据源、账户（那些属于策略文件与配置，不在这个编辑器里）。
- 保存前**不做「看起来像策略」的校验**——正文是用户/Agent 的自由文本；只拒绝空文件
  与 host 返回的错误。
- 保存请求在飞的时候**不许关闭**（关掉就看不到失败原因，成功回调也会落在一个已卸载
  的组件上）。`Esc` 与遮罩点击在空闲时可关。
- 保存成功后详情页要显示新正文，不能停留在旧内容。

验收：

1. 第一行就是 Runs 表；页面上找不到第二张「策略卡片」。
2. About 里同时能看到 Configuration 与 Hard limits，且 Hard limits 不是独立卡片。
3. 文件表头是 Name / Size / Updated。
4. 点 Executor Session 行进 P3，面包屑变成三段。
5. `strategy.md` 读失败时可重试，重试后错误收起。
6. 点「编辑策略」出 `strategy.md` 编辑器；保存中关不掉；保存后正文更新。

---

## 3. P3 Executor Session 详情

**职责**：这是「全双工交易」的正面战场——左边看账户与订单事实，右边看 Agent 的
每一次决策；人能暂停、杀、手动下单。

**布局：左右两栏。右栏从内容区顶部开始，左侧前两行不能横跨过去**（输入 47：
第一行第二行要把右边空间空出来给决策日志 panel）。

```
┌ 策略 / BTC Breakout ⌄ / Executor Session #12 ⌄              ● Session attached   + 手动下单 ┐
├───────────────────────────────────────────────┬────────────────────────────────┤
│ [R] BTC Breakout  ●Running  实盘      [对账][■停止] │ 决策 3 | 日志 7   ●LIVE │
│     启动于 2026-10-19 08:02                       │ ┌────────────────────────────┐ │
│     (账户 Paper) (引擎 Paper) (风控 Human) (Agent) │ │ AI  理由正文（先讲为什么）    │ │
├───────────────────────────────────────────────┤ │ ┌ 下单卡片 ────────────────┐ │ │
│ Equity / 盈亏 / 今日 / 敞口（四张三行卡）        │ │ │ BUY BTC/USDT  状态        │ │ │
├───────────────────────────────────────────────┤ │ │ Qty/Limit/Value/Reason   │ │ │
│ Positions 2 open                     Close all │ │ └──────────────────────────┘ │ │
│ Symbol  Side  Qty  Avg  Mark  uPnL  Notional   │ │ 查看 Executor Session · 复制理由          │ │
├───────────────────────────────────────────────┤ └────────────────────────────┘ │
│ Open orders | Triggers | History | Trades      │  …（继续追加，倒序）            │
├───────────────────────────────────────────────┤                                │
│ Executor Session files   strategies/<slug>/sessions/<slug>  [Go] │                                │
│ Name             Size      Updated             │                                │
└───────────────────────────────────────────────┴────────────────────────────────┘
```

左栏：

- **身份卡**：左侧大首字母方块**垂直居中居左**；右侧三行：① Executor Session 名 + 状态胶囊 +
  执行方式 tag（实盘 / 模拟盘 / 测试网 / 回测）；② `启动于 …`；③ 四枚带图标的事实：
  账户 / 引擎 / 风控 / Agent 连接。**不画目录路径**——路径只在 Files 卡出现一次。
- **Agent 连接事实**：三态，判据是 **Executor Session 自己的 `sessionId`**（不是策略的
  `attachedSessionId`）。为空 → `未连接`，悬停提示「点击复制提示词」，点击复制一段
  让当前 Agent `strategy.attach` 并接管这个 Executor Session 的提示词；等于当前会话 →
  `已连接到当前会话`，点击无动作；等于别的会话 → `已连接到其他会话 ›`，点击经
  `uiWorkspace.openSession` 跳到那个会话。
- **控制组在卡片内、垂直居中居右**：运行中只有 `停止`（带图标、红色实底），
  不在运行中换成 `开始交易`（绿色）。`开始交易` **不发 start/resume**：它点击复制
  一段连接提示词，由当前 Agent 接管这条 Executor Session（与「未连接」事实上的点击同一个动作）。
  所以它**永不禁用**——已停止也一样，复制提示词不依赖 Executor Session 的状态。
  **`对账` 不是常驻按钮**：只在出现状态未知的订单时，由页面顶部的那条告警给出入口。
  回测 Executor Session 只读，控制组不画。暂停与熔断开关已经删除（没有用）。
- **路径记忆**：策略列表 → 详情 → Executor Session 详情按 agent session 记在 localStorage；
  侧栏 tab 关掉再打开、客户端重启后都回到上次的页面。每个 session 的工作区也
  单独缓存，切 session 的那一帧不会拿上一个 session 的 workspace 去请求；会话/
  工作区晚到或切回已打开的 tab 时，页面清掉上一份状态后立刻重读，不等 10 秒。
- **KPI 行**：四张卡，每张三行：**图标 + 标签 / 数值 / 同源附加信息**。
  live/testnet/paper：权益（启动资金）/ 盈亏（收益率）/ 今日（手续费）/
  敞口（持仓市值）。回测：期末权益（初始资金）/ 盈亏（收益率）/
  最大回撤（相对峰值）/ 成交数（手续费）。live 的启动资金取 Executor Session 启动时账户里
  真实的权益，paper 取这条 Executor Session 创建时冻结的起始现金。颜色跟数值含义走：权益高于/低于启动
  资金、盈亏/今日盈亏的正负、收益率、回撤与「相对峰值」分别染绿/红；敞口与成交数
  是中性量，不染色。图标与第三行同色，标签保持灰色。
- **账户市值曲线**：live/paper Executor Session 在 KPI 下方画一张 Vela 面积线；host 在
  `position.csv` 追加「每个持仓一行 + Cash 一行」的快照（启动、成交、页面轮询），
  权益由 `cash + Σ(现货市值)` / `cash + Σ(保证金 + 浮盈)` 恢复，不是另存一条权益序列。
  曲线用 `position.csv` 的持仓/现金作底、行情缓存的 mark 作价（永续账户按
  执行器选 `binancefutures` 源，持仓标的会被盯盘写入缓存）；仓位没变时
  台账不追加新行，host 用最后一段持仓 + 最新行情补一个当前点，曲线不会停在
  最后一次写盘的价格。行情缓存没覆盖的实盘标的，权益曲线回退到最后一次
  持仓快照的 mark，不再另建一份 mark 文件。期货的 `Cash` 是**可用现金**（钱包余额 − 保证金），所以
  `Cash + 保证金 + 浮盈` 与账户权益、KPI 对得上。回测不画。
  图上画两条参考横线：**初始资金**（灰）与**回本线**（绿，= 初始资金 + 已付手续费；
  手续费为 0/读不到时只画初始资金线）。右上角一个 `自适应` 图标按钮把视口拉回
  从第一个采样点到最新点；标题下方同时画这两条线的文字图例。
  曲线按页**从历史文件回填**（`position.csv` 的持仓快照，`before` 游标一页页
  往前读），标题行显示「正在回填历史…」；读完再每 5 秒读最新页跟随。视口原来贴着
  右端时平移跟随最新点，拖到中间看历史时不动用户的视口。
- **持仓表**：Symbol / Side / Qty / Avg / Mark / uPnL / Notional；`Close all` 只在
  Executor Session 运行中画（非活动 Executor Session 的页面是只读的，那一组操作按钮整组不出现）。
- **订单页签**：Open orders / Triggers / Order history / Trades，计数跟在标签上。
  Triggers 里有新增表单（标的、条件、阈值、方向）与列表。
- **Executor Session files**：卡头是「文件」+ 工作区相对路径 + `复制路径` / `在文件树中打开`
  两个图标按钮 + `Go to file`。文件名是**可点击按钮**：经 sidebar 宿主
  （`dsh-resource://file/session/<sessionId>/<path>`）在侧栏打开对应文件；
  地址里的 `<path>` 带物理数据根（`.dsh/invest/strategies/...`），页面上显示的
  仍是逻辑路径 `strategies/...`。`打开` 按 `kind: files` 打开右侧栏文件树。

### Executor Session 文件格式

- **`position.csv`**：每个采样时刻写「每个持仓一行 + 一行 Cash」，表头：
  `日期,品种,标的,多空,数量,可用数量,收盘价/结算价,市值/价值,盈亏/逐笔浮盈,开仓均价,持仓均价（期货）,保证金,当日盈亏,今手数,盈亏占比,总资产,仓位占比,现金口径`。
  `日期` 是 UTC 快照时刻；`Cash` 行的 `市值/价值` 是**可用现金**（期货为钱包余额
  减保证金）、`总资产` 是当时按持仓价格算出的总资产；`现金口径=可用` 明确这一点。
  读曲线时不把 `总资产` 当权威，而是用 `cash + Σ(现货市值)` 或
  `cash + Σ(保证金 + 浮盈)` 重算（价格优先取行情缓存，缺失才回退快照价）。
  同一段持仓最多保留两帧；后续采样只更新第二帧的 `Cash/总资产`，不追加行。
- **`transaction.csv`**：一行一笔订单，状态变化时重写该行；表头在你给的 16 列后扩展出
  **`委托编号`/`账户编号`/`交易所订单号`/`只减仓`/`退出计划`/`成交时间`**（定位与恢复需要）：
  `日期,委托时间,品种,标的,交易类型,下单类型,成交数量,成交价,成交额,委托数量,委托价格,平仓盈亏,手续费,退出原因,状态,最后更新时间,委托编号,账户编号,交易所订单号,只减仓,退出计划,成交时间`。
  `退出原因` 只写 Agent 的人话理由；退出计划单独放 `退出计划` 列。
  `成交数量/成交额/委托数量` 带方向（卖出为负）。`账户编号`/`交易所订单号`/
  `只减仓`/`成交时间` 是机器恢复要用的列，人读时也可以直接核对。所有数值列按
  double 的最短可回读表示写全精度，不按 2/4 位舍入。
  文件是 `checkpoint.json`、`result.json`、`transaction.csv`、`position.csv`、
  `events.jsonl`、`audit.jsonl`、`protective-orders.json`、`approvals.json`、
  `README.md`、`session.log` 这类。
  `checkpoint.json` 是**当前状态**（paper 的现金/持仓/总市值），两张 CSV 是**历史**。
  它们全部属于**这一次 Executor Session**：工作区根没有 `paper.json` / `protective-orders.json` /
  `approvals.json`，也没有 `portfolios.json`（组合是派生视图）。
- **不画 Risk 卡片**（输入 52）。风控信息在 About / Executor Session 身份里够了。
- **通知**：复制提示词/路径、下单提交、对账/停止结果这类**瞬时通知**走宿主
  Toast（portal 到 body，浮在页面上，不占页面高度）；页面内不再插一行 notice
  把下面的卡片推上推下。错误仍是页内可重试告警，不自动消失。
- **待审批卡**（Human approval 模式）：下单待批时作为一张独立的卡出现在**右栏
  顶部、决策 feed 之上**——它是「要人现在做」的东西，混进 feed 会被后面的帖子
  冲走。卡里是订单摘要、倒计时、`批准（仅本次）` / `拒绝`；过期后按钮禁用并说明
  过期，不静默消失。

右栏：**决策记录面板**

- **无标题**（输入 39：右侧 panel 不需要名字），顶部只有两个页签和 `LIVE`：
  `决策 N` / `日志 N`。
- 形态照微博 / X 的信息流（输入 38）：
  - 头像 + 作者 + 时间 + 正文（**先讲理由**）；agent 的 `basis` 就是开仓/平仓理由，
    没有写时明说「这条决策没有记录开仓理由」，不静默留空。
  - agent 的 `exitPlan` 作为独立的「退出计划」段画在理由下面（何时止损/离场）。
  - 一张**操作卡片**：开仓/平仓角色、BUY/SELL、标的、状态、成交比例条，以及
    `已成交 / 委托`、成交均价、成交额、手续费、这笔决策的盈亏（开仓浮动/已实现，
    平仓时本单已实现）。**系统 fill 不另开一帖**：按 `clientOrderId` 聚合进对应的
    intent 决策；未完全成交时状态写「部分成交 40%」并画进度条。
  - HOLD / 组合状态（Position、Mark、uPnL / Exposure、Drawdown）仍然可用。
  - 底部动作：`查看 Executor Session`、`复制理由`；有审批时写「已通知 · Human approval」
- 决策卡片的两种类型必须可区分：**下单**（有 BUY/SELL 与大写状态）与
  **操作/hold**（HOLD + 原因）。不要只靠颜色区分，要有文字。
- 手动下单成功后，在这个 feed 最上方插入一条「你」的决策（头像 `YOU` 或等价物），
  内容写明「手动提交、已通知 Agent」，并计入 `决策` 计数（输入 38）。
- 日志页签是交易记录/事件流（输入 39：Activity 应该是交易记录，放到决策记录
  panel 里，分两个 tab：决策、日志）：时间倒序、每条带 kind 标签
  （order / fill / risk / approval / run / manual）、主文 + 次行细节。
- 运行中显示 `● LIVE`；已停止不显示。

回测 Executor Session：

- 顶部有 `Backtest` 标记；KPI 换成回测结果；**没有「手动下单」按钮**；
  没有待审批；决策/日志仍然可看（回测也有决策与事件）。
- 回测结果来自 `result.json` 的 metrics；读不到写 `—`，不写 `$0.00`。

验收：

1. 右栏从顶部开始，左侧前两行右侧留白，不覆盖。
2. 页面上找不到 Risk 卡片与 Executor Session behavior 卡片。
3. 决策/日志两个页签可切，计数正确，默认「决策」。
4. 决策帖里理由在卡片上方；下单帖有 BUY/SELL 与状态文字。
5. 第一次手动下单先弹风险提示，确认后出现抽屉（见 M3）。
6. 手动下单成功后 feed 顶部多一条「你」的帖子，日志多一行，计数 +1。
7. 回测 Executor Session 没有手动下单按钮，KPI 是回测指标。

---

## 4. M1 新建策略（5 步向导）

模态，**带步骤进度条**（输入 35）。步骤：

```
① 来源 → ② 基础信息 → ③ 市场与账户 → ④ 风控 → ⑤ 确认
```

| 步 | 内容 | 要求 |
|---|---|---|
| ① 来源 | 「从模板新建」/「从提示词新建」二选一 | 模板 = 从已有策略复制；提示词 = 一段话，**保存为策略文件夹里的 `strategy.md`**（输入 36） |
| ② 基础信息 | 策略名称、描述 | **不填风控模式**（输入 37：基础信息里不要填风控模式）；名称必填，未填时「下一步」禁用并在 footer 说明原因 |
| ③ 市场与账户 | 多选数据源 + 多选交易账户，**合并为一步** | 输入 37：选择数据源和交易账户合并为一个步骤；输入 35：允许多选。步骤末尾要有**自然语言总结**：「这个策略观察 X 市场，在 Y 账户上交易」 |
| ④ 风控 | **单选一个风控规则**（`GET /trading/risk-rules`：内置 `full-access` / `human-approval`，以及应用层插件注册的规则，如自动审查）+ 单笔上限、每日上限、标的白名单（写入 `riskRuleConfig.limits`） | **完全权限必须标红**，并明确「风险更高」；规则列表读取中/失败（带重试）/为空都要有文字；硬上限属于这条规则，由规则执行 |
| ⑤ 确认 | 摘要（模板/提示词、名称、数据源、账户、风控规则与硬上限、将写入的路径） | 创建后进列表；按钮「创建策略」 |

**免责风险提示弹窗**：创建策略时**先出**这个弹窗（输入 35：创建交易策略时，要出
一个免责提示弹窗）。要点：

- 5 条风险（自动化可能快速亏损、第三方执行滑点/部分成交/费率、AI 输出可能不准、
  超出限制会被暂停并尝试平仓、软件服务非托管不构成投资建议）。
- 必须勾选「我已了解并希望继续」，「确认」才可用；否则只能取消。
- **流程是**：点「新建策略」→ 免责弹窗 → 确认 → **这一步才打开向导第 1 步**。
  取消则整个创建流程结束，不留下草稿、不打开向导。
- 同一会话里不重复弹免责（用户已经确认过）；换会话或重新登录后再问一次。

其它规则：

- 向导是模态，`Esc` 关闭；关闭前若已填内容，问一次「放弃创建？」。
- 每一步的字段校验就地提示，**不要**用 toast 报错。
- 创建成功后自动落到策略列表；新建的策略要**重读一次**再显示（别用本帧旧状态）。
- 模板复制会带上数据源、账户、风控；提示词新建只生成 `strategy.md`，数据源/账户
  仍在第 ③ 步选。
- `strategy.md` 的路径在提示词步骤就显示出来：`strategies/<slug>/strategy.md`。

验收：

1. 步骤条 5 步，当前步高亮，可回上一步。
2. 未勾免责确认时不能创建。
3. 第 ② 步没有风控模式字段。
4. 第 ③ 步能多选数据源与账户，末尾有自然语言总结且随选择变化；第 ④ 步只选一个风控规则。
5. 第 ④ 步 Autonomous 是红色/危险样式，文案说明风险更高。
6. 创建后列表出现新策略，`strategy.md` 可读。

---

## 5. M2 运行新实例

模态。点「运行新实例」或策略行「Executor Session」打开（输入 66）。

```
┌ 运行新实例 ─────────────────────────────────────────────── × ┐
│ BTC Breakout · strategies/btc-breakout                        │
│ ┌ 实时 / 模拟盘 ────────────┐ ┌ 历史回测 ──────────────────┐ │
│ │ 在账户执行，attach session │ │ 用历史行情，不发单，不 attach│ │
│ └───────────────────────────┘ └─────────────────────────────┘ │
│                                                               │
│ （live 面板）执行账户：来自策略配置 [Paper] [Binance testnet]  │
│              会 attach 当前 Agent session                     │
│                                                               │
│ （回测面板）时间范围 / 初始资金                                │
│              策略配置校验：✓ 引擎 ✓ 数据源 ✓ 账户 ✓ 标的       │
│              回测引擎：Built-in spot · sources …               │
│                        Fee model 10 bps · Slippage 5 bps  [⟳] │
│                                                               │
│ 说明文字（不 attach / 不发单）          取消      开始运行     │
└───────────────────────────────────────────────────────────────┘
```

规则：

- 两个模式卡片，选中态明显，**默认停在「实时 / 模拟盘」**；回测是用户的显式选择
  （输入 66 的要求是「允许回测类运行」，不是「默认回测」）。
- **Live / testnet**：执行账户来自**策略配置**，弹窗里只读展示；文案说明会
  attach 到当前 agent session，启动后可在 Executor Session 页手动下单、暂停、终止。
- **回测**：
  - 字段：开始日期、结束日期、初始资金、时间粒度（实现里有 1h/4h/1d）。
  - **校验策略自身的数据源与交易账户配置，而不是在弹窗里重新配**（输入 67）。
    不满足就不能创建回测类 Executor Session，「开始运行」禁用并给出原因。
  - 回测引擎来自 `ctx.investBacktestEngines` 注册表；界面**只显示引擎名字与它
    覆盖的数据源**，允许按策略的数据源自动匹配（输入 73）。
  - **手续费 bps、滑点 bps 由选中的引擎从本地数据动态计算**（输入 67），弹窗里
    只展示 + 一个刷新按钮；**不要**做成人肉填写的输入框。
  - 说明：回测不发真实订单、不 attach session；结果生成一条新的（回测）Executor Session，
    可以像普通 Executor Session 一样看决策、日志、文件。
- 回测是只读 Executor Session：Executor Session 页没有手动下单、没有审批（见 P3）。
- 弹窗里**不出现** `ctx.investBacktestEngines` 这类标识符（输入 74）。
- footer 左侧放禁用原因，右侧「取消 / 开始运行」。

验收：

1. 两个模式可切换，切换后面板内容随之变化。
2. 策略缺数据源或缺可用账户时，回测校验标红且「开始运行」禁用，原因可见。
3. 手续费/滑点只读，刷新按钮能重新取估算。
4. 启动后自动进新 Executor Session 的详情页（先重读状态再导航）。
5. 回测 Executor Session 没有手动下单入口。

---

## 6. M3 手动下单（抽屉 + 首次风险提示）

入口：Executor Session 页 Header「手动下单」（只在 live/testnet Executor Session 上出现）。

**第一次**点：先出**风险提示模态**（输入 38：第一次手动下单要出弹窗进行风险提示）。

```
┌ 手动下单风险提示 ───────────────────────────────── × ┐
│ 这是本 Executor Session 的第一次手动下单，请先确认。              │
│ 1. 手动订单不经过 Agent 的决策链，但仍受风控约束。    │
│ 2. 会立即提交到当前账户；滑点、部分成交、失败由你承担。│
│ 3. 手动订单会通知当前 Agent，并写入本 Executor Session 的决策记录。│
│ 4. 即使 Executor Session 已暂停或等待审批，手动订单仍会执行。      │
│ 5. 你对这笔订单负责；本产品不构成投资建议。          │
│ [ ] 我已了解并希望继续                                │
│                              取消      继续手动下单   │
└───────────────────────────────────────────────────────┘
```

确认后 `继续手动下单` 可用；点它关闭模态并打开抽屉。同一个 Executor Session 内之后不再弹
（可以记在页面状态里，不必持久化到磁盘）。

**抽屉**（右侧滑出，覆盖内容区一部分而不铺满整页；`Esc` 关闭，点遮罩关闭）：

```
┌ 手动下单 ────────────────────────────────── × ┐
│ Paper · Main · BTC Breakout / Executor Session #12          │
│ ┌ Buy │ Sell ┐                                 │
│ Symbol      [BTC/USDT ⌄]        Spot           │
│ Quantity    [ 0.0050 ] BTC      Max 0.1204 BTC │
│             [25%][50%][75%][Max]               │
│ Limit price [ 81900.00 ] USDT   Mark $82,670.56│
│ [ ] Reduce only                                │
│ Order value   $409.50                          │
│ Est. fee      $0.20                            │
│ Risk policy   内置限额 · 通过                  │
│ [        提交手动买单        ]                  │
│ ⓘ 提交后会通知当前 Agent，并写入本 Executor Session 的决策记录。│
└────────────────────────────────────────────────┘
```

- Buy/Sell 是分段按钮；提交按钮文案随方向变（「提交手动买单」/「提交手动卖单」），
  颜色随方向变（买绿/卖红），不能只靠颜色区分，文案也要变。
- 数量支持 25/50/75/Max 快捷；订单金额随数量×价格实时算。
- `Reduce only` 是勾选项。
- 摘要里的 Risk policy 必须反映真实风控结果；不允许/超额时提交按钮禁用并说明。
- 提交成功：抽屉关闭、焦点回到 Header 的「手动下单」按钮、决策 feed 顶部插入
  「你」的帖子、日志插入一行、（可选）toast。
- 提交失败：抽屉保持打开，错误就地显示，不丢用户输入。
- 抽屉里**不再**重复第一次的风险清单；第一次的确认已经承担了告知义务。

验收：

1. 第一次点「手动下单」出风险模态；未勾选时「继续」禁用。
2. 确认后出抽屉；同一 Executor Session 第二次点直接出抽屉。
3. 切 Buy/Sell，按钮文案与颜色都变。
4. 数量 25% 后订单金额跟着变。
5. 提交后 feed/日志各多一条，抽屉关闭且焦点回按钮。
6. 提交失败时抽屉不关，输入还在。

---

## 7. P4 设置 · 交易账户

**账户页只管理 testnet/live**（输入 2、15：设置 dialog 里加一个交易账户页，账户
管理都移到设置里）。paper **没有全局账户**：它在 Executor Session 启动器里选执行器与起始资金，
host 在创建 Executor Session 的同一步生成该 Executor Session 专用的纸面账户（隐藏，不进账户列表）。
交易页只做账户的**选择**，不创建、不改密钥。

```
设置
├ 通用  ├ 回放  ├ 代理  ├ 数据  ├ ▣ 交易账户  ├ 关于
┌──────────────────────────────────────────────────────────────┐
│ 交易账户                                                      │
│ ┌ Binance ─────────────────────────────────────────────────┐ │
│ │ 现货 / 合约 · 需要 API Key              [连接]             │ │
│ │ binance-testnet  testnet  未连接  [测试连接][编辑账户][移除]│ │
│ └──────────────────────────────────────────────────────────┘ │
│ ┌ Longbridge ──────────────────────────────────────────────┐ │
│ │ 港股 / 美股 · 需要凭据                  [连接]             │ │
│ └──────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────┘
```

> paper 账户不出现在这里。一个 Executor Session 一个纸面账户，由 Executor Session 启动器（执行器 + 起始资金）
> 创建；同一条 Executor Session 的现金/持仓只属于它自己，跨 Executor Session 不继承。

规则：

- 每个可连接账户的执行器一张**提供商卡**：名字、能力/说明、连接状态、该执行器下的账户行。
- 没有账户时卡内是空态 + 「连接」，不是空白。
- 账户行：名称、id、模式（testnet / live）、执行器、限额摘要、连接状态；
  行内动作：`测试连接`、`编辑账户`、`移除账户`。**必须有「编辑账户」按钮**
  （输入 27、28、29：编辑账户页面要优化、有一个编辑账户的按钮、出编辑弹窗）。
- **连接弹窗**：
  - 名称必填；id 自动生成（小写/数字/连字符，重名加 `-2`，中文回落执行器名），
    并在弹窗副标题里可见；用户不用手填 id（输入 25：account-id 随 label 自动生成，
    自动检查合法性，尽量少填）。
  - 只有 testnet/live；paper 不在这里创建。
  - 凭据字段**按执行器声明渲染**（`credentialFields`），`secret: true` 用
    `type=password`；必填项为空时「连接」禁用。不同市场/提供商的字段名不同，
    UI 不写死 Binance。
  - 添加 Key（设置 → 交易所的「添加交易所 API Key」）与连接/编辑弹窗都**自动探测
    宿主出口 IP 并显示 `Copy IP`**（输入 26：binance 的 key 会要求 ip 白名单，要自动
    prob 当前 ip 出来给用户，贴心地附带复制按钮）。添加 Key 的探测**跟着出站代理走**
    （跟随全局 / 不使用 / 专用代理各探各的）；探测失败要有说明，不给一个假 IP。
- **编辑弹窗**：名称、执行器、限额（模式只能在 testnet/live 之间改，不能改成 paper）；
  密钥输入框**始终为空**，留空 = 不修改；
  id 只读且不变（改名不改 id）。
- **移除**两步确认；有运行中的 Executor Session 或持仓时拒绝并说明原因；读不到持仓时仍允许，
  但审计记 `unverified`。
- 保存失败：弹窗保持打开、错误就地显示、不丢输入；读取失败：「正在读取」+ 重试。
- 密钥不回流到界面、不进账户文件、不进审计（只记字段名）。

验收（对应用户故事，写在 `e2e/trading` 的 md 里）：

1. 只在设置里能建/改 testnet/live 账户；交易页的账户下拉只做选择。
2. paper 不在账户页：Executor Session 启动器选执行器 + 起始资金，创建 Executor Session 时生成隐藏的纸面账户。
3. 「添加交易所 API Key」卡片与 Binance 连接弹窗都能看到当前出口 IP 并复制；
   改出站代理后地址跟着重探。
4. 必填凭据为空时「连接」禁用。
5. 编辑账户改名后 id 不变；密钥留空保存后仍可用。
6. 移除要两步确认。

---

## 8. P5 图表页（invest tab 默认）

```
┌ 标的 · Provider · 状态 · 提示            [交易] [设置] ┐
│ ┌──────────────┬──────────────────────────────────────┐ │
│ │ 自选 / 分组   │                                      │ │
│ │ 行 …          │              图表                    │ │
│ │ （无底部提示行）│                                      │ │
│ └──────────────┴──────────────────────────────────────┘ │
└────────────────────────────────────────────────────────┘
```

自选面板：

- 它就是一张表，**底部不放** `Enter a symbol` 输入行（输入 31）、也不放
  `select a row to see detail` 提示行（输入 32）。添加标的走对话框；详情由选中
  行触发，不靠一行常驻提示解释。
- 空态、无匹配、分组三态都要有可断言的文案。
- 自选面板也要纳入 e2e 截图（输入 30）。

---

## 9. 废弃与归并

| 东西 | 处置 | 依据 |
|---|---|---|
| **Portfolio 独立页面**（平铺的组合页） | **废弃**。组合没有「页」，只有策略详情里的只读切片；将来的组合页归 `dsh-invest-portfolio` 插件 | 输入 78：PortfolioPage 可以废弃了 |
| **Portfolio 作为界面词** | 保留「组合」这一界面词，但它指的是**投资组合视图**；不再指「账户绑定」 | 输入 42 抱怨 `Portfolio Main` 按钮没意义 |
| **「策略 = Portfolio」的旧口径** | **撤销**。策略是 `Strategy`；组合是派生视图（[18](../architecture/18-domain-relations.md)） | 2026-10 领域模型定稿 |
| **Activity 页** | **已归并**：没有独立路由；待审批/审计在面包屑末尾的收件箱，交易记录在 Executor Session 的「日志」页签 | 输入 39；实现见 `src/client/index.ts`（只注册 `chart` 与 `strategy`）与 `activity-dialog.tsx` |

> 未决项显式留在这里，比在实现里悄悄二选一要好。

---

## 10. 页面导航

```
            ┌──────────────┐
            │ P1 策略列表   │◀──────────── 面包屑「策略」
            └──┬───────┬───┘
     点策略名   │       │ 点 Executor Session / Open
               ▼       ▼
        ┌──────────┐  ┌──────────┐
        │ P2 详情   │─▶│ P3 Executor Session   │
        └──────────┘  └──────────┘
          │     │        ▲   │
     编辑 │     │ 运行    │   │ 手动下单（第一次先风险模态）
          ▼     ▼        │   ▼
      （编辑）  M2 ───────┘   M3
               │
    新建策略 ──▶ M1 ──▶ 回 P1
```

- 模态关闭回到打开它的页面；创建/运行成功后重新读状态再导航。
- 面包屑是唯一的「我在哪」出口：任何页面都能经它回到列表或换策略/换 Executor Session。
- 浏览器/宿主 back 不在本规格内（右侧栏 tab 没有 URL 路由）。

---

## 11. 验收（e2e）

用户要求的是**在真实 DSH 页面里点**，不是单测（输入 9、10、11）：

- 用 `dsh web` 的 profile + 无头浏览器；真实点击按钮、看截图。
- 脚本放 `e2e/trading`（输入 13）；按**用户故事**分组组织轨迹（输入 14），
  每个故事在 md 里记清楚（输入 16）；自选面板也要截图（输入 30）。
- 每个页面至少覆盖：进入路径、空态、一次成功操作、一次失败/禁用态。
- 断言文字，不只断言元素存在——转圈、空白、`—` 在 DOM 里可能长得一样。

页面级最小剧本：

| 页面 | 剧本 |
|---|---|
| P1 | 进入 → 点策略 → 返回 → 搜索 Executor Session → 展开 → 点 Executor Session |
| P2 | Runs 表在首行 → About 有 Configuration/Hard limits → 文件表列头 → 进 Executor Session → 返回 |
| P3 | 切决策/日志 → 暂停/恢复 → 手动下单（首次风险模态）→ feed 多一条 |
| M1 | 走完 5 步 → 免责确认 → 创建 → 列表出现 |
| M2 | 切 live/backtest → 校验失败禁用 → 校验通过启动 → 进 Executor Session |
| M3 | 首次模态 → 抽屉 Buy/Sell → 25% → 提交 → 关抽屉、焦点回按钮 |
| P4 | 连接 Binance（看 IP/复制）→ 编辑 → 移除两步；paper 在 Executor Session 启动器里选执行器 + 起始资金 |
| P5 | 自选无底部提示行 → 点行切图 |

---

## 附录 A：UI 相关输入 → 落点

编号是会话 `session-3e1a3d3b-861b-4059-a712-048ee3b632c0` 里第 N 条**真人输入**
（按时间排序；自动续轮、子 agent 中继不计）。原始日志在
`~/.dsh/sessions/--Users-lxy-Documents-GitHub-LinXueyuanStdio-dsh-invest--/session-3e1a3d3b-861b-4059-a712-048ee3b632c0/session.v4.jsonl.zstd`，
可随时重新提取。这里只摘 UI 结论。

| # | 要求 | 落点 |
|---|---|---|
| 02 | 设置 dialog 加「交易账户」页 | P4 |
| 09–11 | 真实 DSH 页面点击、无头浏览器、先写 e2e | 11 |
| 13 | e2e 放 `e2e/trading` | 11 |
| 14 | 按用户故事分组 | 11 |
| 15 | 账户管理全移进设置；支持不同市场凭据 | P4 |
| 16 | 参考 e2e/watchlist，md 记用户故事 | 11 |
| 18–24 | 设置页账户页/连接弹窗的 UI、布局、UX 打磨 | P4 |
| 25 | id 随名称自动生成、校验、少填 | P4 |
| 26 | 出口 IP 自动探测 + 复制 | P4 |
| 27–29 | 编辑账户按钮与编辑弹窗 | P4 |
| 30–32 | 自选面板 e2e；去掉底部两行提示 | P5 |
| 33 | 图表底部交易面板按截图实现（2026-11 整块移除） | P5 |
| 34 | 重新设计交易页面 | 全文 |
| 35 | 步骤条、免责弹窗、多选源/账户、Executor Session 自动 attach | M1 / P1 |
| 36 | 策略多 Executor Session、树形列表、详情、Executor Session 页；模板/提示词 | P1 / P2 / M1 |
| 37 | Autonomous 标红、基础信息不填风控、源+账户合并、自然语言总结、面包屑 | M1 / 0.4 |
| 38 | 决策 feed、手动下单、首次风险弹窗、通知 Agent | P3 / M3 |
| 39 | Runs 在首行、GitHub 布局、header 左面包屑右按钮、Executor Session 页左右布局、Activity=日志 tab、panel 无标题 | P2 / P3 / 0.4 |
| 40 | 面包屑 segment 与 header 必须做 | 0.4 |
| 41–43 | 去掉大标题行、不要两行 header、Session attached 到右上 | 0.4 |
| 44 | Header 三态、控制按钮回卡片、面包屑状态机 | 0.4 / P3 |
| 45–46 | segment 整块点开菜单；第三方图标 | 0.4 |
| 47 | 详情行序、Executor Session 页右栏占位 | P2 / P3 |
| 48 | 面包屑里 Runs 菜单位置 | 0.4 |
| 49 | Hard limits 并入 Risk mode；Executor Session 卡片布局 | P2 / P3 |
| 50–51 | RUNS 首行、策略卡进 About、Configuration 并入 About | P2 |
| 52–53 | 去掉 Risk 卡片；Executor Session files GitHub 化；去掉 Executor Session behavior | P3 |
| 54 | 目录结构不对，重想（Executor Session 在策略目录下） | 0.4 路径 |
| 55 | 文件表列 Name/Size/Updated | 0.4 表格 |
| 56–58, 62–63 | 工具栏按钮齐全且靠右 | 0.4 表格 |
| 59–61, 64–65 | 去掉计数/说明行、一行头、标题高度 | 0.4 表格 / P1 |
| 66 | 「运行新实例」弹窗，支持回测 | M2 |
| 67 | 回测校验策略自身配置；费用/滑点由引擎算 | M2 |
| 74 | 界面不出现 `ctx.*` 标识符 | 0.4 文案 |
| 76 | 重构现有交易页面 | 全文 |
| 78 | 废弃 PortfolioPage | 9 |
| 79 | 逐页对比参考稿 | 全文 |

## 附录 B：不属于界面规格的输入

这些输入真实存在、也约束实现，但**不决定页面长什么样**，所以不写进正文；
列在这里保证 81 条没有丢。

| # | 内容 | 归属 |
|---|---|---|
| 01 | 重做架构稿，产出 `docs/mvp2/index.html` | 架构 |
| 03 | paper 执行器内置；journal/目录结构；Portfolio 列表 | 架构 / 数据 |
| 04–05 | 提交、拆分 commit | 流程 |
| 06 | 风控可插拔（自主/人类审批）；Executor Session 用 ctx.jobs（这条**被 08 推翻**） | 架构 |
| 07 | 三个角色子 agent 优化 index.html | 流程 |
| 08 | Executor Session 与 agent session 同进程，不做进程通信 | 架构 |
| 12 | 参考 dsh-git 的 CI 与 e2e-deploy | 流程 |
| 17 | 多用子 agent | 流程 |
| 68–73 | `ctx.investBacktestEngines` 的命名与注册表设计 | 架构 |
| 75 | 写计划并更新 goal | 流程 |
| 77 | `strategy.md` 存储 + 回测引擎实现 | 数据 / 架构 |
| 80–81 | 写计划、按子 agent 执行 | 流程 |

## 附录 C：与现有实现的差异（2026-10-20 21:20 快照）

实现会变，这份快照只用来「知道还差什么」；**判据是本文档，不是现状**。上一版
（同日早些时候）列的九条差异大部分已经关闭；C.3 保留它们与证据，避免下次再把
已完成的事当成待办。

### C.1 仍未实现 / 需要先定语义

| # | 差异 | 现状 | 规格 | 为什么还没做 |
|---|---|---|---|---|
| 1 | 旧管理工作区仍是唯一的 attach 入口 | 「更多 → 管理工作区」进入 `strategy-manage.tsx`；文案已改成 Strategy，attach 仍只在这里（`data-testid="strategy-<id>-attach"`） | 第 9 节：Portfolio 独立页废弃；attach 应在当前策略上下文里完成 | 直接删会让 `Session attached` 失去触发入口（详情页只读徽标）。需要把 attach 迁到 Header 或「建 Executor Session 时自动 attach」，这是产品决定 |

### C.2 本轮补齐（不在上一版九条里）

| 差异 | 现在 | 证据 |
|---|---|---|
| `strategy.md` 编辑器不显示路径 | 加载/保存回执里的路径会画在标题下；用户知道自己在改哪个文件 | `src/client/components/strategy-editor.tsx:86`、`tests/client/strategy-editor.spec.tsx` |

### C.3 已关闭的差异（上一版九条）

| 差异 | 现在 | 证据 |
|---|---|---|
| Executor Session 目录 `sessions/<strategy>/<slug>` | 已是 `strategies/<slug>/sessions/<slug>`，旧目录会被搬迁 | `src/host/trading/runtime.ts:384-388`、`:1427-1464` |
| Executor Session 页渲染 Risk 卡片 | 已删除；页面上找不到「生效的风控策略」 | `src/client/components/session-workspace.tsx`（无 riskPolicies 渲染）；`tests/client/session-workspace.spec.tsx:342` |
| 首次手动下单把风险清单内嵌在抽屉里 | 已拆成独立风险模态，确认后开抽屉，同一 Executor Session 不再问 | `src/client/components/manual-order-risk.tsx`、`session-workspace.tsx:1298-1315` |
| 回测弹窗允许重新选数据源、账户取第一项、没有日期范围 | 数据源/账户/标的全部来自策略配置；有开始/结束日期、初始资金、粒度；费用/滑点只读 + 刷新 | `src/client/components/run-launcher.tsx:121-126`、`:350-353`、`:168-176` |
| 工具栏 Filter/Columns 是 `aria-disabled` 占位，没有 Auto/导出/更多 | 所有按钮都做事：Filter、排序、日期范围、Columns、Auto（15s 重读）、刷新、导出 CSV、更多 | `src/client/components/strategy-list.tsx:185-315` |
| 策略详情 Runs 表没有工具条 | 与列表同一套工具条 | `src/client/components/strategy-detail.tsx:242-357` |
| 策略详情文件表是 Name / Description / Last change | 已是 Name / Size / Updated；目录行 Size 写「N executor sessions」 | `src/client/components/strategy-detail.tsx:439-442` |
| 交易界面仍有 Portfolio 字样 | 新交易页统一叫「策略」；Portfolio 只留在旧管理工作区（0.2 豁免） | `src/client/components/strategy-list.tsx`、`strategy-detail.tsx`、`trading-header.tsx`；旧页见 C.1 第 2 条 |
| 仍有独立 Activity 路由与入口 | 已无路由；入口是面包屑 inbox，内容拆成待审批 / 审计 / 日志 | `src/client/index.ts`（只注册 `chart`/`strategy`）、`src/client/components/activity-dialog.tsx` |
| 持仓表没有 `Close all` | 已实现：二次确认后逐持仓提交 reduce-only 市价单；human-approval 下排队而不是声称成交，部分失败保留已提交部分 | `src/client/components/session-workspace.tsx`（`positions-close-all`）、`tests/client/session-workspace.spec.tsx` |
| 文件表多一个空 `actions` 列 | 已删；文件表固定 Name / Size / Updated 三列 | `src/client/components/strategy-detail.tsx`、`tests/client/strategy-detail.spec.tsx` |

### C.4 模型迁移（2026-10，已落地）

| 项 | 旧 | 新 |
|---|---|---|
| 策略身份 | `Portfolio` 同时装 name/slug/description/tags/sources/risk + accountIds/session | `Strategy` 装身份/配置/正文/会话绑定；**不装账户** |
| 组合 | 实体（`portfolios.json`，含 accountIds/activeAccountId） | **派生视图**（`GET /trading/portfolios`），不落盘 |
| Executor Session 关联 | `run.portfolioId` + `run.accountId` + `run.kind` + `run.executionMode` | `run.strategyId` + `run.execution`（tagged union） |
| 接口 | `/trading/portfolios/:id/strategy`、`/files`、`/accounts`、`/active-account`、`/attach` | `/trading/strategies/:id/document`、`/files`、`/attach\|detach`；组合只读 |
| 存储 | `portfolios.json` 一份 | `strategies.json` 一份；旧文件**不迁移**（不考虑兼容） |

参考稿 `trading-page-redesign.html` 与本文档的差异以本文档为准；参考稿的价值在
布局与视觉，不在需求。
