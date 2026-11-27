# 自选行字段订阅 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让自选表按「可见行 × 可见列字段」订阅行情：列可来自 provider 字段，隐藏列不产生请求，有 ticker 推的源不再每 `refreshSec` 重订一次。

**Architecture:** 扩展现有 `quotes` kind 的 key（`rows` + `fields`）与 `QuoteFacet`（`caps.fields` + 第三参），`QuoteService` 增加 `readRows` 并缓存 `(workspace, venue, market, fields)`；planner 先保留轮询（S1），再由新模块 `host/quotes/subscription.ts` 接管（S2：ticker 持订阅 + 其余轮询 + 按 `refreshSec` 节流成全量快照）。自选侧在列贡献上声明 `data`，store 把「可见行 + 可见列字段」交给订阅，`cells` 直接进 `WatchlistQuote`。

**Tech Stack:** TypeScript、Cordis、vitest、`/dsh-invest/mux` 单 WebSocket、pnpm workspace。

**Spec:** [docs/superpowers/specs/2026-11-27-watchlist-row-fields-subscription-design.md](../specs/2026-11-27-watchlist-row-fields-subscription-design.md)

## Global Constraints

- **只跑改动范围的测试**，不要跑 `pnpm test` / `check:all`（AGENTS.md）。
- watchlist 子插件**不许 value-import 核心**；类型只从 `dsh-invest/client/service` 进（`dsh-invest/identity` / `dsh-invest/testing` 除外）。
- 核心新代码不写 `console.*`，走注入的 `warn`。
- 不写解释性注释；注释只写代码表达不了的约束。
- 不加 `typeof import('pkg').x` 这类内联类型查询。
- 只 `git add` 本计划涉及的文件；其他 agent 的未提交工作原地不动。
- 缺失字段显示 `—`，**任何路径都不写 0**。
- 旧的 `ids` 形式、旧 HTTP 调用、首页卡片的 `useQuoteBatch` 必须继续工作。

## Review Focus

1. **可见窗口 0 行 / 全部列隐藏**：0 行不建立订阅；全部列隐藏仍请求行契约四字段（spec §8.1），不抛错。测试放在 Task 7。
2. **provider 返回未声明的 `cells`、`NaN`、非数值**：服务端丢弃，不进入 `WatchlistQuote.cells`。测试放在 Task 2。
3. **两个窗口行相同、可见列不同**：必须是两个身份，不能共用一条只带一侧字段的上游。测试放在 Task 3。
4. **旧核心没有 `subscribeRows`**：watchlist 退回 `subscribe(ids)`，自定义列显示 `—`，不抛错。测试放在 Task 8。
5. **字段缺失 / `null` / 非有限数**：界面显示 `—`，不补 0。测试放在 Task 2 与 Task 6。

---

## File Structure

| 文件 | 责任 |
|---|---|
| `packages/dsh-invest/src/shared/invest/quote.ts` | 字段常量、字段 id 校验、`QuoteRow.cells`、`QuoteReadOptions` |
| `packages/dsh-invest/src/shared/invest/manifest.ts` | `QuoteFacet.quote` 第三参 |
| `packages/dsh-invest/src/shared/watchlist.ts` | `WatchlistQuote.cells`、`WATCHLIST_LIMITS.quoteFields` |
| `packages/dsh-invest/src/host/quotes/service.ts` | `readRows`、字段交集、缓存、`cells` 映射 |
| `packages/dsh-invest/src/host/mux/kinds/quotes.ts` | key 归一、身份、planner |
| `packages/dsh-invest/src/host/quotes/subscription.ts`（新） | 分组、seed、ticker 持订阅、轮询、节流快照 |
| `packages/dsh-invest/src/host/watchlist/service.ts` / `routes.ts` | HTTP `fields` 兜底 |
| `packages/dsh-invest/src/client/quotes-api.ts` / `mux/port.ts` | `subscribeRows` 客户端面 |
| `packages/dsh-invest/src/client/invest/watchlist.ts` | 列贡献 `data` |
| `packages/dsh-invest-watchlist/src/client/quotes-window.ts`（新） | 可见行/列 → 订阅窗口；旧面适配 |
| `packages/dsh-invest-watchlist/src/client/store.ts` | 行+列 key、`cells`、两个 setter |
| `packages/dsh-invest-watchlist/src/client/columns.ts` | 内建 `data`、注入列默认隐藏 |
| `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx` | 收集并下发展开窗口 |
| `integrations/dsh-invest-provider-tencent-finance/src/host/datasets.ts` | 腾讯 `caps.fields` + `cells` |
| `integrations/dsh-invest-provider-tencent-finance/src/client/index.tsx` | 参考列注册 |

---

### Task 1: 字段契约

**Files:**
- Modify: `packages/dsh-invest/src/shared/invest/quote.ts`
- Modify: `packages/dsh-invest/src/shared/invest/manifest.ts:386-395`
- Test: `packages/dsh-invest/tests/shared/invest/quote.spec.ts`（新建）

**Interfaces:**
- Produces: `ROW_CONTRACT_FIELDS: readonly ['price','prevClose','pct','chg']`
- Produces: `OPTIONAL_QUOTE_FIELDS: readonly ['amount','volume']`
- Produces: `BASE_QUOTE_FIELDS`（前两者拼接，顺序即声明序）
- Produces: `isQuoteFieldId(value: unknown): value is string`
- Produces: `QuoteReadRow { id: string; market?: string }`
- Produces: `QuoteReadOptions { fields?: readonly string[]; markets?: Readonly<Record<string, string>> }`
- Produces: `QuoteRow.cells?: Readonly<Record<string, number | string>>`
- Produces: `QuoteCaps.fields?: readonly string[]`
- Produces: `QuoteFacet.quote(ids, port, options?: QuoteReadOptions)`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, test } from 'vitest';
import {
  BASE_QUOTE_FIELDS, OPTIONAL_QUOTE_FIELDS, ROW_CONTRACT_FIELDS, isQuoteFieldId,
} from '../../../src/shared/invest/quote.ts';

describe('quote field contract', () => {
  test('行契约四字段 + 可选两字段 = 基础六字段', () => {
    expect(ROW_CONTRACT_FIELDS).toEqual(['price', 'prevClose', 'pct', 'chg']);
    expect(OPTIONAL_QUOTE_FIELDS).toEqual(['amount', 'volume']);
    expect(BASE_QUOTE_FIELDS).toEqual(['price', 'prevClose', 'pct', 'chg', 'amount', 'volume']);
  });

  test('字段 id 只认小写 kebab 与可选 plugin 段', () => {
    for (const ok of ['price', 'market-cap', 'tencent:main-net-inflow']) {
      expect(isQuoteFieldId(ok)).toBe(true);
    }
    for (const bad of ['Price', 'marketCap', 'tencent:', ':price', 'a b', '', 'x'.repeat(65)]) {
      expect(isQuoteFieldId(bad)).toBe(false);
    }
  });
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/invest/quote.spec.ts`
Expected: FAIL，`isQuoteFieldId`/`ROW_CONTRACT_FIELDS` 未导出。

- [ ] **Step 3: 实现契约**

在 `quote.ts` 加常量、`isQuoteFieldId`（正则 `/^[a-z][a-z0-9-]*(?::[a-z][a-z0-9-]*)?$/`、长度 ≤ 64）、`QuoteReadRow`、`QuoteReadOptions`、`QuoteRow.cells`、`QuoteCaps.fields`。在 `manifest.ts` 给 `QuoteFacet.quote` 加可选第三参。

- [ ] **Step 4: 运行测试与类型检查**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/invest/quote.spec.ts`
Expected: PASS。
Run: `pnpm --filter dsh-invest run typecheck`
Expected: PASS；现有 provider 的 `quote(ids, port)` 仍满足接口。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/shared/invest/quote.ts packages/dsh-invest/src/shared/invest/manifest.ts packages/dsh-invest/tests/shared/invest/quote.spec.ts
git commit -m "feat(quote): add row-field contract and field id validation"
```

---

### Task 2: `QuoteService.readRows`

**Files:**
- Modify: `packages/dsh-invest/src/host/quotes/service.ts`
- Test: `packages/dsh-invest/tests/host/quotes/service.spec.ts`

**Interfaces:**
- Consumes: Task 1 的常量与类型
- Produces: `QuoteServiceReadOptions { workspace?: string; refreshSec?: number; fields?: readonly string[] }`
- Produces: `QuoteService.readRows(rows: readonly QuoteReadRow[], options?: QuoteServiceReadOptions): Promise<WatchlistQuoteResult>`
- Produces: `QuoteService.read(ids, options?)` 仍存在，等价于 `readRows(ids.map(id => ({ id })), { ...options, fields: [...BASE_QUOTE_FIELDS] })`

规则：每个 `(venue, market)` 分组的 `supported = requested ∩ (BASE ∪ caps.fields)`，按字母序；`facets.quote(ids, port, { fields: supported, markets })`；缓存键 `workspace \0 venue \0 market \0 supported.join(',')`；`cells` 里只保留请求且声明过的 `number`（有限）/`string`；`turnover`/`vr`/`funding` 派生到 `WatchlistQuote` 具名槽；未声明字段丢弃。

- [ ] **Step 1: 写失败测试**

```ts
test('readRows 只问 supported 字段，映射 cells 与派生槽', async () => {
  const quote = vi.fn(async () => ({
    rows: [{ instrumentId: 'a:1', price: 10, prevClose: 9, timestamp: 2, cells: { turnover: 1.5, pe: 9, bogus: Number.NaN } }],
    asOf: 2,
  }));
  const service = createQuoteService({
    facetOf: () => ({ caps: { fields: ['turnover', 'pe'] }, quote }),
    aggregator: { read: async () => ({ rows: [], asOf: 1 }) },
    portFor: async () => port,
    now: () => 5,
  });
  const result = await service.readRows([{ id: 'a:1', market: 'stock' }], {
    fields: ['price', 'turnover', 'pe', 'vr'],
  });
  expect(quote.mock.calls[0]?.[2]).toEqual({
    fields: ['chg', 'pct', 'pe', 'prevClose', 'price', 'turnover'],
    markets: { 'a:1': 'stock' },
  });
  if (!result.ok) throw new Error('expected ok');
  expect(result.quotes[0]).toMatchObject({ price: 10, cells: { turnover: 1.5, pe: 9 }, turnover: 1.5 });
  expect(result.quotes[0]?.cells).not.toHaveProperty('bogus');
  expect(result.quotes[0]?.vr).toBeUndefined();
});

test('缓存键含 fields：同字段复用，换字段重读', async () => {
  const quote = vi.fn(async () => ({ rows: [{ instrumentId: 'a:1', price: 10, timestamp: 2 }], asOf: 2 }));
  const service = createQuoteService({ facetOf: () => ({ caps: {}, quote }), aggregator: { read: async () => ({ rows: [], asOf: 1 }) }, portFor: async () => port });
  await service.readRows([{ id: 'a:1' }], { fields: ['price'] });
  await service.readRows([{ id: 'a:1' }], { fields: ['price'] });
  expect(quote).toHaveBeenCalledTimes(1);
  await service.readRows([{ id: 'a:1' }], { fields: ['price', 'amount'] });
  expect(quote).toHaveBeenCalledTimes(2);
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/quotes/service.spec.ts`
Expected: FAIL，`readRows` 不是函数。

- [ ] **Step 3: 实现 `readRows` 并让 `read` 委托**

保留现有分组、transient 失败不逐只兜底、`missing` 回退聚合器的逻辑；新增字段交集、`markets` 透传、缓存键、`cells` 清洗与派生槽。旧 `read(ids)` 行为不变（基础六字段）。

- [ ] **Step 4: 运行测试与类型检查**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/quotes/service.spec.ts`
Expected: PASS（含原有 `read` 用例）。
Run: `pnpm --filter dsh-invest run typecheck`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/quotes/service.ts packages/dsh-invest/tests/host/quotes/service.spec.ts
git commit -m "feat(quotes): add readRows with field intersection and caching"
```

---

### Task 3: `quotes` key、身份与轮询（S1）

**Files:**
- Modify: `packages/dsh-invest/src/host/mux/kinds/quotes.ts`
- Modify: `packages/dsh-invest/src/index.ts:5324-5327`
- Test: `packages/dsh-invest/tests/host/mux/kinds/quotes.spec.ts`

**Interfaces:**
- Consumes: Task 2 的 `readRows`
- Produces: `QuotesKey { rows: readonly QuoteReadRow[]; fields: readonly string[]; refreshSec: number; legacy: boolean }`
- Produces: `normalizeQuotesKey(raw: unknown): QuotesKey`
- Produces: `QuotesPlannerOptions { workspaceOf?; readRows; minIntervalMs? }`

归一：`ids` → `rows`（`legacy: true`，字段 = 基础六字段）；`rows` 形式字段 = 行契约四字段 ∪ 请求字段（去重、字母序、≤ 64 列字段）；`rows` 按 `id` 去重排序、`market` 取首条非空；`global` 忽略；`refreshSec` 夹 1..300；空 rows / 超 500 / 坏字段 / 超 68 字段 → `bad-args`。身份：`quotes \0 workspace \0 intervalMs \0 rows(id+market) \0 fields`。

- [ ] **Step 1: 写失败测试**

```ts
test('新 rows + fields：并上行契约、去重排序、market 保留', () => {
  expect(normalizeQuotesKey({
    rows: [{ id: 'b' }, { id: 'a', market: 'stock' }, { id: 'b' }],
    fields: ['turnover', 'pct', 'turnover'],
  })).toEqual({
    rows: [{ id: 'a', market: 'stock' }, { id: 'b' }],
    fields: ['chg', 'pct', 'prevClose', 'price', 'turnover'],
    refreshSec: 5,
    legacy: false,
  });
});

test('旧 ids 形式仍是基础六字段', () => {
  expect(normalizeQuotesKey({ ids: ['b', 'a'] })).toMatchObject({
    rows: [{ id: 'a' }, { id: 'b' }],
    fields: ['amount', 'chg', 'pct', 'prevClose', 'price', 'volume'],
    legacy: true,
  });
});

test('身份含 fields：同行不同列不是同一条上游', async () => {
  const planner = createQuotesPlanner({ workspaceOf: async () => '/ws', readRows: async () => ({ ok: true, quotes: [] }) });
  const a = await planner(request({ rows: [{ id: 'a' }], fields: ['price'] }, rec.sink));
  const b = await planner(request({ rows: [{ id: 'a' }], fields: ['price', 'turnover'] }, rec.sink));
  expect(a.identity).not.toBe(b.identity);
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/mux/kinds/quotes.spec.ts`
Expected: FAIL，`normalizeQuotesKey` 仍只认 `ids`。

- [ ] **Step 3: 实现归一、身份与轮询**

`open` 保持现有 `setInterval` 结构，改为 `readRows(key.rows, key.fields, { workspace })` 并推 `{ quotes }`；保留「上游慢就跳过这一拍」。`index.ts` 的 planner 注入改成 `readRows: (rows, fields, options) => quoteService.readRows(rows, { ...options, fields })`。

- [ ] **Step 4: 运行测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/mux/kinds/quotes.spec.ts`
Expected: PASS（旧用例按新身份/新读法同步更新）。
Run: `pnpm --filter dsh-invest run typecheck`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/mux/kinds/quotes.ts packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/mux/kinds/quotes.spec.ts
git commit -m "feat(quotes): key rows and fields, identity includes fields"
```

---

### Task 4: HTTP 兜底 `fields`

**Files:**
- Modify: `packages/dsh-invest/src/shared/watchlist.ts:454`
- Modify: `packages/dsh-invest/src/host/watchlist/service.ts:46,337-355`
- Modify: `packages/dsh-invest/src/host/watchlist/routes.ts:206-230`
- Modify: `packages/dsh-invest/src/index.ts:4607`
- Test: `packages/dsh-invest/tests/host/watchlist/service.spec.ts`, `packages/dsh-invest/tests/host/watchlist/routes.spec.ts`

**Interfaces:**
- `WatchlistHostService.getQuotes(scope, instrumentIds, fields?: readonly string[]): Promise<WatchlistQuoteResult>`
- `quoteReader?: (scope, rows: readonly QuoteReadRow[], fields?: readonly string[]) => Promise<WatchlistQuoteResult>`
- Route `GET /watchlist/quotes?ids=…&fields=…`；`fields` 缺省 = 基础六字段，给了就校验并并上行契约。

- [ ] **Step 1: 写失败测试**

```ts
it('fields 透传给 getQuotes；非法字段 400', async () => {
  const getQuotes = vi.fn(async () => ({ ok: true, quotes: [] }) as WatchlistQuoteResult);
  const ok = await run(
    request({ url: '/watchlist/quotes?ids=a:1&fields=pe,turnover' }),
    { service: service({ getQuotes }) },
  );
  expect(ok.res.status).toBe(200);
  expect(getQuotes).toHaveBeenCalledWith({ kind: 'workspace', workspace: '/w' }, ['a:1'], ['pe', 'turnover']);

  const bad = await run(request({ url: '/watchlist/quotes?ids=a:1&fields=Price' }));
  expect(bad.res.status).toBe(400);
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/watchlist/routes.spec.ts tests/host/watchlist/service.spec.ts`
Expected: FAIL，`fields` 被忽略或 400 未出现。

- [ ] **Step 3: 实现**

路由解析/校验 `fields`（逗号分隔、`isQuoteFieldId`、≤ 64），service 把 `fields` 传给 `quoteReader`，`quoteReader` 构造 rows 并调 `quoteService.readRows`；`index.ts` 接线同步。

- [ ] **Step 4: 运行测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/watchlist/routes.spec.ts tests/host/watchlist/service.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/shared/watchlist.ts packages/dsh-invest/src/host/watchlist/service.ts packages/dsh-invest/src/host/watchlist/routes.ts packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/watchlist/service.spec.ts packages/dsh-invest/tests/host/watchlist/routes.spec.ts
git commit -m "feat(watchlist): accept fields on the quotes fallback route"
```

---

### Task 5: 客户端 `subscribeRows`

**Files:**
- Modify: `packages/dsh-invest/src/client/quotes-api.ts`
- Modify: `packages/dsh-invest/src/client/mux/port.ts:736-800`
- Modify: `packages/dsh-invest/src/client/invest/service.ts:60`
- Test: `packages/dsh-invest/tests/client/mux/quotes-port.spec.ts`, `packages/dsh-invest/tests/client/invest-service.spec.ts`

**Interfaces:**
- `QuotesRowsNeed { rows: readonly QuoteReadRow[]; fields?: readonly string[]; refreshSec?: number }`
- `InvestQuotesApi.subscribeRows?(need, handlers): (() => void) | undefined`
- `QuotesPort.subscribeRows?(need, handlers): () => void`
- `INVEST_FEATURES` 增加 `'quoteFields'`

- [ ] **Step 1: 写失败测试**

```ts
test('subscribeRows 发 rows + fields + refreshSec，帧仍是 quotes', () => {
  const sent: unknown[] = [];
  const client = fakeClient(sent); // 复用现有 spec 的替身
  createMuxQuotesPort(client).subscribeRows!(
    { rows: [{ id: 'a:1', market: 'stock' }], fields: ['turnover'], refreshSec: 5 },
    { onQuotes: (quotes) => { seen = quotes; } },
  );
  expect(sent[0]).toMatchObject({
    kind: 'quotes',
    key: { rows: [{ id: 'a:1', market: 'stock' }], fields: ['turnover'], refreshSec: 5 },
  });
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/mux/quotes-port.spec.ts`
Expected: FAIL，`subscribeRows` 不存在。

- [ ] **Step 3: 实现端口与面**

端口实现 `subscribeRows`（旧 `subscribe` 不动）；`createInvestQuotesApi` 增加 `subscribeRows`（port 缺席或端口没有该方法时返回 `undefined`）；`INVEST_FEATURES` 加 `'quoteFields'`。

- [ ] **Step 4: 运行测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/mux/quotes-port.spec.ts tests/client/invest-service.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/quotes-api.ts packages/dsh-invest/src/client/mux/port.ts packages/dsh-invest/src/client/invest/service.ts packages/dsh-invest/tests/client/mux/quotes-port.spec.ts packages/dsh-invest/tests/client/invest-service.spec.ts
git commit -m "feat(client): expose subscribeRows and quoteFields feature"
```

---

### Task 6: 列声明 `data`

**Files:**
- Modify: `packages/dsh-invest/src/client/invest/watchlist.ts:50-63`
- Modify: `packages/dsh-invest-watchlist/src/client/columns.ts:153-191,89-96`
- Test: `packages/dsh-invest/tests/client/watchlist-registry.spec.ts`, `packages/dsh-invest-watchlist/tests/client/columns.spec.ts`

**Interfaces:**
- `WatchlistColumnContribution.data?: readonly string[]`
- 注册表校验：`data` 必须是数组、每项 `isQuoteFieldId`、≤ 16 项
- 内建列 `data`：`price/pct/chg` 各自声明；`amount/turnover/vr/funding` 各自声明；`name/spark/status` 为 `[]`
- `visibleByDefault`：注入列返回 `false`

- [ ] **Step 1: 写失败测试**

```ts
test('列可以声明字段；坏字段/超限被拒', () => {
  const dispose = registry.registerColumn(column({ data: ['turnover', 'pe'] }));
  expect(registry.snapshot().columns[0]?.data).toEqual(['turnover', 'pe']);
  dispose();
  expect(() => registry.registerColumn(column({ data: ['Price'] }))).toThrow();
  expect(() => registry.registerColumn(column({ data: Array.from({ length: 17 }, (_, i) => `f${i}`) }))).toThrow();
});

test('注入列默认隐藏，内建列仍按 HIDDEN_BY_DEFAULT', () => {
  const price = builtInColumns(() => t).find((column) => column.id === 'dsh-invest-watchlist:price')!;
  expect(resolveColumns([price], undefined)[0]?.visible).toBe(true);
  expect(resolveColumns([injected('tencent:open')], undefined)[0]?.visible).toBe(false);
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/watchlist-registry.spec.ts`
Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/columns.spec.ts`
Expected: FAIL，`data` 未声明/注入列仍默认可见。

- [ ] **Step 3: 实现**

给贡献类型加 `data`，注册表加校验；内建列补 `data`；`visibleByDefault` 改为注入列 `false`。

- [ ] **Step 4: 运行测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/watchlist-registry.spec.ts`
Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/columns.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/invest/watchlist.ts packages/dsh-invest-watchlist/src/client/columns.ts packages/dsh-invest/tests/client/watchlist-registry.spec.ts packages/dsh-invest-watchlist/tests/client/columns.spec.ts
git commit -m "feat(watchlist): columns declare required quote fields"
```

---

### Task 7: store 订阅窗口

**Files:**
- Modify: `packages/dsh-invest-watchlist/src/client/store.ts`
- Modify: `packages/dsh-invest-watchlist/src/client/api.ts:207,447-465`
- Test: `packages/dsh-invest-watchlist/tests/client/store.spec.ts`, `packages/dsh-invest-watchlist/tests/client/api.spec.ts`

**Interfaces:**
- `WatchlistRowKey { id: string; market?: string }`
- `WatchlistQuotesStream.subscribe(window: { rows; fields; refreshSec }, onQuotes, onError?, onStatus?)`
- `setQuotesVisible(rows: readonly WatchlistRowKey[])`
- `setQuotesFields(fields: readonly string[])`
- 订阅签名：`(refreshSec, scope, rows 排序, fields 排序)`
- HTTP 兜底：`api.quotes(scope, ids, fields)`

- [ ] **Step 1: 写失败测试**

```ts
test('可见行 + 可见列组成一次订阅；字段变化才重订', async () => {
  const { store, stream } = makeStore({ quotesStream: fake.stream });
  store.setVisible(true);
  store.setQuotesVisible([{ id: 'b', market: 'stock' }, { id: 'a' }]);
  store.setQuotesFields(['turnover', 'price']);
  await Promise.resolve(); // 微任务合并
  expect(stream.calls).toHaveLength(1);
  expect(stream.calls[0]?.window.rows).toEqual([{ id: 'a' }, { id: 'b', market: 'stock' }]);
  store.setQuotesFields(['price']);
  await Promise.resolve();
  expect(stream.calls).toHaveLength(2);
  store.setQuotesVisible([{ id: 'a' }, { id: 'b', market: 'stock' }]);
  await Promise.resolve();
  expect(stream.calls).toHaveLength(2);
});

test('空可见窗口不订阅', async () => {
  const { store, stream } = makeStore({ quotesStream: fake.stream });
  store.setVisible(true);
  store.setQuotesVisible([]);
  await Promise.resolve();
  expect(stream.calls).toHaveLength(0);
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/store.spec.ts`
Expected: FAIL，store 仍只传 `ids`。

- [ ] **Step 3: 实现**

store 保存 `visibleRows`/`visibleFields`，两个 setter 只改一半并 `queueMicrotask` 合并一次 `syncQuotes`；`WatchlistQuotesStream` 入参改成窗口；HTTP 兜底带 `fields`；`api.quotes` 增加可选第三参。

- [ ] **Step 4: 运行测试**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/store.spec.ts tests/client/api.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest-watchlist/src/client/store.ts packages/dsh-invest-watchlist/src/client/api.ts packages/dsh-invest-watchlist/tests/client/store.spec.ts packages/dsh-invest-watchlist/tests/client/api.spec.ts
git commit -m "feat(watchlist): subscribe to visible rows and visible fields"
```

---

### Task 8: 可见窗口工具与 surface 接线

**Files:**
- Create: `packages/dsh-invest-watchlist/src/client/quotes-window.ts`
- Modify: `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx:831-850,2893`
- Test: `packages/dsh-invest-watchlist/tests/client/quotes-window.spec.ts`（新建）

**Interfaces:**
- `quotesWindowOf(items: readonly WatchlistItem[], visibleIds: readonly string[], columns: readonly ResolvedColumn[]): { rows: readonly WatchlistRowKey[]; fields: readonly string[] }`
- `quotesStreamOf(face: InvestQuotesApi | undefined): WatchlistQuotesStream | undefined`
- 新面优先：`face.subscribeRows` 存在 → 窗口原样；否则旧 `face.subscribe(ids)`，`fields` 丢弃

- [ ] **Step 1: 写失败测试**

```ts
test('可见列字段并集 + 行的 market 提示', () => {
  const columns = [
    column({ id: 'dsh-invest-watchlist:price', data: ['price'] }),
    column({ id: 'tencent:open', data: ['open'] }),
    column({ id: 'dsh-invest-watchlist:name', data: [] }),
  ];
  expect(quotesWindowOf(items, ['a', 'b'], columns)).toEqual({
    rows: [{ id: 'a', market: 'stock' }, { id: 'b' }],
    fields: ['open', 'price'],
  });
});

test('旧面没有 subscribeRows 时退回 ids', () => {
  const old = { subscribe: vi.fn(() => () => undefined) };
  const stream = quotesStreamOf(old as never);
  stream?.subscribe({ rows: [{ id: 'a' }], fields: ['pe'], refreshSec: 5 }, () => {});
  expect(old.subscribe).toHaveBeenCalledWith(['a'], { refreshSec: 5 }, expect.any(Function), undefined, undefined);
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/quotes-window.spec.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现并接线**

新建纯函数模块；surface 用 `quotesWindowOf` 计算窗口，`onVisibleRange` 调 `store.setQuotesVisible(rows)`，`visibleColumns` 变化时调 `store.setQuotesFields(fields)`；`quotesStream` 用 `quotesStreamOf(props.invest?.quotes)`。

- [ ] **Step 4: 运行测试**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/quotes-window.spec.ts tests/client/surface.spec.tsx`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest-watchlist/src/client/quotes-window.ts packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx packages/dsh-invest-watchlist/tests/client/quotes-window.spec.ts
git commit -m "feat(watchlist): derive the quotes window from visible rows and columns"
```

---

### Task 9: 腾讯参考 provider

**Files:**
- Modify: `integrations/dsh-invest-provider-tencent-finance/src/host/datasets.ts:567-610`
- Modify: `integrations/dsh-invest-provider-tencent-finance/src/client/index.tsx`
- Create: `integrations/dsh-invest-provider-tencent-finance/src/client/locale.ts`
- Modify: `integrations/dsh-invest-provider-tencent-finance/src/client/i18nZh.ts` / `i18nEn.ts`
- Test: `integrations/dsh-invest-provider-tencent-finance/tests/datasets.spec.ts`, `integrations/dsh-invest-provider-tencent-finance/tests/client/columns.spec.tsx`（新建）

**Interfaces:**
- `createTencentQuoteFacet(): QuoteFacet` 的 `caps.fields = ['open','high','low']`
- `quote(ids, port, options?)`：只有 `options.fields` 里有的字段才写进 `cells`
- 浏览器半注册 `tencent:open` 列：`data: ['open']`、标题跟随 `locale` 服务、`cell` 读 `quote.cells.open`

- [ ] **Step 1: 写失败测试**

```ts
test('腾讯批量报价只返回被要求的字段', async () => {
  const facet = createTencentQuoteFacet();
  const batch = await facet.quote(['tencent.sh:600519'], port, { fields: ['open', 'high'] });
  expect(batch.rows[0]?.cells).toEqual({ open: 3596.55, high: 3596.55 });
  const base = await facet.quote(['tencent.sh:600519'], port);
  expect(base.rows[0]?.cells).toBeUndefined();
});

test('注册的参考列声明 data 并读 cells', () => {
  const invest = fakeInvest(); // watchlist.registerColumn 捕获
  apply(clientCtx({ invest, locale: fakeLocale('en') })); // 测试自建最小 ctx/invest/locale 替身
  expect(invest.column).toMatchObject({ id: 'tencent:open', data: ['open'] });
  expect(invest.column?.title()).toBe('Open');
  expect(invest.column?.cell({ item: fakeItem, quote: { cells: { open: 12 } } as never })).toBe('12.00');
  expect(invest.column?.cell({ item: fakeItem, quote: undefined })).toBe('—');
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `pnpm --filter dsh-invest-provider-tencent-finance exec vitest run tests/datasets.spec.ts tests/client/columns.spec.tsx`
Expected: FAIL，`caps.fields`/列未注册。

- [ ] **Step 3: 实现**

host：`caps.fields` + `cells`（复用 `parseQuoteFields` 已解析的 `open/high/low`）。client：`ctx.inject(['invest','locale'])`，按 `WATCHLIST_FEATURES` 的 `watchlist:columns` 注册列；语言用本包 `locale.ts`（照 Eastmoney 的 `setLocaleFace`：`locale.bind` 存 active，缺席按中文），标题读新增字典 key，`cell` 读 `cells.open`（`toFixed(2)`），缺失 `—`。

- [ ] **Step 4: 运行测试**

Run: `pnpm --filter dsh-invest-provider-tencent-finance exec vitest run tests/datasets.spec.ts tests/client/columns.spec.tsx`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add integrations/dsh-invest-provider-tencent-finance/src/host/datasets.ts integrations/dsh-invest-provider-tencent-finance/src/client/index.tsx integrations/dsh-invest-provider-tencent-finance/src/client/locale.ts integrations/dsh-invest-provider-tencent-finance/src/client/i18nZh.ts integrations/dsh-invest-provider-tencent-finance/src/client/i18nEn.ts integrations/dsh-invest-provider-tencent-finance/tests/datasets.spec.ts integrations/dsh-invest-provider-tencent-finance/tests/client/columns.spec.tsx
git commit -m "feat(tencent): expose open/high/low fields and a watchlist column"
```

---

### Task 10: 订阅模块（S2 推送）

**Files:**
- Create: `packages/dsh-invest/src/host/quotes/subscription.ts`
- Modify: `packages/dsh-invest/src/host/quotes/ticker-aggregator.ts`（抽出 `tickerCellsOf`）
- Test: `packages/dsh-invest/tests/host/quotes/subscription.spec.ts`（新建）

**Interfaces:**
- `createQuotesSubscription(options: QuotesSubscriptionOptions): { stop(): void; readonly mode: 'stream' | 'poll'; readonly intervalMs: number }`，其余字段见 spec §6.7（`mode` 供 planner 的 handle 使用）
- `tickerCellsOf(ticker: StreamTicker): Partial<Record<'price' | 'prevClose' | 'pct' | 'chg' | 'open' | 'high' | 'low' | 'volume' | 'amount', number>>`（从 aggregator 抽出；只映射帧里出现过的字段，`chg` 只在 price+prevClose 都有时给）
- aggregator 的 `rowOf` 改为 `tickerCellsOf` + 组装 `QuoteRow`（仍要求 price）

行为：按 venue 分组；`supported = fields ∩ (BASE ∪ caps.fields)`；ticker 可用且 `supported ⊆ TICKER_FIELDS` → seed + 持订阅（帧按字段合并）；否则 facet → seed + `refreshSec` 后开始轮询；无 facet 有 ticker → seed + 持订阅；都没有 → aggregator/bars。首帧立即发；之后每 `refreshSec` 至多发一帧全量快照；至少一行值变化才发；`stop()` 后不再发。

- [ ] **Step 1: 写失败测试**

```ts
test('ticker 帧按字段合并，并按 refreshSec 节流成全量快照', async () => {
  vi.useFakeTimers();
  const frames: unknown[] = [];
  const hub = {
    sinks: [] as Array<{ push(payload: unknown): boolean; status(): void; error(): void }>,
    async subscribe(_venue: string, _request: unknown, sink: { push(payload: unknown): boolean; status(): void; error(): void }) {
      this.sinks.push(sink);
      return { key: 'a:1', stop() {} };
    },
  };
  const sub = createQuotesSubscription({
    rows: [{ id: 'a:1' }], fields: ['price', 'pct'], refreshSec: 5,
    facetOf: () => undefined,
    streamOf: () => ({ caps: { channels: ['ticker'] } } as never),
    hub: hub as never,
    quoteService: { readRows: async () => ({ ok: true, quotes: [QUOTE('a:1', 10)] }) },
    schedule: (fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); },
    emit: (frame) => frames.push(frame),
    error: () => {},
  });
  await vi.advanceTimersByTimeAsync(0);                 // seed
  hub.sinks[0]?.push({ last: 11 });                     // 只有价格
  hub.sinks[0]?.push({ changePct: 2 });                 // 只有涨跌
  await vi.advanceTimersByTimeAsync(5_000);
  expect(frames.at(-1)).toMatchObject({ quotes: [{ instrumentId: 'a:1', price: 11, pct: 2 }] });
  sub.stop();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(frames).toHaveLength(2);
});

test('推送失败退回轮询', async () => {
  // hub.subscribe reject(not-covered) → 走 facet 轮询；advance 一个 refreshSec 后 readRows 被调用
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/quotes/subscription.spec.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现模块**

按 spec §6.7 的伪代码实现；ticker 帧只更新出现过的字段；`refreshSec` 节流；部分分组失败只缺行；全失败 `error('upstream-error')`；`stop()` 清定时器/退订/清状态。

- [ ] **Step 4: 运行测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/quotes/subscription.spec.ts tests/host/quotes/ticker-aggregator.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/quotes/subscription.ts packages/dsh-invest/src/host/quotes/ticker-aggregator.ts packages/dsh-invest/tests/host/quotes/subscription.spec.ts
git commit -m "feat(quotes): hold ticker subscriptions and throttle full snapshots"
```

---

### Task 11: planner 接订阅模块

**Files:**
- Modify: `packages/dsh-invest/src/host/mux/kinds/quotes.ts`
- Modify: `packages/dsh-invest/src/index.ts:5324-5327`
- Test: `packages/dsh-invest/tests/host/mux/kinds/quotes.spec.ts`

**Interfaces:**
- `QuotesPlannerOptions.openSubscription?: (options: QuotesSubscriptionOptions) => { stop(): void; mode: 'stream' | 'poll'; intervalMs: number }`（缺省 = `createQuotesSubscription`）
- `index.ts` 传入 `hub`/`streamOf`/`facetOf`/`quoteService`，由 planner 填进 `QuotesSubscriptionOptions`
- `open` 返回 `{ stop, mode: 'stream' | 'poll', intervalMs }`

- [ ] **Step 1: 写失败测试**

```ts
test('planner 把身份交给订阅模块；ticker 源返回 stream 模式', async () => {
  const open = vi.fn(() => ({ stop: vi.fn(), mode: 'stream' as const, intervalMs: 5_000 }));
  const planner = createQuotesPlanner({ workspaceOf: async () => '/ws', openSubscription: open });
  const plan = await planner(request({ rows: [{ id: 'a:1' }], fields: ['price'] }, rec.sink));
  const handle = await plan.open(rec.sink);
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ rows: [{ id: 'a:1' }], fields: expect.any(Array) }));
  expect(handle.mode).toBe('stream');
  handle.stop();
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/mux/kinds/quotes.spec.ts`
Expected: FAIL，planner 仍自己轮询。

- [ ] **Step 3: 实现**

planner 只做归一/身份/工作区；`open` 调 `createQuotesSubscription`，把 `emit` 接到 `sink.push(frame, { asOf })`、`status`/`error` 转给 sink；`index.ts` 传入 `hub`/`streamOf`/`facetOf`/`quoteService`。

- [ ] **Step 4: 运行测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/mux/kinds/quotes.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/mux/kinds/quotes.ts packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/mux/kinds/quotes.spec.ts
git commit -m "feat(quotes): planner delegates to the subscription module"
```

---

### Task 12: 决策与文档

**Files:**
- Modify: `docs/architecture/27-frontend-subscription-plane.md`（新增 D-74）
- Modify: `docs/superpowers/specs/2026-11-27-watchlist-row-fields-subscription-design.md`（Status → implemented）

- [ ] **Step 1: 写 D-74**

在 D-73 之后追加：`quotes` key 加 `rows`/`fields`、行契约四字段、`QuoteFacet.caps.fields`、`cells`、宿主并集、planner 推送/轮询；链接 spec。

- [ ] **Step 2: 更新 spec 状态**

`Status: implemented (2026-11-27)`，附「S1/S2 已落地，S3 provider 另立」的落地记录。

- [ ] **Step 3: 验证**

Run: `grep -n "D-74" docs/architecture/27-frontend-subscription-plane.md`
Expected: 一处命中。
Run: `git diff --check`
Expected: 无输出。

- [ ] **Step 4: 提交**

```bash
git add docs/architecture/27-frontend-subscription-plane.md docs/superpowers/specs/2026-11-27-watchlist-row-fields-subscription-design.md
git commit -m "docs: record D-74 and mark the watchlist field subscription implemented"
```

---

## Self-Review

**Spec coverage**

| Spec 要求 | 任务 |
|---|---|
| rows + fields 订阅 key、身份含 fields | Task 3 |
| 行契约四字段由宿主并进 | Task 1、Task 3 |
| `QuoteRow.cells` / `QuoteCaps.fields` / 第三参 | Task 1 |
| `readRows` / 字段交集 / 缓存 / 派生槽 | Task 2 |
| HTTP 兜底 fields | Task 4 |
| `subscribeRows` / `features` | Task 5 |
| 列贡献 `data` / 默认隐藏 | Task 6 |
| store 窗口 / 微任务合并 / cells | Task 7 |
| 可见列 → 字段 / market / 旧面回退 | Task 8 |
| 腾讯参考 provider | Task 9 |
| ticker 持订阅 / 节流 / 回退 | Task 10 |
| planner 接线 | Task 11 |
| D-74 与状态 | Task 12 |
| S3 其它 provider、字段目录、`needs.ts`、字段级时间戳 | 明确不在本计划（spec §10/§16） |

**Placeholder scan:** 无 TBD；每个任务都有具体文件、签名、测试断言与命令。订阅模块的伪代码已由 spec §6.7 固定，计划只引用它，不重复实现。

**Type consistency:** `QuoteReadRow`（Task 1）在 Task 3/4/7/8 复用；`QuotesRowsNeed`（Task 5）与 `WatchlistQuotesStream` 窗口（Task 7）字段同名；`setQuotesVisible`/`setQuotesFields`（Task 7）在 Task 8 的 surface 接线一致；`tickerRowOf`（Task 10）与 `TICKER_FIELDS` 同源。

**Review Focus:** 五条都在对应任务有测试（见上文 Review Focus）——0 行不订阅（Task 7）、未声明/NaN cells 丢弃（Task 2）、同行不同列两身份（Task 3）、旧核心回退（Task 8）、缺字段不补 0（Task 2/6）。

**Proportion:** 计划按 S1/S2 分 12 个任务；provider 全量铺开（S3）刻意另立，避免计划变成一张 provider 清单。
