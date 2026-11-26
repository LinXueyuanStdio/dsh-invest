# 10 · 参照项目评审（第二轮）

> 第一轮读的是**宿主与插件机制**（harness / better-sidebar / dsh-context / dsh-git），
> 结论落在 [02](./02-repo.md)–[08](./08-engineering.md)。
> 这一轮读的是**领域实现**：别人怎么把"行情、研究、回测、窗口"做出来。
> 评审的口径统一为三句话：**它是什么 → 抄什么（为什么）→ 不抄什么（为什么）**。

## 0 · 状态

| 参照物 | 规模 | 状态 | 结论摘要 |
|---|---|---|---|
| [`references/OpenTerminal`](../../references/OpenTerminal) | 5.6k 行 TS | ✅ 已评审 | **窗口管理器的最小正确内核**，直接采用 |
| [`references/stock-research-system`](../../references/stock-research-system) | 65k 行 TS | ✅ 已评审 | 本仓最有价值的领域参考；引用/证据模型与量化诚实性三件套直接采用 |
| [`references/dsh-quant`](../../references/dsh-quant) | — | ✅ 已评审 | §3：**它的划分不合适**（按团队代号分目录）；抄契约与 OMS/风控内核，重做数据层与视图协议 |
| [`references/nautilus_trader`](../../references/nautilus_trader) | — | ✅ 已评审 | 见 §4：分层与「一套策略 × 三种执行」的实证；后续复核按 v2.0.0rc7 / crate 0.66.0（[15 §0.1](./15-cache-and-architecture.md)） |
| [`references/dsh-mnemon`](../../references/dsh-mnemon) | 插件族（核心 + 18 个组件包） | ✅ 已评审（只评插件页） | **插件页 = 配置台**：`meta.detail`、bundle/row 配置槽、逐行状态+齿轮+开关、开关先算连带；本仓的**无卡片**插件页/管理面设计见 [24](./24-workbench-plugin-page.md) |

## 1 · OpenTerminal：窗口管理器的最小正确内核

### 1.1 它是什么

自托管的**美股/加密行情终端**（不是通用 shell 终端——它没有任何 PTY/SSH 能力）。
Next.js 15 + Express 5 + better-sqlite3，npm workspaces 双包。⚠️ **2026-10 核实：这三项全错** —— 它是 **Vite 8 + React 19 + Express 5**（**不是 Next.js**），而且**全仓库零 SQL、零 ORM、零迁移**（`better-sqlite3` 只出现在一段"为什么不用它"的注释里，`server/src/quant/paperTrading.ts:19-23`）。存储 = **15 个 JSON/JSONL 文件 + 临时文件 + 原子 rename**。这条教训与 `docs/architecture/AGENTS.md` 的引用纪律同源：**二手描述必须先核实**。
**不是 DSH 插件**（无 `dsh` 清单、无 `cordis.patch.yml`），是独立上游。

### 1.2 抄什么（以及为什么）

**① 窗口实例与布局的两个类型。** 这是它的全部状态模型：

```ts
// web/store/terminal.ts:24
type WidgetInstance = { id: string; type: WidgetType; symbol?: string; linked: boolean };
// web/store/terminal.ts:31
type LayoutItem = { i: string; x: number; y: number; w: number; h: number };
```

**为什么**：它把"金融画布"抽象成**同构面板 + 一个联动位**，而不是给每种面板写一套
布局逻辑。这正好让 client 半用**一个**通用席位挂载 N 个子插件的面板 ——
与 [06 子插件契约](./06-plugin-contract.md) 的 `registerWindowType` 是同一个形状。
→ **已采用**，见 [04 §2.4](./04-window-manager.md) 的联动位。

**② 联动语义（三行）。** 见 [04 §2.4](./04-window-manager.md)：这是窗口管理器最容易
做错的一处，而正解是 `linked ? active : own ?? active`。

**③ 五条容易漏的交互决定**：

| 决定 | 它的做法 | 漏掉的后果 |
|---|---|---|
| 新面板落点 | 追加到网格**底部**（`terminal.ts:105` 的 `maxY`） | 插到视口中间，用户找不到刚打开的东西 |
| 每类型默认尺寸 | `SIZE_BY_TYPE` 表（`:67`） | 图表和"关于"窗口一样大 |
| 白名单决定是否显示标的徽标 | `symbolAware`（`Workspace.tsx:109`） | **每一格都挂一个毫无意义的 600519** |
| 每个面板独立错误边界 | `WidgetErrorBoundary`（`Workspace.tsx:150`） | 一个子插件崩了拖垮整块画布 |
| 命令面板作为第一入口 | `⌘K` 搜标的即跳转 | 只能靠侧栏树找东西 |

前四条已写进 [04 §2.4](./04-window-manager.md)。第五条属于交互细节，
实现时照做即可。

**④ 数据源的降级链与有界缓存**（约 300 行，无依赖）：

- `withFallback`（`server/src/providers/registry.ts:42`）：按顺序降级到下一个源；
- **provider 健康统计**（`registry.ts:1-9`）：`ok / failed / lastLatencyMs / avgLatencyMs /
  lastError / lastSuccess`，延迟用 EWMA（`0.8*old + 0.2*new`）平滑；
- 有界 LRU + stale store 双缓存（`server/src/cache.ts:5-9`），注释明说**键来自调用方输入
  所以必须封顶**；
- `mapWithConcurrency`（`server/src/concurrency.ts:3`）：专为第三方配额设计；
- **按数据类型分级的 TTL**（`routes/market.ts:25-27`）：报价 1s / 历史 20s / 新闻 60s。

**为什么**：这四条正是 [05 §4/§6](./05-data.md) 里"限速与退避是义务""缓存分级"的
最小可运行实现。**它的分级 TTL 与我写的"按数据时效分级"是同一个结论**，
可以拿它的数字当默认值的起点。

**⑤ provider 健康度对界面可见。** 你的数据基础架构迟早要在界面上回答
"为什么这个数字是旧的"——它的 `ProviderStats` 就是这个答案的最小形态。

### 1.3 不抄什么

| 不抄 | 为什么 |
|---|---|
| Next.js App Router 的 `app/api/[...path]` BFF 代理层 | DSH 插件的 host 半直接注册路由；这层是多余的跳 |
| `switch` 式 widget 注册表（`Workspace.tsx:28-46`） | DSH 有席位系统 + 我们要的是**子插件动态挂载**；硬编码 switch 与目标冲突。**抄类型，不抄注册机制** |
| Tailwind + CSS 变量样式方案 | DSH 有主题令牌约束（构建期核对宿主声明过的令牌），见 [AGENTS.md](../../AGENTS.md) |
| portfolio 的 SQLite schema | 太薄（只有持仓与成交），而我们需要持仓/成交/净值三者，且落点是我们自己的 storage domain |

## 2 · stock-research-system：研究阶段与数据的诚实性

### 2.1 它是什么

A 股全栈投研应用（React 19 + Express 5，npm workspaces 双包，65k 行非测试 TS）。
**不是 DSH 插件**，是独立上游。它的价值不在 UI，在**领域模型**。

### 2.2 抄什么（以及为什么）

**① 引用与证据模型 —— 这是本轮最有价值的单个发现。**

```ts
// server/src/research-agent/types.ts:82
interface Evidence {
  id: string; subQuestionId: string;
  claim: string;            // 证据支持的**事实性陈述**
  quote: string;            // 原文关键摘录,保证可回溯
  source: SourceRef;        // :56  type/title/url/publisher/publishedAt/retrievedVia
  path: AcquisitionPath;    // :68  round/query/adapter/attempt/fallbackOf/durationMs
  credibility: number;      // 来源层级基准分 × 时效衰减
  retrievedAt: string;
}
```

比类型更值钱的是它写在文件头的一条**设计原则**：

> **可信度 = 来源层级基准分 × 时效衰减，独立于 LLM 自评 —— 避免循环论证。**

**为什么重要**：我们的生命周期是「发现 → 研究 → 交易」，其中「研究」的产出物
（[`stages.ts`](../../packages/dsh-invest/src/shared/stages.ts) 里写的是"基本面笔记 /
行业对比 / 估值区间"）**没有出处就无法复盘**——复盘时要回答的是"我当时凭什么这么判断"，
而不是"我当时写了什么"。而"让模型给自己的结论打分"是循环论证：它会把错的说成对的。

→ **需要新增一层**：引用与证据（`SourceRef` / `AcquisitionPath` / `Evidence`），
落在数据基础架构的**事件类数据**旁边（[05 §5](./05-data.md) 的"缺失有语义"同一层）。

**② "研究历史 = 完整快照 + 精简时间线"双写。**
它存完整报告快照，**额外**保留一条精简的 `{date, score, rating}` 时间线，
注释明说「否则用户无法回答『观点怎么变的』」。
→ 这正是 [01 §1-C](./01-scope.md) 的「复盘」要回答的问题（复盘不是阶段，是用户的一类任务，见 [D-14](./11-layering.md#d-14)）。
**容量上限也给了**：快照 100 份、时间点 20 个。

**③ 多阶段流水线的断点续跑**（`analysisCheckpoint.ts:49`）。
`resume` 跳过已完成阶段，不重复付 LLM 成本。
→ **为什么这不是体验问题而是成本与可靠性问题**：发现→研究→交易里任何一步
用到多阶段 LLM，一次中断就要从头再来。

**④ 量化诚实性三件套**（回测引擎子插件的地基，见 [07 M6](./07-trust-and-roadmap.md)）：

- **双层防前视**：数据截止校验 + **T+1 次日开盘成交**；
- **可插拔成本模型**（`costModel: 'a_share'`：佣金/印花税/整手/涨跌停）；
- **防过拟合**：Deflated Sharpe / PBO / Walk-Forward（`cscv.ts` / `walkForward.ts`）。

**为什么**：这是"回测引擎"最难自己重新发明、又最容易做错的部分。
它与 [05 §7](./05-data.md) 的三条 as-of 保证是**两层**：数据层保证"你只能看到当时知道的"，
这一套保证"你的收益数字没有被试错次数污染"。

**⑤ 数据质量报告作为一等产物**（`DataQualityReport`）：
缺失交易日 / 离群点 / 重复 / **修复建议**，而不是只写 log。
→ 直接支撑 [05 §4.1](./05-data.md) 的质量检查那一格。

**⑥ 因子实验台账带 FDR 折扣**（`factorLedger.ts`）：把"全历史试错次数"的期望假阳性
如实计入。**为什么**：试了 200 个因子然后报最好的那个，是量化里最普遍的自我欺骗。

**⑦ `CellValue = number | string | null`**（多标的对比表），注释强调
**「0 与缺值必须区分」**。
→ 这是与我 [05 §5 规则 4](./05-data.md)（"缺失有语义，不要用 0 代替"）
**独立收敛**的第二个项目。两个独立实现得出同一条结论，说明它不是洁癖。

**⑧ 持久化模式：无数据库、单 JSON + 原子 rename + 内存 store**。
它的 `historyService.ts:1-14` 注释是一份很好的决策说明书，含一条实测：
「历史库满额时单次 `JSON.parse` ≈ 38ms，重复读会在 SSE 长连接下阻塞事件循环」。

### 2.3 不抄什么

| 不抄 | 为什么 |
|---|---|
| 它的 UI 形态（单页 tab 全屏切页） | 与"窗口管理器承载金融画布"是两种东西；硬抄会拖累我们 |
| Express 路由组织（扁平 14 个 Router、无版本化） | 我们的路由面要出 wire schema 且前缀是稳定身份 |
| 它的测试布局（`__tests__` 与源码并列，249 个文件） | DSH 插件用 `tests/` + `*.client.spec` / `*.host.spec` 分流 |
| 八路 LLM 专家的编排细节 | 与本项目强绑定，对通用插件族是噪声 |
| **它把存储根硬编码进每个模块**（10 处 `DEFAULT_*_FILE` 用 `import.meta.dirname/../data`） | 在 DSH 插件里必然是错的：host 半必须把存储根当服务注入。**抄模式，不抄路径** |

## 3 · dsh-quant：划分评审

### 3.0 ⚠️ 复审更正（2026-10，按完整 checkout 逐条核实）

**先说错在哪。** 我在会话里给过一份"dsh-quant 值得借鉴的 9 项"清单，而按完整 checkout
逐条核实后：**5 项在它的代码里根本不存在**、2 项半真、只有 2 项成立。
那份清单更像是**读了它的 `log/`、`README` 与愿景文档**，而不是读代码 ——
这违反了我们自己的第一条规矩（**所有设计决策必须引用真实代码证据**）。

| 我曾声称 | 复审结论 | 关键事实 |
|---|---|---|
| 证据/引用层 `SourceRef`/`AcquisitionPath`/`Evidence` | ❌ **不存在**（三个标识符全仓 0 命中） | 那两个概念的真实出处是 **`stock-research-system`**（[§2](./10-reference-review.md)），我张冠李戴了 |
| 快照 + 时间线**双写** | ❌ **不存在**（`双写`/`dual write` 0 命中） | 同上，真实出处是 `stock-research-system` |
| **checkpoint / resume** | ❌ **不存在**（`checkpoint` 全仓 1 命中且是 artifact 类型词，`resume` 0） | — |
| provider 健康度 **EWMA** | ❌ **不存在**（`EWMA`/`ewma` 0 命中） | 最近的东西是 `quality.ts:125-146` 一张**写死的 11 行可靠度表**，且**不参与选源** |
| **分层 TTL**（quote 1s / history 20s / news 60s） | ❌ **不存在**（`cache`/`ttl` 在 `src/` 0 命中；`ttl` 的命中全是 "settlement" 子串） | **没有任何缓存层** |
| `DataQualityReport` 是一等产物 | ⚠️ **半真**：类型真实（`quality.ts:149-155`），但它是**纯函数返回值** —— 不落盘、无钩子、无版本，形状还被声明了三次（其中一次是过期快照） | 它是"一个工具的输出 schema" |
| 回测诚实性三件套 | ⚠️ **需整条重写** | ① T+1 存在但是**次日收盘**不是开盘（全仓 `开盘价`/`nextOpen` 0 命中）② 成本模型**不可插拔**（回测只有标量 `feeRate`），三层 `tradingCost()` 与回测**零连接**，四套成本并存 ③ DSR 与 WalkForward 各自存在但**互不相连**，DSR 的 `numTrials` 靠手输 ④ **PBO 不存在** |
| contract-as-skill | ✅ **成立** | `skill/quant-research/SKILL.md:27-37` 把成交/对齐约定写成"不可违反"，且随包发布 |

**它真正有代码、可引用的只有这些**（这才是原始清单该有的样子）：

| 可采纳 | 依据 | 落点 |
|---|---|---|
| **把成交/对齐口径写成给下游 agent 的、随包发布的契约** | `skill/quant-research/SKILL.md:27-37`、`package.json:36` 的 `files` 含 `skill` | 工程（我们缺的是**给 agent** 的契约层，09/08 是给人的） |
| **一个**纯函数的数据质量报告 | `src/dsh-data/quality.ts:149-174`（PIT 启发式 + 幸存者缺口 + 渠道可靠度 → 单一 `healthScore`），零依赖、有 7 个测试 | 数据面：挂进 `ReadResult`。**必须改两处**：gap 要带**时间戳区间**（它只有索引）；可靠度要从 `providerConfig` 派生（它是写死的表） |
| **"同口径才回退，跨口径宁可报错"** | `src/dsh-execution/pipeline.ts:63-77`（回退链）；A 股 `sina`/`tencent` **明确单点不打回退**（`:65-67`） | 数据面：**对我们的 BC 策略直接有用** —— 跨源前复权口径不同，静默回退会悄悄换口径 |
| **"未成交/失败必须被计数并回报"** | `src/dsh-execution/execute.ts:43-44`、`:176`（`unfilledCount`，五个分支各自 `++` 后 return） | 交易面：对应我们 `fill` 表的"每次执行都要回报未成交/被拒数量" |
| **DSR 与 WalkForward 两个纯函数** | `src/dsh-ml/deflated-sharpe.ts:62-101`（含偏度峰度校正、`normInv` Acklam 近似自足）；`src/dsh-ml/walkforward.ts:111-199`（滚动 OLS + OOS IC，奇异矩阵**显式抛错**） | 交易面/回测引擎。**必须修两个断点**：`numTrials` 要**自动取自网格真实组合数**（现在手输 ⇒ 校正等于没做）；WalkForward 要与回测**共享收益口径** |
| 秒/毫秒时间戳归一化 | `infra/data/market.ts:20-22` —— ⚠️ **来自 infra 死代码**，只当经验用，不当"已实现"引用 | 数据面 wire 反序列化 |

**明确不要抄的**：整个 `infra/`（四重排除 + **零消费者**的旁路草案，自带 README、自造断言器、
`.ts` 后缀 import 与 `NodeNext` 不兼容、引用不存在的包名）；把**零依赖当目标**（代价是同一概念
多处漂移 —— 四套成本模型互不相通、DSR 拿不到试验数）；**把研发过程目录当发布内容**
（373 文件里 362 个是文档/图片，packed 1.05 MiB，而 `src/` 一个文件都不发；更坏的是
`mcp/tools.json` 是 13 个工具之前的过期快照却**随包发布**并自称"永远与代码一致"）；
`verify.ts` 那种**第二套验证脚本**（不发布、不进 CI、内含必然失败的硬门）；
**按列号解析覆盖率输出**；以及**再引入第二套"域"计数**（`plugin/` 里 8 个文件全是 `.md` 零代码，
而 `package.json`/`README`/`plugin/README` 给出**三套不一致的域划分**）。

**方法论教训**（比上面任何一条都值钱）：**愿景文档与 `log/` 长得像设计依据，但它们不是证据。**
"值得借鉴"清单里的每一项都必须在代码里指到 `路径:行号`，否则就该写成"它声称"而不是"它有"。

版本 0.91.0（HEAD `2940115`）。用户给的判断是**「它的划分不太好，要调整成我们的需求」**，
下面先把证据摊开，再给结论。

### 3.1 它的划分依据是什么

**按作者内部的组织代号切**，不是按功能 / 层 / 数据流 / 可安装单元：

`README.md:26` 说"把内部五团队范式（PDAT → PAAT → PCPT → PRT → PET）开源成五个可插模块"，
`README.md:399-404` 给出一对一映射：`src/dsh-data/`=PDAT、`dsh-alpha/`=PAAT、
`dsh-ml/`=PCPT、`dsh-risk/`=PRT、`dsh-execution/`=PET、`dsh-community/`=开源独有。
每个目录 README 的第一行也以团队代号开头。`src/` 里**没有** core / domain / adapter / infra
任何技术分层目录。

而"五个可插模块"在代码里只是五个文件夹：**一个 npm 包、一个 `apply()`、一个 `exports["."]`**，
域间靠**静态 import** 相连（`src/index.ts:17-52` 顶部 36 行全是跨域 import）。

### 3.2 它对不对得起"六域"这个词

| 症状 | 证据 |
|---|---|
| 目录名与内容不符 | `dsh-ml/` 里装的是**回测引擎**（`backtest.ts` 600 行）+ 组合指标；ML 只有 linear/walkforward。`dsh-risk/` 里装的是**定价**（久期/凸性/DV01、BS + 五希腊 + IV） |
| 有个域完全不是量化 | `dsh-community/` 是 GitHub/npm 检索 + 开源影响力评分 |
| 分类法三处互相冲突 | `src` 六域 vs `plugin/README.md` 五槽（且 ML 槽消失改叫 combo）vs `AGENTS.md:43` 五槽含 ML |
| 一个文件吃掉全部 DSH 接触面 | `src/index.ts` **3,089 行**、59 处 `ctx.tools.register`、无分节注释 |
| 新增一个"域"的唯一方式 | 改那个 3,089 行的文件 |

### 3.3 数据层：**没有一处承重点**（这是最要紧的一条）

| 我需要的 | 它的现状 |
|---|---|
| 标的模型 | **不存在**。全 `src` grep `Instrument`/`Listing`/`Contract`/`tickSize`/`lotSize`/`timezone`/`calendar` **零命中**；只有 `symbol: string`。`Candle` 六字段且**不带 symbol** |
| 频率模型 | `INTERVALS` **就是 Binance 的枚举**；其它源靠手工映射表（`SINA_SCALE`/`YAHOO_RANGE`/`OKX_INTERVAL`/`BYBIT_INTERVAL`），不支持则**运行期 throw** |
| 时区 / 币种 / 复权 | 时区硬编码 `+08:00`；无币种字段；复权硬编码（tencent URL 写死 `qfq`，sina 不复权而 `quality.ts` 自认"前复权需自行处理"） |
| Provider 抽象 | `union` 字面量 + `if (provider === 'okx') …` 五分支。**无 capability 声明、无注册表、无缓存、无 asOf** |
| point-in-time | 只是对 `number[]` 的启发式（`quality.ts:28-33` 自认"简化模型…更严格需数据源修订历史"） |
| 落盘 | **完全没有**。`src` 无 `node:fs`、无 sqlite、无 storage domain、无 schema、无数据集版本 |
| 回测怎么拿数据 | **通过模型上下文**：`quant_backtest` 的入参是 `close: number[]`（`index.ts:366`），README 让用户"把 fetch 出来的 close 贴进来" |

最后一条值得单独说：**数据流经 LLM 上下文**。后果是 token 线性膨胀、无缓存、无句柄、
无版本、无 PIT —— 这一条就决定了它在架构上只能是个"指标计算器 + 演示"。

### 3.4 它自己仓库里有**正确**的划分，但那套是死的

`infra/{data,oms,trading}` 才是对的切分，而且相当完整：

| 它有的 | 位置 |
|---|---|
| `DataSource` 形状 + 秒→毫秒归一 | `infra/data/market.ts:13-17, 20-22` |
| `BrokerAdapter { submit, cancel }` | `infra/oms/broker.ts:19-22` |
| `Strategy` 契约 | `infra/trading/strategy.ts:45-51` |
| `RiskRule` 组合 + **单一闸门** | `infra/trading/risk.ts:35-38, 110-123` |
| **订单状态机**（连 PENDING_CANCEL→FILLED 的撤单竞态都定义了）+ 审计事件 + replay | `infra/oms/lifecycle.ts:43-53, 34-41, 104-106` |

但它**不在 `tsconfig.include`**（不构建、不类型检查、CI 不覆盖）、**不在 `files`**（不发布）、
**不在 `exports`**（不可 import），而且 import 风格与包冲突（用 `.ts` 扩展名 +
`node --experimental-strip-types`，而包是 NodeNext + `.js`）。
**一份正确的设计被排除在构建、发布与 CI 之外，于是它不能承重。**

### 3.5 契约没被机器守住 ⇒ 系统性漂移

| 漂移 | 证据 |
|---|---|
| 代码 59 个工具 vs `mcp/tools.json` 46（缺 13 个） | 而生成脚本自称 "always matches the shipped code"，且 CI **不跑** `gen:tools` |
| 测试实际 227 个 `test()` vs 文档写 215 / 174 / 162 | — |
| `NEWS.md` 停在 0.16.0，包已经 0.91.0 | — |
| README 的验证命令指向不存在的 `quant-indicators/` | — |
| `npm pack` = **373 文件 / 1.1 MB**，其中 327 个是开发日志/研报/营销内容 | 而 `src` / `tests` / `infra` **都不发布** |

这一节对我们的意义不是"它做得差"，而是：**它的每一条漂移都对应我们已经在守的一条门禁**
（[08 §3](./08-engineering.md)：`selfCheck` / `assertPersisted` / 断言写在事件日志上 / 包内容白名单）。

### 3.6 结论：抄什么、扔什么、重做什么

**抄（在"数据 + 窗口管理器"这个划分下仍然成立）**

1. **等长 null 对齐 + canonical JSON 与 render 分离 + union 用 `oneOf`**
   （`AGENTS.md:57-61`）→ 应上升为**核心数据面规范**，窗口管理器读的就是同一个 shape。
2. **无未来函数的 bar 语义**（信号在 i 确认、i+1 成交）→ 固化成**核心的游标语义**
   （真正带 `asOf` 的迭代器），而不是散在每个函数里的 `pendingEntry` 布尔。
3. **`DataSource` 的形状**（`infra/data/market.ts:13-17`）+ 秒→毫秒归一 —— 比 `if` 链好一个量级。
   **抄形状，但必须补** `Instrument`/`Listing`/`Resolution`/`asOf` 与**声明式 capability**
   （用能力查询表达"不支持"，而不是抛错）。
4. **订单状态机 + 审计事件 + replay**（`infra/oms/lifecycle.ts`）→ 执行子插件的正确内核，
   天然可审计可测。进 [11 §2](./11-layering.md) 的账本与 [07 §4](./07-trust-and-roadmap.md) 的审计。
5. **`RiskRule` 组合 + 单一闸门** → 换成核心服务面的 `register(rule)`。
6. **把契约写成可被模型加载的 skill**（它的 `skill/quant-research/SKILL.md` 里写着
   无未来函数 / 等长对齐 / 禁止随机 K 折 / Deflated Sharpe）。
   **在"核心 + 插件"下这比在它那里更值钱**：核心出一份数据面契约 skill，
   所有子插件共享同一份"什么算合法用法"。
7. **`output.render` 与 value 分离** → 正好对应"窗口管理器渲染、业务只给结构化值"。
8. **`dsh-alpha/*` 原样搬**：它是这份代码里划分最干净的一块（纯函数、零 DSH 依赖）。

**扔**

- **按团队代号的目录划分**（这是用户点的那个问题）。
- `fetchKlines` 的 `if` 链；用抛错表达"不支持"。
- `dsh-community`（不属于量化）。
- 任何以"文档承诺"代替"机器守门"的做法。

**必须重做（也就是我们正在做的）**

> ⚠️ **2026-11-27 注**：下表"我们的对应物"列写于设计期，部分名字已被现行实现取代
> （`CoverageCell` / `ProviderDescriptor` 未接线，`registerDataView` 无消费者，
> 双时间存储未落地）。现行落点以 [05](./05-data.md) / [06](./06-plugin-contract.md) /
> [11](./11-layering.md) 为准。

| 它缺的 | 我们的对应物 |
|---|---|
| `Instrument` / `Listing` 分离 | [05 §2](./05-data.md) 的标识模型（"全篇最不可返工的一节"） |
| `Resolution` + 日历 + 时区 + `asOf` | [05 §3](./05-data.md) 的双时间 + [`shared/market/time.ts`](../../packages/dsh-invest/src/shared/market/time.ts) |
| 声明式 capability 的 ProviderAdapter 注册面 | [05 §4](./05-data.md) 的 `CoverageCell` + [`providers/registry.ts`](../../packages/dsh-invest/src/host/providers/registry.ts) |
| DataStore + schema 自检 + 数据集版本 | [05 §3.3](./05-data.md) + [`storage/shape.ts`](../../packages/dsh-invest/src/host/storage/shape.ts) 的 `selfCheckDomain` |
| 视图协议**从业务域上提** | [06](./06-plugin-contract.md) 的 `registerDataView` + [04](./04-window-manager.md) |
| 客户端半 | [04](./04-window-manager.md)（窗口管理器），**它 client 半 = 0 行** |

### 3.7 一句话

dsh-quant 的划分不是技术划分，而是**把内部五个团队的名字贴到六个文件夹上**。
它做成的是一层"给模型用的纯函数工具库 + 一套对齐契约"，但**没有任何一处承重边界**
（无服务面、无 provider 抽象、无标的模型、无存储、无 client 半、无插件注册表），
所以"六域"既不能独立安装也不能独立演进；而它自己仓库里那套**正确**的
data / oms / trading 切分被排除在构建、发布与 CI 之外。

对我们：**抄契约与 OMS/风控内核，扔目录划分，重做数据层与视图协议。**


## 4 · nautilus_trader：分层与「一套策略 × 三种执行」的实证

> **2026-11-27 状态**：本地 checkout 已可用；§4.0 里"克隆进行中 / 只有 `.git`"是当时的读取条件。
> 后续复核统一按 **v2.0.0rc7（crate 0.66.0）**，行号证据见 [11 §2.1](./11-layering.md) 与 [15](./15-cache-and-architecture.md)。

### 4.0 读取说明（重要）

- 本地 checkout 在任务开始时**只有 `.git`**（克隆进行中）。**没有对它运行任何 git 命令** ——
  包括只读的，免得和在跑的克隆抢。全部证据来自 `raw.githubusercontent.com` 的 `develop` 分支，
  克隆完成后其中一部分已在本地复核。
- ⚠️ **我给的两条路径已失效**：`docs/developer_guide/architecture.md` 404 → 现为
  `docs/concepts/architecture.md`；`docs/concepts/backtesting.md` / `execution.md` 404 →
  已重构为**目录** `backtesting/` / `execution/`。另外**仓库正在 v1 → v2 重写**
  （v1 是 Cython，`develop` 上已是 Rust 内核 + PyO3；"Cython 很重"是**过时**的判断）。

### 4.1 它最有价值的一条：**策略不知道自己在哪种执行里**

这是 [11 §2](./11-layering.md) 那条不变量在成熟系统里的实证，而且证据是**决定性的负面证据**：

- `Environment { Backtest, Sandbox, Live }` **只活在 node/kernel 层**（它被交给节点构造器，
  由 kernel "selects environment-specific clocks and behavior"）；
- `StrategyConfig` 的**全部字段**里没有一个 `environment` / `backtest` / `live`；
  `DataActorConfig` 也没有；
- 对 `crates/common/src/actor/data_actor.rs` 与 `crates/trading/src/strategy/mod.rs`
  两份 100 KB 全文 grep：`environment` / `backtest` / `sandbox` **命中数都是 0**。

它靠三件事做到这一点，而这正是我们要照抄的结构：

1. **端口/适配器把差异挡在核外**：回测的 `SimulatedExchange` + `OrderMatchingEngine`
   与实盘的 `ExecutionClient` **卡在同一个端口上**，说同一套事件词汇；
2. **差异外化成配置**，且挂在 node / venue / engine 上，不挂策略上；
3. **同一个类型里"只有一边才为真"的字段**（`OrderRejected.reconciliation` / `due_post_only`、
  `VENUE`/`RECONCILIATION` tag、只由实盘发出的 `OrderFillVoided`）——
  这解释了为什么"类型相同"**不等于**"行为相同"，而它把这句话写进了文档专节
  （`docs/concepts/live.md` 的 `## Backtest and live differences`）。

**回测撮合的具体假设**（对 M6 的验收直接可用）：每根 bar 被合成 **4 次 L1 更新**
（`Open→High→Low→Close`，顺序可配）；bar 的 `ts_init` **必须是区间收盘**（否则整根 bar
在其形成之前就可见了）；**引擎不提供"次日开盘成交"**，所以 `on_bar` 里用当根 bar 的开盘价
= 前视；手续费属于 **venue 配置而不是 instrument**，且要显式给一个零费率模型才有无摩擦基线；
`latency_model` 在回测里也能配；盘口**成交后不可变**（`liquidity_consumption=False` 时
同一份显示量能支撑多笔单）；bar 无法还原盘中路径，所以那是"一个**确定性启发式**，
不是真实成交序列的重建"。

### 4.2 抄什么

1. **端口/适配器 + 单向依赖 + 用构建期规则钉死依赖方向**（"Core crates **must not** depend on
   entries from the Adapter dependencies section"）。→ 我们的对应物是"核心包不得依赖任何
   具体数据源包"，值得在 `check:all` 里加一条**依赖方向断言**。
2. **不可变消息 / 数据即输入**：组件把收到的东西当**只读输入**，要别的表示就显式派生。
   → 对 React 是纯收益（宿主快照、语言服务返回对象一律当只读）。
3. **可控的不确定性**：*"Make time, randomness, input ordering, and external effects explicit
   at the boundaries that consume them"* → 这正是"服务到达时序要可注入"的理由。
4. **可执行的不变量 + 非对称投入**：*"without applying the same assurance cost to every path"* ——
   测试该守住装载链路与配置接缝，而不是每个视图组件。
5. **显式的质量排序**（它写的是 Reliability → Performance → Modularity → Testability →
   Maintainability → Deployability）。我们该抄的是**排序这个动作**，顺序要改：
   桌面工作台没有延迟预算，性能不该排在模块化与可测性前面。

### 4.3 不抄什么（都是为撮合延迟付的代价）

单线程同步核心（LMAX 式）、消息总线 + 主题层级（它自承认"主题名要手工维护，拼错就静默丢消息"）、
**无界通道**（*"seven internal message channels are separate and unbounded"*，
egress 甚至"队列满了就丢而不是反压"）、thread-local 注册表 + 裸句柄（`Rc<UnsafeCell<..>>`
并附 UB 警告与"绝不跨 `.await`"）、**一进程一节点**（*"Running multiple nodes concurrently
in the same process is not supported"* —— 这正是"几十个窗口"的反面）、无锁 RCU map、
12+ 状态的生命周期 FSM、**字符串驻留**（"retains every unique value for the process lifetime"，
实测 60 万合约 ≈ 300 MiB）、Redis/Postgres backing + Arrow/Parquet + SBE、
mimalloc、crash-only + `panic = "abort"`。

**一句话**：它用单线程核心换确定性、无界通道换不阻塞、thread-local 裸指针换零锁开销、
驻留字符串换 `Copy` 语义、一进程一节点换全局状态简单性 —— 这五笔交易在撮合场景全划算，
在"几十个窗口的桌面工作台"里**每一笔都是净负债**。真正可移植的只有**边界纪律**与**工程习惯**。

### 4.4 一条**改变我们设计**的发现

见 [11 §2.1](./11-layering.md)：实盘命令存在**结果未知**的一等状态，配套需要**对账**与
**先写日志再发单**（因为存在"交易所收到了、本地还没落盘"的窗口）。
我原先的账本模型只有"意图 → 成交/拒绝"，那在实盘上会给出**错误的确定感**。


## 5 · 汇总：本轮带来的设计改动

| # | 改动 | 落到哪 | 状态 |
|---|---|---|---|
| 1 | **联动位**：全局 `activeInstrument` × 每窗口 `link` 开关 | [04 §2.4](./04-window-manager.md) | ✅ 已写 |
| 2 | 每窗口独立错误边界（一个子插件崩了只坏一格） | [04 §2.4](./04-window-manager.md) | ✅ 已写 |
| 3 | 描述符加 `instrumentAware`（不是每格都该有标的徽标） | [04 §2.4](./04-window-manager.md) | ✅ 已写 |
| 4 | 引用与证据层（`SourceRef` / `AcquisitionPath` / `Evidence`），含"可信度独立于 LLM 自评" | [05](./05-data.md) 待补一节；进 M1 的契约层 | ⬜ |
| 5 | 数据质量报告作为一等产物 | [05 §4.1](./05-data.md) 已有位置，补"产物"语义 | ⬜ |
| 6 | 研究历史 = 完整快照 + 精简时间线（双写 + 容量上限） | 进 M4 的复盘视图（复盘不是阶段，见 [D-14](./11-layering.md#d-14)） | ⬜ |
| 7 | 多阶段流水线的断点续跑 | 进 [07](./07-trust-and-roadmap.md) 的 M6/M7 | ⬜ |
| 8 | 量化诚实性三件套（T+1 次日开盘成交 / 可插拔成本模型 / DSR-PBO-WalkForward） | [07 M6](./07-trust-and-roadmap.md) 的验收里 | ⬜ |
| 9 | provider 健康度对界面可见（EWMA 延迟 + 成功率） | [05 §6](./05-data.md) 的新鲜度信封旁边 | ⬜ |
| 10 | 分级 TTL 的具体起点：报价 1s / 历史 20s / 新闻 60s | [05 §2.3](./05-data.md)（HTTP 缓存那一条） | ⬜ |
| 11 | 窗口布局的 12 列网格 + 追加到底部 + 每类型默认尺寸 | [04 §4](./04-window-manager.md) | ⬜ |
