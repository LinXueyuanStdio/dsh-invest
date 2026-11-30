/**
 * 首页/任意页面可用的**全市场**标的搜索。
 *
 * 图表侧的 `openSymbolSearch` 直接读 Vela 的共享索引;首页没有图表,所以这里把
 * 核心自己的 `/catalog/search`(keyset 翻页)拉成一份 `SymbolRow[]`,再交给同一个
 * `createSymbolSearch`。这样首页与图表/票据共用一套行模型、页签、键盘与虚拟滚动。
 *
 * ## 一份目录,两种容器
 *
 * `mode: 'dialog'` 是带遮罩的模态弹窗;`mode: 'panel'` 去掉了弹窗外壳,把搜索本体
 * 嵌进页面栈的一整页。目录缓存与加载在两态之间共享,打开页面不会重新拉一遍。
 *
 * ## 缓存
 *
 * 全市场目录可能上万行,每次打开都翻 20 页不现实。按 `fetch` 身份缓存 5 分钟
 * (测试注入不同 fetch 时互不串),过期后先画旧行、后台刷新;`load` 注入时用这份
 * 句柄自己的缓存。
 *
 * @module dsh-invest/client/global-symbol-search
 */

import type { Translate } from './i18n.ts';
import { readAllCatalog, type CatalogWarming } from './chart/symbol-search/catalog.ts';
import { createSymbolSearch, type SymbolSearchHandle } from './chart/symbol-search/dialog.ts';
import { dedupeSymbols, type SymbolRow } from './chart/symbol-search/model.ts';

/** 一次目录加载的结果。 */
export interface GlobalSymbolCatalogSnapshot {
  readonly rows: readonly SymbolRow[];
  readonly warming?: CatalogWarming;
}

/** `createGlobalSymbolSearch` 的入参。 */
export interface GlobalSymbolSearchOptions {
  /** 当前语言下的翻译函数(每次重绘时求值)。 */
  readonly t: () => Translate;
  /** 选中一行;提交形态是 `venue:ticker`。 */
  readonly onSelect: (symbol: string) => void;
  /** `dialog`(默认)或嵌入页面的 `panel`。 */
  readonly mode?: 'dialog' | 'panel';
  /** 面板模式的挂载点;弹窗模式缺省 `document.body`。 */
  readonly host?: HTMLElement;
  /** 打开/关闭(只在真切换时各调一次)。 */
  readonly onOpenChange?: (open: boolean) => void;
  /** 注入的 fetch(测试/宿主网络层)。 */
  readonly fetch?: typeof fetch;
  /** 诊断出口。 */
  readonly warn?: (message: string) => void;
  /** 覆盖目录读取(测试/嵌入式宿主);缺省读全市场 `/catalog/search`。 */
  readonly load?: () => Promise<GlobalSymbolCatalogSnapshot>;
}

/** 目录缓存寿命。 */
const CACHE_TTL_MS = 5 * 60_000;

/** 一份目录缓存(按 fetch 身份隔离)。 */
interface CacheEntry {
  readonly rows: readonly SymbolRow[];
  readonly at: number;
  readonly warming?: CatalogWarming;
  readonly failed: boolean;
}

/** 一个 fetch 身份的加载状态(缓存 + 在途请求)。 */
interface LoadState {
  cache?: CacheEntry;
  inflight?: Promise<void>;
}

const states = new WeakMap<typeof fetch, LoadState>();
let fallbackState: LoadState | undefined;

/** 取一个 fetch 身份自己的状态。 */
function stateOf(fetchImpl: typeof fetch | undefined): LoadState {
  if (fetchImpl === undefined) {
    fallbackState ??= {};
    return fallbackState;
  }
  let state = states.get(fetchImpl);
  if (state === undefined) {
    state = {};
    states.set(fetchImpl, state);
  }
  return state;
}

/** 收窄成非空字符串。 */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 资产类别 → 弹窗页签认的 `type`。 */
const TYPE_OF_CLASS: Readonly<Record<string, string>> = {
  equity: 'stock',
  fund: 'stock',
  index: 'stock',
  bond: 'stock',
  convertible: 'stock',
  etf: 'etf',
  future: 'futures',
  option: 'futures',
  fx: 'forex',
  crypto: 'crypto',
  macro: 'macro',
  prediction: 'prediction',
};

/**
 * 目录 wire 行 → 弹窗行。缺 venue/ticker 的行跳过,不造假。
 * @param row - `/catalog/search` 的一行。
 * @returns 弹窗行;身份字段缺失时 undefined。
 */
function symbolRowOf(row: Record<string, unknown>): SymbolRow | undefined {
  const venue = textOf(row['venue']);
  const ticker = textOf(row['ticker']);
  if (venue === '' || ticker === '') return undefined;
  const name = textOf(row['name']) || textOf(row['description']) || textOf(row['base']) || ticker;
  const assetClass = textOf(row['assetClass']);
  const type = TYPE_OF_CLASS[assetClass] ?? (textOf(row['type']) || assetClass);
  const eventId = textOf(row['eventId']);
  const eventTitle = textOf(row['eventTitle']);
  const outcomeIndex = typeof row['outcomeIndex'] === 'number' ? row['outcomeIndex'] : undefined;
  const price = typeof row['price'] === 'number' ? row['price'] : undefined;
  return {
    ticker,
    provider: venue,
    description: name,
    ...(type === '' ? {} : { type }),
    ...(price === undefined ? {} : { price }),
    ...(eventId === '' ? {} : { eventId }),
    ...(eventTitle === '' ? {} : { eventTitle }),
    ...(outcomeIndex === undefined ? {} : { outcomeIndex }),
  };
}

/**
 * 造默认的全市场目录加载器。
 * @param fetchImpl - fetch;缺省由 `readAllCatalog` 用全局 fetch。
 * @returns 加载一次目录的函数。
 */
function defaultLoader(fetchImpl: typeof fetch | undefined): () => Promise<GlobalSymbolCatalogSnapshot> {
  return async () => {
    const snapshot = await readAllCatalog(fetchImpl === undefined ? {} : { fetch: fetchImpl });
    const rows = snapshot.rows.flatMap((row) => {
      const mapped = symbolRowOf(row);
      return mapped === undefined ? [] : [mapped];
    });
    return {
      rows: dedupeSymbols(rows),
      ...(snapshot.warming === undefined ? {} : { warming: snapshot.warming }),
    };
  };
}

/**
 * 保证目录已加载(过期时先画旧行、后台刷新)。
 * @param state - 该 fetch 身份的缓存/在途状态。
 * @param load - 加载器。
 * @param force - 忽略 TTL 强制刷新。
 * @returns 落定或失败。
 */
function ensureCatalog(
  state: LoadState,
  load: () => Promise<GlobalSymbolCatalogSnapshot>,
  force = false,
): Promise<void> {
  const cache = state.cache;
  if (!force && cache !== undefined && Date.now() - cache.at < CACHE_TTL_MS) {
    return Promise.resolve();
  }
  if (state.inflight !== undefined) return state.inflight;
  state.inflight = load().then((snapshot) => {
    state.cache = {
      rows: snapshot.rows,
      at: Date.now(),
      ...(snapshot.warming === undefined ? {} : { warming: snapshot.warming }),
      failed: false,
    };
  }, (error: unknown) => {
    // 有旧行时保留它们;错误只对空列表画失败态。
    const previous = state.cache;
    state.cache = {
      rows: previous?.rows ?? [],
      at: previous?.at ?? 0,
      ...(previous?.warming === undefined ? {} : { warming: previous.warming }),
      failed: true,
    };
    throw error;
  }).finally(() => { state.inflight = undefined; });
  return state.inflight;
}

/**
 * 预取全市场目录(首页挂载后在后台跑,点开搜索时已经有行)。
 *
 * 与 `createGlobalSymbolSearch` 共用同一个按 fetch 身份分的缓存;失败静默 ——
 * 真正打开搜索时 `ready()` 会重试并把错误画出来。
 * @param options - fetch 覆盖(测试)。
 */
export function prefetchGlobalSymbolCatalog(options: { readonly fetch?: typeof fetch } = {}): void {
  const fetchImpl = options.fetch ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch : undefined);
  const state = stateOf(fetchImpl);
  void ensureCatalog(state, defaultLoader(fetchImpl)).catch(() => undefined);
}

/**
 * 造一个全市场标的搜索。
 * @param options - 文案、选中回调与容器。
 * @returns 搜索句柄(`open` / `close` / `destroy` / `isOpen`)。
 */
export function createGlobalSymbolSearch(options: GlobalSymbolSearchOptions): SymbolSearchHandle {
  const fetchImpl = options.fetch ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch : undefined);
  // 注入 load 的调用方(测试/嵌入式宿主)用自己的缓存,不和全局目录串。
  const state = options.load === undefined ? stateOf(fetchImpl) : {};
  const load = options.load ?? defaultLoader(fetchImpl);

  return createSymbolSearch({
    t: options.t,
    source: () => state.cache?.rows ?? [],
    ready: () => ensureCatalog(state, load),
    retry: () => ensureCatalog(state, load, true),
    error: () => state.cache?.failed === true && (state.cache.rows.length === 0),
    notice: () => (state.cache?.warming?.running === true ? options.t()('symbolSearch.indexing') : undefined),
    onSelect: options.onSelect,
    ...(options.mode === undefined ? {} : { mode: options.mode }),
    ...(options.host === undefined ? {} : { host: options.host }),
    ...(options.onOpenChange === undefined ? {} : { onOpenChange: options.onOpenChange }),
    ...(options.warn === undefined ? {} : { warn: options.warn }),
  });
}
