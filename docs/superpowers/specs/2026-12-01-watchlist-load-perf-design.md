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

## 第二批：详情懒挂载、页面保活、源清单收归宿主（2026-12-01）

### 详情面板

- 只有**选中行**时才挂载详情实例的 `View`。没选中时右栏是空态占位（`detail.paneEmpty`），
  不再默认取视图第一只 —— 默认挂载会建一张 Vela 图与盘口，实测静置吃 11–14% CPU。
- 详情可见 = `面板够宽（或窄屏开了整页） && 有选中行 && 面板自身可见`。面板自身的
  可见性由既有的 IntersectionObserver 观察（保活后隐藏时容器为 0×0，自动为 false）。

### 一级页面保活

- `InvestNavEntry.keepAlive`：切走时保留页面、只把外层 wrapper 设为 `hidden` + `inert`。
  图表页与自选页都开；策略页未开。
- 保活页的 React 元素按路径 memo：切页只改 wrapper 的 hidden，页面本身拿到同一份
  props，隐藏页不会被重渲。
- 页面靠自己的可见性观察暂停（自选页的 store/详情都已接）；不提供额外的 `active` prop。
- 页面在「没选中的详情」与「隐藏」两种状态下都必须能恢复：实测切回图表后画布
  647×669 正常重绘。

### 源清单

- 宿主：`/sources` 的 JSON 按注册 revision 缓存在处理器里，响应带
  `ETag: "sources-<revision>"` 与 `cache-control: private, max-age=60`；`If-None-Match`
  命中回 304。所有页面共享浏览器 HTTP 缓存。
- 客户端：核心新增 `client/sources-store.ts`（`dsh-invest/client` 导出），进程内一份
  投影 + `localStorage`（`dsh-invest:sources:v1`，24 小时）+ 并发合并；自选原来的
  `sources-storage.ts` 删除，`symbol-catalog` 也改走它。
- 自选的详情、表格、加标的弹窗都读这一份；刷新后首帧仍有源清单。

### 实测（隔离 DSH，23 行 / 4 个源）

| 指标 | 改动前 | 改动后 |
|---|---|---|
| 静置 15 秒主线程（自选页，宽栏） | 1.7–2.1 s（11–14%） | 0.38–0.57 s（2.5–3.8%） |
| 切页时的请求 | 每次 3 条（watchlist / fields / sources） | 0；`/sources` 由 HTTP 缓存兜住 |
| 切回自选（保活后） | 190–350 ms | 133–270 ms（机器负载噪声大；结构上不再重挂、不再发请求） |
| 详情面板 | 默认挂 Vela 图 + 盘口 | 未选中时不挂，右栏空态提示 |

### 第三批：持仓页签与未选中状态（2026-12-02）

- **持仓页签的标的 id 带场所**：执行器报的成交/持仓往往只有 `BTC/USDT`，
  组合视图（`portfolioViews` / `strategyNav`）按成交所属账户的执行器场所补成
  `binance:BTC/USDT`；已经带场所的 id 原样保留。裸 id 会让报价服务分组为空，
  界面只剩一句「所有报价源都没有返回这批标的」。
- **没选中行不占右栏**：详情分栏只在真有选中行时出现；空态提示会把列表挤窄一半，
  已删除。`detail.paneEmpty` 文案随之移除。

### 第四批：报价行接受显式场所（2026-12-02）

- `QuoteReadRow` / 订阅行增加 `venue`（以及既有的 `ticker`、`market`），报价服务与订阅
  按行上的字段分组，**不再是先拆 id 才知道场所**；只有行里没给时才退回拆 id。
- 组合视图的持仓带 `venue`（账户取执行器场所，策略逐标的取成交所属场所），资产帧
  透出；自选持仓行把 `venue` 作为 `provider` 交给报价订阅。
- 因此裸 id（`BTC/USDT`）不再需要宿主先拼成 `binance:BTC/USDT` 才能取到价；拼前缀
  仍然保留给图表/详情等按 instrumentId 取数的消费者。
- `providerId` 由分组时的场所回填，裸 id 的行也能在界面上显示来源。
