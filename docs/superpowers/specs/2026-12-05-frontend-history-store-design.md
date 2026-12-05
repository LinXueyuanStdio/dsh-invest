# 前端行情历史：一份 IndexedDB，而不是四处缓存

**Status:** ready-for-agent（第一阶段已实现；分时 spark / 指数 trends 是第二阶段）
**Date:** 2026-12-05
**Decision:** 已收盘 K 线与预测市场历史收进浏览器唯一的历史库
（`src/client/history/*`），内存只留一份同步镜像，持久层是 IndexedDB，按总字节
LRU 淘汰；`getBars` 的读穿透只用于初次历史读取，实时轮询永远打上游。

## 1. 问题

调研时前端至少有这样几份「同一段历史」：

| 位置 | 载体 | 问题 |
|---|---|---|
| Vela `sharedBarStore` | 模块级内存 | 切标的会 purge 其它标的；换页面就没了 |
| 控制器 `barCache` | 每控制器内存 | 与 `sharedBarStore` 重复；渐进批次是覆盖写；含形成中 bar |
| `PREDICTION_HISTORY_CACHE` | 模块级内存 | 60 s TTL，已收盘的概率点也被过期 |
| 详情 tab 的 `MarketApi.bars` | 直接打 provider | 绕开上面两份；同一序列会再拉一次 |
| 昨收 `/router/history?timeframe=1d` | 每次请求 | 不读任何缓存 |
| 自选 `spark`、行情页 `trends` | localStorage / 宿主 SQLite | 历史被 30 min / 7 d TTL 一起过期 |

同一段 K 线在峰值有 3–4 份独立数组；持久层则完全没有统一。

## 2. 决策

### D-1 唯一存储 = IndexedDB + 一份内存镜像

- 数据库：`dsh-invest:history`（version 1），两个 object store：
  `series`（整条序列，紧凑行 `[t,o,h,l,c,v]`）与 `meta`（字节数 / 时间，启动只读它）。
- 内存：`Map<key, HistoryRecord>`，`get()` 同步；`ChartController.getState()` 因此
  仍然不需要变成 async。
- 键：`venue|ticker|timeframe[|session]`，venue 小写；`regular` 与空会话同键。
  复权/会话维度必须进键，否则不同序列会混。
- 写入只收**已收盘** bar（`time + timeframeMs <= now`），形成中那根由实时订阅更新。
- 容量：缺省 64 MiB；超限按 `usedAt` 淘汰整条最旧序列（目标 90%）。
- 失败：IndexedDB 缺席/被禁/配额满只降级成「本次会话内存」，不影响图表。

### D-2 读穿透只在初次历史读取

`withHistory(venue, provider)` 包住 provider：

- `getBars`：`limit <= 2` 是实时轮询/补丁，**永远打上游**；其余先问历史库，
  覆盖 + 新鲜（最新一根不超过 2 个周期）才返回缓存，否则打上游并写回。
- 回补窗口（带 `from`/`to`）不要求「新鲜」，但要求 `coveredFrom` 与窗口根数够。
- `getBarsProgressive`：缓存够就直接返回；否则原样流式拉，每批写回。
- 详情图 / 详情 tab / 昨收走同一套 `cachedBarsFor`；预测历史用
  `session: 'prediction'` 与真实价格序列分开。

### D-3 删除的旧机制

- 控制器 `barCache`（`vela-controller.ts`）：删除；`getState` / `runScript` /
  `cachedBarsOf` 改读历史库，再回退 `sharedBarStore`。
- `PREDICTION_HISTORY_CACHE` 与 60 s TTL：删除；预测历史进历史库。
- 历史库按 Vela 当前深度截尾后再交给脚本（`depthBars`），避免「屏幕 1000 根、
  脚本跑 2 万根」。

## 3. 范围

### 本阶段（已实现）

- 图页、详情图、订单图、昨收、预测市场的已收盘 K 线。
- 新存储与 provider 包装的单元测试。

### 第二阶段（未实现）

- **分时 `spark` / 指数 `trends`**：它们不是 `DataProvider` 的 bars，而是
  `WatchlistQuote` 与 dataset 载荷里的数组，且渲染在第一帧就用到。收进来的前提：
  1. 把历史库通过 `ctx.invest.history` 暴露给子插件（现在只有核心能值导入；
     子插件只许 `import type`）；
  2. 子插件把 `spark` / `trends.points` 从**持久化**里摘掉，改成从历史库异步水合，
     否则只是多存一份而不是少存一份；
  3. 水合失败时退回「先画没有走势列/走势图」而不是空白页。
- **行情快照（quote / dataset）**：会持续变化，需要 TTL，不放进历史库。

## 4. 验收

- `tests/client/history/bars-store.spec.ts`：合并去重、已收盘过滤、cold read、
  并发单飞、坏记录、LRU、持久层失败降级、clear。
- `tests/client/history/provider.spec.ts`：缓存命中不打上游、太旧要打、`limit<=2`
  永远打、progressive 每批写回、覆盖切片。
- 既有 `vela-controller` / `mount` / `previous-close` / `instrument-detail-bars` /
  `prediction` 用例全绿。

## 5. 回滚

删掉 `dsh-invest:history` 数据库即回滚；代码里没有 localStorage 旧键要迁移。
历史是**可重取的缓存**，不是用户数据，不需要迁移脚本。
