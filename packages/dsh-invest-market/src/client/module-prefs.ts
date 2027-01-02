import type { CardId } from './card-scenes.ts';
/**
 * 行情设置：每个分类页的模块开关与顺序，存在浏览器本地。
 *
 * 只记「模块 id + 是否显示 + 先后」，不记渲染细节；默认表在 `PAGE_MODULES` 里，
 * 新增模块会落在列表末尾并默认显示（旧用户不会因为升级丢模块）。存储读不出来
 * （隐私模式 / 坏 JSON）就用默认表，绝不让设置坏掉整页。
 *
 * 隐藏模块的**订阅**在 `useDataset` 的 `enabled: false` 里跳过 —— 只隐藏 DOM 不
 * 省请求的话，关掉五个模块等于没关。
 *
 * @module dsh-invest-market/client/module-prefs
 */

import { useCallback, useSyncExternalStore } from 'react';
import type { DictKey } from './i18n.ts';

/** 一个可配置模块。 */
export interface ModuleSpec {
  readonly id: CardId;
  readonly titleKey: DictKey;
}

/** 一组模块（A 股的三个分段各是一组）。 */
export interface ModuleGroup {
  readonly titleKey?: DictKey;
  readonly modules: readonly ModuleSpec[];
}

/** 一个分类页的模块表。 */
export interface PageModules {
  readonly titleKey: DictKey;
  readonly groups: readonly ModuleGroup[];
}

/** localStorage 键。 */
export const MODULE_PREFS_KEY = 'dsh-invest-market:modules:v1';

/**
 * 旧版模块 id → 页面全称。
 *
 * v1 早期用的是 `a.` / `g.` / `e.` / `cb.` / `c.` 这类短前缀；读到旧存储时按这张表
 * 折成新 id，用户的开关与顺序不会因为改名丢掉。新写入一律是新 id。
 */
const LEGACY_MODULE_IDS: Readonly<Record<string, string>> = {
  'g.cross-asset': 'global.cross-asset',
  'g.indices': 'global.indices',
  'g.futures': 'global.futures',
  'g.movers': 'global.movers',
  'a.indices': 'a-share.indices',
  'a.pulse': 'a-share.pulse',
  'a.distribution': 'a-share.distribution',
  'a.size-style': 'a-share.size-style',
  'a.sentiment': 'a-share.sentiment',
  'a.limit-review': 'a-share.limit-review',
  'a.valuation': 'a-share.valuation',
  'a.capital': 'a-share.capital',
  'a.margin': 'a-share.margin',
  'a.sector-heat': 'a-share.sector-heat',
  'a.hotspots': 'a-share.hotspots',
  'a.hot-sectors': 'a-share.hot-sectors',
  'a.limit-up': 'a-share.limit-up',
  'a.lhb': 'a-share.billboard',
  'a.movers': 'a-share.movers',
  'e.amount': 'etf.amount',
  'e.gainers': 'etf.gainers',
  'e.losers': 'etf.losers',
  'e.profiles': 'etf.profiles',
  'cb.amount': 'convertible.amount',
  'cb.gainers': 'convertible.gainers',
  'cb.losers': 'convertible.losers',
  'c.stats': 'crypto.stats',
  'c.cap': 'crypto.market-cap',
  'c.volume': 'crypto.volume',
  'c.gainers': 'crypto.gainers',
  'c.losers': 'crypto.losers',
};

// 旧布局中的一张组合卡在原位展开，沿用其开关。首次编辑后只保存独立卡片。
const SPLIT_MODULES: Readonly<Record<string, readonly CardId[]>> = {
  'a-share.pulse': ['a-share.breadth', 'a-share.turnover'],
  'global.movers': ['global.usGainers', 'global.usLosers', 'global.hkGainers', 'global.hkLosers'],
  'global.flows': ['global.goldPositions', 'global.etfFlows'],
  'global.liquidity': ['global.overnight', 'global.shibor', 'global.bondSpread'],
  'global.crypto': ['global.coins', 'global.cryptoStats'],
  'global.inventory': ['global.metalPositions', 'global.metalStocks'],
  'hk.movers': ['hk.gainers', 'hk.losers'],
  'hk.valuation': ['hk.hsi', 'hk.hstech'],
  'us.movers': ['us.gainers', 'us.losers'],
  'us.valuation': ['us.spx', 'us.ixic'],
};

/** 读存储时的 id 规范化。 */
function canonicalModuleId(id: string): string {
  return LEGACY_MODULE_IDS[id] ?? id;
}

/** 设置里出现的页面（key → 模块表）。key 与页面绑定：A 股按分段拆开。 */
export const PAGE_MODULES: Readonly<Record<string, PageModules>> = {
  global: {
    titleKey: 'category.global',
    groups: [{
      modules: [
        { id: 'global.cross-asset', titleKey: 'section.crossAsset' },
        { id: 'global.heat', titleKey: 'heat.world' },
        { id: 'global.futures', titleKey: 'section.indexFutures' },
        { id: 'global.rank', titleKey: 'world.rank' },
        { id: 'global.events', titleKey: 'world.events' },
        { id: 'global.breadth', titleKey: 'world.breadth' },
        { id: 'global.sectors', titleKey: 'world.sectors' },
        { id: 'global.usGainers', titleKey: 'movers.usGainers' },
        { id: 'global.usLosers', titleKey: 'movers.usLosers' },
        { id: 'global.hkGainers', titleKey: 'movers.hkGainers' },
        { id: 'global.hkLosers', titleKey: 'movers.hkLosers' },
        { id: 'global.tech', titleKey: 'world.tech' },
        { id: 'global.chinaStocks', titleKey: 'world.chinaStocks' },
        { id: 'global.earnings', titleKey: 'world.earnings' },
        { id: 'global.clock', titleKey: 'world.clock' },
        { id: 'global.indices', titleKey: 'section.globalIndices' },
        { id: 'global.holidays', titleKey: 'world.holidays' },
        { id: 'global.compare', titleKey: 'world.compare' },
        { id: 'global.risk', titleKey: 'world.risk' },
        { id: 'global.goldPositions', titleKey: 'world.goldPositions' },
        { id: 'global.etfFlows', titleKey: 'world.etfFlows' },
        { id: 'global.etfs', titleKey: 'world.etfs' },
        { id: 'global.valuation', titleKey: 'world.valuation' },
        { id: 'global.cny', titleKey: 'world.cny' },
        { id: 'global.fx', titleKey: 'world.fx' },
        { id: 'global.bonds', titleKey: 'world.bonds' },
        { id: 'global.curve', titleKey: 'world.curve' },
        { id: 'global.policy', titleKey: 'world.policy' },
        { id: 'global.overnight', titleKey: 'world.overnight' },
        { id: 'global.shibor', titleKey: 'world.shibor' },
        { id: 'global.bondSpread', titleKey: 'world.bondSpread' },
        { id: 'global.commodities', titleKey: 'world.commodities' },
        { id: 'global.coins', titleKey: 'world.coins' },
        { id: 'global.cryptoStats', titleKey: 'world.cryptoStats' },
        { id: 'global.ratios', titleKey: 'world.ratios' },
        { id: 'global.metalPositions', titleKey: 'world.metalPositions' },
        { id: 'global.metalStocks', titleKey: 'world.metalStocks' },
        { id: 'global.correlation', titleKey: 'world.correlation' },
        { id: 'global.economies', titleKey: 'world.economies' },
      ],
    }],
  },
  'a-share/market': {
    titleKey: 'aShare.segment.market',
    groups: [{
      modules: [
        { id: 'a-share.indices', titleKey: 'section.indices' },
        { id: 'a-share.breadth', titleKey: 'breadth.label' },
        { id: 'a-share.turnover', titleKey: 'turnover.label' },
        { id: 'a-share.distribution', titleKey: 'section.distribution' },
        { id: 'a-share.size-style', titleKey: 'section.sizeStyle' },
        { id: 'a-share.leaders', titleKey: 'activity.sectors' },
        { id: 'a-share.heat', titleKey: 'heat.stocks' },
        { id: 'a-share.timeline', titleKey: 'activity.timeline' },
        { id: 'a-share.activity', titleKey: 'activity.stocks' },
        { id: 'a-share.sentiment', titleKey: 'section.sentiment' },
        { id: 'a-share.limit-review', titleKey: 'section.limitReview' },
        { id: 'a-share.mood', titleKey: 'signals.mood' },
        { id: 'a-share.flows', titleKey: 'signals.flows' },
        { id: 'a-share.capital', titleKey: 'section.capitalFlow' },
        { id: 'a-share.margin', titleKey: 'section.margin' },
        { id: 'a-share.lockup', titleKey: 'section.lockup' },
        { id: 'a-share.valuation', titleKey: 'signals.valuation' },
        { id: 'a-share.linkage', titleKey: 'signals.linkage' },
        { id: 'a-share.money', titleKey: 'signals.money' },
        { id: 'a-share.bonds', titleKey: 'signals.bonds' },
      ],
    }],
  },
  'a-share/sectors': {
    titleKey: 'aShare.segment.sectors',
    groups: [{
      modules: [
        { id: 'a-share.sector-heat', titleKey: 'section.sectorHeat' },
        { id: 'a-share.hotspots', titleKey: 'section.hotspots' },
        { id: 'a-share.hot-sectors', titleKey: 'section.hotSectors' },
      ],
    }],
  },
  'a-share/stocks': {
    titleKey: 'aShare.segment.stocks',
    groups: [{
      modules: [
        { id: 'a-share.limit-up', titleKey: 'section.limitUp' },
        { id: 'a-share.billboard', titleKey: 'section.lhb' },
        { id: 'a-share.movers', titleKey: 'section.movers' },
      ],
    }],
  },
  hk: {
    titleKey: 'category.hk',
    groups: [{
      modules: [
        { id: 'hk.quotes', titleKey: 'section.quotes' },
        { id: 'hk.gainers', titleKey: 'movers.hkGainers' },
        { id: 'hk.losers', titleKey: 'movers.hkLosers' },
        { id: 'hk.hsi', titleKey: 'valuation.hsi' },
        { id: 'hk.hstech', titleKey: 'valuation.hstech' },
      ],
    }],
  },
  us: {
    titleKey: 'category.us',
    groups: [{
      modules: [
        { id: 'us.quotes', titleKey: 'section.quotes' },
        { id: 'us.gainers', titleKey: 'movers.usGainers' },
        { id: 'us.losers', titleKey: 'movers.usLosers' },
        { id: 'us.spx', titleKey: 'valuation.spx' },
        { id: 'us.ixic', titleKey: 'valuation.ixic' },
      ],
    }],
  },
  etf: {
    titleKey: 'category.etf',
    groups: [{
      modules: [
        { id: 'etf.flow', titleKey: 'etf.flow.title' },
        { id: 'etf.amount', titleKey: 'etf.byAmount' },
        { id: 'etf.gainers', titleKey: 'etf.gainers' },
        { id: 'etf.losers', titleKey: 'etf.losers' },
        { id: 'etf.profiles', titleKey: 'etf.profile.title' },
      ],
    }],
  },
  convertible: {
    titleKey: 'category.convertible',
    groups: [{
      modules: [
        { id: 'convertible.amount', titleKey: 'convertible.byAmount' },
        { id: 'convertible.gainers', titleKey: 'convertible.gainers' },
        { id: 'convertible.losers', titleKey: 'convertible.losers' },
      ],
    }],
  },
  prediction: {
    titleKey: 'category.prediction',
    groups: [{
      modules: [
        { id: 'prediction.polymarket', titleKey: 'prediction.polymarket' },
        { id: 'prediction.kalshi', titleKey: 'prediction.kalshi' },
        { id: 'prediction.fortytwo', titleKey: 'prediction.fortytwo' },
      ],
    }],
  },
  crypto: {
    titleKey: 'category.crypto',
    groups: [{
      modules: [
        { id: 'crypto.stats', titleKey: 'section.crypto' },
        { id: 'crypto.market-cap', titleKey: 'crypto.byMarketCap' },
        { id: 'crypto.volume', titleKey: 'crypto.byVolume' },
        { id: 'crypto.gainers', titleKey: 'crypto.gainers' },
        { id: 'crypto.losers', titleKey: 'crypto.losers' },
        { id: 'crypto.liquidation-rank', titleKey: 'crypto.liquidationRank' },
        { id: 'crypto.exchange-rank', titleKey: 'crypto.exchangeRank' },
        { id: 'crypto.perp-pairs', titleKey: 'crypto.perpPairs' },
        { id: 'crypto.long-short', titleKey: 'crypto.longShort' },
        { id: 'crypto.etf-flows', titleKey: 'crypto.etfFlows' },
        { id: 'crypto.max-pain', titleKey: 'crypto.maxPain' },
        { id: 'crypto.exchange-balance', titleKey: 'crypto.exchangeBalance' },
        { id: 'crypto.basis', titleKey: 'crypto.basis' },
      ],
    }],
  },
};

/** A 股分类的设置页 key（按分段）。 */
export const A_SHARE_PAGE_KEYS: Readonly<Record<'market' | 'sectors' | 'stocks', string>> = {
  market: 'a-share/market',
  sectors: 'a-share/sectors',
  stocks: 'a-share/stocks',
};

/** 一个模块的存储项。 */
interface StoredModule {
  readonly id: string;
  readonly enabled: boolean;
}

/** 存储形状。 */
interface StoredPrefs {
  readonly version: 1;
  readonly pages: Readonly<Record<string, readonly StoredModule[]>>;
}

/** 默认顺序（全部显示）。 */
export function defaultOrderOf(pageKey: string): readonly string[] {
  const page = PAGE_MODULES[pageKey];
  if (page === undefined) return [];
  return page.groups.flatMap((group) => group.modules.map((one) => one.id));
}

/** 标题表：id → titleKey。 */
function titlesOf(pageKey: string): ReadonlyMap<string, DictKey> {
  const page = PAGE_MODULES[pageKey];
  const map = new Map<string, DictKey>();
  for (const group of page?.groups ?? []) {
    for (const one of group.modules) map.set(one.id, one.titleKey);
  }
  return map;
}

/** 读存储；坏 JSON / 不可用都回空表。 */
function readStored(): StoredPrefs {
  const empty: StoredPrefs = { version: 1, pages: {} };
  if (typeof localStorage === 'undefined') return empty;
  try {
    const raw = localStorage.getItem(MODULE_PREFS_KEY);
    if (raw === null || raw === '') return empty;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return empty;
    const record = parsed as { version?: unknown; pages?: unknown };
    if (record.version !== 1) return empty;
    if (typeof record.pages !== 'object' || record.pages === null) return empty;
    const pages: Record<string, StoredModule[]> = {};
    for (const [key, value] of Object.entries(record.pages as Record<string, unknown>)) {
      if (!Array.isArray(value)) continue;
      const list: StoredModule[] = [];
      for (const item of value) {
        if (typeof item !== 'object' || item === null) continue;
        const one = item as { id?: unknown; enabled?: unknown };
        if (typeof one.id !== 'string' || typeof one.enabled !== 'boolean') continue;
        const id = canonicalModuleId(one.id);
        for (const card of SPLIT_MODULES[id] ?? [id]) list.push({ id: card, enabled: one.enabled });
      }
      pages[key] = list;
    }
    return { version: 1, pages };
  } catch {
    return empty;
  }
}

/** 写存储；写失败（配额/隐私模式）只丢设置，不影响页面。 */
function writeStored(prefs: StoredPrefs): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(MODULE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* 存不下就算了：这次会话的设置仍然在内存里 */
  }
}

/** 内存里的当前状态（与 localStorage 同步；SSR/测试没有 storage 时也有一份）。 */
let memory: StoredPrefs = readStored();
let version = 0;
const listeners = new Set<() => void>();

/** 从 localStorage 重读（另一个标签页改了设置时；测试也用它）。 */
export function syncFromStorage(): void {
  memory = readStored();
  emit();
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === MODULE_PREFS_KEY || event.key === null) syncFromStorage();
  });
}

/** 通知所有订阅者。 */
function emit(): void {
  version += 1;
  for (const listener of listeners) listener();
}

/** 订阅存储变化（useSyncExternalStore）。 */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** 规范化：只认已知 id，顺序按存储，缺的模块补在末尾并默认显示。 */
function normalizedOf(pageKey: string): readonly StoredModule[] {
  const known = titlesOf(pageKey);
  const stored = memory.pages[pageKey] ?? [];
  const seen = new Set<string>();
  const list: StoredModule[] = [];
  for (const one of stored) {
    if (!known.has(one.id) || seen.has(one.id)) continue;
    seen.add(one.id);
    list.push({ id: one.id, enabled: one.enabled });
  }
  for (const id of defaultOrderOf(pageKey)) {
    if (seen.has(id)) continue;
    list.push({ id, enabled: true });
  }
  return list;
}

/** 一个分类对应哪些设置页（A 股三个分段各一页）。 */
export function settingsPageKeysOf(categoryId: string): readonly string[] {
  if (categoryId === 'a-share') return Object.values(A_SHARE_PAGE_KEYS);
  return PAGE_MODULES[categoryId] === undefined ? [] : [categoryId];
}

/** 把若干页恢复默认（删除存储里的记录）。 */
export function resetPages(pageKeys: readonly string[]): void {
  const pages = { ...memory.pages };
  let changed = false;
  for (const key of pageKeys) {
    if (pages[key] === undefined) continue;
    delete pages[key];
    changed = true;
  }
  if (!changed) return;
  memory = { version: 1, pages };
  writeStored(memory);
  emit();
}

/** 一个页面的一行设置。 */
export interface ModuleRow {
  readonly id: string;
  readonly titleKey: DictKey;
  readonly enabled: boolean;
}

/** 页面设置的视图（渲染用）。 */
export interface ModulePrefsView {
  readonly pageKey: string;
  readonly rows: readonly ModuleRow[];
  readonly enabled: (id: string) => boolean;
  readonly order: (id: string) => number;
  readonly toggle: (id: string) => void;
  readonly move: (id: string, direction: -1 | 1 | 'first' | 'last') => void;
  readonly reorder: (ids: readonly string[]) => void;
  readonly reset: () => void;
}

/**
 * 读一个页面的模块设置。
 * @param pageKey - `PAGE_MODULES` 的 key；未知 key 返回空表（页面自己决定是否传）。
 * @returns 视图 + 写操作。
 */
export function useModulePrefs(pageKey: string): ModulePrefsView {
  useSyncExternalStore(subscribe, () => version, () => version);
  const rows = normalizedOf(pageKey).map((one) => ({
    id: one.id,
    titleKey: titlesOf(pageKey).get(one.id) as DictKey,
    enabled: one.enabled,
  }));
  const indexOf = new Map(rows.map((one, index) => [one.id, index]));

  /** 把一页的规范化列表写回存储。 */
  const commit = (next: readonly StoredModule[]): void => {
    memory = {
      version: 1,
      pages: { ...memory.pages, [pageKey]: next.map((one) => ({ ...one })) },
    };
    writeStored(memory);
    emit();
  };

  const toggle = useCallback((id: string): void => {
    const next = normalizedOf(pageKey).map((one) => (one.id === id ? { ...one, enabled: !one.enabled } : one));
    commit(next);
  }, [pageKey]);

  const move = useCallback((id: string, direction: -1 | 1 | 'first' | 'last'): void => {
    const list = [...normalizedOf(pageKey)];
    const at = list.findIndex((one) => one.id === id);
    const target = direction === 'first' ? 0 : direction === 'last' ? list.length - 1 : at + direction;
    if (at < 0 || target < 0 || target >= list.length) return;
    const [item] = list.splice(at, 1);
    if (item === undefined) return;
    list.splice(target, 0, item);
    commit(list);
  }, [pageKey]);

  // 卡片网格、设置列表和搜索结果各自只调整参与排序的槽位，开关跟着卡片走。
  const reorder = useCallback((ids: readonly string[]): void => {
    const list = normalizedOf(pageKey);
    const selected = new Set(ids);
    const byId = new Map(list.map(row => [row.id, row]));
    if (selected.size !== ids.length || ids.some(id => !byId.has(id))) return;
    let index = 0;
    const next = list.map(row => selected.has(row.id) ? byId.get(ids[index++]!)! : row);
    if (next.some((row, i) => row.id !== list[i]?.id)) commit(next);
  }, [pageKey]);

  const reset = useCallback((): void => {
    const next = memory.pages[pageKey];
    if (next === undefined) return;
    const pages = { ...memory.pages };
    delete pages[pageKey];
    memory = { version: 1, pages };
    writeStored(memory);
    emit();
  }, [pageKey]);

  return {
    pageKey,
    rows,
    enabled: (id) => (indexOf.has(id) ? rows[indexOf.get(id) as number]!.enabled : true),
    order: (id) => indexOf.get(id) ?? -1,
    toggle,
    move,
    reorder,
    reset,
  };
}
