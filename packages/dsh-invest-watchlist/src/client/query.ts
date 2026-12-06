/**
 * 自选的纯查询函数:分组过滤、搜索、排序与统计。
 *
 * 全部是纯函数,因为它们是 10,000 行路径上**唯一值得单测**的部分:DOM 虚拟化
 * 只能证明"渲染得少",不能证明"过滤/去重/排序对"。
 *
 * ## 「全部」按 instrumentId 去重,分组视图按 membership
 *
 * 同一只票可以在多个组(membership 语义)。「全部」显示一行(取第一条 membership
 * 的备注,`pinned` 取任一为真);组视图保留 membership,所以从半导体移除不影响
 * 核心自选。
 *
 * @module dsh-invest-watchlist/client/query
 */

import type {
  WatchlistDocument,
  WatchlistGroup,
  WatchlistItem,
  WatchlistLabel,
  WatchlistQuote,
} from 'dsh-invest/client/service';

/** 「全部」分组的哨兵 id。 */
export const GROUP_ALL = '__all__';

/** 「持仓」页签的哨兵 id（固定项，不是文档里的分组）。 */
export const GROUP_POSITIONS = '__positions__';

/**
 * 分组的显示顺序:先 `order`,同 order 按名称。
 *
 * 分组树、分组下拉、设置面板与「拖动排序写回的下标顺序」都读这一条 —— 四处各写
 * 一份的话,「看到的顺序」和「存下来的顺序」会慢慢分岔,而那种分岔只在拖动之后
 * 才看得见。
 * @param a - 分组。
 * @param b - 分组。
 * @returns 比较结果(给 `Array#sort`)。
 */
export function byOrderThenName(a: WatchlistGroup, b: WatchlistGroup): number {
  return (a.order - b.order) || a.name.localeCompare(b.name);
}

/**
 * 行情「实时」的边界:最后一根 bar 距现在不超过它。
 *
 * 与核心 feed 的 `QUOTE_LIVE_WINDOW_MS` 是**同一个数**,但这边不 import 那个常量:
 * 浏览器半不能把 host 模块拉进产物(构建自检会拦)。核心的 `quote.stale` 只说
 * 「超出这个窗口」,这边再往上是「延迟」(到 30 分钟)与「过期」;两边都从 `asOf`
 * 起算,所以第一段的判断不会打架。
 */
export const QUOTE_LIVE_MS = 5 * 60_000;

/** 「延迟」的边界:超过它就算过期。 */
export const QUOTE_DELAYED_MS = 30 * 60_000;

/**
 * 一份行情在界面上的状态。
 *
 * `simulated` 是**来源**属性,不是新鲜度:provider 自称模拟时它必须盖过「实时」,
 * 否则一屏假数据会带着绿色的实时点。过期排在最前面 —— 「这是旧数字」比「这是模拟
 * 数字」更需要先说,因为用户会把旧数字当成现在的价格去下单。
 */
export type QuoteStatus = 'live' | 'delayed' | 'stale' | 'noQuote' | 'simulated';

/** 状态 → 字典 key(两份字典都有这五条)。 */
export function quoteStatusKey(status: QuoteStatus): `status.${QuoteStatus}` {
  return `status.${status}`;
}

/**
 * 一份行情现在是实时/延迟/过期/无行情/模拟。
 *
 * 唯一判据是 `asOf`(最后一根 bar 的时间),不是取数时间:取数时间永远新鲜,拿它
 * 判断新鲜度等于永远说「实时」。表、状态行与详情都走这一个函数,阈值只在这里。
 * @param quote - 行情(可缺席)。
 * @param now - 当前时刻(epoch ms)。
 * @returns 状态。
 */
export function quoteStatusOf(quote: WatchlistQuote | undefined, now: number): QuoteStatus {
  if (quote === undefined) return 'noQuote';
  const age = now - quote.asOf;
  if (!Number.isFinite(age) || age > QUOTE_DELAYED_MS) return 'stale';
  if (quote.providerId.endsWith(':simulated')) return 'simulated';
  if (age > QUOTE_LIVE_MS) return 'delayed';
  return 'live';
}

/**
 * 一份行情该不该进「平均涨跌幅」。
 *
 * 过期行情是**旧**数字:把它平均进来会得到一个既不是过去也不是现在的均值。
 * @param quote - 行情(可缺席)。
 * @param now - 当前时刻。
 * @returns 参与平均的 pct;不该参与时 undefined。
 */
export function averagePctOf(quote: WatchlistQuote | undefined, now: number): number | undefined {
  if (quote === undefined) return undefined;
  if (!Number.isFinite(quote.pct)) return undefined;
  return quoteStatusOf(quote, now) === 'stale' ? undefined : quote.pct;
}

/** 查询条件。 */
export interface WatchlistQuery {
  /** 搜索词(代码/名称/备注/标签/instrumentId)。 */
  readonly q: string;
  /** 分组 id;`GROUP_ALL` 表示全部。 */
  readonly groupId: string;
}

/** 显示名/代码的解析结果。 */
export interface DisplayName {
  readonly name: string;
  readonly code: string;
  readonly market?: string;
}

/**
 * 没有行情也没有 labels 时的身份：用条目自带的 `ticker/provider`。
 *
 * 旧文档没有这两个字段时只把 `instrumentId` 原样当名字；不再拆串 —— 四段 id
 * 的 ticker 会被截断，而且拆出来的 market 与有行情时不是同一个量纲。
 * @param item - 自选行。
 * @returns 名称/代码/市场。
 */
function fallbackIdentity(item: WatchlistItem): DisplayName {
  const ticker = item.ticker?.trim() ?? '';
  const provider = item.provider?.trim() ?? '';
  if (ticker === '') return { name: String(item.instrumentId), code: String(item.instrumentId) };
  return { name: ticker, code: ticker, ...(provider === '' ? {} : { market: provider.toUpperCase() }) };
}

/**
 * 行情缓存键：有 `quoteId` 用它（持仓行带场所前缀），否则用 instrumentId。
 * @param item - 自选行。
 * @returns 行情 Map 的键。
 */
export function quoteKeyOf(item: WatchlistItem): string {
  return item.quoteId ?? String(item.instrumentId);
}

/**
 * 显示名:labels 优先,行情兜底,最后回落到代码而不是整串 instrumentId。
 *
 * labels 是加入时从目录选中的名字,也是 HTTP 报价路径(`bar-quotes`)已经在用的
 * 名字;行情面自带的目录名各家口径不一(腾讯给 300223 的 `君正股份` 就不是
 * `北京君正`)。两条报价路径谁后到都不该把同一行改名,所以有 labels 就用它。
 *
 * 没有 labels 时才看行情:很多源只认 ticker,会把 `name` 填成代码(腾讯 A 股就是
 * `603986`),那不是名字,继续往下走到代码。
 * @param item - membership。
 * @param quote - 行情(可缺席)。
 * @param labels - 显示缓存(可缺席)。
 * @returns 名称/代码。
 */
export function displayNameOf(
  item: WatchlistItem,
  quote: WatchlistQuote | undefined,
  labels: Readonly<Record<string, WatchlistLabel>> | undefined,
): DisplayName {
  const label = labels?.[String(item.instrumentId)];
  const fallback = fallbackIdentity(item);
  // 条目记下的 provider 是加入时的来源;旧文档没有它时才解析身份前缀。
  const provider = item.provider?.trim() ?? '';
  const market = quote?.market ?? label?.market ?? (provider === '' ? fallback.market : provider.toUpperCase());
  const quoteName = quote?.name?.trim() ?? '';
  const labelName = label?.name?.trim() ?? '';
  // 条目自带的 ticker 是权威:四段 id(`venue:market:ticker`)里市场段不该进名字格。
  const itemTicker = item.ticker?.trim() ?? '';
  // 报价行带的 ticker 由报价链路解析(那里是标的串唯一的拆段点),显示层直接读。
  const quoteTicker = quote?.ticker?.trim() ?? '';
  const code = quote?.code?.trim() || label?.code?.trim() || quoteTicker || itemTicker || fallback.code;
  /*
   * 名字都拿不到时显示代码:整串 `venue:ticker` 放进名字格既不是名称,副行还会
   * 把同一个串再印一遍。
   */
  const name = labelName !== '' && labelName !== code
    ? labelName
    : quoteName !== '' && quoteName !== code
      ? quoteName
      : code;
  return {
    name,
    code,
    ...(market === undefined ? {} : { market }),
  };
}

/**
 * 一个分组(含它的直接子分组)里的 membership。
 * @param items - 全部 membership。
 * @param groups - 全部分组。
 * @param groupId - 选中的分组。
 * @returns 过滤后的 membership(保持原顺序)。
 */
function itemsOfGroup(
  items: readonly WatchlistItem[],
  groups: readonly WatchlistGroup[],
  groupId: string,
): readonly WatchlistItem[] {
  if (groupId === GROUP_ALL) return items;
  const childIds = new Set(groups.filter((group) => group.parentId === groupId).map((group) => group.id));
  return items.filter((item) => item.groupId === groupId || childIds.has(item.groupId));
}

/**
 * 「全部」视图去重:同一 instrumentId 取第一条 membership,`pinned` 取任一为真。
 * @param items - 全部 membership。
 * @returns 每个 instrument 一条。
 */
export function dedupeAll(items: readonly WatchlistItem[]): readonly WatchlistItem[] {
  const byInstrument = new Map<string, WatchlistItem>();
  for (const item of items) {
    const key = String(item.instrumentId);
    const existing = byInstrument.get(key);
    if (existing === undefined) {
      byInstrument.set(key, item);
      continue;
    }
    if (item.pinned === true && existing.pinned !== true) {
      byInstrument.set(key, { ...existing, pinned: true });
    }
  }
  return [...byInstrument.values()];
}

/**
 * 过滤出当前视图的 membership。
 * @param document - 文档(取 items/groups/labels)。
 * @param query - 搜索词与分组。
 * @param quotes - 行情(搜索名称用)。
 * @returns 过滤后的 membership。
 */
export function filterItems(
  document: Pick<WatchlistDocument, 'items' | 'groups' | 'labels'>,
  query: WatchlistQuery,
  quotes: ReadonlyMap<string, WatchlistQuote> = new Map(),
): readonly WatchlistItem[] {
  const scoped = query.groupId === GROUP_ALL
    ? dedupeAll(document.items)
    : itemsOfGroup(document.items, document.groups, query.groupId);
  const q = query.q.trim().toLowerCase();
  if (q === '') return scoped;
  return scoped.filter((item) => {
    const quote = quotes.get(quoteKeyOf(item));
    const display = displayNameOf(item, quote, document.labels);
    const haystack = [
      display.name,
      display.code,
      String(item.instrumentId),
      item.note ?? '',
      ...(item.tags ?? []),
    ].join('\n').toLowerCase();
    return haystack.includes(q);
  });
}

/** 排序键。 */
export type WatchlistSortKey = string;

/**
 * 稳定排序。相同值按原顺序(用 index 兜底),所以 10,000 行不会在每次刷新时抖动。
 * @param items - 已过滤的 membership。
 * @param quotes - 行情。
 * @param labels - 显示缓存。
 * @param key - 列 id。
 * @param dir - 方向。
 * @returns 新数组。
 */
export function sortItems(
  items: readonly WatchlistItem[],
  quotes: ReadonlyMap<string, WatchlistQuote>,
  labels: Readonly<Record<string, WatchlistLabel>> | undefined,
  key: WatchlistSortKey,
  dir: 'asc' | 'desc',
): readonly WatchlistItem[] {
  const factor = dir === 'desc' ? -1 : 1;
  const index = new Map(items.map((item, at) => [item.id, at]));
  const valueOf = (item: WatchlistItem): string | number | undefined => {
    const quote = quotes.get(quoteKeyOf(item));
    if (key === 'order') return item.order;
    if (key === 'pinned') return item.pinned === true ? 1 : 0;
    if (key === 'name') return displayNameOf(item, quote, labels).name;
    if (key === 'price') return quote?.price;
    if (key === 'pct') return quote?.pct;
    if (key === 'chg') return quote?.chg;
    if (key === 'amount') return quote?.amount;
    if (key === 'turnover') return quote?.turnover;
    if (key === 'vr') return quote?.vr;
    return item.order;
  };
  return [...items].sort((a, b) => {
    const av = valueOf(a);
    const bv = valueOf(b);
    // 没有行情的行**永远排在最后**(升序时不要因为 -Infinity 跑到最上面)。
    if (av === undefined && bv === undefined) {
      return (index.get(a.id) ?? 0) - (index.get(b.id) ?? 0);
    }
    if (av === undefined) return 1;
    if (bv === undefined) return -1;
    if (av < bv) return -1 * factor;
    if (av > bv) return 1 * factor;
    return (index.get(a.id) ?? 0) - (index.get(b.id) ?? 0);
  });
}

/** 一个分组的统计。 */
export interface GroupStat {
  readonly count: number;
  /** 平均涨跌幅;没有一条有行情时为 undefined。 */
  readonly avgPct?: number;
}

/**
 * 每个分组(含「全部」)的计数与平均涨跌幅。
 *
 * 「全部」按 instrumentId 去重,与表格「全部」视图一致 —— 否则计数会比表格多。
 * 均值只算**有限且不过期**的涨跌幅(见 {@link averagePctOf}):一行过期行情不该
 * 拉动旁边那个「均」。
 * @param document - 文档。
 * @param quotes - 行情。
 * @param now - 当前时刻(判断过期);缺省取系统时间。
 * @returns `分组 id -> 统计`;`GROUP_ALL` 也在里面。
 */
export function groupStats(
  document: Pick<WatchlistDocument, 'items' | 'groups'>,
  quotes: ReadonlyMap<string, WatchlistQuote>,
  now: number = Date.now(),
): ReadonlyMap<string, GroupStat> {
  const counts = new Map<string, number>();
  const sums = new Map<string, number>();
  const measured = new Map<string, number>();
  for (const item of document.items) {
    counts.set(item.groupId, (counts.get(item.groupId) ?? 0) + 1);
    const pct = averagePctOf(quotes.get(quoteKeyOf(item)), now);
    if (pct === undefined) continue;
    sums.set(item.groupId, (sums.get(item.groupId) ?? 0) + pct);
    measured.set(item.groupId, (measured.get(item.groupId) ?? 0) + 1);
  }
  const stats = new Map<string, GroupStat>();
  for (const group of document.groups) {
    let count = counts.get(group.id) ?? 0;
    let sum = sums.get(group.id) ?? 0;
    let hits = measured.get(group.id) ?? 0;
    for (const child of document.groups) {
      if (child.parentId !== group.id) continue;
      count += counts.get(child.id) ?? 0;
      sum += sums.get(child.id) ?? 0;
      hits += measured.get(child.id) ?? 0;
    }
    stats.set(group.id, { count, ...(hits === 0 ? {} : { avgPct: sum / hits }) });
  }
  // 「全部」用去重后的集合,与表格「全部」视图一致。
  const unique = dedupeAll(document.items);
  let sum = 0;
  let hits = 0;
  for (const item of unique) {
    const pct = averagePctOf(quotes.get(quoteKeyOf(item)), now);
    if (pct === undefined) continue;
    sum += pct;
    hits += 1;
  }
  stats.set(GROUP_ALL, { count: unique.length, ...(hits === 0 ? {} : { avgPct: sum / hits }) });
  return stats;
}
