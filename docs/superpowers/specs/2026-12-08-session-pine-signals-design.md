# 执行会话内的 Pine 信号脚本与订阅设计

Status: implemented (2026-12-08)
Date: 2026-12-08
Related: [执行会话触发器](../../../packages/dsh-invest/src/host/trading/executor-session-triggers.ts)、
[信号投递](../../../packages/dsh-invest/src/host/trading/executor-session-trigger-delivery.ts)、
[mux 订阅](../../../packages/dsh-invest/src/host/mux/session-subscriptions.ts)、
[策略信号脚本](../../../packages/dsh-invest/src/host/trading/signal-script.ts)

## 1. 现状

- **订阅只负责投递，不负责计算。** agent 的 `subscribe` 只校验 `kind` + `key` 并把帧折成
  inject；可订的 kind 固定在 `KIND_IDS`（[wire.ts](../../../packages/dsh-invest/src/shared/mux/wire.ts)），
  `key` 文档在 [key-docs.ts](../../../packages/dsh-invest/src/host/mux/kinds/key-docs.ts)。没有任何
  “订阅时带一段脚本、由订阅自己算”的通道。
- **给 agent 的信号通道已经有了。** `dsh-invest:session-signals`
  （[session.ts:9](../../../packages/dsh-invest/src/shared/invest/session.ts)）是宿主主动推的
  dataset，agent 准入为 allow（[wake-policy.ts:46](../../../packages/dsh-invest/src/host/trading/wake-policy.ts)），
  触发器 fired 默认投到这里（[executor-session-trigger-delivery.ts:40](../../../packages/dsh-invest/src/host/trading/executor-session-trigger-delivery.ts)）。
- **`market.pine` 是声明了但没有求值器的 kind。** `TRIGGER_KINDS` 里有它
  （[executor-session-triggers.ts:5](../../../packages/dsh-invest/src/host/trading/executor-session-triggers.ts)），
  但 `trigger.define` 的 params schema 只给了 `market.watch` 的契约，pine 只写了一句
  “参数由对应世界源自己定义”（同文件 :199）；`evaluateTick` 只调用 `marketWatchFires`
  （[executor-session-host.ts:640-700](../../../packages/dsh-invest/src/host/trading/executor-session-host.ts)），
  没有 pine 执行路径。
- **策略的 `signal.pine` 目前写了也不会叫醒 agent。** `signal-script.ts` 有读写、`selectSignalPlot`
  和 `signalTransitions`，但这两个函数只有测试在调用；v1 的 `trading/market-watch.ts`
  在提交 `c3d276d80` 被删除后，没有生产代码再执行策略脚本。
  [skill.ts:263-274](../../../packages/dsh-invest/src/host/skill.ts) 仍写着“宿主每根收盘 K 线跑一次 /
  改脚本不用重建会话”，这段已经过时。
- **结论：当前不能。** 订阅收不到自定义脚本；`market.pine` 没有求值器；策略脚本只是文件。

## 2. 需求

1. agent 能在一条执行会话里写多段 Pine，按脚本拿到自定义信号。
2. 脚本按会话持久化在 `session.sqlite`，不是工作区文件；重启后还在，能列、能读回。
3. 策略里的 `signal.pine` 只在**创建**执行会话时作为初始脚本复制进会话；之后改策略
   不影响已建会话。
4. 信号走现有的 trigger → inject 链路：可审计、可冷却/预算、重启不补发历史信号。
5. 不新增 mux kind；agent 仍然订 `dsh-invest:session-signals`。

## 3. 非目标

- 不做 per-subscription 的脚本执行。同一会话多个 agent 共享一次求值，不各算一遍。
- 不支持 `plotshape` / `alert` / 任意文本输出；只认一条数值 `plot`。
- 不做跨会话脚本共享/脚本市场（策略种子除外）。
- 不做多标的合并在一条触发器里；一个触发器一个 `(script, instrument, timeframe)`。
- 不做脚本编辑器 UI；v1 只给 agent 动作面。
- 不自动下单；信号只叫醒 agent。
- 不对已存在的会话回填策略脚本；不回放历史信号。

## 4. 结构

### 4.1 三层

```
script.write  →  会话脚本存储（session.sqlite 的 event 表）
                       │
trigger.define(kind:"market.pine", params:{scriptId, venue, ticker, market?, timeframe})
                       │
             Pine 求值器（每根收盘 bar 跑一次）
                       │ trigger/fired
             session-signals 订阅（agent 已订）
                       │ inject
                    agent
```

**订阅只决定投递，脚本绑在触发器上。** 这样多个 agent 共享同一次求值，信号也进日志；
不会因为多订一条就多算一遍。

不在 `subscribe` 的 key 里加脚本，也是这个原因：订阅身份是 per-agent 的，求值是 per-session 的；
把两者混在一起会让每个订阅者各跑一遍引擎，还会绕过触发器的冷却/预算/去重与 `trigger/fired` 审计。

### 4.2 存储：事件，不新增裸表

新增两条一等事件：

```
script/written  { scriptId, revision, title?, body, timeframe, plot, digest, chars, origin, strategyId? }
script/removed  { scriptId }
```

- `body` 是脚本原文（不叫 `source`：`source` 在 activity 的展示白名单里，会把 20k 文本
  带上 wire，见 [api.ts 的 ACTIVITY_KEYS](../../../packages/api/dsh-invest-executor-api/src/api.ts)）。
  activity 白名单另加 `scriptId` / `timeframe` / `plot` / `chars`，让脚本行能显示是哪一段。
- `origin` 取 `'agent' | 'human' | 'strategy'`；`strategyId` 只在种子脚本上出现。
- `revision` 从 1 递增；`digest` 取 `sha256(body + "\0" + timeframe + "\0" + plot)` 的前 16 位。
- `body` ≤ 20_000 字符（与 `MAX_SIGNAL_SCRIPT_CHARS` 对齐）；`timeframe` 只接受
  `VELA_TIMEFRAMES`；`plot` ≤ 64 字符；每会话最多 32 段脚本。
- 折：`foldScripts(events)` 取每个 `scriptId` 最新的 `written`，`removed` 删掉；attach 时读一次，
  之后由写入口更新内存缓存。
- 脚本原文在日志里会出现两份：`action/call.args.source` 与 `script/written.body`。写脚本是低频
  操作，20k 上限可接受；activity 只放白名单字段，不会把两份原文带上 wire。

选事件而不是新表的理由（结论，不是选项）：

- 日志仍是唯一权威。`session.sqlite` 的 `event` 表已经能装
  （[sqlite/index.ts:82-115](../../../packages/session/dsh-invest-executor-session-persistence-sqlite/src/index.ts)），
  检查点/重建不会把脚本弄丢；不需要给 `ExecutorSessionPersistence` 加方法，JSONL 后端也一致。
- 诊断面直接可查：`sqlite3 -readonly session.sqlite "select seq,at,body from event where type like 'script/%'"`。
- 代价是脚本原文进日志；脚本不常改，单条 ≤ 20k，可接受。activity 白名单不包含 `body`，
  历史页不会被大段源码撑爆。

事件目录要同步：`EXECUTOR_EVENT_GROUPS` 加 `script` 组，`EXECUTOR_EVENT_TYPES` 加两条，
`payloads-control.ts` 加 shape，`GUARD_GROUPS` 的 control 组加 `script`；
`events.spec.ts` 的组数/类型数、`dispatch.spec.ts` 的样例表一起改。

### 4.3 动作面

核心 executor 包新增 `ScriptPort` + `createScriptActions(port)`，与
`subscriptions.ts` / `executor-session-triggers.ts` 同层；host 在
`createSessionCompose` 里实现并装上。四个动作都是 compose 自有动作：

| 动作 | riskClass | 参数 | 成功返回 |
|---|---|---|---|
| `script.write` | write | `{ scriptId?, title?, source, timeframe?, plot? }` | `{ scriptId, revision, digest, chars }` |
| `script.list` | display | 无 | `{ scripts: ScriptMeta[] }`（不含 body） |
| `script.get` | display | `{ scriptId }` | `ScriptMeta & { source }` |
| `script.remove` | write | `{ scriptId }` | `{ removed: true }` |

- `script.write`：`scriptId` 省略则铸造 `scr_<12hex>`；给了就覆盖同 id（revision+1）。
  `timeframe` 缺省继承同 id 旧值，再缺省 `'1'`；`plot` 缺省继承旧值，再缺省 `'signal'`。
  `title` ≤ 120 字符。引擎可用时用一小段合成 bars 做一次**尽力校验**（5s 超时）：
  编译失败或没有任何 `plot` 输出就拒绝 `script-error` / `script-no-output`；引擎缺席则跳过校验，
  脚本照存，求值时再降级。
- `script.remove`：若仍被 armed 的 `market.pine` 触发器引用，拒绝 `script-in-use`，
  返回里带 `triggerIds`，让 agent 先 `trigger.disarm`。
- 失败码：`bad-args`、`script-too-long`、`bad-timeframe`、`bad-plot`、`too-many-scripts`、
  `script-missing`、`script-in-use`、`script-error`、`script-no-output`。
- 每个动作写全 `inputSchema` / `examples` / `returns` / `errors`；agent 只靠
  `executor.actions` 就能用。

### 4.4 `market.pine` 触发器

params：

```
{
  scriptId: string,
  venue: string,
  ticker: string,          // 行情面的 ticker，例如 BTC/USDT；不是交易所代码
  market?: string,         // 多市场 venue 必填，例如 linear-usdt
  timeframe?: string,      // Vela 写法；缺省用脚本的 timeframe
  plot?: string,           // 缺省用脚本的 plot
  session?: 'regular' | 'extended',
  subscriptionKind?: string,
  subscriptionKey?: unknown,
  cooldownMs?: number,
  maxFiresPerDay?: number
}
```

`trigger.define`：

- 校验 params 形状；`scriptId` 必须存在且属于这条会话，否则 `script-missing`。
- 解析 `timeframe` / `plot` 的默认值并**写进 params**，让定义自包含。之后改脚本的
  `timeframe` / `plot` 不改变已有触发器；改脚本 `body` 会在下一次求值生效。
- 校验 `timeframe ∈ VELA_TIMEFRAMES`（[timeframe.ts](../../../packages/dsh-invest/src/shared/invest/timeframe.ts)）、
  `session` 枚举。
- 仍写现有的 `trigger/defined`，不新增触发事件。

`trigger.arm`：若 `market.pine` 且脚本已被删，拒绝 `script-missing`，不写 `trigger/armed`。

投递（[executor-session-trigger-delivery.ts](../../../packages/dsh-invest/src/host/trading/executor-session-trigger-delivery.ts)）：

- 增加 `definition.kind === 'market.pine'` 的正文分支。payload 增加
  `scriptId`、`scriptRevision`、`title`、`plot`、`state`、`value`、`barTime`、`close`、
  `timeframe`、`ticker`、`market`。
- 正文示例：
  `BTC/USDT 60m · 脚本 btc-breakout rev 3 转为 long（值 1，收盘 68000，bar 2026-12-08T…）。执行会话 es_… · 触发器 trg_… · fire tf_…`
- 没有 `subscriptionKind` / `subscriptionKey` 时仍投 `dsh-invest:session-signals`
  （现有 `targetOf` 默认，不改）。

### 4.5 求值器

新增 `packages/dsh-invest/src/host/trading/executor-session-pine.ts`，与
`executor-session-market.ts` 平级：

- 按 `(venue, ticker, market?, timeframe, session?)` 建 feed；同一 feed 上挂多个触发器的脚本。
  上游走 `liveSourceFor(root)`（与浏览器/会话行情共享 `liveRegistry`），历史 warmup 走
  `routerFeedFor({ cwd: root }).bars(...)`。
- 每个 feed 一个 buffer，最多 300 根；只有**收盘** bar 求值：流式源的 `closed` 或出现更晚的一根。
  第一轮 priming/补历史只播种，不求值。
- 每个触发器一个 `lastEvaluatedAt`。新触发器、换脚本 revision、`trigger/rebased` 都把基线
  重置到 `feed.latest`，避免补发历史切换。
- 求值：`engine.run(body, bars, { signal })` → `selectSignalPlot(output, plot)` → 状态机
  `>0 long / <0 short / 0 flat / null 保持上一状态`；只在状态切换时调用
  `host.fireTrigger(sessionId, { triggerId, occurrenceKey: String(bar.time), evidence })`。
- 同一 feed 上同一 `scriptId+revision` 只跑一次引擎，多个触发器按各自的 `plot` 选线。
  配置的 `plot` 标题不在输出里时走 `selectSignalPlot` 的兜底（标题含 `signal` 的线或第一条），
  同一 revision 只记一次 degraded。
- 引擎来自 `investIndicatorEngines.get('pine')`，在 `index.ts` 的组装处解析并作为
  `runScript` 端口注入；没有引擎时只记一次 `market/watch-degraded`（reason
  `engine-missing`），不 fire。调用时再取一次引擎，不缓存 undefined（子插件可能晚到）。
- 脚本编译/运行失败：`market/watch-degraded`（reason 带引擎给的行号），同一
  `scriptId+revision` 只报一次；不 fire。
- 取不到历史：仍然跑 live，基线从第一根 live bar 起；不补历史信号。
- 串行：每个 feed 一条 promise 链；同一根 bar 只算一次；单次求值 5s AbortSignal 超时，
  超时记 degraded 并继续。
- 生命周期：`attach(handle)` 扫描 armed pine 触发器并起 feed；`detach` 停 feed、abort 在途；
  `dispose` 全停。订阅 `watchAppend` 的 `trigger/armed|disarmed|rebased`、
  `script/written|removed` 做增量 reconcile。
- 日志：`market/watch-opened/closed/degraded`，`watchId` 用 `pine:<triggerId>`；不写
  `market/observation`（那是会话自身行情 feed 的记录）。
- 上限：最多 64 条 pine feed；超出记 degraded（reason `too-many-feeds`），不静默截断。

### 4.6 会话初始化

`executor.create` 已经读了策略（[index.ts:5029 起](../../../packages/dsh-invest/src/index.ts)）。
创建时：

- 若策略有 `signal.pine`，读 `signal.json` 的 timeframe/plot，作为一条 `script/written`
  写进新会话：`scriptId: 'strategy-signal'`，`title: 策略名`，`origin: 'strategy'`，
  `strategyId`，revision 1。
- 写在新会话 `session/created` 之后、`session/started` 之前（作为出生事实；attach 时已经在了）。
- **只复制，不自动 define/arm 触发器。** 种子脚本本身不会叫醒任何人；agent 仍要自己
  `trigger.define` + `trigger.arm`，并订 `session-signals`。
- 读策略脚本失败只 warn，不让建会话失败；超过 20k 或为空则跳过并 warn。`signal.json`
  的 timeframe 不在 `VELA_TIMEFRAMES` 里时回退 `'1'` 并 warn（策略文件是手改的，坏值不该让
  整段脚本丢掉）。
- 已存在的会话不回填；`purpose: 'live'` 没有策略，不种子。
- 之后改策略的 `signal.pine` 只影响**新建**会话。`strategy.signal.set` 的动作说明与
  skill 要改成这个语义；`trading.signal.empty` 的界面文案也要改
  （[i18nZh.ts:617](../../../packages/dsh-invest/src/client/i18nZh.ts)）。

### 4.7 订阅

- 不新增 kind。agent 仍用：
  `executor.subscribe { kind: 'dataset', key: { dataset: 'dsh-invest:session-signals', params: { sessionId } } }`。
- 多个脚本共用这一条信号通道；payload 的 `scriptId` / `title` / `plot` 区分。
  多 agent 共用触发器，一次求值广播给所有 linked agents。
- 订阅是 per-agent 的，触发器是 per-session 的；没有订阅就不投（现有语义）。
- 重复订阅同一条 dataset 会重复投递；skill 提示先看 `executor.snapshot.subscriptions`，
  已有 open 的就复用。

## 5. Agent 流程

```jsonc
// 1. 写脚本
executor.submit { name: "script.write", target: {"kind":"compose"}, args: {
  scriptId: "btc-breakout", title: "BTC 突破",
  source: "plot(close > ta.sma(close, 20) ? 1 : -1, title=\"signal\")",
  timeframe: "60", plot: "signal"
}}
// → { scriptId: "btc-breakout", revision: 1 }

// 2. 订信号通道（已有就跳过）
executor.subscribe { kind: "dataset", key: {
  dataset: "dsh-invest:session-signals", params: { sessionId: "es_..." }
} }

// 3. 定义并 arm 触发器
executor.submit { name: "trigger.define", target: {"kind":"compose"}, args: {
  kind: "market.pine", params: {
    scriptId: "btc-breakout", venue: "binance", ticker: "BTC/USDT",
    market: "linear-usdt", timeframe: "60"
  }
}}
executor.submit { name: "trigger.arm", target: {"kind":"compose"}, args: { triggerId: "trg_..." } }
```

策略会话里初始脚本的 id 是 `strategy-signal`；要改会话内副本就覆盖同 id
（`script.write { scriptId: "strategy-signal", source: ... }`），不会回写策略文件。

## 6. 约束

- **日志权威**：脚本以事件进 `event` 表；不新增只存在于 sqlite 的裸表，检查点/重建不会丢脚本。
- **引擎边界**：核心不 import Pine/Vela；`engine.run` 的调用留在 `index.ts` 的组装处，
  经端口注入 host。没装 `dsh-invest-pine` 时降级为“脚本可写、不可执行”，日志说明。
- **身份**：只用结构化字段 `venue/ticker/market/timeframe`；不把
  `binance:linear-usdt:BTC/USDT:USDT` 这类串拆开反解。
- **周期**：只接受 `VELA_TIMEFRAMES`；翻译只走 `shared/invest/timeframe.ts`。
- **不补发**：重启/arm/换脚本后从最新 bar 起算；历史只用于 warmup。
- **背压**：一个 feed 一条上游；一个 feed 一条串行链；最多 300 根窗口、32 段脚本、64 条 feed；
  单次求值 5s 超时。
- **安全**：Pine 只在宿主解释器里跑，没有 IO；脚本写是 write 风险级，但不触发下单审批
  （信号只叫醒 agent）。脚本原文进日志，不做秘密脱敏。

## 7. 改动面

| 包/文件 | 改动 |
|---|---|
| `packages/session/dsh-invest-executor-session-format/src/events.ts` | 加 `script` 组、`script/written`、`script/removed` |
| `.../src/payloads-control.ts` | 两条 shape；control guard 加 `script` 组 |
| `.../tests/events.spec.ts`、`dispatch.spec.ts`、`payloads-control.spec.ts` | 组数/类型数、样例 |
| `packages/core/dsh-invest-executor/src/scripts.ts`（新） | `ScriptPort` + 四个动作 |
| `.../src/index.ts` | 导出 |
| `packages/core/dsh-invest-executor/tests/scripts.spec.ts`（新） | 动作契约 |
| `packages/dsh-invest/src/host/trading/executor-session-scripts.ts`（新） | fold/cache/normalize/digest |
| `.../executor-session-host.ts` | ScriptPort、host 读写方法、trigger define/arm 校验、create 种子、attach/detach 钩子 |
| `.../executor-session-compose.ts` | 装 `script.*` 动作 |
| `.../executor-session-triggers.ts` | `market.pine` params schema/示例/校验 |
| `.../executor-session-trigger-delivery.ts` | pine 正文与 payload |
| `.../executor-session-pine.ts`（新） | 求值器 |
| `packages/dsh-invest/src/index.ts` | 建求值器、注入引擎/行情端口、attach/detach、create 种子 |
| `packages/dsh-invest/src/host/skill.ts` | 5b/8 节改会话脚本语义 |
| `packages/dsh-invest/src/client/i18nZh.ts` / `i18nEn.ts` | `trading.signal.empty` 文案 |
| `packages/dsh-invest/src/shared/actions/docs.ts` | `strategy.signal.set` 说明改为“只影响新建会话” |
| `docs/architecture/11-layering.md`、`01-scope.md` | 更正“signal.pine 由引擎执行”的表述 |

## 8. 验收

- 格式：`script/*` payload guard 通过；旧事件不受影响；`events.spec.ts` 组数/类型数同步。
- 核心动作：`script.write/list/get/remove` 的 schema/returns/errors 自描述；
  revision/digest/上限；`script.remove` 的 `script-in-use`。
- host：
  - 建策略会话时种子 `script/written`；无脚本时没有事件；读策略失败不失败建会话。
  - 同会话多脚本互不影响；改脚本 revision 后求值器重置基线，不补发历史。
  - `market.pine` 触发器只在收盘 bar 上按状态切换 fire；priming/重启不 fire。
  - 无引擎 → degraded 一次、不 fire；脚本报错 → degraded、不 fire；脚本删除 →
    arm 拒绝 / 求值 degraded。
  - 多 agent：一次求值，所有订阅者都收到，payload 带 `scriptId`。
- 端到端（真实宿主）：agent 写脚本、订 `session-signals`、define/arm，喂 fake bars，
  收到 inject；策略种子会话重启后脚本仍在。
- 只跑本功能相关的包测试，不跑全量。

## 9. 兼容

- 新增一等事件类型会让旧版本读新日志时 `unknown-event` 拒绝。仓库不承诺反向兼容；
  升级方向（旧日志 → 新代码）不受影响。
- 已存在的 running 会话没有种子脚本；agent 可以立即 `script.write`。不回填策略脚本。
- 旧的 `strategy.signal.*` 动作/路由保留，语义收窄为“新建会话的模板”。
