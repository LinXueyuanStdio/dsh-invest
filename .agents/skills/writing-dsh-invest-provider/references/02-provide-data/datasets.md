# dataset：榜单 / 资金流 / 任意 JSON

dataset 是**与 venue 平级**的第二条注册面：一份**命名、参数化**的 JSON 数据。它没有
venue / symbol / timeframe 轴，所以**不要**拿 venue 硬套。

**先做[全链路接入](dataset-chain.md)，最后交付[强制验收 D1–D9](../10-checklists/06-dataset-and-config.md)。**
应用声明业务场景，provider 把 dataset 绑定到支持的场景版本。首页动态卡片还需[卡片注册](../03-provide-ui/home.md)。
页面一律通过 [scene](scenes.md) 消费业务数据，单源也一样。

先例：热榜/北向/涨停揭秘（ths）、全球行情快照（sina）、热股/板块/涨跌家数等横截面
（eastmoney）。

## 1 · 一份 dataset

```ts
import type { DatasetProvider } from 'dsh-invest';
import { hotListDataset } from './host/dataset.ts';
import { pacedFetch } from './host/pacing.ts'; // 本包按上游配额实现的共享出站函数

const hotList: DatasetProvider = hotListDataset(pacedFetch);
ctx.effect(() => ctx.invest.provideDataset(hotList), 'acme:dataset');
```

见[完整读取样例](../../templates/provider/src/host/dataset.ts)。`pacedFetch(ctx, url)` 管理共享排队、
冷却与取消，内部通过 `ctx.port.fetchJson` 出站。`read` 校验业务参数、解析响应和分类错误。
第 3 节批量注册是另一种写法，同一 id 只注册一次。

`id` / `title` / `read` 是契约必填项。接入时补上 `plugin` 归属并明确刷新节奏。`asOf` 由核心盖。

**参数名用用户/agent 会写的词，不要用上游字段名**：标的叫 `ticker`，日期叫 `date` /
`startDate`，行数叫 `limit`。上游的 `ts_code` 这类可以当**别名**收，但主名必须是前者 ——
参数名是调用方唯一看得见的接口；核心不解释它。

## 2 · id、参数、身份

| 判据 | 规则 |
|---|---|
| id 形状 | `/^[a-z0-9][a-z0-9._-]*:[a-z0-9][a-z0-9._-]*$/`，两段都非空、都小写 |
| 参数根 | **必须是普通对象**；数组/标量 `Date`/`Map` 一律拒 |
| 参数深度 | 最多 8 层，根对象算第 1 层 |
| 参数字节 | 规范化后 UTF-8 ≤ 2048，**超限是拒绝不是截断** |
| 参数取值 | 非有限数（NaN/Infinity）、`undefined`、函数都拒 |
| 键序 | 递归排序，同一份参数永远落成同一个键 |
| 身份 | Reader 按工作区、dataset id、规范化参数共享。Hub 的 topic 键为 `workspace\0via\0id\0canonicalParams`，`via` 区分 scene 与 dataset |

- 参数参与读取身份。业务按窗口消费时暴露日期范围或 `limit`，由 provider 在一次读取内处理上游分页。
  不要直接把上游页码暴露给页面，每个页参数都会形成独立缓存键并消耗上游额度。
- 「没传参数」的三种写法（缺省 / `null` / `{}`）必须落成同一个键，否则布局 dataset 会
  因为调用方写法不同各开一条上游；非法参数用哨兵段，**绝不**与 `{}` 合并。

### 上游分页、文件与超时

- 按请求窗口取够即停。对页数、重试和回溯天数设上限，每次出站前检查取消和共享冷却。
  用空尾页、游标不动、重复页、缺页、翻页跨交易日做反例。能确定数据缺失时按契约标明部分结果
  或返回错误，避免把中途失败当成正常结束。相邻日期或补全请求也受同一预算约束。
- 按业务身份检查完整性。成分名单比对预期总数和唯一标识。逐笔可能同秒、同价、同量，
  优先用序号或有序接缝匹配，只去掉已确认的页间重叠。测试同时保留合法重复并去掉重复接缝。
- 文件先验状态与格式，压缩包限制下载大小、解压累计大小和实际输出。TCP 按协议校验响应类型、
  回显方法和分页结束条件。只给已核实的协议差异加精确分支，保留错误类型与错误方法的拒绝用例。
- 估算总读时长时计入排队、翻页、读正文、解压和解析。分别量取单请求 `timeoutMs`、
  整次 `readTimeoutMs` 和结果 JSON 的 UTF-8 字节数。大文件先限输入与解压，再核对 `maxBytes`、
  mux 和两端快照。用正常窗口和最大窗口验证，局部放宽要有实测依据。见[预算与复测](dataset-acceptance.md)。

## 3 · 注册面

```ts
ctx.effect(() => ctx.invest.provideDatasets(
  acmeDatasets().map((provider) => ({ ...provider, plugin: PLUGIN_NAME })),
), 'acme:datasets');
```

- **`provideDatasets` 是全有或全无**：先整批校验再提交，不存在「插件加载失败但一半
  dataset 出现在 `/datasets` 里」。`provideDataset` 只是它的一元特例。
- **同 id 再注册抛错**，批内重复与批外重复分开报。
- 运行期形状还查两件类型管不到的事：`control` **只能写 `true`**（写 `false` 是**注册期
  抛错**，不是「当成数据源」）；`plugin` 若给必须是非空包名。
- **撤销按身份检查**：只删「现在挂着的还是这一项」的条目，迟到的清理不会误删别人
  后注册的同 id provider。
- **真撤掉了才通知宿主**：`onDatasetRemoved` 只在条目确实被删时回调；装配层把它接到
  `datasetHub.drop(id)`，drop 会停掉该 id 的全部 source 并给 sink 发 `down`。
- **`plugin` 的用途只有一个**：`/provider-status` 按它把 dataset 归到包；没有 venue 的源
  才能在状态表里出现。缺了不会被拒，只是没有归属。
- **与 venue 分开注册**：用一个独立的 `ctx.effect`，这样一块坏了另一块还在。
- `dsh-invest:*` 留给核心的详情和执行会话等数据，provider 使用自己的命名空间。

## 4 · 硬规则

| 规则 | 数值 / 行为 |
|---|---|
| 轮询地板 | `max(5000, minIntervalMs ?? 5000)`；坏声明（NaN/负数）退回 5000 |
| 控制数据 | `control: true` → 地板 0、不读缓存、没有 last-good |
| 读缓存 | `max(5000, cacheTtlMs ?? 5000)`；正缓存最多 128 条、单条 6 MiB、合计 8 MiB |
| 失败回退 | 普通读取失败后同键负缓存 5s，强制刷新可绕过负缓存，仍受出站限流约束；有 last-good 时给带 `stale` 的旧值，不覆盖它 |
| 读超时 | 默认 8s，`readTimeoutMs` 可调，超时折成可重试的 `upstream-error`，并 abort 你的 signal |
| 载荷上限 | 524288 B（可用 `maxBytes` 调）；超限/不可序列化 = 失败，不截断 |
| 参数上限 | 规范化后 2048 B、8 层 |
| topic / 轮询上界 | 同时 64 个 topic、32 条轮询上游；到顶给 `rate-limited` |

- `minIntervalOf(params)` 用于按具体参数创建 dataset 或原生推送 source。目录和轮询 scene
  计算候选间隔时不传参数。轮询 scene 初始下限取声明和各候选下限的最大值，读成功后可按
  选中源的下限更新。跨参数和接口的配额由 provider 共享控制。
- 表中读缓存属于进程内 Reader。Hub 的 SQLite 与浏览器 IndexedDB 另见[缓存恢复与失效](dataset-chain.md)。
- **被限流时给 `rate-limited`，不是 `upstream-error`** —— 界面据此显示「稍后重试」而不是
  「源坏了」。

## 5 · read / subscribe / delivery / control

原生推送的 `subscribe(ctx, emit)` 负责建立上游流、解析并校验完整帧、调用 `emit(data)`，
返回带幂等 `stop()` 的句柄。收到 `ctx.signal` 取消时释放连接、监听器和计时器。
仅需轮询就实现 `read`，让宿主调度。

- `read` 必选。普通轮询场景走 Reader。需要原生推送时还要由应用声明 `push: true` 并锁定唯一来源。
- `ctx.minIntervalMs` **已经取过地板**，别再自己取一次。
- `ctx.signal` 在退订/卸载时 abort；你的上游请求要响应它。
- **`control: true` 必须实现 `subscribe`**，否则订阅当场 `not-covered`：控制数据没有推送
  能力就没有意义。
- **`delivery: 'journal'`** = 不合并、按序、有界队列 64（超了 reset），且 emit **跳过
  5s 地板**。缺省 `latest`。日志/事件流用它，横截面数据别用。
- `refresh` 只对轮询源有效；`control`/`push` 的 `refresh` 是空操作。

**错误码**：

| 你给什么 | 折成什么 |
|---|---|
| `classifyError` 返回 `rate-limited` / `not-covered` / `unconfigured` / `upstream-error` | 原样 |
| 未提供分类或返回 `undefined` | 读取异常 `code`，上述四种码原样保留 |
| 抛错带 `code: 'bad-args'` \| `'cancelled'` | `bad-request` |
| 抛错带未知 code（含 `__proto__` 这类原型键） | `upstream-error` |
| 超时 / 载荷不可序列化 / 超限 / 校验器抛错 | `upstream-error`（核心给，不走你的 `classifyError`） |
| 核心自己：参数非法、hub 无此 id、`control` 无 `subscribe`、topic 到顶 | `bad-request` / `not-covered` / `rate-limited` |

## 6 · 版本面（`current` / `versions` / `project` / `columns`）

```ts
const provider: DatasetProvider = {
  id: 'acme:rows',
  title: { zh: '…', en: '…' },
  current: 2,
  versions: {
    1: { schema: z.object({ rows: z.array(LegacyRow) }), columns: [{ key: 'rows', label: { … }, type: 'number' }] },
    2: { schema: z.object({ rows: z.array(Row) }) },
  },
  project: (data, to) => (to === 1 ? downgrade(data) : data),
  read: async () => ({ rows: … }),
};
```

- 缺省 `current: 1`、`versions: { [current]: {} }`（形状 opaque）。
- **注册期校验 4 条**：`current` 必须是正整数；`versions` 必须包含 `current`；每个版本号
  必须是正整数；非 `current` 的版本**必须有 `project`**。
  schema 为 `unknown` 结构，必须是 zod 4（结构探测 `safeParse` + `_zod`，跨 zod 副本
  可用）。
- **运行期**：订阅者要旧版本 → `project` 投影 → 用**目标版本**的 schema 复验，任何一步
  失败只坏那一条订阅；要一个没声明的版本 → `schema-version-unsupported`。
- **版本不进身份**：v1 与 v2 的订阅共用一次上游读。
- 目录下发：`schemas` 是 `toJSONSchema(..., { target: 'draft-2020-12', io: 'output' })`
  的产物，不可表示时该版按 opaque；`columns` 一并下发。`columns.type` 只有
  `string|number|percent|time|currency|boolean`。
- ⚠️ **当前版载荷今天没有 zod 校验**：读路径只查「JSON 可序列化 + 字节上限」。所以
  `read` 自己要做形状检查，别指望宿主替你拦。
- 声明过的版本是长期承诺：删版本只能换新 id。

## 7 · 场景（scene）

应用用 `provideScene` 声明载荷契约，provider 用 `provideSceneBinding` 把已注册的 dataset 绑定到场景。
即使只有一个候选，页面也通过场景取业务数据。详见 [场景注册与消费](scenes.md)。
`GET /datasets/:id` 只诊断 dataset，场景清单看 `GET /dsh-invest/scenes`。

## 8 · 浏览器与目录（消费侧）

业务页面通过 scene 订阅：

```ts
if (!invest.features.includes('datasets')) return;      // 旧宿主少一个功能，不是崩
const off = invest.data?.scene.subscribe('acme:hot-stocks', { market: 'cn' }, onData, onError, onStatus);
```

- 场景提供 `subscribe` / `refresh` / `peek`，连接状态看 `data.status()`，**没有 `read`**。退订幂等。
- `peek` 先读最近帧，内存默认 30s，过期可命中 IndexedDB 镜像。首次未命中在 `data.ready?.()` 后重查，避免旧值覆盖新帧。
- **两个 `datasets` 语义不同**：host 的 `features` 是「注册面」，client 的 `features`
  是「有 `ctx.invest.data` 这一层」。别用一个 `includes` 同时判两件事。
- 帧上 **`stale: true`** = 失败回退的 last-good 或持久化快照回放。
  **不许把旧的说成新的**：卡片要么显示「更新于 …」，要么标灰。
- **`source`** = 实际供数的 dataset id，**`degraded: true`** = 发生了现场回退 —— 两个
  都由场景选择层写，直连 dataset 时没有。
- **目录**：`GET /dsh-invest/datasets` 给 `DatasetInfo[]`，`GET /datasets/:id?params=`
  读一份。两者用于诊断，不供业务页面取数。
- `DatasetInfo` 里 `minIntervalMs` / `control` / `delivery` / `hasSubscribe` / `plugin` /
  `current` / `versions` / `schemas` / `columns` 都有。
- 握手目录 `ready.datasets` 列出 dataset。查场景和选源用 `GET /dsh-invest/scenes`，卡片标题与刷新策略由应用明确声明。
- `/health` 的 `datasets` 是**计数**（providers/control/topics/sinks/cache 命中），不是
  目录；`/health.scenes` 报场景条数与样本账本。

## 9 · 什么时候**不该**用 dataset

| 你有 | 该用 | 为什么 |
|---|---|---|
| symbol + K 线 | venue `history`（`<skill_dir>/references/02-provide-data/venue-manifest.md` / `<skill_dir>/references/02-provide-data/bars.md`） | OHLCV/周期/缺口语义会被摊平成字段表 |
| 要出现在图表标的选择器 | venue `catalog` | 目录有市场/代码规则 |
| 「一只标的的详情」 | venue `detail` 切面（`<skill_dir>/references/02-provide-data/detail-quote-stream.md`） | 核心已把三个 section 包成 core-owned dataset（`dsh-invest:detail-*`）；**别自己注册这三个 id** |
| 「自选这几行的报价」 | venue `quote` 切面 | 批量报价有 `caps.batch`、未覆盖的目标放 `missing`；页面消费走 `ctx.invest.quotes`。**为每只标的开一份 dataset 就是返工** |
| 「全市场 24h 涨跌/成交额」 | venue `snapshot` 切面 | 一次全量；不是一次命名读取 |
| 应用页面的卡片槽位（涨跌家数/指数估值/全球快照…） | scene（`<skill_dir>/references/02-provide-data/scenes.md`） | 换源、熔断、`degraded` 由核心记账；造成 dataset 就得自己实现一遍 |
| 给 agent 一个「读某份数据」的动作 | 动作（`<skill_dir>/references/06-actions.md`） | dataset 没有动作族 |

一句话：**没有标的轴的横截面 JSON** → dataset；**有标的轴** → venue 的对应切面；
**别人（应用）定义的语义槽位** → scene。
