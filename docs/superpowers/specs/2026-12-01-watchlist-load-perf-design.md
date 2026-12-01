# 自选页加载性能设计

**Status:** ready-for-agent
**日期:** 2026-12-01

## 目标

进入自选页时不再空白等待：缓存命中就先画上一份文档与行情，真实读随后覆盖。

- 切页与重开窗口的首帧（点「自选」到表格出行）：本机 23 行从 163–227 ms 降到 100 ms 以内。
- 同一次页面里的多个自选表面（自选 tab、`watchlist:table` 窗口、详情内嵌）共用一份客户端缓存，同一条请求只发一次。
- `/sources` 的投影缓存进 `localStorage`，跨页面加载复用；首帧不再等 628 KB 的源清单。

## 约束

- 只改 `packages/dsh-invest-watchlist` 的浏览器半。核心路由、`/sources` 的 wire 形状、宿主报价缓存都不动。
- 缓存只服务首帧：命中后仍发一次真实读，成功即覆盖；失败保留缓存并照常报错。
- 写路径不变：文档来自缓存时，首次服务端读返回前不允许写，`baseRevision` 必须是读到的 revision。
- 由文档派生的写（`createGroup`、`patch`）用**构造函数**：首读之后按当前文档求值，不能拿缓存那份算出来的数组去覆盖服务端。
- 写成功后把服务端返回的文档写回缓存，否则重开窗口会先画出写之前的那份。
- `localStorage` 只存**投影后**的源清单（id / label / assetClass / marketType / order / aliases / enumerate），不存 628 KB 原始清单。
- `localStorage` 不可用或内容写坏时退回「没有缓存」：界面照常发请求，不报错。
- 不做首屏骨架，不在 `apply` 期预取。

## 缓存模型

| 条目 | 位置 | 键 | 寿命 | 内容 |
|---|---|---|---|---|
| 文档 | 内存单例 | scope（`workspace` / `global`） | 5 min | document、revision、source |
| 行情帧 | 内存单例 | scope | 30 s | quotes、at |
| 字段目录 | 内存单例 | 全局 | 10 min | `/watchlist/fields` |
| 数据源 | `localStorage` | `dsh-invest-watchlist:sources:v1` | 24 h | 投影后的源清单 |
| 在途请求 | 内存单例 | `sources` / `fields` | 在途 | 同一 key 只跑一次，失败不落缓存 |

内存单例在模块加载时创建，自选 tab、`watchlist:table` 窗口、详情内嵌共用。过期只决定「先不先画」，不阻断请求；命中缓存不等于跳过刷新。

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
  at: number;
}

interface WatchlistCache {
  document(scope: CacheScope): CachedDocument | undefined;
  rememberDocument(scope: CacheScope, value: CachedDocument): void;
  quotes(scope: CacheScope): CachedQuotesFrame | undefined;
  rememberQuotes(scope: CacheScope, quotes: readonly WatchlistQuote[]): void;
  fields(): readonly WatchlistFieldDecl[] | undefined;
  rememberFields(value: readonly WatchlistFieldDecl[]): void;
  /** 同一 key 的在途请求只跑一次；settle 即移除，失败不落缓存。 */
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
// src/client/sources-storage.ts
interface StoredSources { at: number; sources: readonly WatchlistSourceInfo[] }

readStoredSources(now?: number, storage?: Storage | null): readonly WatchlistSourceInfo[] | undefined;
writeStoredSources(sources: readonly WatchlistSourceInfo[], now?: number, storage?: Storage | null): void;
```

```ts
// src/client/resources.ts
interface WatchlistResources {
  peekSources(): readonly WatchlistSourceInfo[] | undefined;
  peekFields(): readonly WatchlistFieldDecl[] | undefined;
  /** 失败且无缓存时 resolve undefined，不抛。 */
  sources(): Promise<{ sources: readonly WatchlistSourceInfo[]; fromCache: boolean } | undefined>;
  fields(): Promise<readonly WatchlistFieldDecl[] | undefined>;
}

createWatchlistResources(api: WatchlistApi, cache?: WatchlistCache, storage?: Storage | null): WatchlistResources;
```

## 数据源缓存

- `peekSources()` 同步读 `localStorage`（校验 `at` 与每一行形状），命中就作为首帧的源清单。
- `sources()` 走 `once('sources', () => api.sources())`；成功后投影 → `writeStoredSources`，失败回 `peekSources()` 并标 `fromCache: true`（界面据此保留可重试入口），都没有时 resolve `undefined`。
- 存储键带 `v1`：投影形状变了就换键，旧键的值被忽略。

## 验收

单元测试覆盖：缓存读写与过期、并发去重、store 水合与写前刷新、源清单的持久化/写坏降级/多表面共用。

手工实测：隔离 DSH + 临时工作区跑一遍切页，记录「点自选 → 表格出行」，目标 ≤ 100 ms（当前 163–227 ms）；刷新整页后再进自选，源清单应从 `localStorage` 直接可用。
