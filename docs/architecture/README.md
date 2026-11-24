# dsh-invest 架构

> 一句话：**一个核心插件 + 一族子插件**。核心提供两样东西——
> **数据基础架构**（host 半）与**窗口管理器**（client 半）；
> 金融画布、画板、dashboard、回测引擎、AI 交易引擎**都是插件**。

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
        │  · Provider 契约 / 能力矩阵            · 窗口管理器             │
        │  · 双时间时序存储                      · 注册表（widget/窗口/数据视图）│
        │  · 归一化（复权/币种/时区/缺失）         · 几何与持久化            │
        │  · 服务层（查询规划/缓存/扇出/as-of）    · 内建 widget（dogfood）  │
        │  · /dsh-invest/* 只读 HTTP 面          · 两个壳（betterSidebar/原生）│
        └──────────────────────────────────────────────────────────────┘
                    ▲                                     ▲
                    │ ctx.inject(['invest'])              │
        ┌───────────┴──────┬──────────────┬───────────────┴────┬──────────────┐
        │ dsh-invest-canvas│ …-board      │ …-dashboard        │ …-backtest   │ …-ai-trader
        │ 金融画布          │ 画板         │ dashboard          │ 回测引擎      │ AI 交易引擎
        └──────────────────┴──────────────┴────────────────────┴──────────────┘
```

十句话版本：

1. **核心不是运行时插件加载器**。子插件是各自独立安装的 DSH 插件，
   通过 `ctx.inject(['invest'])` 找到核心并注册自己（[03 §1](./03-core-plugin.md)）。
2. **两个服务面同名**：host 的 `ctx.invest` 是数据，client 的 `ctx.invest` 是工作空间。
3. **子插件永不 value-import 核心**，只 `import type`。否则会有两份核心在跑。
4. **窗口管理器的承载面**：浮窗进 `shell.overlay`，整页画布进 `main`，
   常规面板进壳 A（betterSidebar）或壳 B（原生右侧栏），**两者互斥**。
5. **不把宿主的列当作自己的拖放属地**——生态里最接近窗口管理器的插件
   正是因为这个前提被宿主收回而删掉了它的浮动窗口（[04 §0](./04-window-manager.md)）。
6. **几何永远走 `ref + 每帧批处理 + 松手提交`**，不进 React state。
7. **数据分五层**（契约/采集/归一化/存储/服务），依赖只向下；
   数据源是采集层的插件，不是贯穿全栈的条件分支（[05 §1](./05-data.md)）。
8. **全覆盖是契约的全覆盖**：任何 `(标的, 频率, asOf, 字段)` 要么落到数据，
   要么落到可重试的失败说明，永不落进永恒转圈。
9. **时序按双时间建模**，因为复权因子会被追溯修订、财报会被更正、成分会事后调整——
   只用事件时间的历史数据，回测必然偷看未来。
10. **核心永远不碰凭据、不下单**。T3 能力只可能由插件实现，且必须有人机回环与审计
    （[07](./07-trust-and-roadmap.md)）。

## 文档地图

| # | 文档 | 回答什么 |
|---|---|---|
| 01 | [覆盖模型](01-scope.md) | 「全市场·全生命周期·时空全覆盖」的**可判定定义**与术语表 |
| 02 | [仓库与包边界](02-repo.md) | monorepo 布局、三条依赖铁律、类型产物策略、构建与门禁 |
| 03 | [核心插件](03-core-plugin.md) | 双半装载、两个服务面、与宿主槽位的映射、生命周期与版本协商 |
| 04 | [窗口管理器](04-window-manager.md) | 窗口模型、承载面、几何写法、持久化、画布、明确的非目标 |
| 05 | [数据基础架构](05-data.md) | 五层、标识模型、双时间存储、Provider 契约、归一化四条铁律 |
| 06 | [子插件契约](06-plugin-contract.md) | 三个注册面、描述符、数据声明、六条红线、最小示例 |
| 07 | [信任与路线图](07-trust-and-roadmap.md) | T0–T3 信任等级、凭据、审计、版本策略、M0–M7 里程碑 |
| 08 | [工程约定](08-engineering.md) | 从参照项目**抄什么、不抄什么**，以及门禁链与反模式清单 |
| 10 | [参照项目评审](10-reference-review.md) | 第二轮：OpenTerminal / stock-research-system / dsh-quant / nautilus_trader |
| 11 | [层级与架构](11-layering.md) | **三段生命周期**、交易的「一套策略 × 三种执行器」、**三级插件层级** |
| 12 | [用户数据](12-user-data.md) | **四张表的依据**（按"谁说的 / 能不能被推翻"分类，不是按界面切）、**还缺哪几张** |
| 13 | [布局状态链路](13-layout-state.md) | 布局状态的整条链路（含落盘）：store 契约、reducer 清单、每分片 200ms 去抖、逐字段反序列化矩阵、版本与迁移、计数器三道防线、逃生口语义、与 `DockSurface` 的接缝、验收清单 |
| 14 | [回测引擎](14-backtest.md) | `dsh-invest-backtest` 的完整规格：**用固定 as-of 取数把防前视从"运行纪律"变成"数据契约的性质"**、三种执行器与 `Executor` 契约归谁、最小组件清单、12 个注册面（照 `systemPrompt.section` / `llm.registerAdapter`）、**照 `ctx.jobs` 的生命周期**（进度一行 / 取消真 abort / `done` 不 reject）、执行位置三选一、确定性 13 个来源与"顺序 = 注册顺序"、结果记录与按工作区分区、UI 席位与 `owner`/`sessionId` 矛盾、验收清单 |
| 15 | [工作区／全局文件存储与整体架构](15-cache-and-architecture.md) | **任务 A**：**权威是文件** —— 工作区级产物（`fill` / `holding` / `providerConfig` / 回测结果）落**工作区目录**，`watchlist` 落**全局文件夹**；⇒ **不引入 cache 层**（nautilus 的 cache 是"从 event store 导出的写穿投影"，我们没有要导出的东西）、**不引入 event store 子系统**（不需要"再捕获一份"）、**`InvestDomainSpec` 整体退役**（四张表全部离开 domain）；`FileStore` 端口形状（窄必需 6，`append` 与 `replace` 是**两个原语**）+ 注册语义（adapter 模板）+ **四条要自建的能力**（原子写 / 版本戳与迁移 / 健康三态 / 往返自检）+ ★ **IO 端口是地基：不许第二套 `fs` 访问**；★ **`stock-research-system` 的存储实测**（核实的结论：**零 SQL / 零 ORM / 零迁移，走纯文件** ⇒ "文件路线"的**正面先例**）给出**六组我们漏掉的字段**（`revision`/`lastChange`、`source`、`evidence`、配对原始计数 b/c、改动前后**完整**快照、**rollup 双写**）、**三条写盘约定**（tmp+rename / **它不防丢更新** / 上限必须如实披露）、**三档失败语义**（缓存静默降级 / 台账不阻断 / **配置必须报**）；**任务 B**：对照 nautilus 的 `common`/`system` 分层、**遍历式构建期依赖断言**（我们**缺**的规则是"契约不得 import 实现"+ 更硬的"`node:fs` 只许出现在 IO 端口实现里"）、单写者 vs **会话/工作区两条分区轴**、窄必需该抄判据不该抄比例、配置纪律（`deny_unknown_fields` vs `.loose()`，以及**两者都抓不到的第三类**）、**与既有文档的 17 条差异** |
| 16 | [存储证据与决策](16-storage-evidence.md) | **只记证据、不写结论**的四份调研汇总（nautilus / dsh-git / better-sidebar / stock-research-system）：容器与作用域、失败通道、密钥纪律、版本与迁移的逐条行号证据；裁决已写回 [15 §8](15-cache-and-architecture.md) |
| 18 | [领域关系](18-domain-relations.md) | **策略 / 运行 / 账户 / 投资组合 / 数据源 / provider / engine 的关系**：四个平面、基数、五条不变量；**组合是账本切片的函数，不是实体**（含对账残差与敞口）；迁移对照与明确不做 |
| 17 | [全市场数据供应：插件化与候选源](17-data-source-plugins.md) | **数据源全部插件化**（一个源一个包）+ **候选包清单**（2026-10 逐包核实：版本 / 许可 / 下载量 / ★ **transport 可注入**，并标"代码 / README 声称 / 未查"三档核实等级）+ **三道闸**（transport 可注入 / 依赖重量 / 许可与 ToS）+ ★ **允许插件声明需要 API_KEY 的数据源**：落点是 config 的 `role('credential-ref')` **引用名字段** + 宿主**已有的凭据缝**（`@deepseek-ai/dsh-credentials` / `-local`：`resolve` 拿值 / `describe` 永不返回值 / `<owner>/<id>` 记录，含两条必须照抄的诚实条款）+ **值与出站的关系**（核心**不可能**统一注入鉴权：POST / HMAC 签名 / socket 三类反例 ⇒ 推荐"调用点解析" + 三条先例约束）+ 现状六条缺口与接入顺序 |
| 21 | [预测市场数据源怎么接入](21-prediction-venues.md) | **预测市场 = `prediction` 家族 + `prediction` 资产类别**,沿用 `catalog`/`history`/`snapshot`/`detail` 四个切面;outcome 身份与概率语义、catalog 的 top-N、fidelity 必须细于周期、结算只做展示数据;★ **聚合器命名空间**:ccxt 注册的 venue 一律 `ccxt.<exchange>`,venue id 是公共身份、上游 id 只在 provider 内部 |
| 20 | [日志与遥测](20-observability.md) | **复用宿主 `ctx.logger` 与可选 `ctx.otel`**：三层（logger / 结构化事件 / 只读快照）、文件与保留、`ctx.investTelemetry` 窄面、脱敏边界、失败纪律，以及与 `session.log` / `audit.jsonl` 的分工 |
| 22 | [A 股数据覆盖与 provider 路线图](22-data-coverage-roadmap.md) | **面够用、缺的是填面的人**:13 个 provider 的现状矩阵、六个数据面各自能装什么、15 层覆盖对照、按改动半径分的 A/B/C/D 四档、provider 短名单与负清单、落地三批次；★ **`dataset` 面已落地却零数据 provider**（写本文时；现为首页 10 张真卡 + 0 占位） |
| 23 | [把 dsh-stock-market 迁进 dsh-invest](23-stock-market-migration.md) | 参考插件 4 源 / 57 接口 / 9 工具 / 右侧栏的**落点矩阵**：哪些进 venue、哪些进 `dataset`、哪些进 action、哪些不迁；新建/扩展包清单、核心要补的 8 个缺口（4k 结果截断、dataset 读接缝、GBK/字节上限……）、批次与核实边界 |
| 28 | [CCXT Pro 实时通道](28-ccxt-realtime-channels.md) | 公开 8 / 私有 4 个通道、`credentialRef` 授权轴、`ccxt.pro` 与 `wsProxy` 两条硬口径、失败回退 |
| 24 | [workbench 的插件页（设计稿）](24-workbench-plugin-page.md) | **无卡片**的插件页/管理面设计：插件页只做总览 + 深链，`投资 → 设置 → 数据源` 做分组管理（七组分类、行状态、搜索/筛选/批量/行内配置）；附宿主平铺列表的硬约束、文案改写与 M1–M4 里程碑；**M1 已落地**（无卡片总览、16 个行页、文案与预览图），M2–M4 待做 |
| ★ | [基础设施缺口分析 · 对照 `dsh-context`](../infrastructure-gaps-vs-dsh-context.md) | **逐条结清账**：哪些旧缺口已结清、今天真正开着的是哪几条、每条的决定归属在哪 |
| ★ | [基础设施缺口分析 · 对照 `DSH-better-sidebar`](../infrastructure-gaps-vs-dsh-better-sidebar.md) | **工具链与工程基础设施**：类型产物、真机挂载车道、发布链策略、命令面、门禁链顺序 |
| ★ | [新增市场实现指南](../market/README.md) | **市场/venue 的落地手册**：数据层、图表接线、自选、测试、批量子 agent 任务拆分 |

> 跨篇引用的 `D-xx` / `U-xx` 是**稳定锚点**，不是单独的一份台账：裁定与待裁项就写在
> 自己的主题篇里（例如 `15-cache-and-architecture.md#d-17`、`08-engineering.md#u-07`）。
> 新增引用时直接链到那一节，不再维护编号总表。（原来的 `09-decisions.md` 已按此原则并入各篇。）


这两份**是台账，不是真源**（真源是 01–17 + [`COMPATIBILITY.md`](../../COMPATIBILITY.md)）；
它们回答的是「我们相对某个成熟插件还差什么」，结论会随两边版本漂，读时注意各自文首的复核时间。

本目录之外还有三份仓库级文档，它们**不进 npm 包**、也不属于 01–12 的编号序列：

| 文档 | 回答什么 |
|---|---|
| [`AGENTS.md`](../../AGENTS.md) | **改代码前的约定**：三条验证链的分工、服务注入判据、二次挂载守卫、i18n、设置、数据态、样式、注释、开发闭环 |
| [`COMPATIBILITY.md`](../../COMPATIBILITY.md) | **与宿主的边界**：准入门禁、`dsh.client.inject` 语义、路由的 locale 协议、席位契约、配置，以及**已接受的限制**（刻意的，不是待办） |
| [`CONTRIBUTING.md`](../../CONTRIBUTING.md) | 环境与命令、三条容易踩的约定、闸门与退出码、发布流程 |

> **读完 01 就该读 11。** 11 是修正稿：它推翻了 01 早期那张生命周期图
> （把回测画成横切、把 AI 引擎与回测画成并列），冲突时以 11 为准。
>
> **动手前先读 09 与 08**（`AGENTS.md` 也这么写）：09 是结论，08 是勘误 + 反模式。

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
