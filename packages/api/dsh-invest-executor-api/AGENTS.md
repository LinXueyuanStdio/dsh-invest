# AGENTS.md — dsh-invest-executor-api

executor session 的读取面：把 header + 事件日志折成 `ExecutorSessionView`，再给出三条 HTTP 路由与一条
SSE 增量流。它是 wire 的唯一形状定义处，不是事实源。

## 边界

- 只依赖 `dsh-invest-executor`、`-session-format`、`-session-projection`、`-session-title`、
  `-bridge` 五个包；不 import `dsh-invest`（核心插件）、`integrations/*`、React、`node:*`。
  `tests/contract.spec.ts` 对 `src/**/*.ts` 逐文件跑正则，加一条 import 就会红。
- 事实源在别处：事件 schema → `session-format`；fold → `session-projection`；标题 →
  `session-title`；action 目录与提交校验 → `executor` / `bridge`；日志写入与恢复 →
  `session-persistence*`；HTTP 服务器接入 → `packages/dsh-invest/src/host/trading/executor-api-host.ts`。
  本包只读 header 与事件，不 append、不落盘。进程内按 `id + lastSeq` 缓存重放结果（见 README「已知限制」），换进程/会话日志变化即失效。
- `src/view.ts` 只有 type import；运行时 import 集中在 `api.ts` / `source.ts` /
  `snapshot-map.ts` / `chat-baseline.ts` / `v2-view.ts` / `v2-api.ts`（`routes.ts` 只取 `ExecutorApiError`）。
- 公共出口只从 `src/index.ts` 增加，不要 deep import `src/*`；下游只按包名引。

## 不变量

- **出口名单与 view 键集都被测试钉死。** `tests/contract.spec.ts` 断言 `Object.keys(api)` 恰好 22 个
  运行时名字，并断言 `ExecutorSessionView` 的 19 个键（含 `activity` / `turns` / `history`）。增删任何一个
  都要同一条断言一起改。
- **`activity` 是刻意留在 wire 上的原始事件通道。** 它带 `seq/time/type/data`，所以同一份测试里“序列化
  结果不出现 `"clock/`”这类字符串断言只在测试不传 `activity` 时成立；真实 `snapshot()` 一定包含
  `clock/...`、`order/...` 等原始 type。不要为了让它成立去剥掉 `activity`，也不要再开第二条原始事件通道。
- **增量分组覆盖全部事件组。** `PATCH_SECTIONS` 有 16 组；没有专属 view 字段的组（`link` / `step` /
  `market` / `venue` / `error`）映射到空数组，日志里出现任何一组都不会再抛
  `no patch sections for <type>`。加组要同时改 `tests/stream.spec.ts` 里的组清单断言，并决定该组替换哪些
  section。
- **首帧是尾页 baseline，不是整段回放。** `eventStream` 先 yield 一帧 `view/replace`，`seq` = 日志末条，
  `activity` = `selectHistoryPage` 的尾页窗口；之后只对 baseline 之后的事件 yield `view/patch`。
  `event.seq <= lastSeq` 的重复/迟到事件直接跳过，live 轮询走同一道门。投影永远读全量日志：不能拿
  `activity` 窗口当投影输入（会漏掉更早的订单/持仓），也不能只看连接时的日志（追加的事件不进
  title/clock/turns）。patch 必须带 `asOfSeq` / `activity` / `history`，且只带映射出来的 section。
- **错误 code 到 HTTP 状态的映射写在 `routes.ts` 里。** 现在 `not-found` → 404、其余
  `ExecutorApiError` → 400。新增 code 必须同时给出映射，否则会掉进宿主的 500；判断一律用
  `instanceof ExecutorApiError`，别用 `error.code` 字符串兜（跨副本时会漏）。
- **路由匹配是切段，不是模板替换。** `EXECUTOR_SESSION_ROUTES` 里的 `:id` 只是给注册器用的字符串常量；
  `routeOf` 按 `/` 切段匹配具体路径。两边不能各改一份，`tests/routes.spec.ts` 钉住三条路径与 disposer。
- **`registerExecutorSessionRoutes` 的 GET / stream 直接调 api**（只有 POST 绕
  `createExecutorSessionRoutes`），因此它们没有 404 reply，缺会话时抛 typed error。返回的 disposer 必须
  依次释放三个分量；注册器抛错不能吞。
- **builder 是纯函数。** 时间从 `now` 注入，不要在 `view.ts` 里 `Date.now()`；数字一律走
  `decimalString`（非有限数 → `''`，`'0'` ≠ `''`）；投影形状两种都读（`readList`）；不做汇率换算，
  混合币种只报 `'mixed'`。
- **宿主只消费少数出口。** `packages/dsh-invest` import `createExecutorSessionApi`、
  `createExecutorSessionRoutes`，以及 `ExecutorSessionApi` / `ExecutorSessionRecord` /
  `ExecutorSessionSource` / `ExecutorHistoryPage` / `ExecutorHistoryRequest` 等类型；浏览器半只
  `import type` view 类型（`ExecutorSessionView` / `ActionCall` / `ExecutorJournalFrame` …）。改 view 字段或
  这两个函数的行为会直接改下游编译面；改其余导出只影响包内测试。
- **`submit` 不查会话。** 它忽略 `executorSessionId`、不写 inbox、不碰投影，这是“提交只经 Bridge”的边界；
  要加会话校验就得先改 README 与测试，并决定宿主 500 路径怎么变。

## 改动判据

- 属于本包：wire 字段与归一、patch 分组、路由匹配与 body 校验、SSE 帧格式、错误 code 到状态映射。
- 不属于本包：新事件类型 / schema（去 `session-format`）、新投影或投影字段（去 `session-projection`）、
  标题规则（去 `session-title`）、action 目标路由与提交校验（去 `executor` / `bridge`）、凭据与 venue 协议
  （去 `integrations/*`）、HTTP 服务器与探测（去 `packages/dsh-invest` 的 host）。
- 改 `PATCH_SECTIONS` 等于改 client 的增量契约：同步 `PATCH_SECTIONS` 断言与 stream 用例。
- 新增运行时导出 = 改 `tests/contract.spec.ts` 的名字清单；只加类型不受影响。

## 验证

```bash
pnpm --filter dsh-invest-executor-api exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-executor-api exec tsc --noEmit -p tsconfig.tests.json
pnpm --filter dsh-invest-executor-api exec vitest run
```

## 相关文档

- spec：`../../../docs/invest/index.html` §05.7（`#ui-implementation`）、§07.4、§08.3、§08.6
- plan：[`2026-11-21-invest-executor-10-api.md`](../../../docs/superpowers/plans/2026-11-21-invest-executor-10-api.md)
- 相邻包：[bridge](../dsh-invest-executor-bridge/AGENTS.md)、
  [session-format](../../session/dsh-invest-executor-session-format/AGENTS.md)、
  [session-projection](../../session/dsh-invest-executor-session-projection/AGENTS.md)、
  [session-title](../../session/dsh-invest-executor-session-title/AGENTS.md)
- 本包说明：[README.md](README.md) / [README.en.md](README.en.md)
