# dsh-invest 架构

> 一句话：**一个核心插件 + 一族平级插件**。核心提供三样东西——
> **数据基础架构**（host 半）、**窗口管理器**（client 半）与**交易/回测的宿主实现**；
> 首页、行情、自选、资产、Pine、执行会话页签与各数据源**都是各自独立的插件**。
> 原设想里「金融画布 / 画板 / dashboard / 回测引擎 / AI 交易引擎各占一个插件位」没有按此落地：
> 回测与交易的账本/执行编排落在核心 [`host/backtest`](../../packages/dsh-invest/src/host/backtest/) /
> [`host/trading`](../../packages/dsh-invest/src/host/trading/)（真实下单仍在 provider 执行器里）；
> 金融画布是独立页面插件 [`dsh-invest-canvas`](../../packages/dsh-invest-canvas)；画板与 dashboard 未实现，
> 窗口层只承载浮窗（[04](./04-window-manager.md)、[11 §3](./11-layering.md)）。

> 公开仓库只发布本卷、`docs/agents` 与 `docs/home` 三处设计文档。正文中指向
> `docs/superpowers`、`docs/mvp*`、`docs/market`、`docs/provider`、`docs/websocket` 等
> 内部设计稿的链接保留为历史记录，不再可达；相关结论以本卷正文为准。

## 一页纸

```
                    ┌──────────────────────────────────────────┐
                    │        DSH 宿主（harness）                 │
                    │  slots · layout · locale · configForms     │
                    │  storage · webServer · credentials         │
                    └──────────────────────────────────────────┘
                                      ▲  ▲
                    ctx.invest(host)  │  │  ctx.invest(client)
                    ┌─────────────────┘  └──────────────────┐
                    │                                       │
        ┌───────────┴───────────────────────────────────────┴──────────┐
        │                    packages/dsh-invest（核心）                │
        │                                                              │
        │  host 半                              client 半               │
        │  · venue manifest 七切面注册面         · 窗口管理器             │
        │  · dataset / scene / providerConfig    · nav 一级页面 / 页面栈   │
        │  · 选源路由 + 行情湖 + bars.sqlite      · 图表接缝 + 标的详情     │
        │  · 交易 / 回测 / 风控 / 审批            · 外壳：右栏 tab + 左栏面板 │
        │  · `/dsh-invest/*` HTTP + `/mux` WS    · `shell.overlay` 窗口层  │
        └──────────────────────────────────────────────────────────────┘
                    ▲                                     ▲
                    │ ctx.inject(['invest'])              │
        ┌───────────┴──────────────────────────┬──────────┴───────────────────┐
        │ 应用子插件（6）                        │ 数据源插件（26）              │
        │ home / market / watchlist / asset /  │ integrations/                │
        │ pine / executor-context              │ dsh-invest-provider-*        │
        └──────────────────────────────────────┴──────────────────────────────┘
```

十句话版本：

1. **核心不是运行时插件加载器**。应用子插件与数据源插件都是各自独立安装的 DSH 插件，
   通过 `ctx.inject(['invest'])` 找到核心并注册自己（[03 §1](./03-core-plugin.md)）。
2. **两个服务面同名**：host 的 `ctx.invest` 是数据/注册面，client 的 `ctx.invest`
   是工作空间（窗口 / 页面 / 图表接缝）。
3. **子插件的 host 半永不 value-import 核心**，只 `import type`，否则会有两份注册表在跑。
   浏览器半可以 value-import `dsh-invest/client` 已导出的公共件（`motion` / `PageHeader`），
   但构建期会查产物里有没有混进核心实现（各包 `scripts/build.mjs` 的 `CORE_IMPORT` 检查）。
4. **承载面只有三处**：浮窗 / 详情浮层 / toast 进 `shell.overlay`；整页面板进
   `main` + `sidebar.panellist`（左栏，偏好 `pinToSidebar` 控制）；常规视图进右栏
   tab（`sidebar.right.pane.tab`）。左栏入口与右栏 tab 是**同一块工作台的两个席位**，
   同时存在，不是二选一。
5. **不把宿主的列当作自己的拖放属地**——生态里最接近窗口管理器的插件
   正是因为这个前提被宿主收回而删掉了它的浮动窗口（[04 §0](./04-window-manager.md)）。
6. **几何永远走 `ref + 每帧批处理 + 松手提交`**，不进 React state。
7. **数据分层、依赖只向下**；数据源是插件（venue manifest 的切面），
   不是贯穿全栈的条件分支（[05 §1](./05-data.md)、[17](./17-data-source-plugins.md)）。
8. **全覆盖是契约的全覆盖**：任何 `(标的, 频率, asOf, 字段)` 要么落到数据，
   要么落到可重试的失败说明，永不落进永恒转圈。
9. **知识时间没有被丢掉**：行情按响应信封的 `asOf` + `revision` 表达代次
   （复权因子修订 ⇒ `revision + 1`），不带逐点 `knowledgeTime`；逐条知识时间只对
   事件类数据有意义（走 `Event` 而不是 `Bar`，`Event` 面还没落地）。把 as-of 一路带到
   回测，才不会偷看未来；逐条双时间仍没做（`U-03` 只结了行情那一半，[05 §3](./05-data.md)、
   [`shared/market/series.ts`](../../packages/dsh-invest/src/shared/market/series.ts)）。
10. **核心不发单、不落盘 provider 密钥**：真实下单在执行器里（核心内置通用 `paper`，
    provider 还可注册自己的 `paper` / `testnet` / `live`），密钥由 provider 自己的凭据面
    读写；但 T3 的护栏——风控规则、审批、账本与对账——在核心 host（[07](./07-trust-and-roadmap.md)）。

## 文档地图

| # | 文档 | 回答什么 |
|---|---|---|
| 01 | [覆盖模型](01-scope.md) | 「全市场·全生命周期·时空全覆盖」的**可判定定义**与术语表 |
| 02 | [仓库与包边界](02-repo.md) | monorepo 布局、三条依赖铁律、类型产物策略、构建与门禁 |
| 03 | [核心插件](03-core-plugin.md) | 双半装载、两个服务面、与宿主槽位的映射、生命周期与版本协商 |
| 04 | [窗口管理器](04-window-manager.md) | 窗口模型、承载面与层叠、帧坐标与 clamp、交互写法、持久化现状、画布、非目标与未做 |
| 05 | [数据基础架构](05-data.md) | **分层目标与当前五块**、标识模型、Parquet 湖与滚动缓存、venue manifest 契约、归一化四条铁律 |
| 06 | [子插件契约](06-plugin-contract.md) | 注册面（window / widget / dataView / nav / pages / instrumentDetail / chart 14 接缝）、描述符、数据声明、六条红线、两种真实插件形状 |
| 07 | [信任与路线图](07-trust-and-roadmap.md) | T0–T3 信任等级**与现在的落点**、凭据与密钥纪律、审计文件的移除、版本策略、M0–M7（已落地 / 剩余） |
| 08 | [工程约定](08-engineering.md) | 从参照项目**抄什么、不抄什么**，以及门禁链与反模式清单 |
| 10 | [参照项目评审](10-reference-review.md) | 第二轮：OpenTerminal / stock-research-system / dsh-quant / nautilus_trader |
| 11 | [层级与架构](11-layering.md) | **三段生命周期**、交易的「一套策略 × 三种执行器」、**插件层级**（核心 → 平级应用/数据源插件；回测与交易执行在核心 host） |
| 12 | [用户数据](12-user-data.md) | **四类数据的认识论分类**（谁说的 / 能不能被推翻）与**现在的落点**（工作区文件 / 账本 / 凭据域），以及**还缺哪几张** |
| 13 | [布局状态：现状](13-layout-state.md) | 浏览器里已有的键（导航、路径、dataset 快照、子插件偏好）与失败行为；只在内存里的状态（窗口、页面栈）；窗口/页面布局仍未落盘 |
| 14 | [回测](14-backtest.md) | 回测的完整规格：**用固定 as-of 取数把防前视从"运行纪律"变成"数据契约的性质"**、三种执行器与 `Executor` 契约归谁、最小组件清单、12 个注册面（照 `systemPrompt.section` / `llm.registerAdapter`）、**照 `ctx.jobs` 的生命周期**（进度一行 / 取消真 abort / `done` 不 reject）、执行位置三选一、确定性 13 个来源与"顺序 = 注册顺序"、结果记录与按工作区分区、UI 席位与 `owner`/`sessionId` 矛盾、验收清单。**现状**：核心 `host/backtest` 的 host 动作 + `ctx.investBacktestEngines` 注册面，不是独立包 |
| 15 | [工作区／全局文件存储与整体架构](15-cache-and-architecture.md) | **任务 A**：**权威是文件** —— 工作区级产物（`fill` / `holding` / `providerConfig` / 回测结果）落**工作区目录**，`watchlist` 落**全局文件夹**；⇒ **不引入 cache 层**（nautilus 的 cache 是"从 event store 导出的写穿投影"，我们没有要导出的东西）、**不引入 event store 子系统**（不需要"再捕获一份"）、**`InvestDomainSpec` 整体退役**（四张表全部离开 domain）；`FileStore` 端口形状（窄必需 6，`append` 与 `replace` 是**两个原语**）+ 注册语义（adapter 模板）+ **四条要自建的能力**（原子写 / 版本戳与迁移 / 健康三态 / 往返自检）+ ★ **IO 端口是地基：不许第二套 `fs` 访问**；★ **`stock-research-system` 的存储实测**（核实的结论：**零 SQL / 零 ORM / 零迁移，走纯文件** ⇒ "文件路线"的**正面先例**）给出**六组我们漏掉的字段**（`revision`/`lastChange`、`source`、`evidence`、配对原始计数 b/c、改动前后**完整**快照、**rollup 双写**）、**三条写盘约定**（tmp+rename / **它不防丢更新** / 上限必须如实披露）、**三档失败语义**（缓存静默降级 / 台账不阻断 / **配置必须报**）；**任务 B**：对照 nautilus 的 `common`/`system` 分层、**遍历式构建期依赖断言**（我们**缺**的规则是"契约不得 import 实现"+ 更硬的"`node:fs` 只许出现在 IO 端口实现里"）、单写者 vs **会话/工作区两条分区轴**、窄必需该抄判据不该抄比例、配置纪律（`deny_unknown_fields` vs `.loose()`，以及**两者都抓不到的第三类**）、**与既有文档的 17 条差异** |
| 16 | [存储证据与决策](16-storage-evidence.md) | **只记证据、不写结论**的四份调研汇总（nautilus / dsh-git / better-sidebar / stock-research-system）：容器与作用域、失败通道、密钥纪律、版本与迁移的逐条行号证据；裁决已写回 [15 §8](15-cache-and-architecture.md) |
| 17 | [全市场数据供应：插件化与候选源](17-data-source-plugins.md) | **数据源全部插件化**（26 个已接入，一个源一个包）+ **候选包清单**（2026-11-27 复核：版本 / 许可 / 下载量 / ★ **transport 可注入**，并标"代码 / README 声称 / 未查"三档核实等级）+ **三道闸**（transport 可注入 / 依赖重量 / 许可与 ToS）+ ★ **允许插件声明需要 API_KEY 的数据源**：落点是 config 的 `role('credential-ref')` **引用名字段** + 宿主**已有的凭据缝**（`@deepseek-ai/dsh-credentials` / `-local`：`resolve` 拿值 / `describe` 永不返回值 / `<owner>/<id>` 记录，含两条必须照抄的诚实条款）+ **值与出站的关系**（核心**不可能**统一注入鉴权：POST / HMAC 签名 / socket 三类反例 ⇒ 推荐"调用点解析" + 三条先例约束）+ 现状六条缺口与接入顺序 |
| 18 | [领域关系](18-domain-relations.md) | **策略 / 运行 / 账户 / 投资组合 / 数据源 / provider / engine 的关系**：四个平面、基数、五条不变量；**组合是账本切片的函数，不是实体**（含对账残差与敞口）；迁移对照与明确不做 |
| 19 | [风控规则](19-risk-rules.md) | 下单风控：规则拥有硬上限与审批收口、`RiskRule` 组合、订单门语义 |
| 20 | [日志与遥测](20-observability.md) | **复用宿主 `ctx.logger` 与可选 `ctx.otel`**：三层（logger / 结构化事件 / 只读快照）、文件与保留、`ctx.investTelemetry` 窄面、脱敏边界、失败纪律，以及与 `session.log` / `session.sqlite` 的分工 |
| 21 | [预测市场数据源怎么接入](21-prediction-venues.md) | **预测市场 = `prediction` 家族 + `prediction` 资产类别**,数据面沿用 `catalog`/`history`/`snapshot`/`detail`（实现里另有 `stream`/`lake`/`quote` 与只含 paper 的 `execution`）;outcome 身份与概率语义、catalog 的 top-N、fidelity 必须细于周期、结算只做展示数据;★ **聚合器命名空间**:ccxt 注册的 venue 一律 `ccxt.<exchange>`,venue id 是公共身份、上游 id 只在 provider 内部 |
| 22 | [A 股数据覆盖与 provider 路线图](22-data-coverage-roadmap.md) | **面够用、缺的是补宏观/期货/研报与身份模型**:26 个 provider 的现状矩阵、七个数据面 + `quote`、15 层覆盖对照、按改动半径分的 A/B/C/D 四档、provider 短名单与负清单、落地批次（2026-11-27：26 provider / 69 dataset） |
| 23 | [把 dsh-stock-market 迁进 dsh-invest](23-stock-market-migration.md) | 参考插件 4 源 / 57 接口 / 9 工具 / 右侧栏的**落点矩阵**：哪些进 venue、哪些进 `dataset`、哪些进 action、哪些不迁；核心缺口的**已落/未落**、批次与核实边界 |
| 24 | [workbench 的插件页（设计稿）](24-workbench-plugin-page.md) | **无卡片**的插件页/管理面设计：插件页只做总览 + 深链，`投资 → 设置 → 数据源` 做分组管理（七组分类、行状态、搜索/筛选/批量/行内配置）；**M1 已落地、管理面组件未挂载**，进度以该篇的里程碑表为准 |
| 25 | [Executor UI 插件契约](25-executor-ui-plugin-contract.md) | 下单 ticket / 持仓卡 / 挂单卡由 executor provider 的 client 半按 `(pluginId, kind)` 注册，核心保留通用回退；组件只产出 action intent |
| 26 | [Executor 对话核心](26-executor-chat-conversation.md) | D-45：不扩展 `ChatRow[]`，自建 reference-shaped conversation core（keyed NodeStore、group definition、journal window） |
| 27 | [前端订阅平面](27-frontend-subscription-plane.md) | 前端只维护**一条** WebSocket `/dsh-invest/mux`；应用插件只说"要什么"、provider 只说"提供什么"，连接/引用计数/背压都在核心 |
| 28 | [CCXT Pro 实时通道](28-ccxt-realtime-channels.md) | 公开 8 / 私有 4 个通道、`credentialRef` 授权轴、`ccxt.pro` 与 `wsProxy` 两条硬口径、失败回退 |
| 29 | [实时链路现状](29-realtime-topology.md) | 2026-11-26 核实：Hub、选源与 mux 的**现在是什么**；旧 `/ws`、`/stream`、`/detail/ws` 已删 |
| 30 | [Provider 行情通道覆盖](30-market-channel-coverage.md) | 每个 provider 的上游实时行情接到了哪一步（✅ / ⚠️ / —），以及没接的原因 |
| ★ | [基础设施缺口分析 · 对照 `dsh-context`](../infrastructure-gaps-vs-dsh-context.md) | **逐条结清账**：哪些旧缺口已结清、今天真正开着的是哪几条、每条的决定归属在哪 |
| ★ | [基础设施缺口分析 · 对照 `DSH-better-sidebar`](../infrastructure-gaps-vs-dsh-better-sidebar.md) | **工具链与工程基础设施**：类型产物、真机挂载车道、发布链策略、命令面、门禁链顺序 |
| ★ | [新增市场实现指南](../market/README.md) | **市场/venue 的落地手册**：数据层、图表接线、自选、测试、批量子 agent 任务拆分 |

> 跨篇引用的 `D-xx` / `U-xx` 是**稳定锚点**，不是单独的一份台账：裁定与待裁项就写在
> 自己的主题篇里（例如 `15-cache-and-architecture.md#d-17`、`08-engineering.md#u-07`）。
> 新增引用时直接链到那一节，不再维护编号总表。（原来的 `09-decisions.md` 已按此原则并入各篇。）


两份**基础设施缺口分析是台账，不是真源**（真源是 01–30 + [`COMPATIBILITY.md`](../../COMPATIBILITY.md)）；
它们回答的是「我们相对某个成熟插件还差什么」，结论会随两边版本漂，读时注意各自文首的复核时间。

本目录之外还有三份仓库级文档，它们**不进 npm 包**、也不属于 01–30 的编号序列：

| 文档 | 回答什么 |
|---|---|
| [`AGENTS.md`](../../AGENTS.md) | **改代码前的约定**：三条验证链的分工、服务注入判据、二次挂载守卫、i18n、设置、数据态、样式、注释、开发闭环 |
| [`COMPATIBILITY.md`](../../COMPATIBILITY.md) | **与宿主的边界**：准入门禁、`dsh.client.inject` 语义、路由的 locale 协议、席位契约、配置，以及**已接受的限制**（刻意的，不是待办） |
| [`CONTRIBUTING.md`](../../CONTRIBUTING.md) | 环境与命令、三条容易踩的约定、闸门与退出码、发布流程 |

> **读完 01 就该读 11。** 11 是修正稿：生命周期三段、交易在核心 host、插件层级
> （核心 → 平级插件）都在那一篇定；冲突时以 11 为准。
>
> **动手前先读 08 与对应主题篇**（`AGENTS.md` 也这么写）：08 是工程约定与反模式清单，
> `D-xx` / `U-xx` 的裁定落在各自主题篇里（原来的 09 已并入各篇）。

## 参照项目

参照物都在 [`references/`](../../references) 下（symlink），按主题分轮读：

**第一轮 = 宿主与插件机制**（结论落在 02–08）

| 项目 | 我们从它抄 | 我们明确不抄 |
|---|---|---|
| [`deepseek-harness`](../../references/deepseek-harness) | 宿主契约本身：slots / services / storage / 工程约定 | — |
| [`DSH-better-sidebar`](../../references/DSH-better-sidebar) | 注册表+描述符层的形状、`ref+每帧批处理+松手提交` 的几何模式、单实例浮窗框架、per-session 持久化的坑 | 它的**分栏树**（只有一棵、被列宽锁死）、把宿主列当拖放属地、`tab.meta` 当持久化容器 |
| [`dsh-context`](../../references/dsh-context) | 重型插件骨架、构建期纯度门、pending inject 的测试替身、兼容矩阵的四件套、`DictKey` 编译期奇偶 | 它"client 半不出类型"的结论（我们的 client 必须出类型，见 [02 §5.1](./02-repo.md)） |
| [`dsh-git`](../../references/dsh-git) | storage domain 落盘范式、`selfCheck()`、`storageStatus()` 三态、`assertPersisted`、信封与错误码、loopback + 三层路径围栏、客户端单一收窄点 | `tables: {}` 单文档布局（实测写入放大 64%）、git 子进程那套边界（我们不执行外部命令） |

**第二轮 = 领域实现**（结论落在 10，并回灌进 04 / 05 / 11）

| 项目 | 我们从它抄 | 我们明确不抄 |
|---|---|---|
| [`OpenTerminal`](../../references/OpenTerminal) | **窗口管理器的最小正确内核**：`WidgetInstance{type,symbol,linked}` + `LayoutItem{i,x,y,w,h}` + 联动位的三行语义；每窗口独立错误边界；provider 降级链 + 有界缓存 + 分级 TTL | Next.js BFF 代理层、`switch` 式 widget 注册表（DSH 有席位系统）、Tailwind 方案、它那套过薄的 portfolio schema |
| [`stock-research-system`](../../references/stock-research-system) | **引用与证据模型**（`SourceRef`/`AcquisitionPath`/`Evidence`）+"可信度独立于 LLM 自评"；快照+时间线双写；多阶段断点续跑；量化诚实性三件套（T+1 次日开盘成交 / 可插拔成本模型 / DSR-PBO-Walk-Forward）；数据质量报告作为一等产物 | 它的 UI 形态（单页 tab 全屏切页）、Express 路由组织、测试布局、LLM 专家编排、**把存储根硬编码进每个模块**（抄模式不抄路径） |
| [`dsh-quant`](../../references/dsh-quant) | **契约**：等长 null 对齐、无未来函数的 bar 语义、契约即 skill；**OMS/风控内核**：订单状态机 + 审计 replay、`RiskRule` 组合 + 单一闸门；`dsh-alpha/*` 纯函数原样搬 | **按团队代号的目录划分**（用户点的就是这条）；`if` 链式 provider；用抛错表达"不支持"；把数据塞进模型上下文；把视图协议放业务域 |
| [`nautilus_trader`](../../references/nautilus_trader) | 待评审（见 [10 §4](./10-reference-review.md)） | — |

**插件页参照**（结论落在 [24](./24-workbench-plugin-page.md)）

| 项目 | 我们从它抄 | 我们明确不抄 |
|---|---|---|
| [`dsh-mnemon`](../../references/dsh-mnemon) | **插件页当配置台**：`meta.detail` 换掉 README；`plugins.bundle.config` 只放“不属于任何组件的东西”；每个组件行一个“状态 → 齿轮 → 开关”，齿轮只在有东西可配时出现；行页复用同一份表单；开关先算连带（`planSwitches`）再执行；“打开”按钮只在该去的时候画 | 它的记忆域模型本身；把密钥放进 bundle 配置；客户端轮询 DOM 切 tab（我们有窗口层）；把 `enabled` 说成 `active` |
