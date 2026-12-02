# catalog 刷新调度与提交路径

Status: ready-for-agent
日期：2026-12-02
范围：`packages/dsh-invest/src/host/catalog/*`、`src/client/components/symbol-search-panel.tsx`

## 1. 要解决的问题

### 1.1 调度

1. 到期集合不排除在途 slot。`run()` 在队列空时重新取整个 `store.due()`，`next_refresh_at` 要等提交完才更新，同一批 slot 会被反复排队。
2. `claim` 失败直接返回，slot 留在 due，1 秒后再选、再失败，直到租约（5 分钟）过期。
3. 定时器是 1 秒轮询：队列非空时每秒醒一次，每次两趟 SQLite。设计文档要求的是「睡到下一个到期时刻」。
4. `daily` 节奏没有错峰，同一市场的 slot 全落在同一个 `close + 15m`；`interval` 只有 ±10% 抖动。
5. 节奏只由「市场有没有 clock」决定，与目录内容的变化率无关。
6. `registerVenue` 的 24h 冷却是第二套排期；`static` / `demand` 的 `next_refresh_at` 是 null，读回来是 undefined，24h 后每次启动都会被重新排队。
7. 每拍只有数量预算，没有时间预算。

### 1.2 停顿

`store.commit` 在宿主事件循环上同步搬四份数据（staging、previous、active、FTS），冷库归档还逐行写一遍。10 万行的「提交 + 20 次搜索」用例本机 1.6s；一次启动几十个到期 slot 排队时，宿主事件循环被反复占住，本地 HTTP、mux 推送与桌面端对话一起卡。

## 2. 目标

- 刷新时点由「这个市场下一次可能产生新目录信息」决定，而不是固定的 24h。
- 同一交易所的多个源共享一个刷新窗口与并发预算。
- 内容没有变化的刷新不产生 generation、不写 FTS、不搬冷库、不发 revision。
- 有变化的提交不再整段占住事件循环。
- 宿主与客户端不再互相放大事件。

## 3. 非目标

- 不把不同 venue 的目录内容合并成一份；slot 仍是 `venue × market`，`venue:ticker` 身份不变。
- 不引入 per-slot 定时器；仍是一个协调器、一个最近到期时刻。
- 不把 catalog 写库搬到 worker thread；本轮在宿主线程内分块让出。

## 4. 刷新时钟

### 4.1 基础周期

`deriveCatalogSlots` 从 manifest 推导，顺序如下：

| 输入 | 周期 |
|---|---|
| `catalog.caps.static === true` | `static`，不自动刷新 |
| 没有市场时钟（连续市场）且 `assetClass === 'prediction'` | `interval`，6h |
| 没有市场时钟，其它 | `interval`，24h |
| 有时钟，`history.caps.timeframes` 含 `<= 1d` 的档位或没有 history 切面 | `daily`，`period: 'day'` |
| 有时钟，最细档位是 `1w` | `daily`，`period: 'week'` |
| 有时钟，最细档位是 `1M` 或更粗 | `daily`，`period: 'month'` |

`1M` / `1q` / `1y` 没有固定毫秒数，按「月级」处理。

`catalog.caps.minRefreshIntervalMs` 可选：provider 知道自己上游的更新节奏时，用它抬高基础间隔；缺省不设。

### 4.2 交易日历

`daily` 节奏取「当地交易日」的最后一个交易时段收盘：

- 周末休市；`clock.holidays` 里的日期休市。两者按 `timezone` 的当地日期判断。
- `period: 'day'`：下一个交易日。
- `period: 'week'`：本周最后一个交易日；已过就下一周。
- `period: 'month'`：本月最后一个交易日；已过就下个月。
- 时点 = 收盘 + `delayMs` + 错峰。
- 向前最多找 400 天；找不到时退回「基础间隔」。
- 仍按 `Intl` 钟面 + 迭代收敛处理 DST；这段逻辑留在 `daily.ts`。

### 4.3 错峰

- 每个 slot 一个确定性偏移：`hash32(slotId) % spreadWindow`，不随重启变化。
- `spreadWindow`：日更 60 分钟，周更 2 小时，月更 6 小时，`interval` 60 分钟。
- 错峰加在 `close + delay` 之后；结果不晚于 `from` 时顺延一个周期。

### 4.4 内容未变的阶梯放宽

`slot` 表持久化 `unchanged_streak`：

- 提交成功且 digest 与前一代相同：`streak += 1`，不建 generation。
- 提交成功且 digest 变化：`streak = 0`。
- 读取失败：`streak` 不变。

下一次时点的周期倍数：

| `unchanged_streak` | 倍数 |
|---|---|
| 0–2 | 1 |
| 3–6 | 2 |
| 7–13 | 7 |
| 14+ | 30 |

- `daily` 的倍数是「跳过几个交易日 / 周 / 月」；`interval` 的倍数是基础间隔相乘。
- 预测市场的倍数上限 4（24h）。
- 任何 slot 的绝对间隔上限 30 天。
- 手动刷新与 `ensureFresh` 不受倍数影响。

### 4.5 新鲜度

`hard_deadline_at = next_refresh_at + retention.hardTtlMs`。放宽周期后不会立刻变成 `stale`；`stale` 表示「这次排期已经迟到」，不再是「数据年龄超过 4 天」。

### 4.6 配置/权限类错误

`unconfigured` / `unauthorized` / `forbidden` / `not-covered` / `bad-args` 不会自己好，不排下一次：

- 失败时把 slot 标 `blocked`，`next_refresh_at` 置空；`due` / `nextDueAt` 不再返回它。
- 启动与 provider 挂载都不重排 blocked 的 slot。
- 手动刷新、`ensureFresh`、provider 配置写入（`providerConfigChanged(id)` → `catalog.resume(id)`）
  会解除；启动时只对 `unconfigured` 查一次 provider 配置，已经配好凭据才恢复。
- 多源时只有**所有**失败都是配置类才暂停；只要有一个可重试失败，仍按退避再试。
- 调度页把 blocked 显示为 paused（缺少凭据 / 凭据无效 / 无权限），不计入 error；
  `/catalog/status` 的 `warming.blocked` 单独计数。
- 错误分类由 provider 的 `CatalogFacet.classifyError` 决定；没声明时宿主按错误上的
  **具体** `code`、HTTP 401/403/402/404 与常见的 token/权限文案兜底。`upstream-error`
  这类泛码不能盖住 401/403；Cloudflare 挑战页的 403 不算无权限。
- `bad-args` 表示参数契约不匹配：上游接口改了，或宿主/provider 传错了。两种情况
  重试都不会好，所以同样暂停自动刷新；出现在目录里时按契约缺陷排查，不靠轮询撞好。

## 5. 同交易所分组

slot 仍按 venue 注册；调度层增加一个只用于刷新窗口与并发预算的分组键：

- 有市场时钟：`clock:<timezone>|<sessions>`（不含 holidays；holidays 只影响各自的下次时点）。
- 无市场时钟：`venue:<id>`。
- manifest 可用 `catalog.caps.group` 显式覆盖，给同一上游交易所的多个源（如 `binance` 与 `ccxt.binance`）一个共同值。

分组约束：

- 同一分组同时最多 1 个上游读在途。
- 同一分组两次读之间至少间隔 2 秒。
- 分组不参与内容合并，也不改变 slot 的 id、标题与搜索归属。

## 6. 协调器

### 6.1 队列

- `demand`：显式刷新（`POST /catalog/refresh`、`ensureFresh`）。按到达顺序，最多 2 个在途。
- `due`：`store.due(now)` 去掉在途 slot，按 `next_refresh_at` 排序，每批最多 8 个。
- `warm`：没有持久行的 slot（首装 / 首次发现）。FIFO，最多 1 个在途，两次之间间隔 5 秒。

同时最多 4 个上游读；提交串行（同一时刻只有一个 slot 在搬 generation）。

`start()` 只把没有状态的 slot 放进 `warm`；已有状态且 `next_refresh_at` 在未来的不排。

### 6.2 定时器

一个 `setTimeout` 指向「最近的 due 时刻」与「下一次 warm 允许时刻」里更早的那个。新 demand、提交完成、失败写回、`refresh()` 都重算一次。没有 1 秒轮询。

### 6.3 租约

`claim` 失败时把 slot 的 `next_refresh_at` 写回 `leaseExpiry(slot) ?? now + 60s`，不再让它留在 due 队头。`leaseExpiry` 是 Store 新增的只读查询。

### 6.4 在途去重

`refreshOne` 开始时把 slot 放进 `inflight`，结束时移除；`due` 选择与 `demand` 入队都跳过 `inflight` 里的 slot。

### 6.5 提交结果

- `unchanged: true`：只发 `slot` 事件（`state: 'active'`），不发 `revision`。
- 有变化：发 `slot`，并在 1 秒去抖后发一次 `revision`；同一批提交共用一个 `revision`。
- `revision` 的值在发送时从 `store.revision()` 读，不用旧值。

### 6.6 停止

`stop()` 记录所有在途读取的 `AbortController`，逐个 abort，再等 `refreshOne` 收尾。不再只等 `ensureFresh` 的 promise。

### 6.7 可观测

`status()` 增加 `queued`、`inflight`、`nextDueAt`、`lastTickMs`。`/catalog/status` 的响应增加同名字段。

## 7. Store

### 7.1 提交

`commit` 改为异步：

1. `normalizeRows` + `digestOf`。
2. digest 与当前 `slot.digest` 相同且 generation > 0：执行 `touch`（更新 `as_of`、`indexed_at`、`next_refresh_at`、`hard_deadline_at`、`unchanged_streak + 1`、`failures = 0`、`state`），返回 `unchanged: true`。不写 staging、不建 generation、不碰 FTS、不归档。
3. 有变化：校验租约；staging 按 2 000 行一批写入，每批之间 `setImmediate` 让出事件循环；最后一段事务完成 `previous ← active`、`active ← staging`、FTS 重建、`slot` 更新、`unchanged_streak = 0`。
4. 冷库归档从 `commit` 移到 `gc`：每次 `gc` 最多归档一个 slot 的上一代，再执行有界 vacuum。

`commit` 返回 `{ generation, rows, digest, bytes, unchanged }`。

### 7.2 排序

`normalizeRows` 按 ticker 的 code unit 排序，不再用 `localeCompare`。ticker 是 ASCII，结果与现有顺序一致且更快。

### 7.3 打开热库

`PRAGMA quick_check` 只在新库或刚迁移的库上跑。已有库直接打开；打开路径不再整库扫描。损坏在查询时报出来，由显式运维动作改名重建，不把检查成本摊到每次启动。

### 7.4 迁移

`SCHEMA_VERSION` 3 → 4：`ALTER TABLE slot ADD COLUMN unchanged_streak INTEGER NOT NULL DEFAULT 0`。原地迁移，不丢目录。

## 8. 服务与路由

- `registerVenue` 不再按 24h 冷却判断。规则：
  - `static` / `demand` 不自动排队。
  - 没有状态：进 warm。
  - 有状态且 `next_refresh_at` 缺失：排一次，提交后由时钟接管。
  - 有状态且 `next_refresh_at` 已到：进 due。
- `/catalog/status` 不再调用 `report()`。响应用 `service.slots()`（一次查询）+ `service.revision()`（一次标量查询），去掉每次的 `sources` N+1；`sources` 仅在 `?sources=1` 时返回。
- `warming` 字段由 `slots` 与 `status()` 推导，形状不变，旧客户端不改。
- `refresh()` 的 `force` 进入队列项，不再忽略。

## 9. 客户端

- `symbol-search-panel` 的 revision 处理改为 400ms 尾沿去抖；一次预热只触发一轮 `catalogStatus + refreshLoadedPages`。
- revision 不再触发 `catalogWarm`（宿主侧预热已经由 warm 队列接管，这个端点是只读回报）。
- `catalogStatus` 保持一次打开一次；宿主侧状态已是廉价查询。

## 10. 接口变更

```ts
// shared/invest/catalog.ts
export type CatalogPeriod = 'day' | 'week' | 'month';

export type CatalogCadence =
  | { kind: 'static' }
  | { kind: 'demand' }
  | { kind: 'interval'; softTtlMs: number }
  | {
      kind: 'daily';
      close: string;
      delayMs: number;
      timezone: string;
      period?: CatalogPeriod;
      holidays?: readonly string[];
    };

export interface CatalogSlotDecl {
  // 现有字段
  /** 调度分组；由 clock/manifest 推导，不写进 wire。 */
  readonly group?: string;
}

export interface CatalogSlotState {
  // 现有字段
  readonly unchangedStreak?: number;
}

// shared/invest/manifest.ts
export interface CatalogCaps {
  // 现有字段
  /** 同一上游交易所的分组名；缺省按市场时钟推导。 */
  readonly group?: string;
  /** 基础刷新间隔下限。 */
  readonly minRefreshIntervalMs?: number;
}

// host/catalog/clock.ts（新）
export interface CatalogClockInput {
  readonly slotId: string;
  readonly cadence: CatalogCadence;
  readonly from: number;
  readonly unchangedStreak?: number;
}
export function nextRefreshAt(input: CatalogClockInput): number | undefined;

// host/catalog/store.ts
export interface CatalogCommitResult {
  readonly generation: number;
  readonly rows: number;
  readonly digest: string;
  readonly bytes: number;
  readonly unchanged: boolean;
}
commit(input: CatalogCommitInput): Promise<CatalogCommitResult>;
leaseExpiry(slot: string): number | undefined;
revision(): number;
```

## 11. 验收

- `tests/host/catalog/clock.spec.ts`：日 / 周 / 月收盘；周末与 holidays；DST；错峰确定；未变阶梯与 30 天上限；预测市场 24h 上限。
- `tests/host/catalog/daily.spec.ts`：补周 / 月最后交易日。
- `tests/host/catalog/slots.spec.ts`：timeframe → period；预测市场 6h；`minRefreshIntervalMs`。
- `tests/host/catalog/coordinator.spec.ts`：在途 slot 不重复入队；`claim` 失败写回排期；`unchanged` 不发 revision；`force` 生效；warm 串行。
- `tests/host/catalog/store.spec.ts`：digest 相同不建 generation、`unchanged_streak` 递增；变化时归零；`commit` 异步。
- `tests/host/catalog/gc.spec.ts`：冷库归档由 gc 承担、每次有界。
- `tests/host/catalog/service.spec.ts`：`static` slot 不因挂载重新排队；缺 `next_refresh_at` 的旧行只排一次。
- `tests/host/catalog/routes.spec.ts`：`/catalog/status` 不再走 `report()`，带 `scheduler` 字段。
- `tests/host/catalog/sources.spec.ts`：错误码 → 配置/权限分类。
- `tests/host/catalog/service.spec.ts`：缺凭据暂停；`resume` 与重启时的凭据检查。
- `tests/host/catalog-schedule.spec.ts`：blocked 显示为 paused 且没有 nextAt。
- 客户端：自选批量加入的 revision 用例等待 400ms 去抖窗口后再断言列表，钉住「一批提交只刷一轮」。

## 12. 不做

- 不做内容合并（不同 venue 的目录仍各自成 generation）。
- 不做 worker thread；分块让出后仍超过单次 200ms 的提交，再单独立项。
- 不改搜索契约、不改 `venue:ticker` 身份、不改 mux `catalog` kind 的载荷形状。
