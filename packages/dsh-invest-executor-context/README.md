# dsh-invest-executor-context

**交易动态 + 动作**：执行会话（executor session）里的两个页签。动作页签是一组**能力卡片**：Compose / 目录 / 数据统计 / 耗时统计 / 上下文事件；卡片头带 Lucide 线性图标，卡片内是紧凑列表；卡片 `max-height: 560px`，卡体内部滚动。交易动态把
`session.v1.jsonl` 的事件流、组合读数、持仓、委托与待审批读成一张仪表盘 —— 先看
「发生了什么」，再看「现在有什么」；动作页签回答「这台机器现在能做什么」：本会话
Compose 动作、`invest_action` 目录与定义、本会话 ready 的客户端动作与最近调用痕迹。

本插件不改核心、不占宿主席位：页签通过
[`dsh-invest-executor-ui`](../dsh-invest-executor-ui/) 的 `registerExecutorSessionTab`
注入，核心的 session-ui 负责在页签条里渲染它。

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

## 页面

- **状态条**：会话状态（运行 / 暂停 / 停止 / 失败）、时钟（状态、周期种类、下次时间、
  上次触发原因）、读到的 `asOfSeq`、执行器健康点、账户数与 Agent 会话绑定状态。
- **KPI 四格**：组合权益、未实现盈亏（含今日）、持仓市值、待处理（挂单 + 待审批）。
  **多币种账户不合并**：四格显示「多币种」，每个币种的读数在权益构成卡里各自成组；
  读不到的字段画 `—`，绝不用 0 冒充。
- **交易流**：`activity` 事件流里与交易有关的事件（动作、委托、成交、风控、交易所
  调用、对账、会话生命周期、错误）按时间新到旧、按本地日期分组。每行有语气点、
  账户/模式/actor/来源 chip、金额与方向；可以按「全部 / 委托 / 成交 / 动作」筛选，
  每次 24 行，「显示更早」逐页追加。没有事件流时回退收件箱 + 委托 + 成交。
- **权益构成**：单币种画堆叠条 + 图例（金额与占比），优先用持仓市值、没有时退回权益；
  多币种只给说明，不做跨币种求和。
- **持仓**：按市值降序，标的多空方向、数量、均价、市值与未实现盈亏。
- **待处理**：未决策的审批（带倒计时与超时态）、未终结的委托、对账漂移/失败。
  审批**从不**按账户筛选 —— 与核心的 `pendingApprovalOf` 同一条不变量。

### 动作页签

- **Compose 动作卡**：直接读 `ExecutorSessionView.actions`（spec 的 `compose.actions()`
  UI action list，保留每个 executor 的 variant）。按 executor 分组、compose 级最后；
  显示可用数、风险类、owner，展开看 `inputSchema`、capabilities 与 target。
- **invest_action 目录卡**：紧凑列表 + 行内展开，宿主 `broker.manifest()` 的只读镜像（与 `list_actions` /
  `view_action` 同一份数据），平铺不按前缀分组，支持名称/标题搜索（Escape 清空）、宿主/客户端筛选与
  名称/调用次数/执行侧排序，卡头显示 `命中/总数`；每行带调用次数，展开详情可反向筛选动作事件。
  展开给定义、参数表、按需 JSON、示例与复制调用。`executor.sessions/snapshot/actions/submit`
  等工具就在这条清单里。不在界面里执行。
- **数据统计卡**：执行器可用性、调用结果（ok/rejected/failed）、动作构成三组环形图；
  可用性饼按执行器分段、图例共用同一组 key，hover 能真正联动；动作颜色按名字稳定分配，排序不换色。
- **耗时统计卡**：按动作聚合最近调用（超过 6 个动作合并「其他动作」）的环形图，
  中心是总耗时；图例给每个动作的占比、总耗时、次数与平均耗时。支持按总耗时/平均/次数/名称排序、
  hover 跨卡高亮、点环段或图例把下面的「动作事件」筛到该动作，hover 有边界避让的浮动 tooltip。
  自绘 SVG，不引 ECharts；下方还有 16 个时间桶的时间轴（按调用次数），跟首末时间一起看分布。
- **时间范围**：页头右上「全部 / 30 分钟 / 5 分钟」同时约束数据统计、耗时统计与动作事件。
- **列表窗口**：动作事件/上下文事件按滚动位置只渲染窗口内的行，上下用 spacer 撑高；方向键、PageUp/Down、Home/End 在行间移动，Tab 只停在当前行。
- **卡片状态**：目录、数据统计、耗时统计、动作事件各自显示 loading / failed / retry；失败不再只由页面级 banner 承担。
- **动作事件卡**：列最近的 `invest_action` 调用，表头右侧直接放「全部/异常」筛选和复制按钮；
  每行「时间 + 结果印章 + 动作名 + 参数摘要（敏感键脱敏、限长）+ 耗时」，展开看参数键与完整摘要；
  不再有底部说明文字。动作筛选来自耗时图，可一键清除。痕迹每 5 秒轮询，只留脱敏、限长的参数摘要，
  不落盘；宿主重启即清空。
- **上下文事件卡**：真正的 executor session 事件流（`view.activity`），按「全部 / 动作 / 交易 / 系统」
  过滤（带分类计数），行内是时间、事件图标、事件名、标的/动作/错误码；新到旧，并受页头时间范围约束。
  动作类事件可点行（或 Enter/Space）定位到动作事件卡。

信息层级参考 `references/dsh-context`（`5475fe69`）的 Context 仪表盘：KPI 行 +
卡片栅格 + 堆叠条/图例。边界不同：那边的数据来自宿主 token 计量，本插件只读
`ExecutorSessionView` 与宿主补的账户汇总，不自己取数。

## 数据来源

| 数据 | 来源 |
|---|---|
| 会话状态、时钟、执行器、账户、委托、成交、持仓、审批、对账、事件流 | `ExecutorSessionView`（session-ui 每次轮询传进页签） |
| 权益 / 盈亏 / 持仓市值的可靠读数 | 宿主读到的 `stats`（`SessionShellProps.tradeStats` → 页签的 `stats`），缺席时回退 `portfolio.byAccount` |
| `invest_action` 目录 | `GET /dsh-invest/action-catalog?sessionId=`（宿主 `broker.manifest()`；无 session 时 host-only） |
| 最近调用痕迹 | `GET /dsh-invest/action-traces?sessionId=&limit=`（进程内有界环，容量 200） |

交易动态不轮询、不请求、不写存储；动作页签只在激活时取数，痕迹每 5 秒轮询，
卸下即停。筛选与分页是组件本地视觉态，切页签即重置。

## 语言与样式

- 文案在 `src/client/i18nZh.ts` / `i18nEn.ts`（key 以 `executor.dynamics.` /
  `executor.actions.` 开头），
  随宿主的 `ctx.locale`；语言服务缺席时回退本地字典（英文）。页签标题在语言切换时
  重注册，组件身份不变（筛选状态不会丢）。
- 样式全部以 `.dsh-invest-executor-context` 开头，根是 `container-type: inline-size`
  容器；响应式只用 `@container`，`@media` 只用于 `prefers-reduced-motion`。
- 卡片图标是内联的 Lucide 路径（ISC，见 `THIRD-PARTY-NOTICES.md`），不引入运行时图标依赖。

## 已知限制

- KPI 的「持仓市值」与「盈亏」依赖宿主汇总；只装核心、没有 trading 汇总路由时显示 `—`。
- 交易流只收交易事件；`market/bar`、`clock/tick`、`step/*` 留在轨迹页，避免两页重复。
- 多币种不做汇率折算，也不展示合并总额 —— 这是刻意的。
- 待处理卡只列前 4 笔未终结委托，完整列表在「订单历史」页。
- 调用痕迹只在内存里，宿主重启就清空；没有历史查询，也不落盘。
- 动作页签的动作事件卡只描述执行会话**绑定的** agent 会话；从别的对话打开旧执行会话时，
  它显示的是绑定会话的状态，不是眼前页面的。
