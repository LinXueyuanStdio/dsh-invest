# dsh-invest-executor-api

[English](README.en.md) | 中文

executor session 的对外读取面：把一条会话的 header 与事件日志折成 `ExecutorSessionView`
（`executors` / `accounts` / `actions` / `inbox` / `portfolio` …），再投影成
`/dsh-invest/executor-sessions/*` 下的三条 host 路由与一条按 `seq` 单调的 SSE 增量流；提交只经 Bridge。
host 接线（[`packages/dsh-invest`](../../dsh-invest)）和它的浏览器半都只认这份 view model，不读
`session.v1.jsonl`。

## 职责

它拥有三件事。

**1. wire 类型与纯 builder**（`src/view.ts`）。`ExecutorSessionView` 的字段在这里定义一次：
`executors` / `accounts` / `actions` / `inbox` / `orders` / `fills` / `positions` / `portfolio` /
`approvals` / `reconcile` / `clock` / `activity`，外加 `executorSessionId` / `asOfSeq` / `status` /
`title`。`createExecutorSessionView` 是纯函数：输入 header、已 fold 的投影、Bridge 的 action 目录和一个
`now`，输出上面那份结构。它只做**形状归一**——数字折成十进制字符串、`Record<id, T>` 与数组两种投影形状
都读、缺省值补齐——不做聚合决策：没有汇率换算、不合并账户、不为缺失的 clock 编一个 schedule。action 的
`target` 指向 header 里没有的 executor 时它直接抛 `foreign-action-target`，不静默降级。

**2. 读取面**（`src/api.ts`）。`snapshot()` 从 `ExecutorSessionSource` 取 header 与全量事件，
`projectExecutorSession` 折投影，`foldTitle` / `foldStatus` 折标题与状态，`bridge.listActions()` 给能力
目录，最后交给 builder。`submit()` 是 `bridge.submit()` 的薄委托。`eventStream()` 把同一份事件按 `seq`
增量重放：第一帧是 `view/replace`（带整份 view），之后每帧只发 `PATCH_SECTIONS[事件组]` 那几个 section
加 `asOfSeq` 的 `view/patch`。

**3. HTTP 形状**（`src/routes.ts`）。三条路径的唯一匹配器、body 校验与 SSE 帧格式。它只把 request 翻成
API 调用，不复制业务逻辑，也不提供第二条提交路径。

它不拥有：日志写入与恢复（`session-persistence*`）、投影 fold（`session-projection`）、标题 reducer
（`session-title`）、事件 schema（`session-format`）、action 目录与提交校验（`executor` 与 `bridge`）、
执行 / 风控 / 审批 / 对账、provider 协议、账户选择、前端渲染。它不 import `dsh-invest`（核心插件）、
`integrations/*`、React 或 `node:*`；`tests/contract.spec.ts` 对 `src/**/*.ts` 逐文件正则钉住这一条。

失败时它只用 `ExecutorApiError` 的五个 code 说话：`not-found` / `missing-target` / `bad-body` /
`foreign-action-target` / `bad-from-seq`。路由层把 `not-found` 折成 404、其余折成 400，形状是
`{ ok: false, status, code, message }`；不属于 `ExecutorApiError` 的异常照抛，由宿主折成 500
（`packages/dsh-invest/src/host/trading/executor-api-host.ts` 现在就是这么做的）。

## 在依赖图中的位置

| 方向 | 包 | 说明 |
|---|---|---|
| 上游 | [`dsh-invest-executor`](../../core/dsh-invest-executor) | 只 `import type`：`ActionCall`、`ActionListing`、`ActionTarget`、`ExecutorMode` |
| 上游 | [`dsh-invest-executor-session-format`](../../session/dsh-invest-executor-session-format) | `ExecutorSessionHeader`、`ExecutorEvent`、`ExecutorEventType` 类型，以及运行时的 `groupOf` |
| 上游 | [`dsh-invest-executor-session-projection`](../../session/dsh-invest-executor-session-projection) | 运行时的 `projectExecutorSession`；`ExecutorSessionSnapshot` 类型 |
| 上游 | [`dsh-invest-executor-session-title`](../../session/dsh-invest-executor-session-title) | 运行时的 `latestTitle` |
| 上游 | [`dsh-invest-executor-bridge`](../dsh-invest-executor-bridge) | 只 `import type`：`ExecutorBridge`、`BridgeResult` |
| 下游 | [`packages/dsh-invest`](../../dsh-invest) | host 侧 `createExecutorSessionApi` + `createExecutorSessionRoutes` 挂到 `/dsh-invest/executor-sessions/*`；client 侧只 `import type` `ExecutorSessionView` / `ActionCall` |

`src/view.ts` 只有 type import；运行时的 import 只出现在 `api.ts` / `source.ts` / `snapshot-map.ts`
（投影、标题、`groupOf`）。

`package.json` 还声明了 `dsh-invest-executor-session`，但本包源码不 import 它：会话句柄契约在
`src/source.ts` 里以 `ExecutorSessionSource` / `ExecutorSessionRecord` 本地重述，只需要 header 与一个
事件异步迭代器。

本包不是 Cordis 插件、不发布、没有构建产物：`private: true`，`main` / `types` / `exports` 都直接指向
`./src/index.ts`。

## 公共出口

`src/index.ts` 是五行 `export *`，把下面五个模块的导出原样合并。**运行时值**恰好 14 个，名单由
`tests/contract.spec.ts` 的 `Object.keys(api)` 断言钉死：

| 名字 | 用途 |
|---|---|
| `createExecutorSessionView` | 纯 builder：header + 投影 + action 目录 → `ExecutorSessionView` |
| `createExecutorSessionApi` | 组装 `snapshot` / `submit` / `eventStream` |
| `createExecutorSessionRoutes` | 把 request 派发成 API 调用，返回 `ExecutorRouteReply` |
| `registerExecutorSessionRoutes` | 把同样三条路径注册到带 `get` / `post` / `stream` 的注册器，返回一个组合 disposer |
| `toSseFrames` | 把 `ExecutorViewEvent` 流编码成 `id: <seq>\ndata: <json>\n\n` 帧 |
| `toProjectedSession` | 投影快照 → wire 归一后的 `ProjectedSession`（数字变字符串、`Record` 变数组；可传 `eventTimes` 把 `asOfSeq` 补成订单/成交的时间） |
| `readList` | 读 `Record<id, T>` 或数组两种投影形状，统一成数组 |
| `decimalString` | 数字或 undefined → 十进制字符串，非有限数返回 `''` |
| `foldStatus` | 事件序列 → `ExecutorSessionStatus`（`stopped` 是终态） |
| `foldTitle` | 事件序列 → 最新 `title/title` 文本（没有就 `''`） |
| `pendingInboxOf` | 从 view 里筛 `status === 'pending'` 的 inbox 行 |
| `PATCH_SECTIONS` | 事件组 → 该组增量要替换的 view section 列表 |
| `EXECUTOR_SESSION_ROUTES` | 三条路径的字符串常量（带 `:id` 占位） |
| `ExecutorApiError` | 带 `code` 的类型化错误（`instanceof` 可判） |

**类型导出**按用途分四组：view 层（`ExecutorSessionView`、`ExecutorView`、`AccountView`、`ActionView`、
`InboxView`、`OrderView`、`FillView`、`PositionView`、`PortfolioView`、`PortfolioSlice`、`ApprovalView`、
`ReconcileView`、`ClockView`、`ClockScheduleKind`、`ActivityEventView`、`ActionCapabilities`、
`ActionListingWithCapabilities`、`ExecutorSessionStatus`、`ActionActor`、`ActionAdmission`、
`ExecutorSessionViewInput`）、投影输入侧（`ProjectedSession` 与 `Projected*` 各子结构、
`ProjectedCollection`）、读取面（`ExecutorSessionApi`、`ExecutorApiOptions`、`ExecutorViewEvent`、
`ExecutorSessionSource`、`ExecutorSessionRecord`）、路由（`ExecutorRouteRequest`、`ExecutorRouteReply`、
`ExecutorRouteRegistrar`）。`view.ts` 还转出 `ActionCall` 类型，省得下游为了一个类型多引一个包。

```ts
export interface ExecutorSessionApi {
  snapshot(executorSessionId: string): Promise<ExecutorSessionView>;
  submit(executorSessionId: string, call: ActionCall): Promise<BridgeResult>;
  eventStream(executorSessionId: string, fromSeq?: number): AsyncIterable<ExecutorViewEvent>;
}

export function createExecutorSessionApi(options: ExecutorApiOptions): ExecutorSessionApi;
export function createExecutorSessionRoutes(
  api: ExecutorSessionApi,
  options?: { newActionId?: () => string },
): (request: ExecutorRouteRequest) => Promise<ExecutorRouteReply>;
export function registerExecutorSessionRoutes(
  registrar: ExecutorRouteRegistrar,
  api: ExecutorSessionApi,
): () => void;
```

## 使用

```ts
import { createExecutorSessionApi, createExecutorSessionRoutes } from 'dsh-invest-executor-api';

// sessions 是 ExecutorSessionSource：get(id) 返回 { id, header, events({ fromSeq }) } 或 undefined。
const api = createExecutorSessionApi({ bridge, sessions, now: () => Date.now() });
const routes = createExecutorSessionRoutes(api, { newActionId: () => crypto.randomUUID() });

const snapshot = await routes({ method: 'GET', path: '/dsh-invest/executor-sessions/es_1' });
// { ok: true, status: 200, body: ExecutorSessionView }

const submitted = await routes({
  method: 'POST',
  path: '/dsh-invest/executor-sessions/es_1/actions',
  body: {
    name: 'order.place',
    target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a-perp' },
    args: { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420' },
    rationale: '手动补仓',
  },
});
// { ok: true, status: 200, body: BridgeResult }——bridge 的 ok:false 也是 200，见下

const stream = await routes({ method: 'GET', path: '/dsh-invest/executor-sessions/es_1/stream?fromSeq=3' });
if (stream.ok && 'stream' in stream) {
  for await (const frame of stream.stream) {
    // 'id: 3\ndata: {"seq":3,"type":"view/replace","view":{...}}\n\n'
  }
}
```

路由表：

| 方法 | 路径 | 调用 | 成功 | 失败 |
|---|---|---|---|---|
| `GET` | `/dsh-invest/executor-sessions/:id` | `api.snapshot(id)` | 200 + `ExecutorSessionView` | `not-found` → 404；其它 `ExecutorApiError` → 400 |
| `GET` | `/dsh-invest/executor-sessions/:id/stream?fromSeq=N` | `api.eventStream(id, N)` | 200 + SSE 帧 | `bad-from-seq` → 400 |
| `POST` | `/dsh-invest/executor-sessions/:id/actions` | `api.submit(id, call)` | 200 + `BridgeResult` | `missing-target` / `bad-body` / `missing-action-id` → 400 |

未知路径 404 `unknown-route`，已知路径上方法不对 405 `method-not-allowed`。`EXECUTOR_SESSION_ROUTES` 里的
`:id` 只是给按注册器协议注册路由的宿主用的**字符串常量**：`createExecutorSessionRoutes` 自己按 `/` 切段
匹配具体路径，不做占位符替换。

POST 的 body 契约：`target` 必填（缺键或 body 不是对象 → `missing-target`，在触达 Bridge 之前就返回）；
`name` 必须是非空字符串且 `target` 必须是对象（否则 `bad-body`）；`actionId` 可省，省略时用
`options.newActionId()`，没有生成器就 `missing-action-id`；`actor` 只认 `human` / `agent` / `loop` /
`automation`，其余落 `human`；`admission` 只认 `immediate` / `next-turn` / `inject`，其余落
`next-step`；`args` 默认 `{}`；`rationale` 只在是字符串时附上。body 不被就地改写。

## 不变量

- **`asOfSeq` 只增不减。** `event.seq < fromSeq` 的事件只用来堆 baseline、不 yield；`event.seq <= lastSeq`
  的事件直接跳过；每个 `view/patch` 都带 `asOfSeq`。
- **首帧是 `view/replace`，之后只能是 `view/patch`。** patch 只含 `PATCH_SECTIONS[事件组]` 里的 section
  加 `asOfSeq`，绝不夹带别的 section——client 靠这一点做按 section 替换。
- **`PATCH_SECTIONS` 只有 9 组**（session / clock / title / action / order / fill / position / account /
  reconcile）。日志里出现其它组（link / turn / step / market / risk / venue / error）时，`eventStream`
  会在已经 yield 若干帧之后抛 `no patch sections for <type>`。
- **clock 是展示态，且只有七个字段**：`status` / `scheduleKind` / `nextAt` / `lastTickAt` / `lastCause` /
  `coalescedCount` / `barCount`。缺投影就是 idle（`null` 时间、`0` 计数），schedule 的表达式（cron、
  rrule、everyMs）永不上 wire。
- **没有汇率换算。** 每个 account 保留自己的 currency，`portfolio.byAccount` 一行一个，混合时
  `portfolio.currency` 是 `'mixed'`、只有一个币种时就是那个币种、一个都没有时是 `''`。
- **金额与数量一律十进制字符串。** `decimalString` 把非有限数折成 `''`，所以 `'0'` 与 `''` 不能互换。
- **approval 按 `actionId` 一行。** 后到的结果覆盖同一行而不是追加；已决的 `remainingMs` 固定为 `0`，
  未决的是 `max(0, deadline - now)`。
- **缺会话是 `not-found`，不是空 snapshot。** `snapshot` 与 `eventStream` 都先查源；`submit` 不查
  （它忽略 `executorSessionId`，是 `bridge.submit` 的薄委托，不写 inbox、不碰投影）。
- **header 是 executors / accounts 的唯一来源。** action 的 executor target 不在 header 里时 builder 抛
  `foreign-action-target`；inbox 行不做这项检查，回落成 `kind: 'compose'` / `mode: 'paper'`。
- **同一个匹配器只认三条路径。** `snapshot` 与 `stream` 只接受 GET，`actions` 只接受 POST；body 校验顺序
  固定为 `missing-target` → `bad-body` → `missing-action-id`。
- **公共出口名单被测试钉死。** 增删运行时导出必须同时改 `tests/contract.spec.ts` 的
  `Object.keys(api)` 断言。

## 已知限制与后续

- **订单/成交的 `instrument` / `side` 来自投影的 intent。** 权威 `order/*` / `fill/fill` 事件本身不带这两个字段；没有对应 intent 的旧日志在记录页只会少两个过滤选项，不会编造方向或标的。记录页的时间由 `toProjectedSession` 的 `eventTimes` 从事件日志补，缺席时 `time` 保持未定义。
- **`eventStream` 是重放，不是订阅。** 它先把源的事件读完再逐帧发；源的迭代器结束，流就结束。不 tail 文件、
  不轮询、不发心跳帧。要续传只能带 `fromSeq` 重连。
- **首次读取全量重放日志。** `snapshot()` 与 `eventStream()` 的第一次仍是 O(事件数)；之后按 `id + lastSeq`（以及 action 目录签名）在进程内复用上次的事件数组与 fold 结果。没有读 checkpoint，也没有跨进程缓存；日志变化后下一次自然重放。
- **只有 9 / 16 个事件组有增量映射。** 见「不变量」第三条：真实日志里只要有 `risk/*`、`venue/*`、
  `market/*`、`turn/*`、`step/*`、`link/*`、`error/*`，流就会中断。
- **`activity` 是 wire 上唯一带原始事件字段的出口。** 它逐条复制 `seq` / `time` / `type` / `data`，体积随
  日志线性增长；浏览器半的对话流靠它渲染。
- **`submit` 不校验会话。** POST 到不存在的 session 仍会到达 Bridge；`missing-target` 之类由 Bridge 那一侧
  的 code 说明，本包不预检。
- **`registerExecutorSessionRoutes` 的 GET / stream 处理器直接调 api**（只有 POST 走
  `createExecutorSessionRoutes`），所以缺会话时它们抛出 `ExecutorApiError` 而不是返回 404 reply；宿主目前
  用的是 dispatcher 版本（`createExecutorSessionRoutes`），那条路径才有 404。
- **Bridge 的 `ok: false` 是 200 body。** 路由的失败状态只覆盖本包自己的校验错误；提交被 Bridge 拒绝时
  HTTP 仍然是 200，错误在 `BridgeResult` 里。

## 开发

```bash
pnpm --filter dsh-invest-executor-api exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-executor-api exec tsc --noEmit -p tsconfig.tests.json
pnpm --filter dsh-invest-executor-api exec vitest run
```

- spec：`docs/invest/index.html` §05.7（`#ui-implementation`）、§07.4、§08.3、§08.6
- plan：[`2026-11-21-invest-executor-10-api.md`](../../../docs/superpowers/plans/2026-11-21-invest-executor-10-api.md)
- 相邻包：[bridge](../dsh-invest-executor-bridge/README.md)、
  [session-format](../../session/dsh-invest-executor-session-format/README.md)、
  [session-projection](../../session/dsh-invest-executor-session-projection/README.md)、
  [session-title](../../session/dsh-invest-executor-session-title/README.md)
- 包级约束：[AGENTS.md](AGENTS.md)
