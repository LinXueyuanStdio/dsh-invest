# 第二阶段：全双工自动交易（paper-first）

> 第一版 MVP 回答的是「agent 能不能在我的图上动手、读懂我画的东西」。
> 第二版回答的是另一件事：**行情、策略、agent、订单、人，能不能在同一个会话里双向地跑起来。**
> 本文先定第二版的形状与里程碑；具体任务级计划在 P0/P1/P2 各自展开。

## 1. 第二版的一句话

**打开一个会话，启用一条策略；行情来了策略能叫醒 agent，agent 能提出订单，风险与
人（或预授权）能批准，paper 账本成交后又能把结果推回策略、agent 和界面 —— 全程
按 session/workspace 隔离，浏览器关掉也在跑，但真钱仍然不碰。**

第二版交付的是**模拟盘（paper）闭环**，不是实盘。实盘（T3）只留 broker 接口与
信任/审计位，等到 paper 的幂等、对账、熔断全部走通之后再接。

## 2. 第一版留下的关键问题

| 第一版现状 | 第二版必须改成 |
|---|---|
| `chart.json` 用 `process.cwd()`（Desktop 下是 home） | 用**当前 agent session 的工作区 path** |
| client shell 是全局单例，ready 不带 workspace | 每个 session 一个 shell/channel 视图，ready 带 `sessionId/workspace/revision` |
| 一个全局 channel 的 `active` | 按 workspace/session 绑定执行体；不跨工作区借用 |
| 只有 `chart.*` 客户端动作 | 增加 `strategy.*` / `trade.*` / `source.*` 动作 |
| 无持久化行情/订单 | `data/` + `.dsh-invest/journal/`，append-only + catalog |
| 无事件/注入 | `EventBus` + 单一准入门 + agent `followup/steer/inject` |
| 无风险/审批/审计 | 订单状态机 + risk gate + approval + audit + kill switch |

### 2.1 工作区根：以 session 为准，不是 registry[0]

正确解析顺序（**只在最后一步才允许回退 cwd**）：

1. **工具调用**：`exec.agent.session.header.cwd`（`ToolRunContext.agent`）。
2. **客户端页面**：`useSession()` 的 `session.header.cwd`；页面在 ready 里报
   `sessionId` 与 `workspace`。
3. **宿主 HTTP**：请求带 `x-dsh-invest-session`，用 `ctx.sessions.get(id).header.cwd`；
   或对已有 `workspace` 用 `ctx.workspaceRegistry.resolveByPath(cwd)` 取 canonical path。
4. `ctx.workspaceRegistry` 只用于「项目目录/标题/顺序」与 canonical 校验，**不是**
   「当前会话是哪个」的替身。
5. 只有 session/workspace 都拿不到才回退 `process.cwd()`，并大声告警。

同一 session 的 `chart.json`、`data/`、`journal/`、`state/` 全部落在该 workspace 下；
不同 session 即使同时开着，也各自读写自己的目录。同一 workspace 同时只允许一个
客户端执行体（后连接者接管，旧页面 `superseded`）。

## 3. 全双工到底指哪几条通道

“全双工”不是“WebSocket 能双向发消息”，而是**四类参与者都能主动发起**，且每条主动
发起都经过同一套 session/workspace 与准入规则。

| 通道 | 主动方 | 典型事件 | 落点 |
|---|---|---|---|
| 市场 → 引擎 | 上游 source | `bar.close` / `trade` / `book` / `order` / `account` | EventBus / journal |
| 引擎 → agent | 策略/引擎 | `prompt.submit`（signal、风险、成交、数据降级） | `agent.followup/steer/inject` |
| agent → 引擎 | agent | `invest_action`（图表、策略、订单、查询） | ActionBroker → 对应执行体 |
| 引擎 → 市场 | 订单网关 | `order.submit` / `cancel` | Broker 插件（第二版只有 paper） |
| 人/UI ↔ 引擎 | 用户 | 确认/拒绝、启停策略、kill switch、画线 | 客户端动作 + UI 事件 |
| 外部/CLI ↔ 引擎 | 脚本/运维 | 只读查询、审批、kill | `/v1`（只读优先） |

四条不能破的规则：

1. **一个 session 只写自己的 workspace。** 任何跨 session 的 action/order/event 都是 bug。
2. **一个 workspace 只有一个客户端执行体。** 多标签页后到者接管，旧的转只读。
3. **所有注入只走一道准入门。** 策略、UI、外部事件都不能直接调 `agent.followup`。
4. **所有订单只走一道订单门。** 策略和 agent 只产生 `OrderIntent`，不能直接碰 broker。

## 4. 架构全景

```text
上游交易所 / 数据源（N 条 WS/REST）
        │
        ▼
┌─────────────────────┐
│ investSources       │  source actor: idle→dialing→handshaking→ready⇄degraded→reconnecting
│ 能力清单 / 限速 / 心跳│  归一化事件 + seq + gap/degraded
└─────────┬───────────┘
          │ events
          ▼
┌─────────────────────┐     append      ┌──────────────────────┐
│ EventBus / Journal  │───────────────▶│ <workspace>/data/     │
│  per workspace seq  │                 │ bars / events / ...   │
└─────────┬───────────┘                 └──────────────────────┘
          │
          ▼
┌─────────────────────┐
│ investStrategies    │  纯策略:onEvent(event, ctx) → Intent[]
│  per workspace      │  generation / shadow / 时间预算 / 热重载
└─────────┬───────────┘
          │ Intent (prompt.submit | order.propose | notify)
          ▼
┌─────────────────────────────────────────────────────────────┐
│ 准入门 Admission（唯一门）                                   │
│ route / ttl / priority / coalesce / idempotency / budget    │
│ 拒绝原因: stale_generation · ttl_expired · rate_limited ... │
└───────┬───────────────────────────────┬─────────────────────┘
        │ prompt                        │ order
        ▼                               ▼
┌─────────────────────┐        ┌─────────────────────────────┐
│ PromptBridge        │        │ OrderGateway                │
│ agent.followup/     │        │ risk → approval → broker    │
│ steer/inject        │        │ unknown → reconcile          │
└─────────┬───────────┘        └──────────────┬──────────────┘
          │                                   │
          ▼                                   ▼
┌─────────────────────┐        ┌─────────────────────────────┐
│ AgentSession        │        │ Broker 插件 (paper / live)   │
│ sessionId+workspace │        │ idempotencyKey / fills       │
│ invest_action       │        └──────────────┬──────────────┘
└─────────┬───────────┘                       │ fills
          │ ActionBroker                      ▼
          │ host: order/backtest      ┌─────────────────────┐
          │ client: chart             │ Ledger / Positions  │
          ▼                           │ PnL / Audit         │
┌─────────────────────┐               └──────────┬──────────┘
│ 客户端页面           │◀──── events ────────────┘
│ chart / strategies /│
│ trade / audit        │──── UI commands ───────▶ 准入门
└─────────────────────┘
```

**每一层只依赖下一层的接口，不反向 import：**

- source 插件：只提供 codec/握手/调用面，不 import 策略。
- 策略插件：纯函数，只拿只读事件/账本快照，不碰 IO、不读时钟。
- core：拥有 session/workspace、EventBus、准入门、订单门、账本、审计、kill switch。
- 客户端：只画事实、发用户命令，不计算交易逻辑。
- broker：唯一能拿 T2/T3 凭据、唯一能发单的一侧；第二版只实现 paper。

## 5. 领域对象（第二版必须先在类型上定死）

```ts
// 会话/执行体
SessionBinding { sessionId, workspace, revision, clientId? }

// 数据
SourceEvent { seq, sourceId, topic, symbol, timeframe, at, payload }
BarEvent = SourceEvent & { topic: 'bar', payload: OHLCV, closed: true }
GapEvent = { seq, sourceId, from, to, reason }   // 该窗口不可信

// 策略
Strategy { id, version, subscriptions, params, onEvent(event, ctx): Intent[] }
Intent =
  | { kind: 'prompt.submit', route, ttlMs, fallback?, coalesceKey?, idempotencyKey, pointer, digest }
  | { kind: 'order.propose', clientOrderId, symbol, side, type, qty?, notional?, price?, stop?, basis }
  | { kind: 'notify', level, message }

// 准入回执
AdmissionAck { accepted, requestedRoute, effectiveRoute, delivery, reason?, agentPhase, budget }

// 订单
OrderIntent { clientOrderId, sessionId, workspace, strategy, generation, symbol, side, qty, ... , basis }
Order { clientOrderId, state, venueOrderId?, fills, ... }
Fill { orderId, qty, price, at, fee? }
Position { symbol, qty, avgPrice, realizedPnl, unrealizedPnl }

// 审计
AuditRecord { at, sessionId, workspace, kind, actor, target, params, basis, result }
```

订单状态机（paper 与 live 共用形状，live 多 `unknown`）：

```text
draft → risk_rejected
      → awaiting_approval → rejected | expired
      → approved → submitting → acked → partially_filled → filled
                              └→ rejected | unknown → reconciling → filled | canceled
```

## 6. 存储布局（每 workspace）

```text
<workspace>/
├─ .dsh-invest/
│  ├─ chart.json                 # 人机共享:标的/周期/studies/drawings/reports
│  ├─ strategies.json            # enabled / params / generation / approvedLimits
│  ├─ journal/
│  │  ├─ signals-YYYY-MM.jsonl   # 策略意图
│  │  ├─ orders-YYYY-MM.jsonl    # 订单状态流水(发单前 fsync)
│  │  └─ audit-YYYY-MM.jsonl     # T2/T3 审计,append-only
│  └─ state/
│     └─ positions.json          # 账本派生快照(可重建)
└─ data/
   ├─ catalog.json
   ├─ LATEST
   ├─ bars/<venue>/<ticker>-<tf>.jsonl
   └─ events/<source>-YYYY-MM-DD.jsonl
```

规则沿用第一版：单写者、临时文件→fsync→rename、append-only、坏尾行容忍、seq 贯穿。
**发单前必须先写 `orders` journal 并 fsync**，再交给 broker；崩溃后从 journal 对账，
不从内存猜。

## 7. 里程碑

### P0 · Session/workspace binding（前置，破坏性）

- tool：`exec.agent.session` → `sessionId`/workspace；host action context 带 `cwd`。
- client：tab body `useSession()`；`mountShell` 不再全局单例，ready 带
  `sessionId/workspace/revision`。
- channel/broker：按 session/workspace 路由；`list_actions` 的 `client` 增加
  `sessionId/workspace`；不同工作区拒绝借用。
- stores：`documents/barStore/journal` 按 workspace 缓存；`chart.json` 落对目录。
- **验收**：两个 session/workspace 同时开；A 的 `chart.*`/`trade.*` 不落在 B；
  关闭 A 的 tab，B 仍可操作；`chart.json` 路径与 `session.header.cwd` 一致。

### P1 · 数据面（source actors + journal + JSONL bar store）

- `investSources` 服务；每源 actor；能力清单；心跳/重连/订阅恢复/缺口。
- 三个内置 venue source；`/v1/sources`、`/v1/sources/:id/call`、`/v1/market/bars`。
- JSONL bar store + event journal；read-through `/data`。
- **验收**：不打开 UI，curl 拉一段→落盘→重启→读回→与源比对；断网返回可重试说明；
  缺口标记不可信，不静默消费。

### P2 · 策略 + 提示词双工（先不下单）

- `investStrategies` 服务；策略契约（纯函数、订阅、generation、shadow）。
- EventBus 按 workspace 投喂；一个内置策略（EMA 20/50 交叉 + 冷却）。
- 准入门：`next-turn` 优先，`ttl/fallback/coalesce/idempotency/budget`；`AdmissionAck`。
- `PromptBridge`：`ctx.agents.get(sessionId).followup/steer/inject`；审计 pointer。
- `strategy.*` 动作；UI 策略面板（状态/代际/最近意图）。
- **验收**：策略信号→同一 session 的 agent 在下一回合收到摘要；ack 记录
  `requestedRoute/effectiveRoute/reason`；禁用策略后不再注入；审计可回放到具体 bar seq。

### P3 · Paper 执行（订单门 + 审批 + 账本）

- `trade.propose_order` / `trade.confirm` / `trade.deny` / `trade.cancel` / `trade.positions`。
- `OrderGateway`：风险（白名单、单笔/总敞口、数据新鲜度、策略启用、kill switch）→
  审批（人工或预授权）→ `PaperBroker` 成交。
- journal-before-submit、clientOrderId 幂等、`unknown`/对账（paper 可简化，形状保留）。
- Ledger：fills → positions/PnL；成交事件回 EventBus，按 route 通知 agent/UI。
- **验收**：agent 提案→风险拒绝/通过→人工确认→paper 成交→持仓/PnL/审计；
  同一 clientOrderId 重放不产生第二笔；kill switch 后无新单；重启后订单/持仓可恢复。

### P4 · 全双工 UI 与可观测性

- 右侧栏页面：`chart` / `strategies` / `trade` / `audit`；同一 session 的 WS 事件。
- Trade 面板：待确认意图（含 basis/摘要）、持仓、挂单、kill switch。
- `/v1` 只读面 + OpenAPI；CLI 作为独立包（可放 P4 之后）。
- **验收**：浏览器关闭时策略/paper 仍跑；打开后能补看事件与持仓；审批超时落到
  `expired` 而不是消失。

### P5 · 硬化 / 实盘适配（不在第二版交付）

- 策略热重载演练、代际隔离、shadow 模式；断网/磁盘满/插件抛错演练。
- Live broker 插件（T3）：凭据只由插件解析、人工回环、硬上限、熔断、审计。
- 第二版**不**把 live 打开；只保证接口与信任位就绪。

## 8. 第二版验收（一句话版）

1. 两个会话/工作区同时跑，A 的动作、订单、数据绝不落到 B。
2. 实时 bar 触发策略，策略能叫醒**同一个** agent session；agent 的回复/工具能回到同一条链。
3. agent 能提出订单，风险能拒绝，人能批准/拒绝；paper 成交后持仓、PnL、审计、UI 全部更新。
4. 同一 `clientOrderId` 重放不产生第二笔；kill switch 立即停止新意图/新单。
5. 断网/缺口时策略降级、订单不拿陈旧数据；恢复后继续。
6. 浏览器关闭时策略与 paper 仍在跑；打开后补看状态。
7. 核心代码里搜不到任何真实下单/凭据符号；live 仍是插件、默认关闭。

## 9. 明确不做（第二版）

- 真钱、真实 broker、凭据输入（T3 留给 P5/下一版）。
- 多 chart / 多网格（先一 workspace 一 chart）。
- 策略市场 / 第三方策略插件（先一个内置策略）。
- 完整 CLI（先 `/v1` 只读；CLI 独立计划）。
- 回测的 5000 根分块、WS 报告广播等第一版已知债务（可在 P1/P4 顺手补，不阻塞）。

## 10. 第一刀

**P0 是硬前置，不是“顺手改”**：

1. 先写 `SessionBinding` 与 workspace resolver（tool `exec.agent.session` /
   client `useSession` / HTTP `x-dsh-invest-session`），把 `chart.json` 从
   `process.cwd()` 迁到 `session.header.cwd`。
2. 再把 client shell/channel 从全局单例改成按 session 绑定；ready 带
   `sessionId/workspace/revision`。
3. 最后把 broker 的 `dispatch` 改成「只发给同一 session/workspace 的页面」。

P0 完成之前，P1 的落盘、P2 的注入、P3 的订单都不该开始 —— 否则会做出一个
「全双工但串会话」的系统，那比单会话更危险。
