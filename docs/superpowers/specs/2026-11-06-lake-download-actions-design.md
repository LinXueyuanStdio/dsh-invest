# 行情湖下载动作（`download.*`）设计

状态：设计稿，待评审
日期：2026-11-06
相关：`src/host/lake/*`、`src/host/actions/tool.ts`、`src/shared/actions.ts`

## 1. 目标与边界

把历史数据下载的**控制面**挂到 `invest_action`，让 agent 不依赖浏览器也能完成：

- 发现市场/标的与数据能力；
- 建静态、下载到最新、订阅跟随三类 Intent；
- 查看进度、覆盖、缺口与失败原因；
- 暂停/继续/重试/延长/删除；
- 查看存储占用、补索引、压实。

边界：

- **不做人类专属动作**。界面能做的，agent 都能做（沿用 trading actions 的纪律）。
- **不复制 HTTP 路由的校验**。动作和 `/lake/*` 路由必须走同一套 command 层，
  否则「界面 400、agent 200」只是时间问题。
- **不要求页面在场**。下载写的是工作区湖文件，页面只是展示面。
- 不在动作里返回整湖的原始行；所有列表分页、有上限。

## 2. 动作总览

全部 `side: 'host'`。写操作声明 `class: 'display'`、`displayAt: 'downloads'`
（后台可执行，建议用户去下载页看结果）；读操作保持默认 `headless`。
**不设 `autoOpen`**：动作不抢用户窗口，`list_actions` 的 `auto_open_path` 仍由 agent 显式选择。

| 动作 | 作用 | 幂等 | 超时 |
|---|---|---|---|
| `download.markets` | 列市场、能力、标的数、健康 | pure | 5s |
| `download.symbols` | 解析/搜索某市场标的 | pure | 15s |
| `download.create` | 建 static/latest/follow Intent | `requestId` 幂等 | 30s |
| `download.list` | 列 Intent 摘要（分页） | pure | 10s |
| `download.status` | 单 Intent + 覆盖 + 最近失败 | pure | 10s |
| `download.series` | 单 Intent 的序列行（分页） | pure | 10s |
| `download.pause` | 暂停 | 幂等 | 10s |
| `download.resume` | 继续 | 幂等 | 10s |
| `download.retry` | 清退避/失败后重试 | 幂等 | 10s |
| `download.delete` | 删 Intent（保留已下载文件） | 幂等 | 10s |
| `download.extend` | 延长静态终点 / 改 latest/follow 的 kinds/tfs | 可选 `requestId` | 30s |
| `download.storage` | 占用合计、按市场、压实候选 | pure | 5s |
| `download.reindex` | 补覆盖索引（有界批次） | 可重试 | 30s |
| `download.compact` | 压实 tail/合并 part | 可重试 | 60s |
| `download.wait` | 短轮询直到状态满足 | pure | ≤30s |

命名用 `download.*` 而不是 `lake.*`：对 agent 来说用户语言是「下载历史数据」；
`storage/reindex/compact` 仍属于这个域的维护动作。

## 3. 参数与返回

### 3.1 公共类型

```ts
type Mode = 'static' | 'latest' | 'follow';
type IntentState = 'queued' | 'running' | 'paused' | 'blocked' | 'failed' | 'done' | 'live';
type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d' | '1w' | '1M';

interface IntentRef { intentId: string }
interface MarketRef { venue: string; marketType: string }
interface Selector =
  | { kind: 'list'; symbols: string[] }
  | { kind: 'all' }
  | { kind: 'rank'; rank: number };
```

日期参数统一用 **epoch 毫秒整数**，同时接受 ISO-8601 字符串（带 `Z` 或 offset）；
动作层归一化，命令层只收毫秒。禁止「今天」这种相对词——agent 自己算。

### 3.2 `download.markets`

```json
{ "venue": "binance", "marketType": "usdm" }
```

都可选；省略列全部。返回：

```json
{
  "markets": [{
    "venue": "binance", "marketType": "usdm", "enabled": true,
    "symbols": 533, "symbolsIndexed": true,
    "kinds": ["trade"], "timeframes": ["1h", "1d"],
    "health": { "state": "idle|catching-up|live|error", "lagMs": 0,
                "pendingJobs": 0, "lastError": null, "backoffUntil": null }
  }]
}
```

`symbolsIndexed=false` 时 `symbols=0` 是「未知」，不是「没有标的」；agent 应再调
`download.symbols` 或等名录刷新。

### 3.3 `download.symbols`

```json
{ "venue": "binance", "marketType": "usdm",
  "query": "BTC", "limit": 50, "cursor": null }
```

`limit` 1..200，默认 50。返回：

```json
{ "symbols": ["BTCUSDT", "BTCUSDC"], "nextCursor": null, "total": 2, "order": "symbol" }
```

`query` 是服务端子串/前缀搜索，大小写不敏感；`cursor` 是上一页的 `nextCursor`。
目录取不到时返回可重试的 `data-unavailable`，不返回空数组冒充「没有」。
**动作层不解析 `selector.all/rank`**：那是 `download.create` 的命令层职责。

### 3.4 `download.create`

```json
{
  "venue": "binance", "marketType": "usdm", "mode": "static",
  "selector": { "kind": "list", "symbols": ["BTCUSDT"] },
  "kinds": ["trade"], "tfs": ["1d"],
  "from": 1735689600000, "to": 1767225600000,
  "requestId": "client-generated-uuid"
}
```

规则：

- `mode=static` 必填 `from`、`to`；`latest/follow` 必填 `from`，禁止 `to`
  （否则 agent 会把「追到最新」写成固定终点）。
- `selector` 与顶层 `symbols` 二选一，后者是 `{kind:'list'}` 的糖。
- `kinds` 默认 `['trade']`，`tfs` 默认 `['1d']`；必须在市场能力内。
- `all/rank` 由服务端解析并按 `INTENT_MAX_SERIES` 截断；返回里必须带
  `truncated: true/false`，不能静默少下。
- `requestId` 由 agent 生成；重放返回同一 Intent（`created:false`）。
- 返回创建后的**单条 Intent 摘要**：

```json
{
  "created": true,
  "intent": {
    "intentId": "in_...", "requestId": "...", "state": "queued",
    "venue": "binance", "marketType": "usdm", "mode": "static",
    "selector": { "kind": "list", "symbols": ["BTCUSDT"] },
    "kinds": ["trade"], "tfs": ["1d"],
    "seriesTotal": 1, "seriesDone": 0, "coveragePct": 0,
    "createdAt": 1767225600000, "revision": 3
  },
  "truncated": false
}
```

### 3.5 `download.list`

```json
{ "state": "running", "venue": "binance", "marketType": "usdm",
  "limit": 20, "cursor": null }
```

全部可选。`limit` 1..100，默认 20。按 `createdAt` 倒序、同时间按 id 稳定排序。
返回**Intent 摘要**，不展开 series：

```json
{ "intents": [ { "intentId": "...", "state": "live", "coveragePct": 100,
                 "seriesTotal": 1, "seriesDone": 1, "updatedAt": 0 } ],
  "nextCursor": null }
```

需要「按标的聚合的卡片」时用 `download.status`/`download.series`，不在 list 里复制
UI 的 `projectTasks`——那是展示口径，不是湖的事实口径。

### 3.6 `download.status`

```json
{ "intentId": "in_...", "seriesLimit": 20, "includeAttempts": true }
```

返回：

```json
{
  "intent": { "...": "同上摘要" },
  "coverage": { "pct": 87.5, "seriesTotal": 4, "seriesDone": 3 },
  "series": {
    "items": [{
      "symbol": "BTCUSDT", "kind": "trade", "tf": "1d",
      "segments": [{ "from": 0, "to": 0, "status": "covered" }],
      "firstTs": 0, "lastTs": 0, "parts": 2, "tailRows": 0,
      "blockedBy": []
    }],
    "nextCursor": null, "truncated": false
  },
  "lastAttempt": {
    "at": 0, "error": "upstream 502", "fatal": false
  }
}
```

`seriesLimit` 1..200 默认 20；`includeAttempts` 默认 true。`lastAttempt` 只取该 Intent
最近一条失败（没有则 null），不要返回整份 attempts 日志。

### 3.7 `download.series`

```json
{ "intentId": "in_...", "limit": 50, "cursor": null }
```

分页展开 `status.series.items`，给「某个标的到底缺哪段」用。`limit` 1..200。
每行带 `segments`（闭区间、已排序）、`parts/tailRows/bytes`、`blockedBy`。

### 3.8 控制动作

```json
{ "intentId": "in_..." }
```

- `pause`：已暂停返回 `changed:false`；已完成/失败返回 `bad-args` 说明没有可暂停的活。
- `resume`：不做「恢复即重下」，只清暂停；调度器下一拍按现有覆盖继续。
- `retry`：清退避与 fatal 挡板，不删已下数据；`clearedAttempts` 返回条数。
- `delete`：**只删 Intent/完成事实/暂停事实，不删 part/tail**。返回
  `{ deleted: true, intentId }`；不存在返回 `deleted:false`（幂等）。
- 四个动作都返回最新 Intent 摘要，避免 agent 再查一次。

`download.extend`：

```json
{ "intentId": "in_...", "to": 1767225600000,
  "kinds": ["trade"], "tfs": ["1d"], "requestId": "..." }
```

- static：必须给更远的 `to`，返回 `newIntentId`；旧 Intent 暂停（同一 selector）。
- latest/follow：用 `kinds/tfs` 替换目标，不建新 Intent。
- 旧 Intent 的 `requestId` 不能复用；新 Intent 用调用方给的新 requestId。
- 返回 `{ intent: 新/更新后的摘要, previousIntentId?: string }`。

### 3.9 维护动作

`download.storage`：无参数；返回与 `/lake/storage` 同一份快照（bytes 分解、markets、
compaction、series 计数、freeBytes）。动作层不裁剪，客户端面板和 agent 看同一份事实。

`download.reindex`：

```json
{ "seriesId": "binance:usdm:BTCUSDT:trade:1d" }
```

`seriesId` 可选。给了就只补这一条；没给跑**有界批次**（与路由同一个 batch），
返回 `{ reindexed, failed, remaining, done }`。不无限循环到整湖完成。

`download.compact`：

```json
{ "seriesId": "..." }
```

可选；没给就跑一轮 sweep。返回 `{ compacted, candidates, tailBytes }`。
湖已有压实在跑时返回可重试的 `data-unavailable`（消息说「另一轮压实未结束」），
不要报 `script-error`。

### 3.10 `download.wait`

```json
{ "intentId": "in_...", "until": "done", "timeoutMs": 15000 }
```

`until`：`terminal`（默认）、`done`、`live`、`idle`（不再 queued/running）。
`timeoutMs` 1000..30000。返回：

```json
{ "reached": true, "intent": { "...": "摘要" } }
```

**超时不是失败**：`reached:false` + 当前摘要，agent 自己决定再等还是先报告。
不要在一次工具调用里阻塞几分钟——调度器 60s 一拍，agent 有回合预算。

## 4. 实现结构

```
src/host/lake/control.ts        ← 新增：HTTP 与动作共用的 command 层
src/host/lake/actions.ts        ← 新增：registerDownloadActions
src/host/lake/routes.ts         ← 改为解析参数 + 调 control + 映射 HTTP 状态
src/index.ts                    ← lakeRuntime 就绪后注册动作
```

### 4.1 为什么要有 `control.ts`

现在 Intent 创建/控制/扩展的校验与 CAS 写在 `routes.ts` 里；动作如果直接调
`createIntent`/stores，就会出现第二份排序、第二份 `readOnly` 判断、第二份错误消息。
`control.ts` 只收已归一化的输入，返回投影后的对象，抛带语义的错误：

```ts
type LakeControlError =
  | { code: 'bad-args'; message: string }
  | { code: 'read-only'; message: string }
  | { code: 'not-found'; message: string }
  | { code: 'conflict'; message: string };

interface LakeControl {
  markets(filter?): Promise<MarketView[]>;
  symbols(ref, query, limit, cursor): Promise<SymbolPage>;
  create(input, ctx): Promise<{ created: boolean; intent: IntentView; truncated: boolean }>;
  list(filter): Promise<IntentPage>;
  status(intentId, seriesLimit): Promise<StatusView>;
  series(intentId, limit, cursor): Promise<SeriesPage>;
  control(intentId, action): Promise<IntentView>;
  extend(intentId, patch, ctx): Promise<{ intent: IntentView; previousIntentId?: string }>;
  storage(): Promise<StorageSnapshot>;
  reindex(seriesId?): Promise<ReindexResult>;
  compact(seriesId?): Promise<CompactResult>;
}
```

`createLakeControl(deps: () => LakeRouteDeps | undefined)`；动作拿不到 deps（湖未启动）
时 `not-implemented`，不要返回假数据。

### 4.2 注册

在核心 `apply` 里，`lakeRuntime` 创建后：

```ts
registerDownloadActions(actionsRegistry, () => lakeRuntime.deps(), {
  // 可选：观测/测试注入
});
```

- 返回 disposer，插件卸载时注销；与 trading/charts actions 同一纪律。
- `investActions` 注册表不存在（老宿主）时跳过并 warn，不影响湖本身。
- 动作执行在**调用方工作区**的湖上：`deps()` 已经是该实例的根；多工作区路由
  以后再抽，v1 与 UI 使用同一个根，避免「agent 写 A、界面看 B」。

### 4.3 错误映射

建议在 `ActionErrorCode` 增加一个 `read-only`（非重试）：

- `bad-args`：参数形状、市场不存在、Intent 不存在、状态不允许该控制；
- `data-unavailable`：目录/行情上游取不到、压实忙（可重试）；
- `read-only`：另一个实例持有写锁；消息带 writer pid（有的话）；
- `timeout`：动作自身超时；`wait` 超时**不用**它；
- `not-implemented`：这个部署没有湖运行时；
- `script-error`：其余未预期异常。

HTTP 侧把同一组错误映射到 400/404/409/500；错误消息只写一遍。

## 5. Agent 工作流

### 5.1 下载 BTC 最近 90 天日线

```text
download.markets {venue:"binance",marketType:"usdm"}
download.symbols {venue:"binance",marketType:"usdm",query:"BTCUSDT"}
download.create {mode:"static", selector:{kind:"list",symbols:["BTCUSDT"]},
                 kinds:["trade"], tfs:["1d"], from:..., to:..., requestId:"..."}
download.wait {intentId:"in_...", until:"done", timeoutMs:15000}
download.status {intentId:"in_..."}   // 没到 terminal 再看缺口/失败
```

### 5.2 订阅

`mode:"follow"`、省略 `to`；`download.wait until:"live"`；之后 `download.status`
看覆盖是否追平，不要重复创建同一 `requestId`。

### 5.3 卡住/失败

`download.status` → `lastAttempt.error/fatal`：
- 非 fatal：`download.retry`；
- fatal（symbol 不支持）：换标的或 `download.delete`；
- `coveragePct` 长期不动且 `blockedBy` 非空：先看 `download.markets` 的 health/backoff。

### 5.4 磁盘

`download.storage` → 候选多时 `download.compact`；index 计数器与磁盘不符时
`download.reindex`（有界批次，循环调用直到 `done`）。

## 6. 测试

单元（host，fake deps）：

1. 注册表：15 个动作名字唯一、`side=host`、写动作 class/displayAt、timeout 有值。
2. `create`：static 缺 to、latest 带 to、selector 与 symbols 同时给、市场不存在、
   `requestId` 重放 `created:false`、`all` 截断 `truncated:true`。
3. `list/status/series`：分页 cursor、limit 上限、series 截断标记、无 attempts 时 null。
4. 控制：pause/resume/retry/delete 幂等；delete 不存在返回 deleted:false；
   extend static 旧 Intent 暂停、新 Intent 指向更远 to。
5. 只读：写动作 `read-only`，读动作仍成功。
6. `wait`：立即满足、超时返回 reached:false（不是 timeout 错误）。
7. `storage/reindex/compact`：有界批次、compact busy 映射 data-unavailable。

路由回归：现有 `/lake/*` 测试必须全部保持；control 抽取只改调用路径，不改状态码。

E2E（可选，一条）：agent 通过 `invest_action` 建一条 7d/1h 下载，`wait` 到 done，
再 `storage` 看到非零；不在 E2E 里跑 compaction 全湖。

## 7. 分阶段

1. **P1 读动作**：markets/symbols/list/status/series/storage + control 抽取 +
   `read-only` 错误码；路由回归。
2. **P2 写动作**：create/pause/resume/retry/delete/extend；requestId/幂等测试。
3. **P3 维护/等待**：reindex/compact/wait；compact busy 映射。
4. **P4 文档**：`list_actions` 里的描述、agent skill 示例、README/RESULTS 更新。

## 8. 未决

- **`download.delete` 是否级联删数据**：本设计选择不删（与 UI 一致），只删 Intents。
  如果用户预期「删任务腾空间」，应另设 `download.purge`，不要偷偷改 delete 语义。
- **`read-only` 是否新增错误码**：新增更准确，但要同步 tool 错误文案与
  `ActionErrorCode` 封闭集合；若不想动契约，退化为 `not-implemented` 但消息必须说清。
- **多工作区**：v1 动作与 UI 同根；跨工作区下载需宿主提供 `cwd -> lake deps` 映射，
  在此之前不要用 `context.cwd` 拼路径。
- **`selector.all` 的实际截断上限**：沿用 `INTENT_MAX_SERIES`，但动作返回
  `truncated`；如果用户要全市场，应显式分批，不要静默。
