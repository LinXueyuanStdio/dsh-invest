# 2026-11-22 — 数据缓存补齐（7 项）

> 触发：图表目录预取与策略 tab 的排查暴露出同一类问题 —— **数据流有缓存，文件型列表/文档没有**。
> 本文把这 7 处落成可执行项；并行分工见 §4。

## 0. 已完成（本次之前）

| 提交 | 内容 |
|---|---|
| `85a14104` | 图表可浏览源延迟登记，目录预取不再阻塞首屏 K 线（history 9.6s → 0.65s） |
| `21895c53` | 标的目录 24h 落盘 + stale-while-revalidate；过期先读盘，后台每天最多刷一次 |
| `f2c1435c` | 执行会话列表/日志按「文件路径 + mtime + size」缓存摘要与解析结果，策略页 5s 轮询不再全量重读 |

## 1. 状态（2026-11-22）

| 项 | 状态 | 提交 |
|---|---|---|
| Executor snapshot / eventStream | ✅ 按 `id + lastSeq` 复用；view 命中时 clone，审批倒计时按当前时刻重算 | `1c5c868f`、`ee162267`、`3fc1c122` |
| 资产 portfolio / order-ledger | ✅ transaction.csv 按文件身份缓存解析；portfolio 不再每次重读 CSV | `a1cb3d80`、`feabcde0` |
| `/state` 集合文件 | ✅ accounts/strategies 按 stat 缓存；写后失效 | `ea635d3a` |
| 策略详情 | ✅ strategy.md / 目录清单 / signal 脚本按 stat 或 5s TTL 缓存 | `d15b0af7` |
| 图表 tabs 列表 | ✅ chart.json summary 按 stat 缓存 | `75106613` |
| 行情 datasets 首帧 | ✅ 最后一帧落 localStorage（有界、24h），peek 先画旧值 | `34a98cef`、`9c1e55f9`、`c814ebc4` |
| 执行会话列表 inspect | ✅ 按 `(id, lastSeq)` 缓存 inspect；5s 轮询不再逐行读日志 | `1bf6bf21`、`aaffdf78` |

同时之前已落：`85a14104`（图表目录预取不阻塞首屏）、`21895c53`（标的目录 24h SWR）、`f2c1435c`（会话列表/日志 stat 缓存）。

## 2. 七个缺口

### P1-1 Executor Session 初始 view

- 现状：[`api.ts`](../../../packages/api/dsh-invest-executor-api/src/api.ts) 的 `snapshot()` 每次从 `fromSeq: 1` 读完整事件日志并重新 `projectExecutorSession`；`eventStream()` 连上时也先读全量。长会话每次打开都重放。
- 方案：`ExecutorSessionRecord` 增加可选 `lastSeq()`；`snapshot` 以 `(id, lastSeq)` 缓存 view（命中时 clone 返回）；`eventStream` 复用未变化的事件数组。
- 文件：`packages/api/dsh-invest-executor-api/src/{source,api}.ts`、`tests/snapshot.spec.ts`、`packages/dsh-invest/src/host/trading/executor-session-service.ts`。
- 验收：同一 `lastSeq` 第二次 `snapshot` 不再迭代 events；`lastSeq` 前进后重新 fold。

### P1-2 资产页 portfolio 重算

- 现状：[`runtime.ts`](../../../packages/dsh-invest/src/host/trading/runtime.ts) 的 `portfolioViews()` 每次遍历所有 Executor Session 的 transactions 并读账户快照；[`order-ledger.ts`](../../../packages/dsh-invest/src/host/trading/order-ledger.ts) 的 `readTransactions()` 每次把 `rows` 置空、重读 CSV。
- 方案：`OrderLedger.load()` 按文件 stat 身份缓存行；`readTransactions()` 不再无条件清空。portfolio view 先依赖台账缓存；如仍慢，再加按台账 lastSeq 的短 TTL。
- 文件：`packages/dsh-invest/src/host/trading/order-ledger.ts`、`tests/host/trading/*`。
- 验收：未变化的 CSV 连续读两次不重新解析；外部追加后下一次读能看到新行。

### P2-1 策略 tab `/state` 集合文件

- 现状：[`collection-store.ts`](../../../packages/dsh-invest/src/host/trading/collection-store.ts) 的 `read()` 每次 `readFile` + `JSON.parse` + 逐条校验 `accounts.json`/`strategies.json`；`/state` 每 10s 一次。
- 方案：按文件 mtime/size 缓存 `CollectionSnapshot`；写成功后更新/失效缓存。
- 文件：`packages/dsh-invest/src/host/trading/collection-store.ts`、`tests/host/trading/collection-store.spec.ts`。

### P2-2 策略详情文档/文件

- 现状：详情页每次打开读 `strategy.md`、目录清单、`signal.*`；宿主没有缓存。
- 方案：`strategy-document`/`strategy-files` 按 mtime/size 缓存；目录清单短 TTL（目录内容变化不易 stat，5s 足够）。
- 文件：`packages/dsh-invest/src/host/trading/strategy-document.ts`、`strategy-files.ts`、对应测试。

### P2-3 图表 tabs 列表

- 现状：[`charts/store.ts`](../../../packages/dsh-invest/src/host/charts/store.ts) 的 `list()` 对每张图 `stat` + 读原始 `chart.json` 做摘要；文件多时每次挂载都要全扫。
- 方案：按 `chart.json` 的 mtime/size 缓存 summary；`list()` 只 `stat` 未变化的图。
- 文件：`packages/dsh-invest/src/host/charts/store.ts`、`tests/host/charts/*`。

### P2-4 行情页 datasets 首帧

- 现状：hub 只保留 30s 的 `last`（[`hub.ts`](../../../packages/dsh-invest/src/host/invest/datasets/hub.ts)）；页面刷新/隔久再开就重新等上游。
- 方案：客户端 `dataset-store` 增加有界快照缓存（localStorage，单条与总量上限；命中先画旧值，WS 首帧覆盖）；或宿主 `last` TTL 提升到分钟级。优先做客户端，服务端 TTL 作为兜底。
- 文件：`packages/dsh-invest/src/client/dataset-store.ts`、`tests/client/dataset-store.spec.ts`。

### P2-5 执行会话列表逐行 inspect

- 现状：[`index.ts`](../../../packages/dsh-invest/src/index.ts) 的 `/executor-sessions` 每 5s 对每一行 `service.inspect()`（读 events + header）。`f2c1435c` 已让未变化日志走缓存，但运行中的会话追加后仍全量重读。
- 方案：`inspect` 复用同一份缓存结果；列表只对可见/运行中的行做详情，或从 `listSessionSummaries` 的已解析结果直接投影 title/status。
- 文件：`packages/dsh-invest/src/index.ts`、`executor-session-service.ts`、对应测试。

## 3. 通用做法

1. **文件型数据用 stat 身份缓存**（路径 + mtime + size），不要用固定 TTL 猜新鲜度。
2. **列表/详情分离**：列表只读摘要；详情才读全文。
3. **写后失效**：写路径更新缓存或清掉 stat 身份，下一次读自然重算。
4. **不碰别人的 WIP**：只按路径 `git add` 自己的文件；并行任务文件集互斥（见 §3）。
5. **验收只跑自己的包**：`pnpm --filter <pkg> run test` / `typecheck`；核心 `build` + `verify`。

## 4. 并行分工

| 车道 | 负责 | 文件集（互斥） |
|---|---|---|
| A | Executor snapshot / eventStream 缓存 | `packages/api/dsh-invest-executor-api/**`、`executor-session-service.ts` |
| B | 图表 tabs 列表 summary 缓存 | `packages/dsh-invest/src/host/charts/**`、`tests/host/charts/**` |
| C | 策略详情文档/文件缓存 | `strategy-document.ts`、`strategy-files.ts`、对应测试 |
| D | `/state` 集合文件缓存 | `collection-store.ts`、对应测试 |
| Lead | order-ledger/portfolio、dataset 首帧、inspect 逐行 | `order-ledger.ts`、`dataset-store.ts`、`index.ts`、`executor-session-service.ts`（与 A 协调） |

## 5. 顺序

1. A、B、C、D 并行；Lead 做 order-ledger。
2. A/B/C/D 合入后，Lead 做 portfolio view（依赖 ledger 缓存）、inspect 逐行、dataset 首帧。
3. 全量：核心 `build` + `verify` + 各包 `typecheck/test`；不跑全仓 `check:all`。
