# 自选页加载性能 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 自选页切页/重开窗口时先用客户端缓存画出上一份文档与行情，报价订阅不等 Grid 建表，行情帧只更新变化的单元格。

**Architecture:** 新增进程内单例 `watchlistCache`（文档 / 行情帧 / 数据源 / 字段目录 + 在途请求去重），store 从缓存水合、把每次读到的结果写回；surface 通过 `resources` 读 `/sources` 与 `/watchlist/fields`（首帧用 peek 结果）；文档到达即用缓存窗口或视图前 40 行发起订阅；GridTable 的载荷 memo + `diffGridPayload` 只推变化单元。

**Tech Stack:** TypeScript、React 18、Cordis、vitest（jsdom）、Grid Lite（`vendor/grid-lite.cjs`）、pnpm workspace。

**Spec:** [docs/superpowers/specs/2026-12-01-watchlist-load-perf-design.md](../specs/2026-12-01-watchlist-load-perf-design.md)

## Global Constraints

- 只改 `packages/dsh-invest-watchlist` 的浏览器半：`src/client/**` 与 `tests/client/**`。核心包、provider 包、宿主路由不动。
- 测试只跑本包被改动的文件：`pnpm --filter dsh-invest-watchlist exec vitest run tests/client/<file>`。不跑全量 `pnpm test` / `check:all`。
- 类型检查：`pnpm --filter dsh-invest-watchlist run typecheck`。
- 不 value-import 核心：类型只从 `dsh-invest/client/service` 进。
- 不写解释性注释；注释只写代码表达不了的约束。
- 不用 `typeof import('pkg').x` 这类内联类型查询；类型要有具名导出。
- 缓存默认寿命：文档 300 000 ms、行情帧 30 000 ms、数据源与字段目录 600 000 ms；预览窗口行数 40。
- 只 `git add` 本计划涉及的文件；别的 agent 的未提交改动原地不动。
- 每个 Task 结束提交一次，commit message 用 `perf(watchlist): …` 前缀。

## Review Focus

1. **缓存命中但内容已被另一个窗口改过**：写操作必须等首次服务端读返回，`baseRevision` 只取读到的 revision。测试放 Task 2。
2. **两个表面同时挂载**：`/sources`、`/watchlist/fields` 各只发一次；一侧失败不影响另一侧已拿到的列表。测试放 Task 3。
3. **Grid 在容器高度为 0 时报空可见窗口**：已有订阅不能被停掉，否则价格长期不刷新。测试放 Task 4。
4. **排序 / 筛选 / 分组 / 隐藏列变化**：行序或列集合变了必须走全量重建，不能只 `setCell`，否则行号与 membership 错位。测试放 Task 5。
5. **workspace 与 global 两份自选**：缓存按 scope 隔离，行情与文档不串用。测试放 Task 1、Task 2。

---

## File Structure

| 文件 | 责任 |
|---|---|
| `packages/dsh-invest-watchlist/src/client/cache.ts`（新） | 文档 / 行情帧 / 源清单 / 字段目录的内存缓存与在途去重 |
| `packages/dsh-invest-watchlist/src/client/resources.ts`（新） | `/sources`、`/watchlist/fields` 的读取：peek 缓存 + 真实请求 + 失败回缓存 |
| `packages/dsh-invest-watchlist/src/client/grid-diff.ts`（新） | 两帧载荷的差异判定（全量 / 指定单元格） |
| `packages/dsh-invest-watchlist/src/client/store.ts` | 从缓存水合、写回缓存、写前等待首次读、预览窗口 |
| `packages/dsh-invest-watchlist/src/client/quotes-window.ts` | 预览窗口的纯函数 |
| `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx` | 接 resources / 缓存 / 预览窗口 / memo presentation |
| `packages/dsh-invest-watchlist/src/client/components/grid-table.tsx` | 载荷 memo、增量推送 |
| `packages/dsh-invest-watchlist/tests/client/helpers/grid-fake.ts` | 替身补 `setCell` 记录 |
| `packages/dsh-invest-watchlist/tests/client/cache.spec.ts`（新） | 缓存行为 |
| `packages/dsh-invest-watchlist/tests/client/resources.spec.ts`（新） | 资源共用与降级 |
| `packages/dsh-invest-watchlist/tests/client/grid-diff.spec.ts`（新） | 差异判定 |
| `packages/dsh-invest-watchlist/tests/client/store.spec.ts` | 水合、写回、写前刷新、预览窗口 |
| `packages/dsh-invest-watchlist/tests/client/quotes-window.spec.ts` | `previewWindowOf` |
| `packages/dsh-invest-watchlist/tests/client/surface.spec.tsx` | 数据源缓存命中的首帧、回归 |
| `packages/dsh-invest-watchlist/tests/client/grid-table.spec.tsx` | 增量推送接线 |

---

### Task 1: 缓存模块

**Files:**
- Create: `packages/dsh-invest-watchlist/src/client/cache.ts`
- Test: `packages/dsh-invest-watchlist/tests/client/cache.spec.ts`

**Interfaces:**
- Consumes: `WatchlistDocument` / `WatchlistFieldDecl` / `WatchlistQuote`（`dsh-invest/client/service`）、`WatchlistRowKey`（`./store.ts`，type-only）、`WatchlistSourceInfo`（`./api.ts`，type-only）。
- Produces（后续 Task 直接用）：
  ```ts
  export type CacheScope = 'workspace' | 'global';
  export interface CachedDocument { document: WatchlistDocument; revision: number; source: 'file' | 'backup' | 'default' }
  export interface CachedQuotesFrame { quotes: readonly WatchlistQuote[]; rows: readonly WatchlistRowKey[]; fields: readonly string[]; at: number }
  export interface WatchlistCache { /* 见 spec「接口」 */ }
  export interface WatchlistCacheOptions { now?: () => number; documentTtlMs?: number; quotesTtlMs?: number; catalogTtlMs?: number }
  export function createWatchlistCache(options?: WatchlistCacheOptions): WatchlistCache;
  export const watchlistCache: WatchlistCache;
  ```

- [ ] **Step 1: 写失败用例**

```ts
// tests/client/cache.spec.ts
import { describe, expect, it, vi } from 'vitest';
import { createWatchlistCache } from '../../src/client/cache.ts';

const doc = (revision: number) => ({
  document: { schemaVersion: 2, revision, createdAt: 1, updatedAt: 1, groups: [], items: [] } as never,
  revision,
  source: 'file' as const,
});
const quote = (id: string) => ({ instrumentId: id as never, price: 1, prevClose: 1, pct: 0, chg: 0, providerId: 'x', asOf: 1, fetchedAt: 1, stale: false });

describe('watchlistCache', () => {
  it('文档按 scope 隔离', () => {
    const cache = createWatchlistCache();
    cache.rememberDocument('workspace', doc(3));
    expect(cache.document('workspace')?.revision).toBe(3);
    expect(cache.document('global')).toBeUndefined();
  });

  it('文档超过 documentTtlMs 后不再返回', () => {
    let now = 0;
    const cache = createWatchlistCache({ now: () => now, documentTtlMs: 1000 });
    cache.rememberDocument('workspace', doc(1));
    now = 1000;
    expect(cache.document('workspace')?.revision).toBe(1);
    now = 1001;
    expect(cache.document('workspace')).toBeUndefined();
  });

  it('行情帧按 scope 保存 rows/fields/at', () => {
    let now = 5;
    const cache = createWatchlistCache({ now: () => now, quotesTtlMs: 100 });
    cache.rememberQuotes('workspace', { quotes: [quote('cn:1')], rows: [{ id: 'cn:1' }], fields: ['price'] });
    expect(cache.quotes('workspace')).toEqual({ quotes: [quote('cn:1')], rows: [{ id: 'cn:1' }], fields: ['price'], at: 5 });
    now = 106;
    expect(cache.quotes('workspace')).toBeUndefined();
  });

  it('源清单与字段目录不含 scope，超过 catalogTtlMs 后不再返回', () => {
    let now = 0;
    const cache = createWatchlistCache({ now: () => now, catalogTtlMs: 10 });
    cache.rememberSources([{ id: 'tencent', label: { zh: '腾讯', en: 'Tencent' } }]);
    cache.rememberFields([{ id: 'turnover', kind: 'percent' } as never]);
    expect(cache.sources()?.[0]?.id).toBe('tencent');
    expect(cache.fields()?.[0]?.id).toBe('turnover');
    now = 11;
    expect(cache.sources()).toBeUndefined();
    expect(cache.fields()).toBeUndefined();
  });

  it('once 合并同 key 的在途请求，settle 后不缓存结果', async () => {
    const cache = createWatchlistCache();
    const run = vi.fn(async () => {
      await Promise.resolve();
      return 7;
    });
    const [a, b] = await Promise.all([cache.once('sources', run), cache.once('sources', run)]);
    expect([a, b]).toEqual([7, 7]);
    expect(run).toHaveBeenCalledTimes(1);
    await cache.once('sources', run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('once 的失败传到所有等待者，下一次重新执行', async () => {
    const cache = createWatchlistCache();
    const failing = vi.fn(async () => { throw new Error('boom'); });
    const first = cache.once('sources', failing);
    const second = cache.once('sources', failing);
    await expect(first).rejects.toThrow('boom');
    await expect(second).rejects.toThrow('boom');
    expect(failing).toHaveBeenCalledTimes(1);
    await expect(cache.once('sources', failing)).rejects.toThrow('boom');
    expect(failing).toHaveBeenCalledTimes(2);
  });

  it('clear 清空全部条目', () => {
    const cache = createWatchlistCache();
    cache.rememberDocument('workspace', doc(1));
    cache.rememberSources([]);
    cache.clear();
    expect(cache.document('workspace')).toBeUndefined();
    expect(cache.sources()).toBeUndefined();
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/cache.spec.ts`
Expected: FAIL，`Cannot find module '../../src/client/cache.ts'`。

- [ ] **Step 3: 实现 `src/client/cache.ts`**

要点：`createWatchlistCache` 每次返回新实例（测试用），`watchlistCache` 是模块级单例；过期判定用 `now - at > ttlMs` 返回 `undefined`，不清除条目；`once` 用 `Map<string, Promise<unknown>>`，`finally` 里 `delete`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/cache.spec.ts`
Expected: PASS（7 个用例）。

- [ ] **Step 5: 类型检查**

Run: `pnpm --filter dsh-invest-watchlist run typecheck`
Expected: 无错误。

- [ ] **Step 6: 提交**

```bash
git add packages/dsh-invest-watchlist/src/client/cache.ts packages/dsh-invest-watchlist/tests/client/cache.spec.ts
git commit -m "perf(watchlist): 加客户端数据缓存"
```

---

### Task 2: store 从缓存水合、写回、写前等待首次读

**Files:**
- Modify: `packages/dsh-invest-watchlist/src/client/store.ts`
- Test: `packages/dsh-invest-watchlist/tests/client/store.spec.ts`

**Interfaces:**
- Consumes: `WatchlistCache`、`watchlistCache`（Task 1）。
- Produces：
  ```ts
  export interface WatchlistStoreOptions {
    /* 既有字段不变 */
    readonly cache?: WatchlistCache;   // 缺省 watchlistCache
  }
  ```
  行为约定：缓存命中时 `getSnapshot()` 立即是 `status: 'ready'` 且 `quotes` 非空；首次服务端读完成前 `write` 不发请求；读到的文档与行情帧都写回缓存。

- [ ] **Step 1: 写失败用例**

在 `tests/client/store.spec.ts` 追加（复用文件内的 `fakeApi` / `documentOf` / `quoteOf`）：

```ts
it('缓存命中时首帧直接给出文档与行情', async () => {
  const cache = createWatchlistCache();
  cache.rememberDocument('workspace', { document: documentOf(2, 5), revision: 5, source: 'file' });
  cache.rememberQuotes('workspace', {
    quotes: [quoteOf('cn:0', 9)], rows: [{ id: 'cn:0' }], fields: ['price'],
  });
  const api = fakeApi(documentOf(2, 6));
  const store = createWatchlistStore({ api, cache });
  const snapshot = store.getSnapshot();
  expect(snapshot.status).toBe('ready');
  expect(snapshot.document?.revision).toBe(5);
  expect(snapshot.quotes.get('cn:0')?.price).toBe(9);
  store.dispose();
});

it('水合后未完成首次读时，写要等读返回再发', async () => {
  const cache = createWatchlistCache();
  cache.rememberDocument('workspace', { document: documentOf(1, 4), revision: 4, source: 'file' });
  const api = fakeApi(documentOf(1, 7));
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const read = api.read;
  api.read = async (scope) => { await gate; return read(scope); };
  const store = createWatchlistStore({ api, cache });
  const writing = store.pin(['i-0'], true);
  await Promise.resolve();
  expect(api.state.writeCalls).toHaveLength(0);
  release();
  expect(await writing).toBe(true);
  expect(api.state.writeCalls[0]?.baseRevision).toBe(7);
  store.dispose();
});

it('读到的新文档与行情帧写回缓存', async () => {
  const cache = createWatchlistCache();
  const api = fakeApi(documentOf(1, 8));
  const store = createWatchlistStore({ api, cache });
  store.setVisible(true);
  store.setQuotesVisible(['cn:0']);
  store.setQuotesFields(['price']);
  await store.refresh();
  expect(cache.document('workspace')?.revision).toBe(8);
  const frame = cache.quotes('workspace');
  expect(frame?.rows.map((one) => one.id)).toEqual(['cn:0']);
  expect(frame?.fields).toEqual(['price']);
  store.dispose();
});
```

`fakeApi` 需要把内部 `state` 暴露出来（现文件里 `state` 是闭包变量）：在 `fakeApi` 的返回对象上补 `state`，或把 `state` 提到外层。测试断言用 `api.state.writeCalls` / `api.read`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/store.spec.ts`
Expected: FAIL（`cache` 选项不存在 / 快照没有文档）。

- [ ] **Step 3: 实现**

- `createWatchlistStore` 增加 `cache = options.cache ?? watchlistCache`。
- 初始快照：`const seed = cache.document(scope)`，命中则 `status: 'ready'`、`document: seed.document`、`source: seed.source`、`lastUpdated: frame?.at ?? 0`；`quotes` 由 `frame.quotes` 建 Map；记录 `hydrated = seed !== undefined`、`latestRevision = seed.revision`。
- `refresh()` 成功分支：`cache.rememberDocument(scope, { document: fresh, revision, source })`；`hydrated = true`。
- `fetchQuotes()` 成功分支与 `applyQuotes()` 成功后：`cache.rememberQuotes(scope, { quotes: [...quotes.values()], rows, fields })`（`rows` 取当前窗口，`fields` 取当前可见字段）。
- `write()` 开头：`if (!hydrated) { await refresh(); if (!hydrated) return false; }`。
- 注意 `refresh()` 在 `hydrated` 为 true 后仍要发请求（缓存只服务首帧）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/store.spec.ts`
Expected: PASS（原有用例 + 新增 3 条）。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest-watchlist/src/client/store.ts packages/dsh-invest-watchlist/tests/client/store.spec.ts
git commit -m "perf(watchlist): store 从缓存水合并写回"
```

---

### Task 3: 数据源/字段目录共用与降级

**Files:**
- Create: `packages/dsh-invest-watchlist/src/client/resources.ts`
- Modify: `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx`
- Test: `packages/dsh-invest-watchlist/tests/client/resources.spec.ts`
- Test: `packages/dsh-invest-watchlist/tests/client/surface.spec.tsx`

**Interfaces:**
- Consumes: `WatchlistApi`（`./api.ts`）、`WatchlistCache`（Task 1）。
- Produces：
  ```ts
  export interface WatchlistResources {
    peekSources(): readonly WatchlistSourceInfo[] | undefined;
    peekFields(): readonly WatchlistFieldDecl[] | undefined;
    sources(): Promise<readonly WatchlistSourceInfo[] | undefined>;
    fields(): Promise<readonly WatchlistFieldDecl[] | undefined>;
  }
  export function createWatchlistResources(api: WatchlistApi, cache?: WatchlistCache): WatchlistResources;
  ```
  失败且无缓存时 resolve `undefined`，不抛。

- [ ] **Step 1: 写失败用例**

```ts
// tests/client/resources.spec.ts
import { describe, expect, it, vi } from 'vitest';
import { createWatchlistCache } from '../../src/client/cache.ts';
import { createWatchlistResources } from '../../src/client/resources.ts';
import type { WatchlistApi } from '../../src/client/api.ts';

function apiWith(counts: { sources: number; fields: number }, fail = false): WatchlistApi {
  return {
    async sources() {
      counts.sources += 1;
      if (fail) throw new Error('boom');
      return [{ id: 'tencent', label: { zh: '腾讯', en: 'Tencent' } }];
    },
    async fields() {
      counts.fields += 1;
      if (fail) throw new Error('boom');
      return [{ id: 'turnover', kind: 'percent' } as never];
    },
    /* 其余方法不会被调用，给空实现 */
  } as unknown as WatchlistApi;
}

it('两个表面同时读，只发一次请求', async () => {
  const cache = createWatchlistCache();
  const counts = { sources: 0, fields: 0 };
  const api = apiWith(counts);
  const a = createWatchlistResources(api, cache);
  const b = createWatchlistResources(api, cache);
  const [left, right] = await Promise.all([a.sources(), b.sources()]);
  expect(left?.[0]?.id).toBe('tencent');
  expect(right?.[0]?.id).toBe('tencent');
  expect(counts.sources).toBe(1);
});

it('成功结果进缓存，peek 立即可用，下一次仍重新请求', async () => {
  const cache = createWatchlistCache();
  const counts = { sources: 0, fields: 0 };
  const resources = createWatchlistResources(apiWith(counts), cache);
  expect(resources.peekSources()).toBeUndefined();
  await resources.sources();
  expect(resources.peekSources()?.[0]?.id).toBe('tencent');
  await resources.sources();
  expect(counts.sources).toBe(2);
});

it('失败时回缓存；无缓存时 resolve undefined', async () => {
  const cache = createWatchlistCache();
  cache.rememberFields([{ id: 'turnover', kind: 'percent' } as never]);
  const resources = createWatchlistResources(apiWith({ sources: 0, fields: 0 }, true), cache);
  expect(await resources.fields()).toEqual([{ id: 'turnover', kind: 'percent' }]);
  expect(await resources.sources()).toBeUndefined();
});
```

Surface 用例（追加到 `surface.spec.tsx`）：

```tsx
it('数据源目录来自缓存时，首帧就按源分组', async () => {
  cache.rememberSources([{ id: 'tencent', label: { zh: '腾讯', en: 'Tencent' } }]);
  // 文档里有一只 tencent:600519，sources() 的 fetch 永不 resolve
  // 断言分组标签出现「腾讯」
});
```

（按文件内既有 `mount()` 与 `fakeApi` 写法组装；`fetch` 用 `vi.fn(() => new Promise(() => {}))`。）

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/resources.spec.ts tests/client/surface.spec.tsx`
Expected: FAIL，`Cannot find module '../../src/client/resources.ts'`。

- [ ] **Step 3: 实现 `resources.ts` 并接到 surface**

- `resources.sources()`：`const list = await cache.once('sources', () => api.sources()); cache.rememberSources(list); return list;`，`catch` 时 `return cache.sources()`（可能 undefined）。
- `resources.fields()` 同理，key 为 `'fields'`。
- surface：`const resources = useMemo(() => createWatchlistResources(api, watchlistCache), [api])`；`sources` 的初始值用 `resources.peekSources()`，effect 改为 `void (async () => { const list = await resources.sources(); if (list === undefined) { setSourcesFailed(true); return; } setSources(list); setSourcesFailed(false); })()`；失败时在有缓存的情况下不清空 `sources`。
- `fields` 同理：初始值 `resources.peekFields() ?? []`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/resources.spec.ts tests/client/surface.spec.tsx`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest-watchlist/src/client/resources.ts packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx packages/dsh-invest-watchlist/tests/client/resources.spec.ts packages/dsh-invest-watchlist/tests/client/surface.spec.tsx
git commit -m "perf(watchlist): 数据源与字段目录多表面共用"
```

---

### Task 4: 报价订阅不等 Grid

**Files:**
- Modify: `packages/dsh-invest-watchlist/src/client/quotes-window.ts`
- Modify: `packages/dsh-invest-watchlist/src/client/store.ts`
- Modify: `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx`
- Test: `packages/dsh-invest-watchlist/tests/client/quotes-window.spec.ts`
- Test: `packages/dsh-invest-watchlist/tests/client/store.spec.ts`

**Interfaces:**
- Consumes: `CachedQuotesFrame`（Task 1）、`WatchlistStore`（Task 2）。
- Produces：
  ```ts
  // quotes-window.ts
  export function previewWindowOf(
    items: readonly WatchlistItem[],
    options: { cached?: CachedQuotesFrame; columns: readonly ResolvedColumn[]; limit?: number },
  ): WatchlistQuotesWindow;

  // store.ts
  setQuotesPreview(rows: readonly (string | WatchlistRowKey)[], fields?: readonly string[]): void;
  ```
  语义：预览窗口在 Grid 报出第一个非空窗口之前生效；Grid 报空窗口不覆盖它；Grid 报非空窗口后预览退休。

- [ ] **Step 1: 写失败用例**

`quotes-window.spec.ts`：

```ts
it('有缓存窗口时原样返回，没有时取前 40 行', () => {
  const items = Array.from({ length: 60 }, (_, index) => ({ id: `i-${index}`, instrumentId: `cn:${index}`, groupId: 'g', order: index, addedAt: 1 } as never));
  const columns = [{ contribution: { id: 'price', data: ['price'] }, width: 80, visible: true, order: 0 }] as never;
  const cached = { quotes: [], rows: [{ id: 'cn:3' }], fields: ['price'], at: 1 };
  expect(previewWindowOf(items, { cached, columns }).rows.map((one) => one.id)).toEqual(['cn:3']);
  expect(previewWindowOf(items, { columns }).rows.map((one) => one.id)).toHaveLength(40);
});
```

`store.spec.ts`：

```ts
it('预览窗口在 Grid 报空时不 retire，报非空后覆盖', async () => {
  const api = fakeApi(documentOf(3, 1));
  const seen: string[][] = [];
  const stream: WatchlistQuotesStream = {
    subscribe(window, onQuotes) {
      seen.push(window.rows.map((row) => row.id));
      onQuotes([]);
      return () => {};
    },
  };
  const store = createWatchlistStore({ api, quotesStream: stream });
  store.setVisible(true);
  await store.refresh();
  store.setQuotesPreview(['cn:0', 'cn:1']);
  store.setQuotesVisible([]);
  store.setQuotesVisible(['cn:2']);
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  expect(seen).toEqual([['cn:0', 'cn:1'], ['cn:2']]);
  store.dispose();
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/quotes-window.spec.ts tests/client/store.spec.ts`
Expected: FAIL，`previewWindowOf is not a function` / `setQuotesPreview is not a function`。

- [ ] **Step 3: 实现**

- `previewWindowOf`：`cached` 存在且 `cached.rows.length > 0` 时返回 `{ rows: cached.rows, fields: cached.fields.length > 0 ? cached.fields : quotesFieldsOf(columns) }`；否则取 `items.slice(0, limit ?? 40)` 的 instrumentId，字段取 `quotesFieldsOf(columns)`。
- store：新增 `preview?: { rows: WatchlistRowKey[]; fields: string[] }`；`syncQuotes` 的窗口取 `visibleRows.length > 0 ? visibleRows : preview?.rows ?? []`，字段取 `visibleFields.length > 0 ? visibleFields : preview?.fields ?? []`；`setQuotesVisible` 收到空数组且 `preview` 非空时直接 return；收到非空时 `preview = undefined` 再走原逻辑。
- surface：文档就绪后一次性 `store.setQuotesPreview(previewWindowOf(viewItems, { cached: watchlistCache.quotes(scopeKind), columns }).rows, fields)`（用 `useEffect`，deps 为 `[store, document, viewItems, columns]` 且只在 `previewSentRef.current === false` 时执行）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/quotes-window.spec.ts tests/client/store.spec.ts tests/client/surface.spec.tsx`
Expected: PASS（surface.spec 是回归，预览窗口逻辑在 store 内）。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest-watchlist/src/client/quotes-window.ts packages/dsh-invest-watchlist/src/client/store.ts packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx packages/dsh-invest-watchlist/tests/client/quotes-window.spec.ts packages/dsh-invest-watchlist/tests/client/store.spec.ts packages/dsh-invest-watchlist/tests/client/surface.spec.tsx
git commit -m "perf(watchlist): 文档到达即订阅行情"
```

---

### Task 5: 增量推送

**Files:**
- Create: `packages/dsh-invest-watchlist/src/client/grid-diff.ts`
- Modify: `packages/dsh-invest-watchlist/src/client/components/grid-table.tsx`
- Modify: `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx`（memo `presentation`）
- Test: `packages/dsh-invest-watchlist/tests/client/grid-diff.spec.ts`
- Test: `packages/dsh-invest-watchlist/tests/client/grid-table.spec.tsx`
- Test: `packages/dsh-invest-watchlist/tests/client/helpers/grid-fake.ts`

**Interfaces:**
- Produces：
  ```ts
  export interface GridDataLike { readonly data: Record<string, readonly unknown[]> }
  export interface GridCellChange { readonly column: string; readonly row: number }
  export type GridDiff =
    | { readonly mode: 'full' }
    | { readonly mode: 'cells'; readonly changes: readonly GridCellChange[] };
  export function diffGridPayload(
    previous: GridDataLike | undefined,
    next: GridDataLike,
    order: { readonly previous: readonly string[]; readonly next: readonly string[] },
  ): GridDiff;
  ```
  判定顺序：`previous` 为空 → full；行数不同 → full；`order` 数组不等 → full；列键集合（`Object.keys(data)`）不同 → full；否则逐列逐行比较，收集不等的位置。

- [ ] **Step 1: 写失败用例**

```ts
// tests/client/grid-diff.spec.ts
it('首帧、行序变化、列集合变化都走全量', () => {
  const a = { data: { name: ['a', 'b'], price: [1, 2] } };
  expect(diffGridPayload(undefined, a, { previous: [], next: ['1', '2'] }).mode).toBe('full');
  expect(diffGridPayload(a, a, { previous: ['1', '2'], next: ['2', '1'] }).mode).toBe('full');
  expect(diffGridPayload(a, { data: { name: ['a', 'b'] } }, { previous: ['1', '2'], next: ['1', '2'] }).mode).toBe('full');
});

it('只有一个单元格变化时只报那一格', () => {
  const a = { data: { name: ['a', 'b'], price: [1, 2] } };
  const b = { data: { name: ['a', 'b'], price: [1, 3] } };
  expect(diffGridPayload(a, b, { previous: ['1', '2'], next: ['1', '2'] }))
    .toEqual({ mode: 'cells', changes: [{ column: 'price', row: 1 }] });
});
```

`grid-fake.ts` 补 `setCellCalls: Array<{ column: string; row: number; value: unknown }>` 与 `table.setCell`。

`grid-table.spec.tsx`：

```tsx
it('行情帧只更新变化的单元格，不重建表', async () => {
  // 挂载 → pushData 一次(全量) → 改一只票价格 → 再渲染
  // 断言 gridFake.setCellCalls 只含 price 那一格，且 gridFake.setColumnsCalls 没增加
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/grid-diff.spec.ts tests/client/grid-table.spec.tsx`
Expected: FAIL，`Cannot find module '../../src/client/grid-diff.ts'`。

- [ ] **Step 3: 实现**

- `grid-diff.ts` 按上面的判定顺序实现，纯函数，不做深比较以外的推断（`Object.is` 比较单元格）。
- `grid-table.tsx`：
  - `payload` 改为 `useMemo`，deps：`props.rows`、`props.quotes`、`props.columns`、`props.locale`、`props.venueCounts`、`presentation` 的六个字段（`fullNames` / `colorBySign` / `colorStrength` / `redNegativeFunding` / `candleColors` / `colorScheme`）、`availableWidth`。
  - 新增 `lastPayloadRef`、`lastOrderRef`、`lastColumnKeyRef`；建表 effect 里重置。
  - 新增 `rowKeysOf(rows)`：`isSectionRow(row) ? \`section:${index}\` : String(row.id)`。
  - `pushData`：`const next = payloadRef.current`；`const diff = diffGridPayload(lastPayloadRef.current, next, { previous: lastOrderRef.current, next: rowKeysOf(rowsRef.current) })`；`full` 走现有的 `deleteRows` + `setColumns`；`cells` 逐条 `table.setCell(change.column, change.row, next.data[change.column]?.[change.row])`。两条路径都要 `grid.querying.shouldBeUpdated = true`、`viewport.updateRows()`、`applyChrome()`、`scheduleChrome()`、`onVisibleRange(...)`。
  - `payloadRef.current` 改用 memo 结果，不再每次渲染重建。
- surface：把 `presentation` 包进 `useMemo`，deps 为 `[fullNames, tablePrefs.colorBySign, tablePrefs.colorStrength, tablePrefs.redNegativeFunding, tablePrefs.candleColors, prefs.colorScheme]`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/grid-diff.spec.ts tests/client/grid-table.spec.tsx tests/client/grid.spec.ts`
Expected: PASS。

- [ ] **Step 5: 全量本包测试 + 类型检查**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run && pnpm --filter dsh-invest-watchlist run typecheck`
Expected: 全部 PASS，无类型错误。

- [ ] **Step 6: 提交**

```bash
git add packages/dsh-invest-watchlist/src/client/grid-diff.ts packages/dsh-invest-watchlist/src/client/components/grid-table.tsx packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx packages/dsh-invest-watchlist/tests/client/grid-diff.spec.ts packages/dsh-invest-watchlist/tests/client/grid-table.spec.tsx packages/dsh-invest-watchlist/tests/client/helpers/grid-fake.ts
git commit -m "perf(watchlist): 行情帧只更新变化单元格"
```

---

### Task 6: 手工实测复核

**Files:** 无提交文件（探针放 `.tmp/`，已 gitignore）。

- [ ] **Step 1: 构建浏览器半**

Run: `pnpm --filter dsh-invest-watchlist run build`

- [ ] **Step 2: 跑隔离 DSH 探针**

在 `.tmp/wl-perf/` 写一个只用 Playwright 的脚本：临时 `DSH_HOME`、临时工作区（复制本仓库 `.dsh/invest/watchlist.json` 与 `settings.json`，并 patch `workspace-controller.documentsDirectory` 指向临时目录下的 `deepseek-harness/default-workspace`），注册 `packages/dsh-invest`、`integrations/dsh-invest-provider-tencent-finance`、`integrations/dsh-invest-provider-binance`、`integrations/dsh-invest-provider-sse`、`packages/dsh-invest-watchlist`，启动 `dsh web --no-open --port 0`，用 `openChart` 同款点击路径进入自选。

记录三次「点自选 → `tbody tr[data-row-index]` 出现」：首次、立刻第二次、离开 7 秒后第三次。

- [ ] **Step 3: 记录数字**

在计划完成后把实测值写进本文件的「实测」小节（追加在文末），形如：

```md
## 实测

| 场景 | 改前 | 改后 |
|---|---|---|
| 首次点开 | 306 ms | ? |
| 立刻切回 | 168–191 ms | ? |
| 离开 7 秒后 | 269 ms | ? |
```

目标：立刻切回 ≤ 100 ms。

---

## 实测

（待 Task 6 回填）
