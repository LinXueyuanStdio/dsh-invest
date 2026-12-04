# Executor Session §14 场景：用户故事与验收

`docs/invest/next.html` §14（表 19–23）的 37 个 case 逐条落成用户故事。可执行部分是
**真实执行器栈的端到端验收**（JSONL 日志 / service 闸门 / host / loop / adapter / 投影 /
注入投递 / 对账），只把交易所、时钟、agent 进程换成替身：

```bash
pnpm --filter dsh-invest exec vitest run tests/host/scenarios/executor-scenarios.spec.ts
```

页面层的轨迹分组（F12）由 `e2e/packages/executor-session/20-executor-trajectory.spec.ts` 覆盖；其余 case
不是「点页面」能观察到的行为（崩溃、重启、对账、审批裁决都在宿主侧），页面只读投影，
所以没有把它们写成 Playwright 点击。

## 14.1 主路径

### C1 没订阅，信号留痕
- **作为** 一个没订阅任何数据的 agent，**当** 我收到一条已 fired 的信号，**那么** 日志写
  `trigger/closed{outcome:'no-agent'}`，不创建 inject。
- 验证：`C1 / F3 没订阅：信号留痕为 no-agent，不创建 inject`

### C2 订阅 bars，信号投递
- **作为** 订阅了 `bars` 的 agent，**当** 上游来一帧，**那么** 每个订阅者收到一条
  `inject/prepared → sent → delivered`，正文带 kind。
- 验证：`C2 订阅 bars：一帧只生成一条 inject，四态齐全并交到 agent`

### C3 两个 agent 订阅同一个 kind + key
- **作为** 第二个 agent，**当** 我和另一个 agent 订阅同一个 key，**那么** 各收一条独立
  inject（各自 messageId），不共享投递状态。
- 验证：`C3 / F4 / F10 两个 agent 订阅同一 key：各收一份，归因各写各的`

### C4 agent 离线
- **作为** 一个离线的 agent，**当** 我的订阅来帧，**那么** 写 `inject/failed{reason:'offline'}`，
  不排队、不探活。
- 验证：`C4 / F9 agent 离线：写 inject/failed{offline}，不排队`

### C5 stopped 后下单
- **作为** 已停止会话里的 agent，**当** 我再提交 action，**那么** 宿主拒绝，日志不变。
- 验证：`C5 stopped 后不再接 action，也不写日志`

### C6 stop 的写集合
- **作为** 人，**当** 我 stop 一个还有挂单的会话，**那么** 先撤单、再终局对账，最后写
  `session/stopped`。
- 验证：`C6 / F1 / F11 stop：撤挂单、终局对账、session/stopped 最后一条`

### M1 订阅执行事件
- **作为** agent，**当** 我订阅 `dsh-invest:session-execution-events`（`params:{sessionId, accountId?}`），
  **那么** 本会话的 `order/partial|filled|canceled|rejected|unknown|adopted` 与 `fill/fill`
  变成 100ms 合并后的一条提示：只带身份/归属/状态，不含量价费；不补历史。
- **实现**：append 成功后即时通知 dataset；没有归属的事件只进会话级订阅；
  对账采纳的外部单带 `executorId/accountId`。
- 验证：`M1 执行事件：成交合并成一条 fill 提示，intent/ack 不产生提示`、
  `M1 账户过滤、无回放与 adopted 归因`、`M1 缺失会话静默；stop 后不再提示`

### M2 退订
- **作为** agent，**当** 我用 `unsubscribe{subscriptionId}` 退订，**那么** 下一条不再投递；
  订阅状态只从 action 投影，不写独立事件。
- 验证：`M2 退订后下一条不再投递，订阅表仍是 action 的投影`

## 14.2 人与审批策略

### H1 人直接下单
- **作为** 人，**当** 我用带 `requestId` 的 human action 下单，**那么** 日志是
  `risk/assess{allow}` → `order/intent` → 成交；`requestId` 原样落盘。
- 验证：`H1 人直接下单：risk/assess → order/intent → fill，requestId 不代替 actionId`
- 注：`requestId` 目前**不做幂等去重**（compose 只按 `actionId` 去重）；这是实现与
  §14 H1「requestId 幂等」的差异，未在本次改成自动去重。

### H2 策略审批通过
- **作为** 审批策略，**当** 风控返回 ask 且我批准，**那么** 写
  `approval/request`、`decided{by:'policy'}`，重过风控后下单。
- 验证：`H2 策略审批通过：request → decided{policy} → 重过风控 → 下单`

### H3 审批被策略拒绝
- **作为** 审批策略，**当** 我拒绝，**那么** 写 `decided{rejected,policy}`，零 venue 调用，
  订单不落 intent。
- 验证：`H3 审批被策略拒绝：零 venue，decided{rejected,policy} + action result 拒绝`

### H4 人覆盖策略
- **作为** 人，**当** 我在策略之外裁决，**那么** `decided{by:'human'}` 为准，后到裁决不再改。
- 验证：`H4 / F5 人覆盖策略：decided{by:human} 为准，后到裁决不再改`

### H5 审批超时
- **作为** 审批等待者，**当** dueAt 到期，**那么** 写 `decided{by:'timeout'}`，不再等下一次 tick。
- 验证：`H5 审批超时：decided{by:timeout}，不等到下一次 tick`

### H6 下单方撤回
- **作为** stop 的人，**当** stop 时还有未决审批，**那么** 写
  `approval/withdrawn{reason:'stopped'}`；迟到裁决不再落 `decided`。
- 验证：`H6 / F2 撤回：stop 写 withdrawn，迟到裁决不再落 decided`

## 14.3 对账

### R1 交易所多一张单
- **作为** 对账，**当** 交易所有一张本地没有的单，**那么** 写
  `reconcile/drift{decision:'adopt'}` → `order/adopted` → `resolved`。
- 验证：`R1 交易所多出一张单：adopt → order/adopted + resolved`

### R2 差异在容忍内
- **作为** 对账，**当** 本地多一张挂单且策略是 auto-review，**那么** `drift{decision:'ignore'}`
  → `resolved`，不改账本。
- 验证：`R2 余额差在容忍内：ignore → resolved，不改账本`

### R3 外部单超限
- **作为** 风控，**当** 对账策略是 halt，**那么** 先 adopt（让账本等于交易所），再写
  `risk/kill-switch{latched:true}`。
- 验证：`R3 外部单超限：先 adopt 再 halt（risk/kill-switch）`

### R4 差异要人看
- **作为** agent，**当** 差异需要人判断，**那么** `drift{decision:'escalate'}` →
  `resolved{outstanding:true}`。
- 验证：`R4 差异要人看：escalate → resolved{outstanding:true}`

### R5 对账接口失败
- **作为** 对账，**当** 交易所接口失败，**那么** 写 `reconcile/failed{retryable:true}`，
  不 halt，下一轮重试。
- 验证：`R5 对账接口失败：reconcile/failed{retryable:true}，不 halt`

## 14.4 生命周期与崩溃

### L1 停止后迟到成交
- **作为** 已停止的会话，**当** 交易所迟到一条成交，**那么** 忽略，不改账本。
- 验证：`L1 / F7 停止后迟到成交被丢弃，不改账本`

### L2 stop 时有挂单
- **作为** 人，**当** stop 时有挂单，**那么** 撤单 → 终局对账 → `session/stopped` 最后。
- 验证：`L2 / F11 stop 时挂单先撤，终态在最后`

### X1 prepared 后崩溃
- **作为** 重启后的宿主，**当** 日志停在 `inject/prepared`，**那么** 查 inbox：有 messageId
  补 delivered；没有则同 id 重投一次，不生成第二条 prepared。
- 验证：`X1 prepared 崩溃：有 messageId 补 delivered；没有则同 id 重投一次`

### X2 order/intent 后崩溃
- **作为** 重启后的宿主，**当** 日志停在 `order/intent`，**那么** 按 clientOrderId 回查，
  补 ack/fill 或 unknown，绝不重发。
- 验证：`X2 order/intent 崩溃：按 clientOrderId 回查，补状态不重发`

### X3 running 重启
- **作为** 重启后的宿主，**当** 会话还是 running，**那么** 写 recovered → 对账 → 只补最近
  一次到期 tick → armed。
- 验证：`X3 running 重启：recovered → tick{restore} → armed，只补最近一拍`

### X4 stopped 重启
- **作为** 重启后的宿主，**当** 会话已经 stopped，**那么** 不写事件、不对账、不 arm。
- 验证：`X4 stopped 重启：不写事件，不对账、不 arm`

## 14.5 逻辑冲突

| # | 裁决 | 验证 |
|---|---|---|
| F1 | stop 先等在途收口，`stopped` 最后一条 | C6 |
| F2 | stop 时未决审批写 withdrawn | H6 |
| F3 | 没订阅也要留痕，不推送 | C1 |
| F4 | 多订阅者各收一份，重复下单是 agent 自己的责任 | C3 |
| F5 | 一次裁决；人覆盖以 `by:'human'` 为准 | H4 |
| F6 | agent 想看对账就订阅 `exec-journal` | `F6 agent 订阅 exec-journal：对账差异经订阅到达，而不是自动推送` |
| F7 | stopped 后迟到成交忽略 | L1 |
| F8 | 订阅表只从 action 投影，不单独写事件 | M2 |
| F9 | agent 不在线写 failed，不排队 | C4 |
| F10 | 归因靠 agentSessionId | C3 |
| F11 | stop 前撤单 + 终局对账，之后忽略 | C6 / L2 |
| F12 | cycle + 其下的 inject/turn/action 已够；轨迹按轮次分组 | `e2e/packages/executor-session/20-executor-trajectory.spec.ts` |

## 已知差异

- **M1 已实现**：走 dataset `dsh-invest:session-execution-events`（D-73），不再订阅私有 `orders`/`positions`。
- **H1 requestId 不做幂等去重**：重复提交同一个 requestId 会再下一单；`actionId` 仍去重。
- **H3 修复**：重泵曾先跑风控、可能把已驳回的审批绕过；现在驳回/超时 stamp 先于风控复算。
- **R3 修复**：halt 曾只拉闸不 adopt；现在 external-order 先 adopt 再拉闸。
- **C1 修复**：有订阅目标但没有 agent 时必须写 `no-agent`，此前写 `held`。
- **R1 修复**：交易所挂单行的 id 在 `clientOrderId`（OpenOrderView），此前只认 `id`，
  外部单识别不到。
