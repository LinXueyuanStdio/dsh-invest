# 07 · dataset（榜单 / 资金流 / 任意 JSON）

> 引用都是仓库根相对路径 + 行号（同节内用文件名简写），核实于 2026-11-27。行号会随代码漂移，
> 它只回答「去哪找」。

dataset 是**与 venue 平级**的第二条注册面：一份**命名、参数化**的 JSON 数据。它没有
venue / symbol / timeframe 轴，所以**不要**拿 venue 硬套
（`packages/dsh-invest/src/shared/invest/dataset.ts:2-6`）。

**场景（scene）不是第二个 dataset**：应用插件声明「语义槽位」，provider 用
`provideSceneBinding` 自荐「我能以这个版本供它」。供行情页/首页卡片走 scene（§7），
不要把每张卡片造成一个 dataset id。

先例：`ths`（热榜/北向/涨停揭秘）、`sina`（全球行情快照）、`eastmoney`（热股/板块/涨停、涨跌家数等横截面）。

## 1 · 一份 dataset

```ts
import type { DatasetProvider } from 'dsh-invest';

export const hotList: DatasetProvider = {
  id: 'acme:hot-list',                 // <plugin>:<local>，两段都小写
  plugin: 'dsh-invest-provider-acme',  // 可选：/provider-status 按它归属
  title: { zh: '热度榜', en: 'Hot list' },
  description: { zh: '按成交额排序', en: 'Ranked by turnover' },
  delivery: 'latest',                  // 缺省 latest；日志/事件流用 journal
  params: { market: { type: 'string', description: 'cn | hk | us' } },  // 形状自由，只进目录
  async read(ctx) {
    const { status, body } = await ctx.port.fetchJson('https://api.example.com/hot');
    if (status === 429) throw new Error('rate-limited');
    if (status !== 200) throw new Error(`HTTP ${status}`);
    return { rows: body };              // 任何 JSON 可序列化的载荷
  },
  classifyError(error) { return /rate-limited/.test(String(error)) ? 'rate-limited' : 'upstream-error'; },
};
```

必填只有 `id` / `title` / `read`，其余都可以不写（`shared/invest/dataset.ts:96-146`）。
`asOf` 由核心盖（`packages/dsh-invest/src/shared/invest/dataset.ts:174-175`、`host/invest/datasets/hub.ts:373`）。

**参数名用用户/agent 会写的词，不要用上游字段名**：标的叫 `ticker`（先例
`integrations/dsh-invest-provider-lixinger/src/host/company-dividend.ts:38`、
`integrations/dsh-invest-provider-fmp/src/host/datasets.ts:130`、`integrations/dsh-invest-provider-eastmoney/src/host/datasets.ts:1956`），
日期叫 `date` / `startDate`，行数叫 `limit`。上游的 `ts_code` 这类可以当**别名**收，
但主名必须是前者 —— 参数名是调用方唯一看得见的接口（`ActionArgsSchema` 就是
`Record<string, unknown>`，`shared/actions.ts:85`；核心不解释它，`packages/dsh-invest/src/shared/invest/dataset.ts:108-109`）。

## 2 · id、参数、身份

| 判据 | 规则 | 出处 |
|---|---|---|
| id 形状 | `/^[a-z0-9][a-z0-9._-]*:[a-z0-9][a-z0-9._-]*$/`，两段都非空、都小写 | `shared/invest/dataset.ts:34`、`host/invest/datasets/registry.ts:138-140` |
| 参数根 | **必须是普通对象**；数组/标量 `Date`/`Map` 一律拒 | `packages/dsh-invest/src/shared/invest/dataset.ts:202`,325` |
| 参数深度 | 最多 8 层，根对象算第 1 层 | `packages/dsh-invest/src/shared/invest/dataset.ts:26`,311` |
| 参数字节 | 规范化后 UTF-8 ≤ 2048，**超限是拒绝不是截断** | `packages/dsh-invest/src/shared/invest/dataset.ts:20`,212` |
| 参数取值 | 非有限数（NaN/Infinity）、`undefined`、函数都拒 | `packages/dsh-invest/src/shared/invest/dataset.ts:302-309` |
| 键序 | 递归排序，同一份参数永远落成同一个键 | `packages/dsh-invest/src/shared/invest/dataset.ts:326` |
| 身份 | `(id, canonicalParams, workspace)` → topic 键 `workspace\0dataset\0params` | `packages/dsh-invest/src/shared/invest/dataset.ts:225-240` |

- **参数是身份的一部分**：参数变了就是另一次上游读取，不是翻页。别把 dataset 设计成
  分页接口 —— 每页一个参数 = 每页一次上游。
- 「没传参数」的三种写法（缺省 / `null` / `{}`）必须落成同一个键，否则布局 dataset 会
  因为调用方写法不同各开一条上游（`packages/dsh-invest/src/shared/invest/dataset.ts:230-239`）；非法参数用 `\u0001invalid`
  哨兵段，**绝不**与 `{}` 合并（`packages/dsh-invest/src/shared/invest/dataset.ts:239`）。
- 浏览器侧同样归一（`client/data-api.ts:109`、`client/dataset-store.ts:119,132`）。

## 3 · 注册面

```ts
ctx.effect(() => ctx.invest.provideDatasets(
  acmeDatasets().map((provider) => ({ ...provider, plugin: PLUGIN_NAME })),
), 'acme:datasets');
```

- **`provideDatasets` 是全有或全无**：先整批校验再提交，不存在「插件加载失败但一半
  dataset 出现在 `/datasets` 里」（`host/invest/datasets/registry.ts:160-177`）。
  `provideDataset` 只是它的一元特例（同文件 `:223`）。
- **同 id 再注册抛错**，批内重复与批外重复分开报（`packages/dsh-invest/src/host/invest/datasets/registry.ts:166-171`）。
- 运行期形状还查两件类型管不到的事（`packages/dsh-invest/src/host/invest/datasets/registry.ts:134-153`）：`control` **只能写
  `true`**（写 `false` 会被当成数据源，白得多出 5s 地板与读缓存）；`plugin` 若给必须
  是非空包名。
- **撤销按身份检查**：只删「现在挂着的还是这一项」的条目，迟到的清理不会误删别人
  后注册的同 id provider（`packages/dsh-invest/src/host/invest/datasets/registry.ts:179-187`）。
- **真撤掉了才通知宿主**：`onDatasetRemoved` 只在条目确实被删时回调
  （`host/invest/runtime.ts:472-482`），装配层把它接到 `datasetHub.drop(id)`
  （`packages/dsh-invest/src/index.ts:3079-3080`）；drop 会停掉该 id 的全部 source 并给 sink 发 `down`
  （`host/invest/datasets/hub.ts:863-881`、`host/invest/hub/topics.ts:89-95`）。
  运行面整体 dispose 时同样逐 id 回调（`packages/dsh-invest/src/host/invest/runtime.ts:869-880`）。
- **`plugin` 的用途只有一个**：`/provider-status` 按它把 dataset 归到包
  （`host/invest/provider-status.ts:72-74`）；没有 venue 的源（sina / ths / viben）
  才能在状态表里出现。缺了不会被拒，只是没有归属。
- **与 venue 分开注册**：用一个独立的 `ctx.effect`，这样一块坏了另一块还在
  （`integrations/dsh-invest-provider-eastmoney/src/index.ts:186-217` 的做法）。
- ⚠️ **`dsh-invest:*` 是核心命名空间**，已被占满 5 个：`dsh-invest:detail-news` /
  `-announcements` / `-profile`（`shared/detail.ts:24-28`）与
  `dsh-invest:session-view` / `session-journal`（`shared/invest/session.ts:2-3`）。
  抢这些 id 会撞注册抛错。

## 4 · 硬规则

| 规则 | 数值 / 行为 | 出处 |
|---|---|---|
| 轮询地板 | `max(5000, minIntervalMs ?? 5000)`；坏声明（NaN/负数）退回 5000 | `packages/dsh-invest/src/host/invest/datasets/registry.ts:70-80`,103-109` |
| 控制数据 | `control: true` → 地板 0、不读缓存、没有 last-good | `packages/dsh-invest/src/host/invest/datasets/registry.ts:74`,103-109`、`host/invest/datasets/read.ts:242-267` |
| 读缓存 | `max(5000, cacheTtlMs ?? 5000)`；正缓存 128 条、整缓存 512 KiB | `packages/dsh-invest/src/host/invest/datasets/registry.ts:91-109`、`packages/dsh-invest/src/host/invest/datasets/read.ts:45-48` |
| 失败回退 | 失败 5s 内不再打同一 key；有 last-good 时给带 `stale` 的旧值，不覆盖它 | `packages/dsh-invest/src/host/invest/datasets/read.ts:44-48`,242-267` |
| 读超时 | 8s 折成可重试的 `upstream-error`，并 abort 你的 signal | `packages/dsh-invest/src/host/invest/datasets/read.ts:39`,348-354,410-421` |
| 载荷上限 | 524288 B（可用 `maxBytes` 调）；超限/不可序列化 = 失败，不截断 | `packages/dsh-invest/src/shared/invest/dataset.ts:23`、`packages/dsh-invest/src/host/invest/datasets/read.ts:291-311`,378-381` |
| 参数上限 | 规范化后 2048 B、8 层 | `packages/dsh-invest/src/shared/invest/dataset.ts:20`,26` |
| topic / 轮询上界 | 同时 64 个 topic、32 条轮询上游；到顶给 `rate-limited` | `hub.ts:47-53,796-802` |

- **`minIntervalOf(params)` 只在建 source 时生效**（`hub.ts:775-779`）；目录里的
  `DatasetInfo.minIntervalMs` 是**不带参数**算出来的（`packages/dsh-invest/src/host/invest/datasets/registry.ts:214`），所以实际
  订阅节奏可能比目录值大。本仓库目前没有 provider 声明 `minIntervalOf`（只有契约
  `packages/dsh-invest/src/shared/invest/dataset.ts:129` 与注册表读取点 `packages/dsh-invest/src/host/invest/datasets/registry.ts:71-79`）。
- **被限流时给 `rate-limited`，不是 `upstream-error`** —— 界面据此显示「稍后重试」而不是
  「源坏了」（`integrations/dsh-invest-provider-eastmoney/src/host/datasets.ts:8-15`）。

## 5 · read / subscribe / delivery / control

```ts
subscribe(ctx, emit) {
  const timer = setInterval(() => void tick(emit), ctx.minIntervalMs); // 已取过地板
  const stop = () => clearInterval(timer);
  ctx.signal.addEventListener('abort', stop);
  return { stop };
}
```

- `read` **必选**（`packages/dsh-invest/src/host/invest/datasets/registry.ts:141-143`）；`subscribe` 可选，不实现就由宿主按地板轮询，
  页面看到的仍是同一条 WS（`packages/dsh-invest/src/shared/invest/dataset.ts:87-92`、`hub.ts:780-784`）。
- `ctx.minIntervalMs` **已经取过地板**，别再自己取一次（`packages/dsh-invest/src/shared/invest/dataset.ts:61-69`）。
- `ctx.signal` 在退订/卸载时 abort；你的上游请求要响应它（`packages/dsh-invest/src/shared/invest/dataset.ts:56-57`）。
- **`control: true` 必须实现 `subscribe`**，否则订阅当场 `not-covered`（`hub.ts:499-503`）：
  控制数据没有推送能力就没有意义。
- **`delivery: 'journal'`** = 不合并、按序、有界队列 64（超了 reset），且 emit **跳过
  5s 地板**（`hub.ts:304-307,371-375`）。缺省 `latest`（`packages/dsh-invest/src/host/invest/datasets/registry.ts:213`）。日志/事件
  流用它，横截面数据别用。
- `refresh` 只对轮询源有效；`control`/`push` 的 `refresh` 是空操作（`hub.ts:839-848`）。

**错误码**（`packages/dsh-invest/src/shared/invest/dataset.ts:254-273`、`packages/dsh-invest/src/host/invest/datasets/read.ts:417-421`）：

| 你给什么 | 折成什么 |
|---|---|
| `classifyError` 返回 `rate-limited` / `not-covered` / `unconfigured` / `upstream-error` | 原样（`packages/dsh-invest/src/shared/invest/dataset.ts:118`） |
| 抛错带 `code: 'bad-args'` \| `'cancelled'` | `bad-request` |
| 抛错带别的 code（含 `__proto__` 这类原型键） | `upstream-error` |
| 超时 / 载荷不可序列化 / 超限 / 校验器抛错 | `upstream-error`（核心给，不走你的 `classifyError`） |
| 核心自己：参数非法、hub 无此 id、`control` 无 `subscribe`、topic 到顶 | `bad-request` / `not-covered` / `rate-limited` |

帧上还会出现两个 mux 侧码：`dataset-invalid`（订阅者那一路的投影失败，
`host/mux/broker.ts:112-119`；hub 的载荷校验也用它，但那个钩子没装配，`hub.ts:401-411`）与
`schema-version-unsupported`（订阅者要了没声明的版本，`host/mux/kinds/dataset.ts:128-136`）。

## 6 · 版本面（`current` / `versions` / `project` / `columns`）

```ts
const provider: DatasetProvider = {
  id: 'acme:rows',
  title: { zh: '…', en: '…' },
  current: 2,
  versions: {
    1: { schema: z.object({ rows: z.array(LegacyRow) }), columns: [{ key: 'rows', label: {…}, type: 'number' }] },
    2: { schema: z.object({ rows: z.array(Row) }) },
  },
  project: (data, to) => (to === 1 ? downgrade(data) : data),
  read: async () => ({ rows: … }),
};
```

- 缺省 `current: 1`、`versions: { [current]: {} }`（形状 opaque）
  （`host/invest/datasets/schema.ts:80-83`）。
- **注册期校验 4 条**（`packages/dsh-invest/src/host/invest/datasets/schema.ts:93-115`）：`current` 必须是正整数；`versions` 必须
  包含 `current`；每个版本号必须是正整数；非 `current` 的版本**必须有 `project`**。
  schema 为 `unknown` 结构，必须是 zod 4（结构探测 `safeParse` + `_zod`，跨 zod 副本
  可用，`packages/dsh-invest/src/host/invest/datasets/schema.ts:30-34`）。`shared` 层不 import zod（`packages/dsh-invest/src/shared/invest/dataset.ts:77-85`）。
- **运行期**：订阅者要旧版本 → `project` 投影 → 用**目标版本**的 schema 复验，任何一步
  失败只坏那一条订阅（`packages/dsh-invest/src/shared/invest/dataset.ts:141-145`、`host/mux/kinds/dataset.ts:143-152`）；
  要一个没声明的版本 → `schema-version-unsupported`（同文件 `:127-136`）。
- **版本不进身份**：v1 与 v2 的订阅共用一次上游读（`host/mux/kinds/dataset.ts:11`）。原因见
  `docs/architecture/27-frontend-subscription-plane.md` §D-54。
- 目录下发：`schemas` 是 `toJSONSchema(..., { target: 'draft-2020-12', io: 'output' })`
  的产物，不可表示时该版按 opaque；`columns` 一并下发（`packages/dsh-invest/src/host/invest/datasets/schema.ts:41-49`、
  `packages/dsh-invest/src/host/invest/datasets/registry.ts:190-220`、`shared/mux/wire.ts:91-113`）。`columns.type` 只有
  `string|number|percent|time|currency|boolean`。
- ⚠️ **当前版载荷今天没有 zod 校验**：读路径只查「JSON 可序列化 + 字节上限」
  （`packages/dsh-invest/src/host/invest/datasets/read.ts:378-381`），`hub` 的校验钩子 `validateOf` 有调用点但没有装配处
  （`hub.ts:87,401`、`packages/dsh-invest/src/index.ts:3068`；`host/mux/kinds/dataset.ts:157` 的注释说它验过，
  但那个钩子没有装配处）。所以 `read` 自己要做形状检查，别指望宿主替你拦。
- 声明过的版本是长期承诺：删版本只能换新 id（`packages/dsh-invest/src/shared/invest/dataset.ts:136-140`）。

## 7 · 场景（scene）：应用声明槽位，provider 自荐

一句话：**应用插件拥有语义与版本，provider 只是候选人，核心做选择与记账**。核心里
出现「全球快照/涨跌家数」就是缺陷（`shared/invest/scene.ts:1-13`）。

`SceneDeclaration`（`scene.ts:47-68`）：`id`（与 dataset id 同形，`scene.ts:18-21`）、
`version`（载荷版本）、`title`、`validate`（`true` 或失败原因；纯、快、不碰 IO）、
`accept`（白名单，只能收紧）、`order`（先验顺序）、`budgetMs`（缺省 2000）、
`minIntervalMs`（缺省 5000）—— 两个缺省值在 `scene.ts:36,39`。

`SceneBinding`（`scene.ts:76-104`）：`scene` / `sceneVersion` / `source`（dataset id）/
`plugin` / `available()`（凭据配没配）/ `supports({ params, workspace })`（这组参数归不归我）。
**`sceneVersion` 必须等于场景的 `version`** 才是候选；否则旧绑定自动退出（`host/invest/scenes/registry.ts:118-120`）。

注册期就抛（`packages/dsh-invest/src/host/invest/scenes/registry.ts:182-222`）：场景 id 形状、`version` 正整数、`validate` 是函数、
`budgetMs > 0`、`minIntervalMs ≥ 0`、`accept`/`order` 是合法 dataset id 数组；绑定查
scene 形状、`sceneVersion` 正整数、`source` 合法、`available` 是函数。同 id 场景重复
注册抛错（`:86-88`），`(scene, version, source)` 重复绑定也抛（`:101-103`）。

核心怎么选（`host/invest/scenes/`，只需知道结论）：

- `utility = reliability × speed × freshness`；可靠度 Beta(2,1) 平滑；窗口最近 40 条、
  样本 ≤14 天；`speed = budget/(budget+p50)`；最近一次 `stale` 把 freshness 砍半
  （`score.ts:15-23,68-96`）。
- 冷启动补样本 `n < 3`、同候选间隔 ≥30s；每 30 分钟再探测；换源要有 60s 粘滞 +
  δ=0.05 的优势（`select.ts:26-36,150-190`）。
- 失败一次软降级 30s；连续 2 次硬熔断 60s 起、翻倍至 10 分钟，冷却后半开
  （`arbiter.ts:29-35,140-216`）；`rate-limited` 用上游的 `retryAfterMs` 起冷却
  （`arbiter.ts:204-214`）。
- 一次读最多两个候选：首选失败且剩余预算够 `SCENE_MIN_ATTEMPT_MS`(300ms) 才回退；
  手动 pin 的源不换（`packages/dsh-invest/src/host/invest/scenes/runtime.ts:426-452`）。`declared` 模式关掉整套，只按 `order`
  取第一个（`packages/dsh-invest/src/config.ts:133-136`、`packages/dsh-invest/src/host/invest/scenes/runtime.ts:380-402`）。
- `available()` / `supports()` 返回 false 的候选**不进选择、不记样本**；全 false →
  场景返回 `unconfigured`，卡片据此默认隐藏（`scene.ts:85-104`、`packages/dsh-invest/src/host/invest/scenes/runtime.ts:345-375`）。
  `not-covered` / `bad-args` / `unavailable` 是中性码：记一次尝试但不进打分、不熔断
  （`scene.ts:106-116`）。

`SCENE_SELECTION_MODES = ['auto','declared']`，默认 `auto`（`scene.ts:24,30`），
部署方只从 `cordis.yml` 配（非 volatile，`packages/dsh-invest/src/config.ts:133-136`,190-193`）。

### 本仓库实际存在的 scene id（2026-11-27）

场景全部由**应用插件** `dsh-invest-market` 声明（`packages/dsh-invest-market/src/shared/scenes.ts:187-222`，
注册在 `packages/dsh-invest-market/src/index.ts:170`）；provider 只自荐。

| scene id | 供数 dataset（自荐方） | 备注 |
|---|---|---|
| `market:global` | `sina:global`（sina） | `order: ['sina:global']`（`scenes.ts:188-194`；`integrations/dsh-invest-provider-sina/src/index.ts:38-45`） |
| `market:a-share-indices` | `tencent:index-quotes`（tencent）、`eastmoney:index-quotes`（eastmoney） | `order` 腾讯在前（`scenes.ts:202-209`；`integrations/dsh-invest-provider-tencent-finance/src/index.ts:176-184`；`integrations/dsh-invest-provider-eastmoney/src/index.ts:208-214`） |
| `market:breadth` | `eastmoney:breadth`（eastmoney） | 无 `order`，单候选（`scenes.ts:210-215`；`integrations/dsh-invest-provider-eastmoney/src/index.ts:202-207`） |
| `market:index-valuation` | `lixinger:index-fundamental`（lixinger）、`tushare:index-valuation`（tushare） | 两家都带 `available()`（Token）；tushare 另有 `supports()` 只认 A 股 6 位指数（`scenes.ts:195-201`；`integrations/dsh-invest-provider-lixinger/src/index.ts:56-75`；`integrations/dsh-invest-provider-tushare/src/index.ts:120-148`） |
| `market:crypto-top` | `coingecko:top-coins`（coingecko） | 无 `order`（`scenes.ts:216-221`；`integrations/dsh-invest-provider-coingecko/src/index.ts:142-149`） |

核心自有的 `detail:<section>` 与 `bars:history:<market>` 也是同一套账本里的 plane，
但不在上面这张表里（`docs/architecture/29-realtime-topology.md` §2.2）。

**载荷契约与版本**（`packages/dsh-invest-market/src/shared/scenes.ts:93,120-184`；版本一律 `1`，
改形状就 +1，旧绑定自动退出）。绑定里的 `sceneVersion` 用 `ctx.invest.scenes()` 读回，不要硬编码：

| scene id | `validate` 要求的形状 |
|---|---|
| `market:global` | `{ quotes: [{ id, price, change, changePct }] }` |
| `market:a-share-indices` | `{ marketStatus, quotes: [{ id, ticker, price, changePct }] }` |
| `market:index-valuation` | `{ market, index, peTtm?, peTtmPercentile10y?, pb?, … }`（字段都可选，有值就必须是有限数） |
| `market:breadth` | `{ rising, falling, flat }`，三个有限数 |
| `market:crypto-top` | `{ rows: [{ id, symbol, rank, price, changePct24h }] }` |

`validate` 返回字符串（或抛错）= `malformed`，算一次失败；「这组参数不归我」用
`not-covered` / `bad-args` / `unavailable` 这些中性码，别用 `upstream-error` 烧熔断
（`shared/invest/scene.ts:106-116`）。

**发现与诊断**：`GET /dsh-invest/scenes` 给读数（权重/样本/`next`/reason），并可
`PUT /scenes/:scene/exclude` / `.../pin`（`host/invest/scenes/routes.ts:1-14`）。
scene **不在** `ready.datasets` 里，原因见 §8。

**别把 dataset 命名成 scene id**：同 id 两面都注册时，mux 的 planner 先取 provider
（`host/mux/kinds/dataset.ts:82,96`），而 `DatasetHub.subscribe` 先判场景
（`hub.ts:736-737`），两条传输会选到不同实现。目前靠命名约定避免
（`docs/architecture/29-realtime-topology.md` §6.5）。

## 8 · 浏览器与目录（消费侧）

页面**不读** dataset，只**订阅**（`client/data-api.ts:1-8`）：

```ts
if (!invest.features.includes('datasets')) return;      // 旧宿主少一个功能，不是崩
const off = invest.data?.subscribe('acme:hot-list', { market: 'cn' }, onData, onError, onStatus);
```

- 面只有四个方法：`subscribe` / `refresh` / `peek` / `status`，**没有 `read`**
  （`client/data-api.ts:39-62`）。退订幂等。
- `peek` 只在 `lastTtlMs`（30s）内有效 —— 页面切回来时先用它画，再等新帧
  （`client/dataset-store.ts:19,48-49,185`）。断线时卡片显示旧值，不会偷偷补拉。
- **两个 `datasets` 语义不同**：host 的 `features` 是「注册面」（`host/invest/runtime.ts:422-435`），
  client 的 `features` 是「有 `ctx.invest.data` 这一层」（`client/invest/service.ts:124`）。
  别用一个 `includes` 同时判两件事；client 侧能力宣告**不等于**这次一定装了推送面
  （`client/invest/service.ts:153-159`）。
- 帧上 **`stale: true`** = 上游这次没刷新成功、这是 last-good（`packages/dsh-invest/src/shared/invest/dataset.ts:176-177`）。
  **不许把旧的说成新的**：卡片要么显示「更新于 …」，要么标灰。
- **`source`** = 实际供数的 dataset id，**`degraded: true`** = 发生了现场回退 —— 两个
  都由场景选择层写（`packages/dsh-invest/src/shared/invest/dataset.ts:178-181`、`host/invest/scenes/runtime.ts:269-276`），
  直连 dataset 时没有。它们会原样扇出到 mux 帧，包括 `replay`（`host/mux/broker.ts:112-128`、
  `host/mux/kinds/dataset.ts:154-165`）。
- **目录**：`GET /dsh-invest/datasets` 给 `DatasetInfo[]`，`GET /datasets/:id?params=`
  读一份（`host/invest/datasets/routes.ts:16-19`；本机门在最前 `:155-159`，失败码到
  HTTP 的映射在 `:59-67`）。两者都是**诊断口**：浏览器不读目录、CLI 完全不碰 dataset，
  本仓库当前没有生产消费者。
- `DatasetInfo` 里 `minIntervalMs` / `control` / `delivery` / `hasSubscribe` /
  `plugin` / `current` / `versions` / `schemas` / `columns` 都有（`packages/dsh-invest/src/shared/invest/dataset.ts:149-169`、
  `packages/dsh-invest/src/host/invest/datasets/registry.ts:190-220`）。
- ⚠️ **`ready.datasets` 只列 dataset，不列 scene**，要发现场景只能走
  `GET /dsh-invest/scenes`（`packages/dsh-invest/src/index.ts:5306`、`docs/architecture/29-realtime-topology.md` §4.4）。
  而且浏览器解析 `ready` 时只保留 `id/current/versions/schemas/columns/control/hasSubscribe`，
  **丢掉** `title/description/params/plugin/minIntervalMs/delivery`
  （`shared/mux/wire.ts:420-440`）：卡片要标题和节奏得自己知道，别指望从目录项里读。
- `/health` 的 `datasets` 是**计数**（providers/control/topics/sinks/cache 命中），不是目录
  （`packages/dsh-invest/src/index.ts:5117-5135`）；`/health.scenes` 报场景条数与样本账本（`packages/dsh-invest/src/index.ts:5053-5071`）。

## 9 · 什么时候**不该**用 dataset

| 你有 | 该用 | 为什么 |
|---|---|---|
| symbol + K 线 | venue `history`（[`03`](./03-venue.md) / [`04`](./04-bars.md)） | OHLCV/周期/缺口语义会被摊平成字段表 |
| 要出现在图表标的选择器 | venue `catalog` | 目录有市场/代码规则 |
| 「一只标的的详情」 | venue `detail` 切面（[`05`](./05-detail-quote-stream.md)） | 核心已把三个 section 包成 core-owned dataset（`dsh-invest:detail-*`，`packages/dsh-invest/src/index.ts:4838-4848`），`DetailService` 仍是 resolver；**别自己注册这三个 id** |
| 「自选/资产这几行的报价」 | venue `quote` 切面（`QuoteFacet`，`shared/invest/manifest.ts:386-396`） | 批量报价有 `caps.batch`、未覆盖的 id 放 `missing`；页面消费走 `ctx.invest.quotes`。**为每只标的开一份 dataset 就是返工** |
| 「全市场 24h 涨跌/成交额」 | venue `snapshot` 切面（`Router.tickers`，`host/invest/router.ts:836-845`；宿主缓存 60s，`host/feed/index.ts:1160`） | 一次全量；不是一次命名读取 |
| 应用页面的卡片槽位（涨跌家数/指数估值/全球快照…） | scene（§7） | 换源、熔断、`degraded` 由核心记账；造成 dataset 就得自己实现一遍 |
| 给 agent 一个「读某份数据」的动作 | 动作（[`09`](./09-actions.md)） | dataset 没有动作族；agent 读一份只能走本机 `GET /datasets/:id` |

一句话：**没有标的轴的横截面 JSON** → dataset；**有标的轴** → venue 的对应切面；
**别人（应用）定义的语义槽位** → scene。
