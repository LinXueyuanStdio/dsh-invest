# dsh-invest-executor-context

**交易动态**：执行会话（executor session）里的一个新页签。它把 `session.v1.jsonl`
的事件流、组合读数、持仓、委托与待审批读成一张仪表盘 —— 先看「发生了什么」，
再看「现在有什么」，而不是再抄一遍轨迹页的原始账本。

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

信息层级参考 `references/dsh-context`（`5475fe69`）的 Context 仪表盘：KPI 行 +
卡片栅格 + 堆叠条/图例。边界不同：那边的数据来自宿主 token 计量，本插件只读
`ExecutorSessionView` 与宿主补的账户汇总，不自己取数。

## 数据来源

| 数据 | 来源 |
|---|---|
| 会话状态、时钟、执行器、账户、委托、成交、持仓、审批、对账、事件流 | `ExecutorSessionView`（session-ui 每次轮询传进页签） |
| 权益 / 盈亏 / 持仓市值的可靠读数 | 宿主读到的 `stats`（`SessionShellProps.tradeStats` → 页签的 `stats`），缺席时回退 `portfolio.byAccount` |

页签不轮询、不请求、不写存储；筛选与分页是组件本地视觉态，切页签即重置。

## 语言与样式

- 文案在 `src/client/i18nZh.ts` / `i18nEn.ts`（key 以 `executor.dynamics.` 开头），
  随宿主的 `ctx.locale`；语言服务缺席时回退本地字典（英文）。页签标题在语言切换时
  重注册，组件身份不变（筛选状态不会丢）。
- 样式全部以 `.dsh-invest-executor-context` 开头，根是 `container-type: inline-size`
  容器；响应式只用 `@container`，`@media` 只用于 `prefers-reduced-motion`。

## 已知限制

- KPI 的「持仓市值」与「盈亏」依赖宿主汇总；只装核心、没有 trading 汇总路由时显示 `—`。
- 交易流只收交易事件；`market/bar`、`clock/tick`、`step/*` 留在轨迹页，避免两页重复。
- 多币种不做汇率折算，也不展示合并总额 —— 这是刻意的。
- 待处理卡只列前 4 笔未终结委托，完整列表在「订单历史」页。
