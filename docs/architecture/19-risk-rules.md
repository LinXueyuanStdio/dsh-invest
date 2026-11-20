# 19 · 风控规则：由规则说了算

> 2026-10-21 修订：**规则拥有硬上限与审批收口**。不再有恒在链上的 `core:limits`，
> 也不再把「谁回答 ask」写死成订单门的行为。规则 id 选中的那一个规则就是全部策略。
>
> 与 [18](./18-domain-relations.md) 的关系：18 定义 Strategy / Executor Session / Account 的含义；
> 本篇只定义下单风险。冲突时实体含义以 18 为准，风险语义以本篇为准。

---

## 1 · 一个规则，一份配置

```
Strategy.riskRuleId        → 选中的规则
Strategy.riskRuleConfig    → { limits, ...规则自己的字段 }
Executor Session.riskRuleConfigSnapshot → 创建时冻结的整份配置
```

- **账户不再携带 `limits`**。账户是资金/权限边界（外部世界），不是风险策略。
- 硬上限（单笔/每日/持仓/白名单/回撤/滑点…）是 `riskRuleConfig.limits` 的一部分。
- `RiskRule` 的 `evaluate(input, config)` 自己决定怎么用这份配置；核心只提供
  `checkRiskLimits(input, limits)` 作为可复用的实现，不自动套在任何规则外面。
- 插件可以在 config 里放自己的字段（例如审查策略），核心原样冻结、原样传给规则。

内置两条规则：

| id | requiresHuman | 行为 |
|---|---|---|
| `full-access` | `false` | 执行 `config.limits`；不额外问人 |
| `human-approval` | `true` | 执行 `config.limits`；通过后每单走一次人批 |

`requiresHuman` 只给 HTTP/UI 的待审批队列和 live 启动提示用；agent 回合内的
审批由规则自己通过 `resolveAsk` 收口。

## 2 · ask 由规则收口

`evaluate` 返回 `allow | deny | ask`。返回 `ask` 时，订单门调用规则的
`resolveAsk(input, config, context)`，由规则决定：

- `context.approval`：HTTP/UI 队列已经给出的结论（`allowed-once` / `rejected` / `unavailable`）；
- `context.approve(request)`：agent 回合内请求一次人批，返回同样的结论。

内置 `human-approval` 的默认实现是：有预置结论就用；否则调用 `context.approve`。
它请求的 `RiskApprovalRequest` 带 `header / question / detail / approveLabel /
rejectLabel / fallback`，宿主审批桥负责：

1. 优先 `ctx.userQuestions.ask()`——也就是宿主 `ask_user_question` 的同一个面板；
2. 没有 answerer（`NO_PROVIDER`）且 `fallback !== 'deny'` 时回退 `ctx.approval`；
3. 用户取消、乱答、多选、自由文本、`DELEGATED_CALLER`、无 live agent、无 UI
   → `unavailable` / `rejected`，**绝不放行**；
4. 问题请求带 `AbortSignal`，用户停止回合时问题一起撤回。

规则没有 `resolveAsk` 却返回 `ask` → 订单门 fail closed（`approval-unavailable`）。
插件可以完全自定义收口：调 LLM 审查、调自己的 UI、或直接 deny。

## 3 · 订单门只做三件事

1. 前置：Executor Session 状态 / kill switch / 账户可用性；
2. 调 `rule.evaluate(input, config)`；`deny` 短路；
3. `ask` 时调 `rule.resolveAsk(...)`；`allow` 才写 intent、发单、落账。

订单门**不按规则 id 分支**，也不再自动叠加任何规则。规则超时/抛错 → `deny`。

## 4 · 配置从哪来

- 向导第 ④ 步：选规则 + 填 `limits`，写进 `Strategy.riskRuleConfig`。
- 管理面的快速建策略：同样写 `riskRuleConfig`（硬上限与白名单）。
- Executor Session 创建时冻结整份 config；启动时只校验规则是否还在注册表。
- 运行中插件卸载规则：已有 Executor Session 继续用冻结的规则实例（版本问题记录在案）；
  新 Executor Session 找不到 → `risk-rule-missing`，由用户显式决定是否降级。

## 5 · 插件与自动审查

- 插件通过 `ctx.investRiskRules.register(rule)` 注册；`GET /trading/risk-rules` /
  `risk.list` 读同一份注册表，带 `requiresHuman` / `timeoutMs` / `label`。
- 核心**不内置** LLM 审查。应用层插件可以实现 `auto-review`：
  - 在自己的 config 里放 review 策略；
  - `evaluate` 调审查，必要时返回 `ask`；
  - `resolveAsk` 用 `context.approve`（或直接 deny）收口。
- 插件配置字段由插件自己解释；核心只保证整份冻结、原样传递。

## 6 · 明确不做

- 不做多选规则：一个策略一条规则。
- 不做 allow-always / 记住授权：人批一次就是一单。
- 不在账户上存 limits，不再有隐式 `core:limits`。
- 不让规则绕过订单门的 intent/journal 写入；规则只产出判定与审批请求。
