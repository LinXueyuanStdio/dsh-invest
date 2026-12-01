# 自选页加载性能设计

**Status:** ready-for-agent
**日期:** 2026-12-01

## 目标

进入自选页时不再空白等待：缓存命中就先画上一份文档与行情，真实读随后覆盖。

- 切页与重开窗口的首帧（点「自选」到表格出行）：本机 23 行从 163–227 ms 降到 100 ms 以内。
- 同一次页面里的多个自选表面（自选 tab、`watchlist:table` 窗口、详情内嵌）共用一份客户端缓存，同一条请求只发一次。
- 报价订阅在文档到达时开始，不等 Grid 报出可见窗口。
- 行情帧到达时只更新变化的单元格。

## 约束

- 只改 `packages/dsh-invest-watchlist` 的浏览器半。核心路由、`/sources` 的 wire 形状、宿主报价缓存都不动。
- 缓存只服务首帧：命中后仍发一次真实读，成功即覆盖；失败保留缓存并照常报错。
- 写路径不变：文档来自缓存时，首次服务端读返回前不允许写，`baseRevision` 必须是读到的 revision。
- 不做首屏骨架，不在 `apply` 期预取。

## 缓存模型

进程内单例 `watchlistCache`，模块加载时创建，自选 tab、`watchlist:table` 窗口、详情内嵌共用。

| 条目 | 键 | 寿命 | 内容 |
|---|---|---|---|
| 文档 | scope（`workspace` / `global`） | 5 min | document、revision、source |
| 行情 | scope | 30 s | quotes、rows、fields、at |
| 数据源 | 全局 | 10 min | `/sources` 投影 |
| 字段目录 | 全局 | 10 min | `/watchlist/fields` |
| 在途请求 | `sources` / `fields` | 在途 | 同一 key 只跑一次，失败不落缓存 |

过期只决定「先不先画」，不阻断请求；命中缓存不等于跳过刷新。

## 接口

```ts
// src/client/cache.ts
type CacheScope = 'workspace' | 'global';

interface CachedDocument {
  document: WatchlistDocument;
  revision: number;
  source: 'file' | 'backup' | 'default';
}

interface CachedQuotesFrame {
  quotes: readonly WatchlistQuote[];
  rows: readonly WatchlistRowKey[];
  fields: readonly string[];
  at: number;
}

interface WatchlistCache {
  document(scope: CacheScope): CachedDocument | undefined;
  rememberDocument(scope: CacheScope, value: CachedDocument): void;
  quotes(scope: CacheScope): CachedQuotesFrame | undefined;
  rememberQuotes(scope: CacheScope, frame: Omit<CachedQuotesFrame, 'at'>): void;
  sources(): readonly WatchlistSourceInfo[] | undefined;
  rememberSources(value: readonly WatchlistSourceInfo[]): void;
  fields(): readonly WatchlistFieldDecl[] | undefined;
  rememberFields(value: readonly WatchlistFieldDecl[]): void;
  once<T>(key: string, run: () => Promise<T>): Promise<T>;
  clear(): void;
}

createWatchlistCache(options?: {
  now?: () => number;
  documentTtlMs?: number;   // 300_000
  quotesTtlMs?: number;     // 30_000
  catalogTtlMs?: number;    // 600_000
}): WatchlistCache;

const watchlistCache: WatchlistCache;
```

```ts
// src/client/resources.ts
interface WatchlistResources {
  peekSources(): readonly WatchlistSourceInfo[] | undefined;
  peekFields(): readonly WatchlistFieldDecl[] | undefined;
  /** 失败且无缓存时 resolve undefined，不抛。 */
  sources(): Promise<readonly WatchlistSourceInfo[] | undefined>;
  fields(): Promise<readonly WatchlistFieldDecl[] | undefined>;
}

createWatchlistResources(api: WatchlistApi, cache?: WatchlistCache): WatchlistResources;
```

```ts
// src/client/store.ts 增量面
setQuotesPreview(rows: readonly (string | WatchlistRowKey)[], fields?: readonly string[]): void;
```

```ts
// src/client/quotes-window.ts
previewWindowOf(
  items: readonly WatchlistItem[],
  options: {
    cached?: CachedQuotesFrame;
    columns: readonly ResolvedColumn[];
    limit?: number;           // 40
  },
): WatchlistQuotesWindow;
```

```ts
// src/client/grid-diff.ts
type GridDiff =
  | { mode: 'full' }
  | { mode: 'cells'; changes: ReadonlyArray<{ column: string; row: number }> };

diffGridPayload(
  previous: GridDataLike | undefined,
  next: GridDataLike,
  order: { previous: readonly string[]; next: readonly string[] },
): GridDiff;
```

## 订阅窗口

- 文档到达时：缓存里有上一次的窗口（rows + fields）就按它订阅，没有就取当前视图前 40 行。
- Grid 报来非空窗口后覆盖预览；Grid 报空窗口时保留现有窗口（虚拟化在容器高度为 0 时会报空）。
- 窗口与字段每次变化写回缓存。

## 增量更新

- GridTable 的载荷按 `rows / quotes / columns / presentation / 宽度 / 语言` memo，`presentation` 在 surface 里也 memo。
- `diffGridPayload`：首帧、行数或行序变化、列集合变化 → 全量；否则只给出变化的 `(column, rowIndex)`。
- GridTable 对变化单元调 `table.setCell(column, row, value)`，然后 `viewport.updateRows()`。

## 验收

单元测试覆盖：缓存读写与过期、并发去重、store 水合与写前刷新、资源共用、预览窗口不被空报告覆盖、diff 的三种判定。

手工实测：隔离 DSH + 临时工作区跑一遍切页，记录「点自选 → 表格出行」，目标 ≤ 100 ms（当前 163–227 ms）。
