# Executor Session 精简重设计

Status: accepted
Date: 2026-11-25
Design: `docs/invest/next.html`（v3）

## 问题

v2 有 23 组 / 97 类事件：多 agent 被做成 binding/role/capability 组织，paused 变成半个运行态，
approval 被做成 agent 参与模型，reconcile 有 disposition/assigned，action 有队列与组合拆腿。
同一件事有四种说法。

判据：凡是不能从「谁在什么时候把什么交给会话」直接回答的概念，都不进这一版。

## 裁定

- **七个概念**：ExecutorSession、Compose、N 个平等 AgentSession、Executor/Account、Subscription、
  Approval policy、Reconcile policy。
- **生命周期**：`created → running → stopped`；`running → failed`。没有 paused/resumed/closing/closed。
  stop 是命令：停调度、关订阅、撤单、撤回未决审批、终局对账，写 `session/stopped`；之后只有 title，
  迟到成交忽略。要再跑就新开 session。
- **多 agent**：没有 binding/role/capability/priority/primary/observer/specialist；身份就是 `agentSessionId`。
- **订阅**：复用 mux 的 17 个内建 kind（`shared/mux/wire.ts` 的 `KIND_IDS`）+ 各自 key。
  market 8 个、private 4 个、dataset、detail、quotes、exec-view、exec-journal。
  agent 用 `action/call{name:'subscribe', args:{kind,key}}` 声明；订阅表从 action 投影。
  不订阅不推送；多个订阅者各收一份；dataset 目录由 provider 动态注册。
- **审批**：Approval policy。`approval/request` + `decided{by:'policy'|'human'|'timeout', policyVersion}` + `withdrawn`；
  只记 policyId/policyVersion，实现细节不落日志。
- **对账**：账户侧；`drift{policyId, decision}` + `resolved{decision, policyId, outstanding?}`；
  没有 disposition/assigned。agent 想知道就订阅 `exec-journal`。
- **注入**：prepared → sent → delivered / failed；没有队列/TTL/purpose。离线直接 failed。

## 删除

binding、role、capability、priority、primary/observer/specialist、routing policy、decide/aware、
`link/agent-updated|promoted|replaced`、`step/*`、`action/queued|routed`、`session/settled`、
`approval/extended`、`agent/unavailable|reachable`、`inject/purpose|queued|expired|superseded|reassigned`、
`reconcile/disposition|assigned`、`order/submitted|expired|reconciled`、paused/resumed/closing/closed。

## 结果

22 组 / 69 类事件，14 张图，26 张表；见 `docs/invest/next.html`。

## 不在范围

默认广播、agent 健康探活、审批工作流步骤、结算窗口、action 排队、组合拆腿、对账派单。

## 难回头的决定

- **stopped 后忽略迟到成交**：要改只能新增显式「重新打开」流程，不能复活会话。
- **没有默认推送**：订阅必须显式；以后要广播只能新增订阅，不能偷偷加 routing。
- **订阅复用 mux kind + key**：不新增 topic 命名空间；页面/请求 id 不进 key。

## 补充（2026-11-27）

- **订单/成交实体归执行器**：会话层只校验身份与去重字段（`order/*` 的 `clientOrderId` + `status`；
  `fill/fill` 的 `fillId` + `orderId` + `qty` + `price` + `source`），其余键原样透传。现货/合约、
  不同交易所的订单结构、手续费/返佣/资金费、以及 `order/unknown` 的收口都由执行器定义；执行器自己的
  账本与资金费游标走 `plugin:<name>` 记录（`ignorable: true`），不新增会话级事件。
- **订阅随恢复重开**：running 会话恢复时按投影里 `status: open` 的订阅重新 open 上游，沿用日志里的
  `subscriptionId`；不重写 `action/call`，失败只 warn。
