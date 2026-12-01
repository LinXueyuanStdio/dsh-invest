# 场景第二源实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给 21 个单源场景各加一个第二源，全部落在既有 provider 包里。

**Architecture:** 候选是 dataset id，场景请求参数原样传给候选。载荷已同形的只加一条 `SceneBinding`；形状不同的用 `SceneBinding.adapt`（已落地）映射；需要新数据面的在 provider 里加 dataset，一次读取按场景形状给两段（`{rows, losers}` 这类）。

**Tech Stack:** TypeScript + Cordis 插件面（`ctx.invest.provideDatasets` / `provideSceneBinding`）、vitest、pnpm workspace。

**Spec:** [2026-12-01-scene-second-sources-design.md](../specs/2026-12-01-scene-second-sources-design.md)

## Global Constraints

- 场景 id 一律不改名：`home:ranking:eastmoney.etf-amount` 等原样使用。
- 场景请求参数由应用给（首页榜单来自 `HOME_RANKING_SEED.dataset.params`）；dataset 必须接受这组参数，多余参数要么忽略、要么按自己的 schema 收。
- 需要 Token / API Key 的候选必须声明 `available()`；参考 `tushare/src/index.ts` 的 `market:index-valuation` 绑定。
- 凭据只走 `credentialStore` / `credentials`；值不进 manifest、日志、错误消息、界面。
- 新增 provider 面按上游官方公开接口；本计划的第二源都是既有包加面，`tushare:moneyflow-dc` 按「东财口径的转口」标注。
- 每个任务只跑自己的测试文件，不跑全量。

## Review Focus

- **场景参数与 dataset 不匹配**：首页榜单会传 `{limit, sort, period}`；不认识这些参数的 dataset 回 `bad-args`，整个候选失效。预期：写错参数时该候选退出，另一源照常出数。
- **未配置凭据的候选**：没声明 `available()` 时会被记成「源坏了」，两次后熔断。预期：未配置的候选显示 `configured: false`、不记样本。
- **换源后的口径漂移**：ETF 1743 条 vs 沪深 ETF 池、Binance 交易对 vs 币种、TuShare 只算有成交的票。预期：换源后行数/标的集合可以不同，但字段齐全、没有空列。
- **非交易日**：周末/节假日时 `tradeDate=今天` 的表为空。预期：龙虎榜/资金流/涨跌家数自动落到最近一个交易日，不是 0 行或 0/0/0。
- **名称缺失**：TuShare 的 `daily` 没有 name；Binance 没有币种全名。预期：缺名称的行用代码兜底，不出空白行。

---

### Task 1: 新浪 ETF 三条榜

**Files:**
- Modify: `integrations/dsh-invest-provider-sina/src/index.ts:41`
- Test: `integrations/dsh-invest-provider-sina/tests/index.spec.ts:56`

**Interfaces:**
- Consumes: `SINA_ETF_QUOTES_DATASET`（已在该文件导入，用于 `market:etf-ranking`）。
- Produces: 三条绑定，source 都是 `sina:etf-quotes`。

- [x] **Step 1: 写失败测试**

在 `tests/index.spec.ts` 的绑定断言里补三条：

```ts
{ scene: 'home:ranking:eastmoney.etf-amount', sceneVersion: 1, source: 'sina:etf-quotes', plugin: name },
{ scene: 'home:ranking:eastmoney.etf-gainers', sceneVersion: 1, source: 'sina:etf-quotes', plugin: name },
{ scene: 'home:ranking:eastmoney.etf-losers', sceneVersion: 1, source: 'sina:etf-quotes', plugin: name },
```

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-sina exec vitest run tests/index.spec.ts`
Expected: FAIL —— 绑定数组长度 6，期望 9。

- [x] **Step 3: 在 bindings 数组里加三条**

```ts
{ scene: 'home:ranking:eastmoney.etf-amount', source: SINA_ETF_QUOTES_DATASET },
{ scene: 'home:ranking:eastmoney.etf-gainers', source: SINA_ETF_QUOTES_DATASET },
{ scene: 'home:ranking:eastmoney.etf-losers', source: SINA_ETF_QUOTES_DATASET },
```

- [x] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-sina exec vitest run tests/index.spec.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-sina/src/index.ts integrations/dsh-invest-provider-sina/tests/index.spec.ts
git commit -m "feat(sina): ETF 榜单兼供首页三条榜"
```

---

### Task 2: 东财可转债三条榜

**Files:**
- Modify: `integrations/dsh-invest-provider-eastmoney/src/index.ts:231`
- Test: `integrations/dsh-invest-provider-eastmoney/tests/index.spec.ts`

**Interfaces:**
- Consumes: 现有 `fakeHost` 替身需要补 `provideSceneBinding` 记录器。
- Produces: 三条绑定，source 都是 `eastmoney:convertible-quotes`。

- [x] **Step 1: 写失败测试**

新增用例，替身里加：

```ts
const bindings: Array<{ scene: string; source: string }> = [];
// invest 上补：
provideSceneBinding(binding: { scene: string; source: string }) {
  bindings.push(binding);
  return () => {};
},
```

断言：

```ts
expect(bindings.map((one) => one.scene)).toEqual(expect.arrayContaining([
  'home:ranking:sina.convertible-gainers',
  'home:ranking:sina.convertible-amount',
  'home:ranking:sina.convertible-losers',
]));
expect(bindings.filter((one) => one.source === 'eastmoney:convertible-quotes')).toHaveLength(4);
```

（4 = `market:convertible-ranking` + 三条首页榜。）

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/index.spec.ts`
Expected: FAIL —— 只有一条可转债绑定。

- [x] **Step 3: 在 `eastmoney:scene` 的 registerEffect 里加三条**

```ts
const convertibleHomeDispose = [
  'home:ranking:sina.convertible-gainers',
  'home:ranking:sina.convertible-amount',
  'home:ranking:sina.convertible-losers',
].map((scene) => invest.provideSceneBinding!({
  scene, sceneVersion: 1, source: 'eastmoney:convertible-quotes', plugin: name,
}));
```

撤销函数里逐个调用（与现有 `breadthDispose` 等同一写法）。

- [x] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/index.spec.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-eastmoney/src/index.ts integrations/dsh-invest-provider-eastmoney/tests/index.spec.ts
git commit -m "feat(eastmoney): 可转债榜单兼供首页三条榜"
```

---

### Task 3: 腾讯指数 + 东财全球指数

**Files:**
- Modify: `integrations/dsh-invest-provider-tencent-finance/src/index.ts:183`
- Modify: `integrations/dsh-invest-provider-eastmoney/src/index.ts:231`
- Test: `integrations/dsh-invest-provider-tencent-finance/tests/index.spec.ts`
- Test: `integrations/dsh-invest-provider-eastmoney/tests/index.spec.ts`

**Interfaces:**
- Consumes: 两个包已有的 dataset（`tencent:index-quotes`、`eastmoney:world-indices`）。
- Produces: `home:ranking:eastmoney.index-quotes ← tencent:index-quotes`；`home:ranking:sina.world-indices ← eastmoney:world-indices`。

- [x] **Step 1: 写失败测试**

腾讯：给 `host()` 替身加 `provideSceneBinding` 记录器，断言含
`{ scene: 'home:ranking:eastmoney.index-quotes', source: 'tencent:index-quotes' }`。
东财：在 Task 2 的 `bindings` 断言里加 `home:ranking:sina.world-indices`，source `eastmoney:world-indices`。

- [x] **Step 2: 跑测试确认失败**

Run:
`pnpm --filter dsh-invest-provider-tencent-finance exec vitest run tests/index.spec.ts`
`pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/index.spec.ts`
Expected: 两个 FAIL（各自缺一条绑定）。

- [x] **Step 3: 各加一条绑定**

腾讯 `bindings` 数组补 `{ scene: 'home:ranking:eastmoney.index-quotes', source: 'tencent:index-quotes' }`；
东财 `eastmoney:scene` 里补 `home:ranking:sina.world-indices` → `eastmoney:world-indices`。

- [x] **Step 4: 跑测试确认通过**

Run: 同上两条命令。Expected: PASS

- [x] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-tencent-finance/src/index.ts integrations/dsh-invest-provider-eastmoney/src/index.ts integrations/dsh-invest-provider-tencent-finance/tests/index.spec.ts integrations/dsh-invest-provider-eastmoney/tests/index.spec.ts
git commit -m "feat: 腾讯指数/东财全球指数兼供首页两条榜"
```

---

### Task 4: 东财人气榜 → 首页人气

**Files:**
- Create: `integrations/dsh-invest-provider-eastmoney/src/host/rankings.ts`
- Modify: `integrations/dsh-invest-provider-eastmoney/src/index.ts:231`
- Test: `integrations/dsh-invest-provider-eastmoney/tests/rankings.spec.ts`（新建）

**Interfaces:**
- Consumes: `eastmoney:hot-rank` 的载荷 `{ count, enriched, rows }`。
- Produces: `export function popularityItemsOf(data: unknown): { items: readonly PopularityRow[] }`；`PopularityRow = { ticker: string; name?: string; price?: number; changePct?: number; rank: number; rankChange?: number }`。

- [x] **Step 1: 写失败测试**

```ts
import { popularityItemsOf } from '../src/host/rankings.ts';

it('rows 映射成首页人气榜的 items，字段原样保留', () => {
  const payload = { count: 1, enriched: true, rows: [
    { ticker: '600519', name: '贵州茅台', price: 1500, changePct: 1.2, rank: 1, rankChange: 3 },
  ] };
  expect(popularityItemsOf(payload)).toEqual({ items: [payload.rows[0]] });
});

it('没有 ticker 的行丢掉；rows 不是数组时给空 items', () => {
  expect(popularityItemsOf({ rows: [{ name: '坏行' }] })).toEqual({ items: [] });
  expect(popularityItemsOf({ rows: 'nope' })).toEqual({ items: [] });
});
```

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/rankings.spec.ts`
Expected: FAIL —— 模块不存在。

- [x] **Step 3: 实现映射并挂绑定**

`popularityItemsOf`：读 `data.rows`，非数组返回 `{items: []}`；逐行要求 `ticker` 非空字符串，其余数字字段原样带过。

绑定（同 Task 2 的 registerEffect）：

```ts
invest.provideSceneBinding!({
  scene: 'home:ranking:dsh-invest-home.ths-hot',
  sceneVersion: 1,
  source: 'eastmoney:hot-rank',
  plugin: name,
  adapt: popularityItemsOf,
});
```

- [x] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/rankings.spec.ts tests/index.spec.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-eastmoney/src/host/rankings.ts integrations/dsh-invest-provider-eastmoney/src/index.ts integrations/dsh-invest-provider-eastmoney/tests/rankings.spec.ts integrations/dsh-invest-provider-eastmoney/tests/index.spec.ts
git commit -m "feat(eastmoney): 人气榜兼供首页人气"
```

---

### Task 5: 同花顺涨停 → 首页涨停

**Files:**
- Create: `integrations/dsh-invest-provider-ths/src/host/rankings.ts`
- Modify: `integrations/dsh-invest-provider-ths/src/index.ts:24`
- Test: `integrations/dsh-invest-provider-ths/tests/rankings.spec.ts`（新建）

**Interfaces:**
- Consumes: `ths:limit-up` 的 `LimitUpPayload.items`（字段 `ticker/name/changePct/streak(文本)/firstSealAt/reason`）。
- Produces: `export function limitUpRowsOf(data: unknown): { rows: readonly LimitUpRankRow[] }`；`LimitUpRankRow = { ticker: string; name: string; changePct?: number; streak?: number; time?: string; reason?: string }`。

- [x] **Step 1: 写失败测试**

```ts
it('items 映射成 rows，并解析连板数', () => {
  const payload = { items: [
    { ticker: '002242', name: '九阳股份', changePct: 10.01, streak: '3天2板', firstSealAt: '09:31:00', reason: '小家电' },
    { ticker: '600519', name: '贵州茅台', changePct: 9.99, streak: '首板', firstSealAt: '10:02:03' },
  ] };
  expect(limitUpRowsOf(payload).rows).toEqual([
    { ticker: '002242', name: '九阳股份', changePct: 10.01, streak: 2, time: '09:31:00', reason: '小家电' },
    { ticker: '600519', name: '贵州茅台', changePct: 9.99, streak: 1, time: '10:02:03' },
  ]);
});
```

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-ths exec vitest run tests/rankings.spec.ts`
Expected: FAIL —— 模块不存在。

- [x] **Step 3: 实现映射并挂绑定**

连板解析：文本匹配 `/(\d+)板/` 取数字；`首板` 记 1；解析不出时不留 `streak`。缺 `ticker` 或 `name` 的行丢掉。

绑定（`ths:datasets` 旁边）：

```ts
ctx.invest.provideSceneBinding({
  scene: 'home:ranking:eastmoney.a-share-limit-up',
  sceneVersion: 1,
  source: LIMIT_UP_DATASET,
  plugin: name,
  adapt: limitUpRowsOf,
});
```

- [x] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-ths exec vitest run tests/rankings.spec.ts tests/index.spec.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-ths/src/host/rankings.ts integrations/dsh-invest-provider-ths/src/index.ts integrations/dsh-invest-provider-ths/tests/rankings.spec.ts integrations/dsh-invest-provider-ths/tests/index.spec.ts
git commit -m "feat(ths): 涨停揭秘兼供首页涨停"
```

---

### Task 6: TuShare 龙虎榜 → 首页龙虎榜

**Files:**
- Modify: `integrations/dsh-invest-provider-tushare/src/host/datasets.ts:351`（`TOP_LIST` 的 `build`：`tradeDate` 改可选）
- Create: `integrations/dsh-invest-provider-tushare/src/host/latest.ts`（回退到最近交易日）
- Create: `integrations/dsh-invest-provider-tushare/src/host/rankings.ts`
- Modify: `integrations/dsh-invest-provider-tushare/src/index.ts:110`
- Test: `integrations/dsh-invest-provider-tushare/tests/datasets.spec.ts:155`
- Test: `integrations/dsh-invest-provider-tushare/tests/rankings.spec.ts`（新建）

**Interfaces:**
- `export async function latestTradingRows(client: TushareClient, port: EgressPort, options: { api: string; params: Record<string, string>; token: string; days?: number }): Promise<{ rows: ReadonlyArray<Readonly<Record<string, unknown>>>; fields: readonly string[] }>` —— 从北京时间今天往回试，最多 `days`（缺省 7）天，返回第一个非空表。
- `TableSpec.build()` 的返回值加 `latest?: true`：既没有 `tradeDate` 也没有 `ticker` 时不再抛错，改为返回 `{ latest: true, limit }`；通用 read 看到 `latest` 就走 `latestTradingRows(client, ctx.port, { api, params: {}, token })`。
- `export function lhbRowsOf(data: unknown): { rows: readonly LhbRankRow[] }`；`LhbRankRow = { ticker: string; name: string; netBuy: number; changePct?: number; reason?: string }`。

- [x] **Step 1: 写失败测试**

`tests/datasets.spec.ts` 把「龙虎榜必须给 tradeDate」改成：

```ts
it('龙虎榜缺省取最近一个交易日：今天的表为空就回退', async () => {
  const port = routedPort({
    top_list: (call) => call.params['trade_date'] === '20261020'
      ? okEnvelope(['trade_date'], [['20261020']])
      : okEnvelope(['trade_date'], []),
  });
  const payload = await read(port, TOP_LIST_DATASET, {}) as { rows: unknown[] };
  expect(payload.rows).toHaveLength(1);
  expect(port.calls).toHaveLength(2);
});
```

`tests/index.spec.ts` 再加一条：没有 Token 时该绑定的 `available()` 解析成 `false`
（替身里 `provideSceneBinding` 记录 binding，调用 `await binding.available()`）。

`tests/rankings.spec.ts`：

```ts
it('ts_code 剥成 6 位，net_amount 变 netBuy', () => {
  const payload = { api: 'top_list', fields: [], rows: [
    { ts_code: '600519.SH', name: '贵州茅台', net_amount: 1.2e8, pct_change: 3.1, reason: '日涨幅偏离' },
  ] };
  expect(lhbRowsOf(payload).rows).toEqual([
    { ticker: '600519', name: '贵州茅台', netBuy: 120000000, changePct: 3.1, reason: '日涨幅偏离' },
  ]);
});
```

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-tushare exec vitest run tests/datasets.spec.ts tests/rankings.spec.ts`
Expected: 第一个 FAIL（缺 tradeDate 仍抛错），第二个 FAIL（模块不存在）。

- [x] **Step 3: 实现回退与映射，挂绑定**

`latestTradingRows`：从 `new Date(Date.now() + 8h)` 的日期开始，每次减一天，调 `client.call`；`rows.length > 0` 即返回。它只在这三个数据集用。

绑定（`tushare:scene` 的 effect 里再挂两条，一条给 `market:index-valuation`，一条给首页龙虎榜）：

```ts
ctx.invest.provideSceneBinding!({
  scene: 'home:ranking:eastmoney.a-share-lhb',
  sceneVersion: 1,
  source: TOP_LIST_DATASET,
  plugin: PLUGIN_NAME,
  available: async () => (await resolveToken({ credentials: () => ctx.invest.credentials, environment: () => process.env })) !== undefined,
  adapt: lhbRowsOf,
});
```

- [x] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-tushare exec vitest run tests/datasets.spec.ts tests/rankings.spec.ts tests/index.spec.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-tushare/src integrations/dsh-invest-provider-tushare/tests
git commit -m "feat(tushare): 龙虎榜兼供首页，缺省取最近交易日"
```

---

### Task 7: FMP 活跃榜 → 首页美股涨跌

**Files:**
- Create: `integrations/dsh-invest-provider-fmp/src/host/movers.ts`
- Modify: `integrations/dsh-invest-provider-fmp/src/host/movers.ts`（id 常量 `fmp:movers` 就放在这个新文件里；`src/shared/dataset.ts` 不存在）
- Modify: `integrations/dsh-invest-provider-fmp/src/index.ts:139`
- Test: `integrations/dsh-invest-provider-fmp/tests/movers.spec.ts`（新建）

**Interfaces:**
- `export function createMoversDataset(options: { auth: FmpAuth }): DatasetProvider`
- 载荷：`{ gainers: [{ code, name, price, changePct }], losers: [...], unavailable?: ['gainers'|'losers'] }`
- 参数：`{ limit?: number }`，夹在 1–50。

- [x] **Step 1: 写失败测试**

假上游按路径回两个数组（`/stable/biggest-gainers`、`/stable/biggest-losers`），断言：

```ts
const payload = await provider.read(ctx) as { gainers: unknown[]; losers: unknown[] };
expect(payload.gainers[0]).toEqual({ code: 'AAPL', name: 'Apple', price: 231.4, changePct: 3.2 });
expect(payload.losers).toHaveLength(1);
```

再加一条「一边失败时只进 unavailable，不整体失败」。

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-fmp exec vitest run tests/movers.spec.ts`
Expected: FAIL —— 模块不存在。

- [x] **Step 3: 实现 dataset 并挂两条绑定**

两个方向各一次请求，`Promise.allSettled`；一行至少要有 `symbol`、`price`、`changesPercentage`。
读参数按首页榜单真实传的 `{ limit: 50 }` 取。绑定：

```ts
{ scene: 'home:ranking:eastmoney.us-gainers', source: FMP_MOVERS_DATASET },
{ scene: 'home:ranking:eastmoney.us-losers', source: FMP_MOVERS_DATASET },
```

两条都带 `available`（`auth.resolve()` 成功即 true）。

- [x] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-fmp exec vitest run tests/movers.spec.ts tests/index.spec.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-fmp/src integrations/dsh-invest-provider-fmp/tests
git commit -m "feat(fmp): 活跃榜供首页美股涨跌"
```

---

### Task 8: 新浪 A 股列表 → 首页 A 股涨幅

**Files:**
- Modify: `integrations/dsh-invest-provider-sina/src/host/datasets.ts`（新增 `aShareMovers`）
- Modify: `integrations/dsh-invest-provider-sina/src/shared/datasets.ts`（加 id 常量 `sina:a-share-movers`）
- Create: `integrations/dsh-invest-provider-sina/src/host/rankings.ts`（映射）
- Modify: `integrations/dsh-invest-provider-sina/src/index.ts:41`
- Test: `integrations/dsh-invest-provider-sina/tests/quotes.spec.ts`、`tests/rankings.spec.ts`

**Interfaces:**
- 载荷：`{ rows: ListRow[] }`，行与 `sina:etf-quotes` 同形（`code/name/price/change/changePct/amount`）。
- 映射：`aShareGainersOf(data)` 给每行补 `ticker`（= `code`）与 `turnover`（= `amount`），首页条目读这两个键。
- 参数：`{ limit?: number }`（1–100，缺省 100）。
- 上游：`SINA_LIST_URL` + `node=hs_a`，`sort=changepercent`，`asc=0`。
- 只做涨幅方向：跌幅榜的契约要「主力净额」，新浪列表没有该字段。

- [x] **Step 1: 写失败测试**

```ts
it('A 股涨跌榜：两个方向各一次请求，行形状与 ETF 榜一致', async () => {
  const payload = await read(port, A_SHARE_MOVERS_DATASET, { limit: 100 }) as { rows: unknown[]; losers: unknown[] };
  expect(payload.rows[0]).toMatchObject({ code: '920505', name: '九菱科技', changePct: 29.963 });
  expect(payload.losers).toHaveLength(1);
  expect(port.calls.map((call) => call.url)).toEqual([
    expect.stringContaining('node=hs_a'), expect.stringContaining('asc=1'),
  ]);
});
```

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-sina exec vitest run tests/datasets.spec.ts`
Expected: FAIL —— dataset 不存在。

- [x] **Step 3: 实现 dataset 并挂两条绑定**

复用 `listRowOf` / `readSinaBody`；两次调用 `Promise.allSettled`，一边失败只填 `unavailable` 并在对面留空数组。

```ts
{ scene: 'home:ranking:eastmoney.a-share-gainers', source: A_SHARE_MOVERS_DATASET },
{ scene: 'home:ranking:eastmoney.a-share-losers', source: A_SHARE_MOVERS_DATASET },
```

- [x] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-sina exec vitest run tests/datasets.spec.ts tests/index.spec.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-sina/src integrations/dsh-invest-provider-sina/tests
git commit -m "feat(sina): A 股列表供首页涨跌两榜"
```

---

### Task 9: TuShare 涨跌家数

**Files:**
- Create: `integrations/dsh-invest-provider-tushare/src/host/breadth.ts`
- Modify: `integrations/dsh-invest-provider-tushare/src/index.ts:110`
- Test: `integrations/dsh-invest-provider-tushare/tests/breadth.spec.ts`（新建）

**Interfaces:**
- `export function createBreadthDataset(options): DatasetProvider`，id `tushare:market-breadth`。
- 载荷：`{ rising: number; falling: number; flat: number }`。
- 上游：`daily`（最近交易日），按 `pct_chg` 计数；`pct_chg` 缺失或非有限数的行不计入任何一边。

- [x] **Step 1: 写失败测试**

```ts
it('按 pct_chg 数涨跌平', async () => {
  const payload = await provider.read(ctx) as { rising: number; falling: number; flat: number };
  expect(payload).toEqual({ rising: 2, falling: 1, flat: 1 });
});
```

fixture 四行：`2.1 / -1.3 / 0 / null`。

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-tushare exec vitest run tests/breadth.spec.ts`
Expected: FAIL —— 模块不存在。

- [x] **Step 3: 实现 dataset 与绑定**

用 Task 6 的 `latestTradingRows('daily', {})`。绑定 `market:breadth`，带 `available`。

- [x] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-tushare exec vitest run tests/breadth.spec.ts tests/index.spec.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-tushare/src integrations/dsh-invest-provider-tushare/tests
git commit -m "feat(tushare): 涨跌家数第二源"
```

---

### Task 10: TuShare 东财口径资金流 → 首页资金流两榜

**Files:**
- Create: `integrations/dsh-invest-provider-tushare/src/host/moneyflow.ts`
- Modify: `integrations/dsh-invest-provider-tushare/src/index.ts:110`
- Test: `integrations/dsh-invest-provider-tushare/tests/moneyflow.spec.ts`（新建）

**Interfaces:**
- dataset id `tushare:moneyflow-dc`，上游 `moneyflow_dc`（东财口径的转口）。
- 载荷：`{ rows: MoneyflowRow[]; netOutflow: MoneyflowRow[] }`；
  `MoneyflowRow = { ticker: string; name: string; mainNet: number; mainPct?: number; changePct?: number }`。
  `rows` 按 `net_amount` 从大到小取前 `limit`，`netOutflow` 从小到大取前 `limit`。
- 参数 `{ limit?: number }`（1–100）。

- [x] **Step 1: 写失败测试**

```ts
it('按净额切两个方向，缺 name 的行丢掉', async () => {
  const payload = await provider.read(ctx) as { rows: unknown[]; netOutflow: unknown[] };
  expect(payload.rows[0]).toMatchObject({ ticker: '600519', name: '贵州茅台', mainNet: 1.2e8 });
  expect(payload.netOutflow[0]).toMatchObject({ ticker: '000001', mainNet: -8.8e7 });
});
```

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-tushare exec vitest run tests/moneyflow.spec.ts`
Expected: FAIL —— 模块不存在。

- [x] **Step 3: 实现并绑定两条**

上游用 `latestTradingRows('moneyflow_dc', {})`。绑定：

```ts
{ scene: 'home:ranking:eastmoney.a-share-main-inflow', source: MONEYFLOW_DC_DATASET }
{ scene: 'home:ranking:eastmoney.a-share-net-outflow', source: MONEYFLOW_DC_DATASET }
```

两条都带 `available`；净流出那条再带 `adapt: moneyflowNetOutflowOf`（把 `mainNet`
补成该榜主列要的 `netInflow`）。

- [x] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-tushare exec vitest run tests/moneyflow.spec.ts tests/index.spec.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-tushare/src integrations/dsh-invest-provider-tushare/tests
git commit -m "feat(tushare): 东财口径资金流供首页两榜"
```

---

### Task 11: Binance 24h ticker → 首页加密成交额榜

**Files:**
- Create: `integrations/dsh-invest-provider-binance/src/host/top-tickers.ts`
- Modify: `integrations/dsh-invest-provider-binance/src/index.ts`（新增 `provideDatasets` 注册）
- Test: `integrations/dsh-invest-provider-binance/tests/top-tickers.spec.ts`（新建）

**Interfaces:**
- dataset id `binance:top-tickers`；参数 `{ limit?: number; sort?: 'gainers' | 'volume' }`。
- 载荷：`{ rows: [{ id, symbol, name, rank, price, changePct24h, volume24h }] }`；`id`/`symbol`/`name` 都取基础币种（`BTC`）。
- 只保留 `*USDT` 现货交易对，按 `sort` 排序后取前 `limit`（1–100，缺省 50）。

- [x] **Step 1: 写失败测试**

```ts
it('过滤 USDT 对、按涨幅排序、同一币种只留一行', async () => {
  const payload = await provider.read({ ...ctx, params: { limit: 50, sort: 'gainers' } })
    as { rows: Array<Record<string, unknown>> };
  expect(payload.rows.map((one) => one['symbol'])).toEqual(['AAA', 'BBB']);
});
```

fixture 含 `BTCUSDT`、`BTCUSDC`、`AAAUSDT`、`BBBUSDT`，成交量/涨幅各不相同。

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/top-tickers.spec.ts`
Expected: FAIL —— 模块不存在。

- [x] **Step 3: 实现 dataset 与两条绑定**

复用 `binance-tickers.ts` 的注释里写的那次全量 `ticker/24hr` 调用；`provideDatasets` 缺席时只 log。绑定：

```ts
{ scene: 'home:ranking:dsh-invest-home.crypto-volume', source: 'binance:top-tickers' }
```

只接成交额榜：涨幅榜的条目带市值列，Binance 没有市值。

- [x] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/top-tickers.spec.ts tests/index.spec.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-binance/src integrations/dsh-invest-provider-binance/tests
git commit -m "feat(binance): 24h ticker 供首页加密两榜"
```

---

### Task 12: Infoway 现货金银 → 首页黄金白银

**Files:**
- Create: `integrations/dsh-invest-provider-infoway/src/host/metals.ts`
- Modify: `integrations/dsh-invest-provider-infoway/src/index.ts`（新增 `provideDatasets` 注册）
- Test: `integrations/dsh-invest-provider-infoway/tests/metals.spec.ts`（新建）

**Interfaces:**
- dataset id `infoway:metals`，无参数。
- 载荷：`{ quotes: [{ id: 'xau' | 'xag'; price: number; changePct: number }], unavailable: string[] }`。
- 取 `infoway.fx` 的 XAUUSD / XAGUSD 最近两根日线算涨跌幅。

- [x] **Step 1: 写失败测试**

```ts
it('两根日线算出涨跌幅，缺的进 unavailable', async () => {
  const payload = await provider.read(ctx) as { quotes: unknown[]; unavailable: string[] };
  expect(payload.quotes).toEqual([
    { id: 'xau', price: 2650.5, changePct: 0.42 },
    { id: 'xag', price: 31.2, changePct: -0.8 },
  ]);
  expect(payload.unavailable).toEqual([]);
});
```

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-infoway exec vitest run tests/metals.spec.ts`
Expected: FAIL —— 模块不存在。

- [x] **Step 3: 实现 dataset 与绑定**

用 `createInfowayHistory(fxSpec, options)` 取最近两日；缺 Key 时 `available()` 返回 false。绑定 `home:ranking:sina.metals`。

- [x] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-infoway exec vitest run tests/metals.spec.ts tests/index.spec.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-infoway/src integrations/dsh-invest-provider-infoway/tests
git commit -m "feat(infoway): 现货金银供首页黄金白银"
```

---

## 验收

全部任务完成后：

1. `/dsh-invest/scenes` 里 21 个目标场景的候选数从 1 变成 ≥2（`curl -s http://127.0.0.1:<port>/dsh-invest/scenes`）。
2. 每个新候选点一次，页面有数：列不为空、行数 > 0、名称不是清一色代码（TuShare 两条除外）。
3. 断网或把主源 `exclude` 掉，第二源接得上（`PUT /scenes/:id/exclude`）。
4. 跑一次真实页面（`pnpm run e2e` 的 home ranking 场景），截图里两源都命中过。
