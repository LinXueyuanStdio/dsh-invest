<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/packages/dsh-invest-executor-context/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-executor-context</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-executor-context"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-executor-context?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest-executor-context/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

执行会话的**上下文**页签分为两个视图。

- **调用监控**可看全部历史或单个 Agent、策略。只有一位当前成员时默认选中该成员，多位成员时默认汇总。每个执行会话的调用记录单独保存在自己的 `session.sqlite` 中，解绑后仍可在「全部会话」里找到原有记录。
- **动作目录**展示 invest_action 和 Compose 动作。目录中的调用次数跟随所选时间范围，可从动作详情跳转到对应事件。没有关联成员时默认打开目录，切到监控可以查历史。只有选中具体 Agent 才会请求其客户端目录，其他视图使用宿主目录。

交易动态（权益/盈亏/持仓/委托/成交/待审批）不再单独占页签，而是通过
[`dsh-invest-executor-ui`](../client/dsh-invest-executor-ui/) 的 `registerExecutorTradeSection`
挂进**内置「交易详情」**页，和内置账本共用同一个滚动容器。

本插件不改核心、不占宿主席位；唯一页签通过 `registerExecutorSessionTab` 注入，
核心的 session-ui 负责在页签条里渲染它。

## 运行

```bash
pnpm install
pnpm --filter dsh-invest-executor-context run check:all   # build + typecheck + verify + verify:plugin + test
```

单独注册（不装 workbench 时）：

```bash
dsh plugin --profile web add ./packages/dsh-invest-executor-context
```

`dev:register` 注册的是核心包目录；本插件是独立 bundle，需要单独装或通过
`dsh-invest-workbench` 随组合一起装。

## 交易详情里的交易动态

交易动态位于权益曲线和 KPI 下方、账户账本上方。宽屏并排显示分布与浮动盈亏，窄屏依次排列。

- **待处理**优先提示审批倒计时和未解决的对账差异。审批始终覆盖全部账户。
- **仓位分布与权益构成**共用环形饼图。仓位按标的合并多空持仓的绝对市值，权益按账户统计。
  超过六组时显示前五组，剩余合并为「其他」。点扇区或图例可筛选下方持仓，图表总额和页面 KPI 保持不变。
  多币种时可切换结算币种。缺少估值、计价币种不一致或权益含负数时，相应图表不显示占比。
- **持仓浮动盈亏**按盈利、亏损、持平统计笔数，汇总盈利和亏损，并以零为中线展示绝对盈亏最大的五笔。
- **持仓列表**按币种分组，可按市值或盈亏降序排列。默认显示六笔，展开单行可查看交易所提供的只读明细。
- **挂单与最近成交**有记录时显示。会话时钟和连接信息收在可展开的会话状态里。

### 上下文页签

- **Compose 动作卡**：直接读 `ExecutorSessionView.actions`（spec 的 `compose.actions()`
  UI action list，保留每个 executor 的 variant）。按 executor 分组、compose 级最后；
  可按动作名、账户或插件搜索，显示可用数、风险类、owner，展开看 `inputSchema`、capabilities 与 target。
- **invest_action 目录卡**：紧凑列表 + 行内展开，宿主 `broker.manifest()` 的只读镜像（与 `list_actions` /
  `view_action` 同一份数据），平铺不按前缀分组，支持名称/标题搜索（Escape 清空）、宿主/客户端筛选与
  名称/调用次数/执行侧排序，卡头显示 `命中/总数`；每行带调用次数，展开详情可反向筛选动作事件。
  展开给定义、参数表、按需 JSON、示例与复制调用。`executor.list_sessions/read_snapshot/list_actions/submit`
  等工具就在这条清单里。不在界面里执行。
- **调用概览卡**：调用数、成功率、平均耗时、P95；带上一窗口 delta、口径 tooltip，点调用/成功率可筛动作事件。
- **调用趋势卡**：支持 12、16、24、48 个时间段。蓝色表示成功，橙色表示异常。悬停或聚焦可查看时间、调用次数、异常次数和耗时。
- **数据统计卡**：执行器可用性、调用结果（ok/rejected/failed）、动作构成三组环形图；
  可用性饼按执行器分段、图例共用同一组 key，hover 能真正联动；动作颜色按名字稳定分配，排序不换色。
- **耗时统计卡**：按动作聚合所选范围内的全部调用（超过 6 个动作合并「其他动作」）的环形图，
  中心是总耗时；图例给每个动作的占比、总耗时、次数与平均耗时。支持按总耗时/平均/次数/名称排序、
  hover 跨卡高亮、点环段或图例把下面的「动作事件」筛到该动作，hover 有边界避让的浮动 tooltip。
  自绘 SVG，不引 ECharts；下方还有 16 个时间桶的时间轴（按调用次数），跟首末时间一起看分布。
- **时间范围**：页头右上「全部 / 30 分钟 / 5 分钟」限定调用概览、趋势、耗时、调用结果、目录调用次数和事件列表。执行器可用性与动作目录构成仍展示当前能力。切换范围后事件回到最新页。
- **列表窗口**：动作事件按滚动位置只渲染窗口内的行，上下用 spacer 撑高；方向键、PageUp/Down、Home/End 在行间移动，Tab 只停在当前行。窗口内置滚动锚点、测量与焦点恢复。
- **事件检索/分组**：在所选会话和时间范围内，按调用方 ID、动作、参数键名、提交的动作名或错误码做不区分大小写的子串搜索。可以同时限定动作名和调用结果。点击耗时图例或环段会保留已有的关键词和结果条件。结果按钮显示当前搜索和动作范围内各结果的总数。列表按天分组。
- **卡片状态**：目录、数据统计、耗时统计、动作事件各自显示 loading / failed / retry；失败不再只由页面级 banner 承担。
- **卡片操作**：动作事件可复制（有已复制反馈）并导出 JSON；页头「清除筛选」一次重置全部筛选、排序与选中。
- **动作事件卡**显示 Agent 的 `invest_action` 和策略通过 REST、CLI、WS 发起的执行器调用。窄屏的 A 和 S 分别代表 Agent 和策略，展开可查看完整调用方、动作名和错误码。策略事件只保留诊断字段、参数键名和提交的动作名，不保留交易参数和消息正文。提交成功表示已入队，成交以交易详情为准。
- **记录范围**按调用开始时的绑定归档。明确指向其他执行会话的 Agent 请求不混入当前会话。调用内容只保留时间、调用方、动作、结果、耗时、错误码、参数键名和提交的动作名。历史记录不含工具参数值或返回正文。
- **翻页**每页 100 条，按调用写入序号倒序排列。「更早」「较新」仅切换动作事件列表。查看历史时暂停列表轮询，统计继续独立刷新。「回到最新」恢复列表轮询。先筛选全部匹配事件，再按序号分页。更改筛选时回到匹配结果的第一页。复制和导出只作用于当前页。


## 数据来源

| 数据 | 来源 |
|---|---|
| 会话状态、时钟、执行器、账户、委托、成交、持仓、审批、对账 | `ExecutorSessionView`（session-ui 每次轮询传进页签） |
| 权益 / 盈亏 / 持仓市值的可靠读数 | 宿主读到的 `stats`（`SessionShellProps.tradeStats` → 页签的 `stats`），缺席时回退 `portfolio.byAccount` |
| `invest_action` 目录 | `GET /dsh-invest/action-catalog?sessionId=`（宿主 `broker.manifest()`；无 session 时 host-only） |
| 全量调用统计 | GET /dsh-invest/action-traces?executorSessionId=…&view=stats&range=all，支持同样的调用方筛选，range 可选 all、5m、30m。返回概览、上一窗口、动作汇总和最多 48 个时间桶 |
| 调用事件 | `GET /dsh-invest/action-traces?executorSessionId=…&range=all&limit=100`，可选 `sessionId` 或 `strategySessionId`，事件列表支持组合 `search`、`action` 和 `outcome`（`ok`、`rejected`、`failed`）。将 `nextBeforeSeq` 作为 `beforeSeq` 查更早记录，或将 `nextAfterSeq` 作为 `afterSeq` 查较新记录。游标不含边界，单页上限 200 条 |

交易动态不轮询、不请求、不写存储；上下文页签只在激活时取数，统计和最新事件每 5 秒轮询，
卸下即停。按执行会话和调用来源保留筛选条件，刷新页面后重置。

## 语言与样式

- 文案在 `src/client/i18nZh.ts` / `i18nEn.ts`（key 以 `executor.dynamics.` /
  `executor.actions.` 开头），
  随宿主的 `ctx.locale`；语言服务缺席时回退本地字典（英文）。页签标题在语言切换时
  重注册，组件身份不变（筛选状态不会丢）；交易详情区块不随语言重挂。
- 样式全部以 `.dsh-invest-executor-context` 开头，根是 `container-type: inline-size`
  容器；响应式只用 `@container`，`@media` 只用于 `prefers-reduced-motion`。
- 卡片图标是内联的 Lucide 路径（ISC，见 `THIRD-PARTY-NOTICES.md`），不引入运行时图标依赖。

## 已知限制

- KPI 的「持仓市值」与「盈亏」依赖宿主汇总；只装核心、没有 trading 汇总路由时显示 `—`。
- 多币种不做汇率折算，也不展示合并总额 —— 这是刻意的。
- 最多显示 4 笔挂单和 3 笔最近成交，完整列表在「订单历史」和「成交历史」页。
- 只保存启用持久化之后的调用。宿主异常退出时，最后一批尚未提交的诊断记录可能丢失。
