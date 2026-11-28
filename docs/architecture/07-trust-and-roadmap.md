# 07 · 信任、安全与路线图

> ⚠️ **分期方式（你的裁定，2026-10）**：**先把最终目标定下来，再拆 v1 / v2 各做什么。**
> 所以本文的 M0–M7 是**实现里程碑**（一块能力做到能被验证），**不是**产品分期。
> 也不要把"因为难就先不做"写进架构文档 —— 那是**用排期当设计理由**，而它是最难回头的一类决定。
> 终局形状见 [04 §2.6](./04-window-manager.md)（tab 的两种容器：pane 与浮窗）。


> 投资插件天生靠近三样危险物：**钱、凭据、外部命令**。
> 0.1.0 的立场是"三样都不碰"。到 2026-11，**交易能力已经落进核心**
> （执行器注册表、风控规则、审批、订单/持仓台账、执行会话、审计 journal），
> 所以这个立场被重新表述了一次：见 §1 的两条约束。
> 仍然成立的是边界本身 —— **核心不存明文凭据、不实现券商协议、不 spawn 进程**；
> 不成立的是那句太好用的概括："核心不下单"。

<a id="d-11"></a>
## 1 · 四个信任等级

一切能力按"它能造成什么不可逆后果"分级，而不是按技术手段分级。
**分级本身不变**；变的是每一级**落在哪一层** ——
下表"谁能实现"一列写的是 2026-11-27 的代码现状：

| 级 | 能力 | 例子 | 默认 | 谁实现（2026-11 现状） |
|---|---|---|---|---|
| **T0** | 读公开数据 | 行情、交易日历、标的主数据 | ✅ 开 | 核心只认 manifest 契约；协议在 provider 插件（`integrations/*`） |
| **T1** | 读用户本地数据 | 自选、设置、策略与执行会话文件 | ✅ 开 | 核心（工作区 / 全局文件；`host/storage/` 的 domain 仍在代码里，但 D-17 已决定退役） |
| **T2** | 读用户的**凭据**或私有数据源 | 券商持仓同步、需 API key 的数据源 | ⛔ 关，需用户填/选引用 | 核心只给**接缝**；值的读写由 provider 实现（`host/trading/credentials.ts`） |
| **T3** | **写**：下单、撤单、转账 | 券商适配器、AI 交易 | ⛔ 关，需执行会话 + 风控 + 审批 | 核心给流程（注册表/订单门/风控/审批/台账/审计）；**真实下单**在 provider 的 `execution` 切面，核心内置只有 `paper` |

由此仍然成立两条约束，但措辞要按现状重写：

1. **核心不持有凭据明文，也不实现券商协议。**
   - **凭据**：核心只经接缝解析（`host/trading/credentials.ts:53-68,96-121` 的
     `ProviderCredentials` / `CredentialSeam`），一次调用一次值，不缓存、不落日志；
     用户数据里只有**引用名**（`host/storage/records.ts:24-28,163-164` 的 `credentialsRef`）。
   - **协议**：券商协议只在 provider 的 `execution` 切面（`shared/invest/manifest.ts:352-384`），
     核心把切面投影成执行器工厂（`host/invest/execution.ts:22-52`）；
     核心内置的执行器只有 paper（`host/trading/executors.ts:1-8`）。
   - ⚠️ **但"核心不下单"这句话已经不成立**：订单门、风控、审批、订单与持仓台账、
     执行会话、审计都在核心（§4、[19](./19-risk-rules.md)）。准确的说法是
     "**核心不碰密钥与交易所协议**"，而不是"核心不碰订单"。
   - ⚠️ 这**不是"这个产品不做 T2/T3"** —— 能力全都要有，只是分工如上。
     留位清单见 [01 §4](./01-scope.md)：每一条能力都必须在插件架构里有位子，
     判据是"一个新插件能否只靠已公开的服务面做完它"。
2. **运行时闸门是用户的显式动作，不是插件清单里的等级声明。**
   宿主 manifest **没有** permission/凭据字段（[17 §5.3](./17-data-source-plugins.md)），
   所以"一个插件声明 T3、用户必须看见并同意"今天没有清单层的实现。实际闸门是：
   - T2 = 用户填/选凭据引用（`/provider-config`、账户表单）；
   - T3 = 选执行模式（`paper` / `testnet` / `live`）+ 选风控规则
     （`riskRuleId`，`shared/trading/types.ts:248`）+ 审批；
   - 风控失败**即拒绝**（fail closed，`host/trading/risk.ts:1-9`），
     `human-approval` 规则**逐单 ask**（`risk.ts:237-267`）；
   - 执行会话有**持久化的 kill switch**（`shared/trading/types.ts:321`；
     写入审计见 `host/trading/runtime.ts:2236`）。
   "用户看得见自己在授权什么"这件事落在**账户/执行会话的创建界面**上，
   不在插件管理页。这条差异要保留着，别再把它写成"清单声明即授权"。

### 1.1 T3 的人机回环（这条最容易被做成配置开关，然后失效）

「AI 交易引擎」的正确形态不是"打开开关后它就能下单"，而是：

```
策略（用户显式启用，含硬上限：单笔金额、单日笔数、总敞口、标的白名单）
  ↓
提议（一张订单意图 OrderIntent：方向/数量/价格/basis 依据/exitPlan 失效条件）
  ↓
订单门（host/trading/order-gate.ts 的文件头就是这条链）：
  执行会话前置 → 风控规则（allow/deny/ask，任一规则抛错或超时 = deny）
  → 审批（human-approval 逐单 ask；userQuestions 优先、approval 兜底、都没有则不放行）
  → intent 落盘 → 执行器 place → 成交落盘
  ↓
provider 的 execution 实现（paper 是核心内置的模拟；testnet/live 在整合包里）
  ↓
写审计（`sessions/<id>/audit.jsonl`）+ `transaction.csv` / `position.csv` 人读台账
  ↓
熔断（风控上限触达 → deny；执行会话 kill switch 持久化；订单 unknown 拒绝重试并要求先对账）
```

**「依据」是必填字段**，不是装饰：`OrderIntent.basis` 是必填 `string`，
`exitPlan` 是可选的人读退出计划（`shared/trading/types.ts:382-400`）。
它把 [06 §2](./06-plugin-contract.md) 的 `WindowComponentProps` 与
[01 §1-C](./01-scope.md) 的生命周期接起来——一条下单意图必须能指回它依据的
研究记录与失效条件，否则它在结构上就无法被复盘。
（这条已经落地：`basis` 是类型系统强制的，不是靠界面提醒。）

## 2 · 凭据

- **核心不存明文。** 核心不自己落盘密钥，只经一条接缝解析：
  `host/trading/credentials.ts` 把 `ctx.credentials` 收窄成一份结构化接口
  （`resolve` / `describe` / `set` / `unset` / `readRecord` / `modifyRecord` / `deleteRecord`），
  没有这个服务时**退到启动环境，写操作明确失败**，不假装成功。
  读取顺序是：工作区 `.env`（只读一层，`host/trading/workspace-credentials.ts:1-10`）
  → 启动环境 → 全局凭据域。
- **provider 可以自己管密钥。** `TradingExecutor.credentials`（`ProviderCredentials`）
  声明了就让 provider 自己读写；核心**从不读它的值**（`host/trading/credentials.ts:53-68`）。
  默认实现按账户/连接存一条 provider 自有的 `grant` 记录，payload 只有 provider 能解释。
- **不要说"已加密"。** dsh-git 在源码里逐字写着：
  *「这不是钥匙串加密,不许对外这么讲」*——宿主的本地凭据域就是一份 0600 的明文 YAML，
  它自述 "an OS-keychain provider is deferred"。**照抄这句诚实**。
- **密钥只在一次调用里活着，不进日志、不进 HTTP 视图，也不由核心写进任何数据文件**
  （工作区 `.env` 是用户自己的只读来源层，核心只读不写）。
  `describe` 永远只返回 `{configured, source, writable, masked}`，不返回值
  （`host/trading/credentials.ts:96-121`）；provider 配置投影会把 `kind:'secret'`
  的字段**整段移除**、只留状态（`shared/provider-config.ts:64-71`）。
- **设计不变量（可执行判据）**：用户数据里**不存在**明文密钥键。
  存储那边只有引用名 `credentialsRef`（`host/storage/records.ts:24-28,163-164`），
  值的解析发生在调用点。第二道锁是声明式校验器 `record()`：它**只重建已声明的键**
  （`host/storage/validate.ts:108-129`），旧文件里残留的令牌键读进来就被丢掉，
  此后任何一次写入都不会把它写回。
- **旧路径已删除。** 0.4.0 之前写在 `<workspace>/.dsh/invest/credentials.json`
  的那份文件不再被读取；升级后需要在设置里把 Key 重新填一次。
- ★ **2026-10 实测：上面那条缝存在，而且就在我们要用的形状上。**
  `@deepseek-ai/dsh-credentials`（缝的定义，`ctx.credentials`）+
  `@deepseek-ai/dsh-credentials-local`（文件型实现，`$DSH_HOME/.credentials.yaml`，仅属主可读）。
  它给的模型是 *"配置里放**引用**、值由提供方持有、消费方**每次操作解析一次**、
  配置界面 **describe 一个引用而永不看它的值**"* —— 与 [05 §4](./05-data.md)
  "核心只存'引用'不存明文"同构。面、逐条行号、**需要 API_KEY 的插件的现成先例**
  （`role('credential-ref')` + `resolve` + 降级到启动环境），以及**必须照抄的两句诚实条款**
  （*"无法向 agent 隔离机密"*、*"这是审慎，不是边界"*）都在
  [17 §5](./17-data-source-plugins.md)。⚠️ 顺带一条**与本节的"用户授予 T2"有关**：
  宿主 manifest **没有** permission/凭据字段，"用户授予 T2"今天只能落在
  **config 的 role + 用户填/选引用名这个动作**上（[17 §5.3](./17-data-source-plugins.md)、[U-35](./17-data-source-plugins.md#u-35)）。

## 3 · 网络与外部命令

- **核心的 host 半不 spawn 任何进程。** `packages/dsh-invest/src` 里没有
  `child_process` / `spawn`；唯二的 `process.kill(pid, 0)` 是**存活探测**，不是杀进程
  （`host/cli-endpoint.ts:53`、`host/lake/lock.ts:22`）。它唯一的出站动作是经
  `host/feed/egress.ts` 发 HTTP（代理隧道只支持 `http://`）。
  这条要写进"不碰"的判据：不 spawn、不执行用户命令、不读任意路径。
- **出站请求的边界**（全部必填，缺一个就是一个可被数据源拖垮的洞）：
  超时 / 并发上限 / 响应体大小上限 / 重定向次数限制 / 只允许 `http(s)` / 明确的 UA。
- **速率限制与退避是义务，不是优化。** B 类数据源是**借用的公开端点**：
  按 provider 限速、指数退避、熔断，并且**不允许子插件绕过服务面自己打**（[06 §5 红线 2](./06-plugin-contract.md)）。
  现状：核心侧有 `host/feed/guard.ts` 的失败负缓存 + 指数退避（2s 起、60s 封顶，
  只对网络错误 / 超时 / 429 / 5xx 退避，键是 `host + pathname`）与并发信号量；
  出站计量在 `host/feed/meter.ts`。provider 自己的限速仍在各自包里。
- **写盘路径围栏**（如果 provider 允许本地文件源）：照 dsh-git 的三层——
  词法包含 → `isFile()` → `realpath` 再比一次。并且记住它那条通用教训：
  **必须带分隔符比较**，否则 `/a/repomalicious` 会被判成在 `/a/repo` 之下。
  再抄一条：**不给路由一个"打开任意文件"的路径参数**（dsh-git 的
  `openGlobalGitConfig` 刻意不收路径，由宿主自己算）。

## 4 · 审计

**这一节已经落地**（2026-11），按**两级**写，都是 append-only：

- **执行会话级** `<workspace>/.dsh/invest/strategies/<slug>/sessions/<session>/audit.jsonl`：
  订单/风控/审批/会话/kill switch。写入口是 `journal.append('audit', …)`
  （`host/trading/journal.ts`；四类 journal 里 `events` / `audit` 是 JSONL，
  `transaction` / `position` 是人读 CSV）。
  订单类记录的形状是 `{ type, clientOrderId, executorSessionId, verdict?, at, seq }`
  （`host/trading/order-gate.ts:147-155`；`seq` / `at` 由 append 统一盖）。
  覆盖：`risk_rejected` / `approval_rejected` / `order_rejected` / `order_accepted` /
  `order_unknown`、撤单、会话创建与启动、kill switch
  （`host/trading/runtime.ts:1449,2236,2791` 等）。
- **工作区级** `<workspace>/.dsh/invest/audit.jsonl`：**不属于任何执行会话**的事件 ——
  账户创建/修改、凭据更新、策略创建/删除/信号脚本变更
  （`store.append('audit.jsonl', …)`；`runtime.ts:1615-1719,2094-2096`；
  这条分工在 `runtime.ts:1211-1213` 的注释里写明了）。
  这些记录字段因事件而异（`account.created` / `strategy.signal.set` …），
  共同点是 `{ type, at }` + 该事件的 id。
- **用户可读**，因为它是复盘的原始材料（[01 §1-C](./01-scope.md)：复盘是用户的一类任务，不是阶段）。
  同目录的 `transaction.csv` / `position.csv` 就是给人看的台账
  （`order-ledger.ts` 的订单行重写、`position-ledger.ts` 的持仓快照追加）。
- **没有删除/改写 API**：两种入口都只有 append，核心不存在"清空审计"的路由
  （`DELETE` 只出现在账户、策略、保护单上）。清理只能由用户显式操作文件。
- 审计记录**不进** `tab.meta`、不进布局文档——它们是数据，不是界面状态。

## 5 · 版本策略

| 版本 | 含义 | 门槛 |
|---|---|---|
| `0.x` | **契约可改**。子插件必须按 `features` 探测，不许按版本号 | **现在**（`packages/dsh-invest` 版本 0.4.0） |
| `1.0` | **`ctx.invest` 双侧服务面冻结**：只增不改不删 | 至少 3 个官方子插件 + 1 个第三方子插件在真实使用后 |
| `2.0` | 允许破坏性变更，必须给迁移指引 | 必须同时提供 `features` 的替代能力与文档的迁移段 |

`features` 是**单调不减**的能力清单——这是抄 better-sidebar 的契约，也是唯一能让
"能力只增不减"在运行时被探测到的方式。它已经落地成一份冻结清单
（`host/invest/runtime.ts:422-435`：`manifest` / `provideVenue` / `provideVenues` /
`catalog` / `history` / `snapshot` / `stream` / `detail` / `lake` / `execution` /
`datasets` / `scenes`；客户端侧另有一份 `client/invest/service.ts` 的 `INVEST_FEATURES`）。
**它有过一次例外**：
`'floatWindows'` 被 v0.19.0 故意删除，且它在源码注释里写明了
"Consumers must not gate on it any more"。
**删除纪律照抄**：删能力时，必须在 `features` 注释 + 文档迁移段两处同时写明，
不能留给消费方去猜。

## 6 · 路线图

每个里程碑都带**可执行验收**；没有验收的里程碑不排。
**状态按 2026-11-27 的代码标**（✅ 已落地 / ⚠️ 部分或形态已变 / ⬜ 未做），
每条给证据；仍属设计稿的条目单独点名。

> §7 的三条待裁决项已经**在实现里定掉**（见 §7），所以本节不再等它们；
> 剩下的只是"做到哪一步"。

### M0 · 文档与骨架
- ✅ 架构文档：`docs/architecture/` 现有 `01`–`08`、`10`–`30`（编号 `09` 不存在）
  + `README.md` + `architecture-overview.html`。
- ✅ 仓库重构成 workspace：`pnpm-workspace.yaml` 声明成员，每个包自带
  `package.json`；根 `check:all` 转发到各包的 `check:all`
  （根 `package.json` 的 scripts；核心的 `check:all` = build → typecheck → check →
  verify → verify:plugin → test）。
- ⚠️ **本轮的验收没有复核**：没有跑 `pnpm run check:all`，也没有比对 `pnpm pack`
  出来的 tarball。这条仍是"待验证"，不是"已通过"。

### M1 · 数据地基
- ✅ **契约层** `src/shared/market/**`（`ids` / `time` / `series` / `result` / `coverage`），
  纯函数、零宿主依赖。
- ✅ **存储声明与校验** `src/host/storage/**`：四张表（自选/流水/持仓/数据源配置）、
  一个 `dsh_invest` domain、`per-record`、**没有 `global`**、记录键单射编码、
  模块加载期 `assertDomainSpec(INVEST_DOMAIN)` 往返自检（`domains.ts:168`）。
  ⚠️ **2026-10 起用户数据的权威已改为工作区/全局文件夹里的文件**
  （[15 D-17](./15-cache-and-architecture.md#d-17)）：domain 与 `/health` 的三态仍在代码里，
  但它不再是用户数据的唯一路径。
- ✅ **存储门面** `src/host/storage/store.ts` + `face.ts` 与 `/health` 的存储三态
  （`index.ts:2560-2565`）。
- ✅ **数据源层** `src/host/providers/**`：provider 运行期契约（IO 由核心递进来）、
  严格 CSV、`user-file` 载体；外加双半共享的注册表原语 `src/shared/registry.ts`。
  ⚠️ 核心的 `host/providers/` 只有 `user-file` 一种载体，**没有**内置的
  `public-endpoint` provider；B 类数据源改由 provider 插件承担（见 M5）。
- ✅ **服务层** `src/host/service/market-data.ts`：选源 → 缓存（as-of 进键）→
  调用 → 回声校验 → 回填；失败不进缓存；单飞。
- ✅ **`/dsh-invest/*` 路由**：`/health` 自述 + `src/index.ts` 的路由分支
  （charts / settings / watchlist / datasets / scenes / data / catalog / detail /
  provider-config / provider-status / actions …）。其中数据面是**只读**的；
  交易面（`/trading/*`、`/executor-sessions/*`）另有写路由，归 M7 的执行链。
- ✅ **IO 端口**：`host/feed/egress.ts`（出站代理隧道，只支持 `http://`）+
  `host/feed/guard.ts`（失败退避 2s→60s、按 `host + pathname` 分键、并发信号量）+
  `host/feed/meter.ts`（出站计量）。
- ⚠️ **客户端没有"存储不可用"的提示**；build 戳只在 `/health` 与设置/关于里
  **展示**（`shared/about.ts` 的 `BUILD_STAMP`），没有比对。
- **验收（原样保留，待复核）**：不启动任何界面，用 curl + 探针脚本完成
  「拉一段 A 股日线 → 落盘 → 重启 host → 读回 → 与源比对」；断网时返回可重试的
  失败说明而不是空/挂起。

### M2 · 窗口管理器
- ✅ **非 DOM 的一半**：插件宿主（三个注册表 + 作用域窗口状态 + 联动位）、
  几何数学、每帧批处理原语（含 abort 语义）。
- ✅ **React 的一半**：窗口层组件（拖动/缩放四段模式、window 级监听、abort 路径、
  逐窗口错误边界、最小化收成标题栏、量不到帧就不夹）。真 React + jsdom 覆盖。
- ✅ **挂载**：窗口层注册进 `shell.overlay`（席位 `dsh-invest.windows`，
  二次挂载守卫；`client/index.ts:701` 一带）。
- ⬜ **会话作用域的窗口层**：`sessionScope()` 已经写好（`client/invest/scope.ts:66`），
  但**没有任何调用方** —— `shell.overlay` 上只挂了一个全局层（`globalScope()`）。
- ⬜ **窗口布局落盘**：没有 per-scope 的窗口布局记录、没有 200ms 去抖、没有
  `?dsh-invest-reset` 逃生口（[13](./13-layout-state.md) 仍是设计稿）。
  现存最接近的一处是导航偏好 `dsh-invest:nav:v1`（`client/nav-storage.ts:27`），
  它存的是页面**顺序/显隐**，不是窗口几何。
- ⬜ **三个内建 widget**：`registerWindowType` / `registerWidget` 只出现在类型声明里
  （`client/invest/types.ts:322-324`），**没有调用方**；自选/K 线/交易日历今天是
  独立页面或图表，不是经注册面的 widget。
- ⬜ 在宿主真机上确认 z 预算与 portal 行为（几何仍是帧坐标 + 渲染期 clamp）。
- **验收（原样保留）**：12 个窗口同时打开、拖动时其它窗口零重渲染、刷新后布局
  逐像素恢复、`visible === false` 的窗口零定时器 —— 其中"刷新后布局恢复"这一条
  依赖上面未做的布局落盘，所以**目前不可能通过**。

### M3 · 发现页
- ✅ **已落地，但形态与原文不同**：核心注册一次「投资」右侧栏 tab + 左栏全局面板
  两席（`client/index.ts:155-156,1004-1018`，偏好 `pinToSidebar`），页面由
  `ctx.invest.nav` + `ctx.invest.pages` 注册；`dsh-invest-home` 以 order 0 挂
  首页/发现（`packages/dsh-invest-home/src/client/index.tsx:6,475`）。
- ⚠️ **不是**原文写的"同花顺式 搜索 / 指数条 / 自选表 / 板块"三栏：发现面是
  **卡片流 + 搜索浮层**（`dsh-invest-home/src/client/discover/`），自选在自选页
  （`dsh-invest-watchlist`），指数与板块在行情页（`dsh-invest-market`）。
- ⚠️ 原文的"`sidebar.panellist` + `main` 成对注册 + 显示开关偏好"是**核心**做的
  （一次，不是每个子插件各做一次）；子插件不再抢这两个席位。
- **验收（改写）**：左栏有「投资」入口，点开占整页；页面切换在 tab 内完成；
  无数据源时页面完整可读并给出可重试说明。

### M4 · 投资页
- ⚠️ **形态已变**：没有 better-sidebar 分支，也没有"`sidebarRightTabs` 降级壳"的
  二选一 —— 核心固定注册右侧栏 tab + 左栏全局面板（偏好 `pinToSidebar`，
  `shared/prefs.ts:50,82`）。
- ⚠️ **没有"发现/研究/交易 三段 + `tab.meta`"**：生命周期 `discover / research /
  trade` 是领域模型（`shared/stages.ts:56` 的 `LIFECYCLE_STAGES`），不是 tab 的三个
  分段；也没有 `tab.meta` 持久化适配器。
- ⬜ **持仓与成交的录入（T1）**：`fills` / `holdings` 两张表声明了
  （`host/storage/domains.ts`），但今天没有写它们的界面；用户数据走工作区文件，
  持仓/成交由交易运行时（`accounts.json`、执行会话 journal）承载。
- **验收（改写）**：打开投资面板能看到首页/自选/资产/行情几个页面；
  关掉再打开，导航组的**顺序/显隐**保持（`dsh-invest:nav:v1`）；
  **当前落在哪一页不持久化**。

### M5 · 契约冻结与首批子插件
- ⬜ **契约未冻结**：包版本 0.4.0，`features` 只增不减的纪律在，但按 §5 仍在 `0.x`。
- ⚠️ **首批子插件与原文不同**：现存 `dsh-invest-home`、`-market`、`-watchlist`、
  `-asset`、`-pine`、`-executor-context`、`-canvas`（`packages/dsh-invest-*`，7 个）；
  `-board` / `-dashboard` 不存在。`-canvas` 是只发预发布通道的独立包，不随
  `dsh-invest-workbench` 安装（见发布通道设计）。
- ⚠️ 原文的验收（"三个插件各自独立装卸、卸载后核心零残留"）没有对应实体；
  现存的六个子插件按同一判据（原始账本里没有孤儿注册）重做。

### M6 · 回测引擎
- ⚠️ **形态已变：不是独立包 `dsh-invest-backtest`，也没有 `ctx.backtest`。**
  当前实现 = 核心的 host 动作 `backtest.run` / `backtest.engines` / `backtest.estimate`
  （`src/index.ts:4923-4981`）+ 引擎注册表 `ctx.investBacktestEngines`
  （`src/index.ts:2776-2786`）+ 回测执行会话（`kind: 'backtest'`，建出来即 `stopped`，
  `host/trading/runtime.ts:1735-1796`）。详见 [14](./14-backtest.md) 的现状校正。
- ⬜ **验收未达成**：当前 host 回测把 `data/` 下的 CSV/JSONL **整份读入**再跑 Pine
  （`host/backtest/index.ts:279-310,791-805`），没有 as-of 裁剪。
  所以"故意用未来数据 ⇒ 回测必须报错"这条**不成立** —— 它不会报错，因为它根本没有
  时间轴。防前视仍是设计目标（[14 §4](./14-backtest.md)），不是现状。

### M7 · AI 交易引擎
- ⬜ **AI 交易引擎没有做成插件**：没有 `dsh-invest-ai-trader` 包。
- ✅ **但 T3 的机制已经在核心里**：执行器注册表（`host/trading/executors.ts`）、
  订单门（`order-gate.ts` 文件头的五段链：风控 → 审批 → intent → 执行 → 成交）、
  风控规则注册表（`ctx.investRiskRules`，`src/index.ts:4394-4398`，内置
  `full-access` / `human-approval`）、审批桥（`approval.ts` 走 `userQuestions` 优先、
  `approval` 兜底，`executor-approval-broker.ts` 支持 `auto-reject` / `auto-accept` /
  `agent` 三种超时策略）、订单/持仓台账、执行会话（`paper` / `testnet` / `live` 三种
  `ExecutionMode`，外加 `backtest` 这一种执行会话 `kind`）、审计 `audit.jsonl`。
- ⚠️ 原文验收"**核心代码里搜不到任何下单相关符号**"**不再成立，也不该成立**。
  替代判据（可 grep）：真实券商协议与凭据读写只出现在 provider 的 `execution`
  实现里；核心内置的执行器只有 paper（`executors.ts:1-8`）。
- ⚠️ 断点场景**部分落地**：订单 `unknown` 会拒绝重试并要求先对账
  （`order-gate.ts` 的 `unknowns`）、有对账模块（`executor-session-reconcile.ts`）
  与对账策略；"数据陈旧超阈值"这一条没有单独实现（只在行情层报 `degraded` / `gapped`）。

## 7 · 待裁决（2026-11 核实时：三条都已定）

三条都在实现里定掉了。下面写**结论 + 代码依据**，原来的问题描述留一句便于追溯。

1. <a id="u-13"></a>**`selfCheck()` 是不是硬门禁 → 是，但形态是"模块加载期硬断言"，
   不是 `verify` 里的一条。**
   原先问的是：dsh-git 用它在模块加载时做 schema 往返自检，专门抓"TS 接口加了字段
   但 zod schema 忘了加"——写盘成功、下次 open 被 strip，静默丢数据。
   我们的持仓/成交是嵌套结构，必然踩。
   **落地**：`assertDomainSpec(INVEST_DOMAIN)` 在 `host/storage/domains.ts:168`
   模块加载期调用；`selfCheckDomain` 在 `host/storage/shape.ts:208-225`，
   `assertDomainSpec` 在 `:227-238` 自检不过就抛。`tests/host/storage.spec.ts:256`
   断言问题清单为空、`:272-286` 断言坏声明会被抓出来。
   **两处限定**：① 它保的是"表声明与校验器同步"，而 storage domain 已不是用户数据
   的权威（[15 D-17](./15-cache-and-architecture.md#d-17)），所以它不再是"用户数据不丢"
   的唯一保障；② "esbuild 不做类型检查"那半件事现在由 `pnpm run typecheck`（tsc）覆盖，
   不靠这条门禁。
2. <a id="u-14"></a>**审计的存处 → 独立 append-only 文件，不进 storage domain。**
   分两级（也是当时"独立文件"倾向的落地）：
   - **执行会话级**：`sessions/<id>/audit.jsonl`（`host/trading/journal.ts` 的
     `JournalKind`），与 `events.jsonl` 同形；`transaction` / `position` 是人读 CSV；
   - **工作区级**：`<workspace>/.dsh/invest/audit.jsonl`，只放不属于任何执行会话的
     账户/策略/凭据事件（`runtime.ts:1211-1213` 的注释就是这条分工）。

   完整性处理：坏的**尾行**容忍（`badTail`）、中间损坏抛错（`journal.ts` 的 `parse`）。
   ⚠️ **轮转没有实现**（没有 rotation 代码）——这是当时预判的代价，今天仍在。
3. **T3 的确认粒度 → 两者都要，默认逐次。**
   `human-approval` 规则把**每一单**变成 `ask`（`host/trading/risk.ts:237-267`），
   `full-access` 规则不 ask（`:225-230`）；规则与硬上限在**执行会话创建时冻结**
   （`riskRuleConfigSnapshot`，`shared/trading/types.ts` 的 `ExecutorSession`）。
   自动路径不是一个开关，而是三种超时/审批策略：`auto-reject` / `auto-accept` /
   `agent`（`host/trading/executor-approval-broker.ts:13,75-81`），
   且 `agent` 超时按 timeout 收口、不会悄悄放行。
   硬上限（单笔金额、单日笔数、总敞口等）由 `checkRiskLimits` 执行；
   没有审批者时 `ask` 收口为 `deny`（`risk.ts:263-266` 的 `unavailable → approval-unavailable`），
   不会因为"没人回答"就放行。
