# AGENTS.md — dsh-invest-executor-loop

本包是 executor session 的 turn/step 循环：由注入的 clock 驱动，拥有 `clock/*`、`turn/*`、`step/*`、`market/observation`、`risk/assess`、`error/error` 与 `action/result`（经 `compose.recordResult`）的写入顺序，以及 BarInbox 和 `MarketObservationPort` 端口类型。

## 边界

- 只能依赖 `dsh-invest-executor`（契约、`ComposeExecutor`、`nextInboxItem`、`actionCallOf`）与 `dsh-invest-executor-clock`（`Clock` 与 tick 类型）。**不要** import provider、session、projection、API、client 或 LLM 包；`MarketObservationPort` 就是唯一的外部行情入口，宿主适配它，loop 不反向认识宿主。
- loop 不是 writer：所有事件必须走 `compose.append()` 或 `compose.recordResult()`，并且必须经过本包内的 `write()` / `recordResult()` 串行链。另外开一条 `void compose.append(...)` 会破坏 `seq` 与 turn 的原子性，这不是风格问题。
- `venue/*` 由 executor worker 写，`approval/*` 不由任何一方写；本包不能补第二份事实（一次 venue 调用只留 worker 那条记录）。
- `InboxItem` 只能由 `submit`/`claim`/`pumpOne` 产生；本包不得构造 item，也不得替 executor claim（那是 `pumpOne` 内部的事）。`compose.claim` 只用于 compose 自己的 inbox。

## 不变量

- turn 只能由 clock 的 `onTick` 打开。加 `onBar` 开 turn、bar-close 监听、timeframe 去重都是对上游决定的回退。
- `step/start` 之后必须有一条 `step/end`，包括所有 throw 路径；新增分支时先问「这个 step 靠哪条 `finally` 关」。同样，`turn/end` 在 `finally` 里写。
- observe step 永远是第 1 个 step，且空 tick 也要调 `observe(series)`；`market/bar` 永不写。
- executor 的 pump 顺序是 header 顺序、每个 item 一个 step、直到 `pumpOne` 返回 `undefined`。引入并发 pump 会让 `seq` 与 `compose.recordResult` 的假设失效。
- `stop()` 的三步顺序不可交换：abort approval signal → `clock.stop()`（等 active tick）→ 当前 turn 以 `interrupted` 收尾 → `clock/stopped`。把 abort 挪到 `clock.stop()` 之后会让等待中的 approval 卡死 turn，`stop()` 永不 resolve。
- 任何新增失败路径都必须收敛：写 `error/error { code, retryable }` 并关 step，**不能**让 tick handler reject。
- 时间只能从注入的 `now` 取（`LoopDeps.now`），不要直接 `Date.now()`；超时 stamp 的可断言语义依赖它。
- `LoopError.code` 目前只有 `'stopped'` 一个取值，`start()` 在 clock 没有下一次触发时也用它，但状态仍是 `idle`。加新 code 前先看是否有调用方按 code 分支。

## 改动判据

- bar 校验/聚合进 `src/bars.ts`，端口类型与合并规则进 `src/market.ts`，状态机/claim/pump/risk/stop 进 `src/loop.ts`；`src/index.ts` 只做 re-export，**不要**让它长出逻辑。
- 需要新的日志事件、新的 `trigger` 形状或新的 `clock/*` 字段时，改动属于 session-format（plan 01）与 clock（plan 08），不在本包临时加事件——log vocabulary 固定为 16 组。
- 需要新的行情字段时，先改 `MarketObservationPort`，再改宿主适配器 `packages/dsh-invest/src/host/trading/market-observation-host.ts` 与 wiring 计划；只改本包会得到一个永远收不到数据的端口。
- 调用方接线（每 session 一个 clock + 一个 loop、`onBar` 转发、release 顺序）属于 `packages/dsh-invest/src/host/trading/executor-session-runtime.ts`，不要在本包内复制一份 runtime。
- 公共出口只从 `src/index.ts` 增加；不要 deep import `src/*`。上游类型（`InboxItem`、`ApprovalRequest`、`ApprovalStamp`、`AuthorizeDecision`、`ExecutorReceipt`）不从本包转出，需要时让调用方去 `dsh-invest-executor` 取。

## 验证

```bash
pnpm --filter dsh-invest-executor-loop exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-executor-loop exec tsc --noEmit -p tsconfig.tests.json
pnpm --filter dsh-invest-executor-loop exec vitest run
```

只跑本包的用例，不要跑全仓库测试。断言事件序列、返回值与 `step/end` 的 `status`，不要断言日志文案。改了 `package.json` 依赖后从仓库根跑 `pnpm install`。

## 相关文档

- spec：`docs/invest/index.html` §06（`#loop`），以及 §11.2 的 turn/step 形状、§13.1 的包定位
- plan：`docs/superpowers/plans/2026-11-21-invest-executor-08-core-executor-loop.md`（本包）；跨包前提见同目录 01 session-format、04 session、05 projection、07 core-executor、08 clock、14 wiring
- 架构：`docs/architecture/11-layering.md`（发现 → 研究 → 交易的分层，冲突时以它为准）
- 相邻包：[`dsh-invest-executor`](../dsh-invest-executor)、[`dsh-invest-executor-clock`](../dsh-invest-executor-clock)；宿主接线在 [`packages/dsh-invest`](../../dsh-invest)
