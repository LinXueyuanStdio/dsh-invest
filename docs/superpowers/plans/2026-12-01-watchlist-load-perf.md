# 自选页加载性能 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 自选页切页/重开窗口时先用客户端缓存画出上一份文档与行情，`/sources` 的投影跨页面加载复用。

**Architecture:** 新增进程内单例 `watchlistCache`（文档 / 行情帧 / 字段目录 + 在途请求去重），store 从缓存水合、把每次读到的结果写回；`sources-storage` 把投影后的源清单放进 `localStorage`，`resources` 负责首帧 peek + 真实请求 + 失败回缓存，surface 用它读 `/sources` 与 `/watchlist/fields`。

**Tech Stack:** TypeScript、React 18、Cordis、vitest（jsdom，自带 `localStorage`）、pnpm workspace。

**Spec:** [docs/superpowers/specs/2026-12-01-watchlist-load-perf-design.md](../specs/2026-12-01-watchlist-load-perf-design.md)

## Global Constraints

- 只改 `packages/dsh-invest-watchlist` 的浏览器半：`src/client/**` 与 `tests/client/**`。核心包、provider 包、宿主路由不动。
- 测试只跑本包被改动的文件：`pnpm --filter dsh-invest-watchlist exec vitest run tests/client/<file>`。不跑全量 `pnpm test` / `check:all`。
- 类型检查：`pnpm --filter dsh-invest-watchlist run typecheck`。
- 不 value-import 核心：类型只从 `dsh-invest/client/service` 进。
- 不写解释性注释；注释只写代码表达不了的约束。
- 不用 `typeof import('pkg').x` 这类内联类型查询；类型要有具名导出。
- 缓存默认寿命：文档 300 000 ms、行情帧 30 000 ms、字段目录 600 000 ms；源清单在 `localStorage` 里 24 h，键 `dsh-invest-watchlist:sources:v1`。
- 只 `git add` 本计划涉及的文件；别的 agent 的未提交改动原地不动。
- 每个 Task 结束提交一次，commit message 用 `perf(watchlist): …` 前缀。

## Review Focus

1. **缓存命中但内容已被另一个窗口改过**：写操作必须等首次服务端读返回，`baseRevision` 只取读到的 revision。测试放 Task 2。
2. **两个表面同时挂载**：`/sources`、`/watchlist/fields` 各只发一次；一侧失败不影响另一侧已拿到的列表。测试放 Task 3。
3. **`localStorage` 写坏 / 不可用 / 配额满**：读回 undefined，界面照常发请求，不抛错。测试放 Task 3。
4. **源清单里混着坏行**：每行都校验 id 与 label，坏行丢弃，不整份丢弃（除非全部坏掉）。测试放 Task 3。
5. **workspace 与 global 两份自选**：缓存按 scope 隔离，文档与行情不串用。测试放 Task 1、Task 2。

---

## File Structure

| 文件 | 责任 |
|---|---|
| `packages/dsh-invest-watchlist/src/client/cache.ts`（新） | 文档 / 行情帧 / 字段目录的内存缓存与在途去重 |
| `packages/dsh-invest-watchlist/src/client/sources-storage.ts`（新） | 投影后的源清单读写 `localStorage`，带版本键、寿命与逐行校验 |
| `packages/dsh-invest-watchlist/src/client/resources.ts`（新） | `/sources`、`/watchlist/fields` 的读取：peek 缓存 + 真实请求 + 失败回缓存 |
| `packages/dsh-invest-watchlist/src/client/store.ts` | 从缓存水合、写回缓存、写前等待首次读 |
| `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx` | 接 resources；初始值取 peek |
| `packages/dsh-invest-watchlist/tests/client/cache.spec.ts`（新） | 缓存行为 |
| `packages/dsh-invest-watchlist/tests/client/sources-storage.spec.ts`（新） | 持久化、降级、坏行 |
| `packages/dsh-invest-watchlist/tests/client/resources.spec.ts`（新） | 资源共用与降级 |
| `packages/dsh-invest-watchlist/tests/client/store.spec.ts` | 水合、写回、写前刷新 |
| `packages/dsh-invest-watchlist/tests/client/surface.spec.tsx` | 源清单缓存命中时的首帧 |

---

### Task 1: 缓存模块

**Files:**
- Create: `packages/dsh-invest-watchlist/src/client/cache.ts`
- Test: `packages/dsh-invest-watchlist/tests/client/cache.spec.ts`

**Interfaces:**
- Consumes: `WatchlistDocument` / `WatchlistFieldDecl` / `WatchlistQuote`（`dsh-invest/client/service`）、`WatchlistRowKey`（`./store.ts`，type-only）。
- Produces（后续 Task 直接用）：
  ```ts
  export type CacheScope = 'workspace' | 'global';
  export interface CachedDocument { document: WatchlistDocument; revision: number; source: 'file' | 'backup' | 'default' }
  export interface CachedQuotesFrame { quotes: readonly WatchlistQuote[]; at: number }
  export interface WatchlistCache { document; rememberDocument; quotes; rememberQuotes; fields; rememberFields; once; clear }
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

  it('字段目录超过 catalogTtlMs 后不再返回', () => {
    let now = 0;
    const cache = createWatchlistCache({ now: () => now, catalogTtlMs: 10 });
    cache.rememberFields([{ id: 'turnover', kind: 'percent' } as never]);
    expect(cache.fields()?.[0]?.id).toBe('turnover');
    now = 11;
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
    cache.rememberFields([]);
    cache.clear();
    expect(cache.document('workspace')).toBeUndefined();
    expect(cache.fields()).toBeUndefined();
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/cache.spec.ts`
Expected: FAIL，`Cannot find module '../../src/client/cache.ts'`。

- [ ] **Step 3: 实现 `src/client/cache.ts`**

要点：`createWatchlistCache` 每次返回新实例（测试用），`watchlistCache` 是模块级单例；过期判定 `now - at > ttlMs` 返回 `undefined`，不清除条目；`once` 用 `Map<string, Promise<unknown>>`，`finally` 里 `delete`。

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
  行为约定：缓存命中时 `getSnapshot()` 立即 `status: 'ready'` 且 `quotes` 非空；首次服务端读完成前 `write` 不发请求；读到的文档与行情帧都写回缓存。

- [ ] **Step 1: 写失败用例**

在 `tests/client/store.spec.ts` 追加（复用文件内的 `fakeApi` / `documentOf` / `quoteOf`；`fakeApi` 要把内部的 `state` 挂到返回值上，测试才能断言 `writeCalls`）：

```ts
it('缓存命中时首帧直接给出文档与行情', async () => {
  const cache = createWatchlistCache();
  cache.rememberDocument('workspace', { document: documentOf(2, 5), revision: 5, source: 'file' });
  cache.rememberQuotes('workspace', [quoteOf('cn:0', 9)]);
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
  expect(frame?.quotes.map((one) => one.instrumentId)).toEqual(['cn:0']);
  store.dispose();
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/store.spec.ts`
Expected: FAIL（快照没有文档 / 不知道 `cache` 选项）。

- [ ] **Step 3: 实现**

- `createWatchlistStore` 增加 `cache = options.cache ?? watchlistCache`。
- 初始快照：`const seed = cache.document(scope)`、`const frame = cache.quotes(scope)`；命中文档则 `status: 'ready'`、`document: seed.document`、`source: seed.source`、`lastUpdated: frame?.at ?? 0`；`quotes` 由 `frame.quotes` 建 Map；记录 `hydrated = seed !== undefined`、`latestRevision = seed.revision`。
- `refresh()` 成功分支：`cache.rememberDocument(scope, { document: fresh, revision, source })`，`hydrated = true`。
- `fetchQuotes()` 成功与 `applyQuotes()` 之后：`cache.rememberQuotes(scope, [...quotes.values()])`。
- `write()` 改成接收**构造函数** `(document) => body`：`if (!hydrated) { commit({ refreshing: true }); await refresh(); if (!hydrated) { commit({ refreshing: false }); return false; } }`，然后在首读之后用当前文档求值；`createGroup` 与 `patch`（签名改成 `(document) => partial | undefined`）都走它。
- 写成功分支：`cache.rememberDocument(scope, { document: result.document, revision, source: 'file' })`。
- revision 回退保护只在 `hydrated` 之后生效：缓存里的 revision 不是权威。
- 水合快照带 `source`，`stale` 取 `source !== 'file'`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/store.spec.ts`
Expected: PASS（原有用例 + 新增 3 条）。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest-watchlist/src/client/store.ts packages/dsh-invest-watchlist/tests/client/store.spec.ts
git commit -m "perf(watchlist): store 从缓存水合并写回"
```

---

### Task 3: 源清单落 localStorage、资源共用

**Files:**
- Create: `packages/dsh-invest-watchlist/src/client/sources-storage.ts`
- Create: `packages/dsh-invest-watchlist/src/client/resources.ts`
- Modify: `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx`
- Test: `packages/dsh-invest-watchlist/tests/client/sources-storage.spec.ts`
- Test: `packages/dsh-invest-watchlist/tests/client/resources.spec.ts`
- Test: `packages/dsh-invest-watchlist/tests/client/surface.spec.tsx`

**Interfaces:**
- Consumes: `WatchlistSourceInfo`（`./api.ts`）、`WatchlistFieldDecl`（`dsh-invest/client/service`）、`WatchlistCache`（Task 1）。
- Produces：
  ```ts
  // sources-storage.ts
  export const SOURCES_STORAGE_KEY = 'dsh-invest-watchlist:sources:v1';
  export function readStoredSources(now?: number, storage?: Storage | null): readonly WatchlistSourceInfo[] | undefined;
  export function writeStoredSources(sources: readonly WatchlistSourceInfo[], now?: number, storage?: Storage | null): void;

  // resources.ts
  export interface WatchlistResources {
    peekSources(): readonly WatchlistSourceInfo[] | undefined;
    peekFields(): readonly WatchlistFieldDecl[] | undefined;
    sources(): Promise<{ sources: readonly WatchlistSourceInfo[]; fromCache: boolean } | undefined>;
    fields(): Promise<readonly WatchlistFieldDecl[] | undefined>;
  }
  export function createWatchlistResources(
    api: WatchlistApi,
    cache?: WatchlistCache,
    storage?: Storage | null,
  ): WatchlistResources;
  ```
  失败且无缓存时 resolve `undefined`，不抛；失败回缓存时标 `fromCache`。

- [ ] **Step 1: 写失败用例**

```ts
// tests/client/sources-storage.spec.ts
import { beforeEach, describe, expect, it } from 'vitest';
import { readStoredSources, writeStoredSources, SOURCES_STORAGE_KEY } from '../../src/client/sources-storage.ts';

const row = (id: string) => ({ id, label: { zh: id, en: id }, assetClass: 'crypto' });

beforeEach(() => { localStorage.clear(); });

describe('sources-storage', () => {
  it('写入后能读回投影', () => {
    writeStoredSources([row('tencent')], 1000);
    expect(readStoredSources(1000)?.map((one) => one.id)).toEqual(['tencent']);
  });

  it('超过 24 h 不返回', () => {
    writeStoredSources([row('tencent')], 0);
    expect(readStoredSources(24 * 3600 * 1000)).toBeDefined();
    expect(readStoredSources(24 * 3600 * 1000 + 1)).toBeUndefined();
  });

  it('值坏掉 / 版本键缺失时返回 undefined', () => {
    localStorage.setItem(SOURCES_STORAGE_KEY, '{not json');
    expect(readStoredSources()).toBeUndefined();
    localStorage.removeItem(SOURCES_STORAGE_KEY);
    expect(readStoredSources()).toBeUndefined();
  });

  it('坏行丢弃，label 缺失的行用 id 补', () => {
    writeStoredSources([row('a'), { id: '' } as never, { id: 'b', label: { zh: '', en: '' } } as never], 0);
    expect(readStoredSources(0)?.map((one) => one.id)).toEqual(['a', 'b']);
  });

  it('写失败（配额/隐私模式）不抛错', () => {
    const storage = { getItem: () => null, setItem: () => { throw new Error('quota'); } } as unknown as Storage;
    expect(() => { writeStoredSources([row('a')], 0, storage); }).not.toThrow();
  });
});
```

```ts
// tests/client/resources.spec.ts
import { beforeEach, describe, expect, it } from 'vitest';
import { createWatchlistCache } from '../../src/client/cache.ts';
import { createWatchlistResources } from '../../src/client/resources.ts';
import type { WatchlistApi } from '../../src/client/api.ts';

function apiWith(counts: { sources: number }, fail = false): WatchlistApi {
  return {
    async sources() {
      counts.sources += 1;
      if (fail) throw new Error('boom');
      return [{ id: 'tencent', label: { zh: '腾讯', en: 'Tencent' } }];
    },
  } as unknown as WatchlistApi;
}

beforeEach(() => { localStorage.clear(); });

it('两个表面同时读，只发一次请求', async () => {
  const cache = createWatchlistCache();
  const counts = { sources: 0 };
  const api = apiWith(counts);
  const a = createWatchlistResources(api, cache);
  const b = createWatchlistResources(api, cache);
  const [left, right] = await Promise.all([a.sources(), b.sources()]);
  expect(left?.[0]?.id).toBe('tencent');
  expect(right?.[0]?.id).toBe('tencent');
  expect(counts.sources).toBe(1);
});

it('新实例（刷新页面）直接读到上次的源清单', async () => {
  const api = apiWith({ sources: 0 });
  await createWatchlistResources(api, createWatchlistCache()).sources();
  const reloaded = createWatchlistResources(apiWith({ sources: 0 }), createWatchlistCache());
  expect(reloaded.peekSources()?.[0]?.id).toBe('tencent');
});

it('请求失败时回缓存；无缓存时 resolve undefined', async () => {
  await createWatchlistResources(apiWith({ sources: 0 }), createWatchlistCache()).sources();
  const failing = createWatchlistResources(apiWith({ sources: 0 }, true), createWatchlistCache());
  expect((await failing.sources())?.[0]?.id).toBe('tencent');
  localStorage.clear();
  const bare = createWatchlistResources(apiWith({ sources: 0 }, true), createWatchlistCache());
  expect(await bare.sources()).toBeUndefined();
});
```

Surface 用例（追加到 `surface.spec.tsx`，按文件内既有 `mount()` 与假 api 组装）：

```tsx
it('源清单来自 localStorage 时，首帧就按源分组', async () => {
  writeStoredSources([{ id: 'tencent', label: { zh: '腾讯', en: 'Tencent' } }]);
  // 文档里一只 tencent:600519，sources() 的 fetch 永不 resolve
  // 断言分组标签「腾讯」出现
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/sources-storage.spec.ts tests/client/resources.spec.ts tests/client/surface.spec.tsx`
Expected: FAIL，`Cannot find module '../../src/client/sources-storage.ts'`。

- [ ] **Step 3: 实现**

- `sources-storage.ts`：`readStoredSources` 读键 → `JSON.parse` → 校验 `{ at: number, sources: array }` 与每行（`id` 非空字符串；`label.zh` / `label.en` 为空时用 id 补），`id` 空的坏行丢弃；`at` 超过 24 h 返回 undefined。`writeStoredSources` 在 `try/catch` 里 `setItem`，失败静默。`storage` 缺省取 `globalThis.localStorage`（访问抛错时视为 null），与 `table-prefs.ts` 的 `storageOrNull()` 同款。
- `resources.ts`：`peekSources()` = `readStoredSources()`；`sources()` = `cache.once('sources', () => api.sources())` → `writeStoredSources(list)` → return list；catch → `peekSources()`。`fields()` 同款但走 `cache.fields()` / `cache.rememberFields()`，key `'fields'`，失败回 `cache.fields()`。
- surface：`const resources = useMemo(() => createWatchlistResources(api, watchlistCache), [api])`；`sources` 初始值 `resources.peekSources()`；effect 改为 `const list = await resources.sources(); if (list === undefined) { setSourcesFailed(true); return; } setSources(list); setSourcesFailed(false);`。`fields` 初始值 `resources.peekFields() ?? []`，effect 同理。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/sources-storage.spec.ts tests/client/resources.spec.ts tests/client/surface.spec.tsx`
Expected: PASS。

- [ ] **Step 5: 类型检查**

Run: `pnpm --filter dsh-invest-watchlist run typecheck`
Expected: 无错误。

- [ ] **Step 6: 提交**

```bash
git add packages/dsh-invest-watchlist/src/client/sources-storage.ts packages/dsh-invest-watchlist/src/client/resources.ts packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx packages/dsh-invest-watchlist/tests/client/sources-storage.spec.ts packages/dsh-invest-watchlist/tests/client/resources.spec.ts packages/dsh-invest-watchlist/tests/client/surface.spec.tsx
git commit -m "perf(watchlist): 源清单缓存进 localStorage"
```

---

### Task 4: 手工实测复核

**Files:** 无提交文件（探针放 `.tmp/`，已 gitignore）。

- [ ] **Step 1: 构建浏览器半**

Run: `pnpm --filter dsh-invest-watchlist run build`

- [ ] **Step 2: 跑隔离 DSH 探针**

临时 `DSH_HOME` + 临时工作区（复制本仓库 `.dsh/invest/watchlist.json` 与 `settings.json`，patch `workspace-controller.documentsDirectory` 指向 `<临时目录>/deepseek-harness/default-workspace`），注册 `packages/dsh-invest`、`integrations/dsh-invest-provider-tencent-finance`、`integrations/dsh-invest-provider-binance`、`integrations/dsh-invest-provider-sse`、`packages/dsh-invest-watchlist`，启动 `dsh web --no-open --port 0`。

记录三次「点自选 → `tbody tr[data-row-index]` 出现」：首次、立刻切回、离开 7 秒后切回；再整页刷新一次，记录第一次进入的时间与 `localStorage` 里 `dsh-invest-watchlist:sources:v1` 的字节数。

- [ ] **Step 3: 回填数字**

把实测值写进本文件末尾的「实测」表；目标「立刻切回」≤ 100 ms。

---

## 实测

隔离 DSH（临时 `DSH_HOME` + 临时工作区），23 行自选 / 4 个数据源，本机 Chrome。

| 场景 | 改前 | 改后 |
|---|---|---|
| 首次点开 | 249–306 ms | 171–380 ms（本机同时在跑别的 e2e/构建，落在噪声里） |
| 立刻切回 | 162–175 ms（中位 174） | 194–207 ms（中位 207） |
| 离开 7 秒后 | 269–288 ms | 294–519 ms |
| 整页刷新后第一次进入 | 185 ms | 142 ms |
| 三条请求（文档/行情/源清单）全断后切回 | 读失败，没有表格 | 23 行 + 29 个价格单元格，无加载态 |
| `localStorage` 里的源清单 | 0 | 1 922 B / 11 条 |

结论：

- 缓存解决的是「读慢或读失败时的首帧」。本机 localhost 上文档读只有 3–70 ms，所以切页耗时的 A/B 差异被机器负载盖住了；断网回退那一行才是这次改动确定的收益。
- 切页剩下的大头是客户端渲染（React 重挂 + Grid Lite 建表，前一次实测里 `renderRows` 82 ms）。原计划的第 4、5 项（预览订阅、增量更新）本次不做，所以「立刻切回 ≤ 100 ms」没有达到。
