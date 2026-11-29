/**
 * 标的搜索的纯逻辑:行类型、场馆作用域、分档排序、去重、页签与首字母兜底。
 *
 * 排序档位、场馆作用域语法、分组/首字母规则是**行为移植**:上游是 Vela 0.10.8 的
 * `src/widget/symbol-picker.ts`、`src/data/symbol-groups.ts`、`src/data/symbol-base.ts`
 * (Apache-2.0,见包内 THIRD-PARTY-NOTICES.md)。移植时只保留行为,不 import Vela,
 * 这样这份逻辑在 jsdom 里可以直接单测,也不会把图表库拖进测试路径。
 *
 * 与上游的一处**故意不同**:提交形态由调用方决定(核心用 `provider:TICKER`),本文件
 * 只提供行身份 `symbolKey` / `venueOf`。
 *
 * @module dsh-invest/client/chart/symbol-search/model
 */

/** 搜索弹窗里的一行。字段与 Vela 的 `SymbolDescriptor` 结构兼容,但由核心拥有。 */
export interface SymbolRow {
  readonly ticker: string;
  readonly description?: string;
  readonly type?: string;
  /** 上市场馆前缀(`NASDAQ` 这类);我们有它时只用于显示,不用于提交。 */
  readonly prefix?: string;
  /** 所属 provider(Vela 聚合标的索引时盖上的注册名)。 */
  readonly provider?: string;
  /** 期货 root 分组。 */
  readonly group?: string;
  /** 组内被 root 选中时加载的那个成员。 */
  readonly default?: boolean;
  /** 预测市场事件(Polymarket 目录行带这些字段;其它源没有)。 */
  readonly eventId?: string;
  readonly eventTitle?: string;
  readonly outcomeIndex?: number;
  /** 当前价/概率(0–1);预测市场用它显示概率。 */
  readonly price?: number;
}

/** 资产类页签。 */
export type SymbolTab =
  | 'all' | 'stocks' | 'etfs' | 'crypto' | 'futures' | 'forex' | 'commodities' | 'predictions';

/** 页签定义;`labelKey` 是字典 key,弹窗按当前语言翻译。 */
export const SYMBOL_TABS = [
  { id: 'all', labelKey: 'symbolSearch.tab.all' },
  { id: 'stocks', labelKey: 'symbolSearch.tab.stocks' },
  { id: 'etfs', labelKey: 'symbolSearch.tab.etfs' },
  { id: 'crypto', labelKey: 'symbolSearch.tab.crypto' },
  { id: 'futures', labelKey: 'symbolSearch.tab.futures' },
  { id: 'forex', labelKey: 'symbolSearch.tab.forex' },
  { id: 'commodities', labelKey: 'symbolSearch.tab.commodities' },
  { id: 'predictions', labelKey: 'symbolSearch.tab.predictions' },
] as const satisfies readonly { readonly id: SymbolTab; readonly labelKey: string }[];

/**
 * 每个页签收的 descriptor `type`。`crypto` 的期货特例在 {@link rowsOfTab} 里。
 *
 * 外汇同时认 `forex` 与 `fx`：Vela 的页签词表是 `forex`，而 Infoway 的目录切面
 * 一直用 `fx`（资产类别的那一套写法）。两个词指的是同一类标的，按页签过滤时
 * 不能只认一个，否则配了 Infoway 的人在外汇页签下仍然看到空列表。
 */
export const TAB_TYPES: Readonly<Record<Exclude<SymbolTab, 'all'>, readonly string[]>> = {
  // `equity` / `gp` 是腾讯目录的资产类别写法；它们就是股票，不能因为词不同漏掉。
  stocks: ['stock', 'equity', 'gp'],
  etfs: ['etf'],
  // `perp` 是 Infoway 的永续合约写法；与 `crypto` 同属加密页签。
  crypto: ['crypto', 'perp'],
  futures: ['futures', 'root'],
  forex: ['forex', 'fx'],
  commodities: ['commodity'],
  predictions: ['prediction'],
};

/**
 * 空查询时钉在头部的主流币。
 *
 * 只有**没有**注册排序 hook 时才生效(与上游一致);核心总是注册一个,所以生产里
 * 这个列表实际不参与排序,只给没有排序的宿主用。
 */
export const TOP_TICKERS = [
  'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT', 'LINKUSDT',
] as const;

/** 行的场馆标签:上市前缀优先,否则 provider 名。 */
export function venueOf(row: Pick<SymbolRow, 'prefix' | 'provider'>): string | undefined {
  return row.prefix ?? row.provider;
}

/** 行的稳定身份:场馆(小写)+ ticker(大写)。 */
export function symbolKey(row: Pick<SymbolRow, 'ticker' | 'prefix' | 'provider'>): string {
  return `${(row.prefix ?? row.provider ?? '').toLowerCase()}:${row.ticker.toUpperCase()}`;
}

/**
 * 按页签过滤。
 * @param rows - 池。
 * @param tab - 页签。
 * @returns 过滤后的行;`all` 原样返回同一个数组。
 */
export function rowsOfTab(rows: readonly SymbolRow[], tab: SymbolTab): readonly SymbolRow[] {
  if (tab === 'all') return rows;
  const types = TAB_TYPES[tab];
  return rows.filter((row) => {
    const type = (row.type ?? '').toLowerCase();
    // 上游把永续也归进加密货币页签:它们是同一个资产类,只是合约形态不同。
    return types.includes(type) || (tab === 'crypto' && type === 'futures');
  });
}

/**
 * 当前池里真正有内容的页签集合；`all` 恒在。
 *
 * 只按 `type` 求并集,不逐页签过滤整池 —— 8 个页签 × 40k 行会变成一次额外全扫。
 * @param rows - 当前池。
 * @returns 可显示的页签 id。
 */
export function availableTabs(rows: readonly SymbolRow[]): ReadonlySet<SymbolTab> {
  const types = new Set<string>();
  for (const row of rows) types.add((row.type ?? '').toLowerCase());
  const out = new Set<SymbolTab>(['all']);
  for (const tab of Object.keys(TAB_TYPES) as Array<Exclude<SymbolTab, 'all'>>) {
    if (TAB_TYPES[tab].some((type) => types.has(type)) || (tab === 'crypto' && types.has('futures'))) out.add(tab);
  }
  return out;
}

/**
 * 唯一命中才算数(歧义前缀不做作用域)。
 * @param matches - 候选。
 * @returns 唯一项或 null。
 */
function onlyOne<T>(matches: readonly T[]): T | null {
  return matches.length === 1 ? matches[0]! : null;
}

/** 查询串:开头的 token 后面跟 `:` 或空白,才算"可能是作用域"。 */
const QUERY_RE = /^\s*([^\s:]+)\s*[:\s]\s*(.*)$/;

/**
 * 把查询拆成可选的场馆作用域与搜索词。
 *
 * `binance:BTC`、`binance BTC`、`bina BTC`(唯一前缀)都作用域到 Binance;token
 * 不是场馆时整串都是搜索词(`BTC USD` 里的 `BTC` 是币不是场馆)。
 * @param raw - 输入框原文。
 * @param venues - 当前池里出现过的场馆(小写)。
 * @returns 作用域与词。
 */
export function parseQuery(
  raw: string,
  venues: readonly string[],
): { scope: string | null; term: string } {
  const matched = QUERY_RE.exec(raw);
  if (matched !== null) {
    const token = matched[1]!.toLowerCase();
    const exact = venues.includes(token) ? token : null;
    const scope = exact ?? onlyOne(venues.filter((venue) => venue.startsWith(token)));
    if (scope !== null) return { scope, term: matched[2]!.trim() };
  }
  return { scope: null, term: raw.trim() };
}

/**
 * 池里出现过的场馆(小写,去重)。
 * @param rows - 池。
 * @returns 场馆名;作用域解析用。
 */
export function venuesOf(rows: readonly SymbolRow[]): readonly string[] {
  return [...new Set(
    rows
      .flatMap((row) => [venueOf(row)?.toLowerCase(), row.provider?.toLowerCase()])
      .filter((venue): venue is string => venue !== undefined && venue !== ''),
  )];
}

/** 去掉分隔符后的大写搜索词:`BTC/USDT`、`BTC-USDT`、`BTC USDT` 统一成 `BTCUSDT`。 */
export function compactSymbolText(value: string): string {
  return value.toUpperCase().replace(/[\s/:._-]+/g, '');
}

/** 每行预先折叠一次的搜索文本;行对象在池里稳定,40k 行不必每键重算 base。 */
const searchTextCache = new WeakMap<SymbolRow, { ticker: string; base: string; description: string }>();

/**
 * 一行参与匹配的折叠文本。
 * @param row - 标的行。
 * @returns ticker / base / 描述(含事件标题)的折叠串。
 */
function searchTextOf(row: SymbolRow): { ticker: string; base: string; description: string } {
  const cached = searchTextCache.get(row);
  if (cached !== undefined) return cached;
  const text = {
    ticker: compactSymbolText(row.ticker),
    base: compactSymbolText(baseOf(row)),
    description: compactSymbolText(`${row.description ?? ''} ${row.eventTitle ?? ''}`),
  };
  searchTextCache.set(row, text);
  return text;
}

/**
 * 过滤 + 排序。
 *
 * 档位:ticker 精确 > base 精确 > ticker 前缀 > base 前缀 > ticker 子串 > 描述子串 > 场馆名子串;
 * 同档保持池内顺序。分隔符(`/`、`-`、空格、`_`、`.`、`:`)在匹配前折叠。
 * 作用域内不做场馆名那一档(场馆已经固定,那一档会吞掉整个池)。
 *
 * @param rows - 池。
 * @param query - 输入框原文。
 * @param limit - 最多返回多少行。
 * @param top - 空查询时钉头的 ticker 表;`false` 表示完全信任池序。
 * @param knownVenues - 已缓存的场馆表;缺省从 rows 现算。
 * @param recent - 最近选过的 `symbolKey` 集合;同档内提到前面。
 * @returns 一页结果(稳定超集:limit 变大只会追加)。
 */
export function filterSymbols(
  rows: readonly SymbolRow[],
  query: string,
  limit = 100,
  top: readonly string[] | false = TOP_TICKERS,
  knownVenues?: readonly string[],
  recent?: ReadonlySet<string>,
): readonly SymbolRow[] {
  // 作用域 token 必须指向池里真的有的场馆,否则它只是一个普通词。
  const venues = knownVenues ?? venuesOf(rows);
  const { scope, term } = parseQuery(query, venues);
  const pool = scope === null
    ? rows
    : rows.filter((row) => venueOf(row)?.toLowerCase() === scope || row.provider?.toLowerCase() === scope);
  const needle = term.toUpperCase();
  const recentFirst = (list: readonly SymbolRow[]): readonly SymbolRow[] => {
    if (recent === undefined || recent.size === 0) return list;
    const hot: SymbolRow[] = [];
    const rest: SymbolRow[] = [];
    for (const row of list) (recent.has(symbolKey(row)) ? hot : rest).push(row);
    return hot.length === 0 ? list : [...hot, ...rest];
  };
  if (needle === '') {
    if (scope !== null) return [...pool].sort((left, right) => left.ticker.localeCompare(right.ticker)).slice(0, limit);
    if (top === false) return recentFirst(pool).slice(0, limit);
    const byTicker = new Map(pool.map((row) => [row.ticker.toUpperCase(), row]));
    const pinned = top
      .map((ticker) => byTicker.get(ticker))
      .filter((row): row is SymbolRow => row !== undefined);
    const rest = pool.filter((row) => !top.includes(row.ticker.toUpperCase()));
    return [...pinned, ...recentFirst(rest)].slice(0, limit);
  }
  const lower = term.toLowerCase();
  const compactNeedle = compactSymbolText(term);
  if (compactNeedle === '') return [];
  const exactTicker: SymbolRow[] = [];
  const exactBase: SymbolRow[] = [];
  const prefixTicker: SymbolRow[] = [];
  const prefixBase: SymbolRow[] = [];
  const substring: SymbolRow[] = [];
  const described: SymbolRow[] = [];
  const venueHit: SymbolRow[] = [];
  for (const row of pool) {
    const text = searchTextOf(row);
    if (text.ticker === compactNeedle) exactTicker.push(row);
    else if (text.base === compactNeedle) exactBase.push(row);
    else if (text.ticker.startsWith(compactNeedle)) prefixTicker.push(row);
    else if (text.base.startsWith(compactNeedle)) prefixBase.push(row);
    else if (text.ticker.includes(compactNeedle)) substring.push(row);
    else if (text.description.includes(compactNeedle)) described.push(row);
    else if (scope === null && (
      (venueOf(row)?.toLowerCase().includes(lower) ?? false)
      || (row.provider?.toLowerCase().includes(lower) ?? false)
    )) venueHit.push(row);
  }
  return [
    ...recentFirst(exactTicker),
    ...recentFirst(exactBase),
    ...recentFirst(prefixTicker),
    ...recentFirst(prefixBase),
    ...recentFirst(substring),
    ...recentFirst(described),
    ...recentFirst(venueHit),
  ].slice(0, limit);
}

/**
 * 按 `symbolKey` 去重,第一次出现的行保住位置与数据。
 *
 * 排序 hook 可以往池里注入一行(与已有行同 key);这里让注入的那行赢。
 * @param rows - 池。
 * @returns 去重后的行。
 */
export function dedupeSymbols(rows: readonly SymbolRow[]): readonly SymbolRow[] {
  const seen = new Set<string>();
  const out: SymbolRow[] = [];
  for (const row of rows) {
    const key = symbolKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

/**
 * 首字母头像的确定性颜色。
 * @param ticker - 标的代码。
 * @returns `hsl(...)`。
 */
export function avatarColor(ticker: string): string {
  let hue = 0;
  for (let index = 0; index < ticker.length; index += 1) hue = (hue * 31 + ticker.charCodeAt(index)) % 360;
  return `hsl(${hue}, 42%, 38%)`;
}

/**
 * 基础资产:描述的第一段(去掉 `Perpetual`),否则从 ticker 剥计价后缀。
 * @param row - 一行标的。
 * @returns 基础资产代码。
 */
export function baseOf(
  row: Pick<SymbolRow, 'ticker' | 'description' | 'type' | 'eventTitle'>,
): string {
  /*
   * 预测市场的 ticker 是市场 id;头像优先事件标题,其次问题 —— 按 `/` 拆描述会把
   * 「问题 · outcome」整句当成基础资产,同一事件的所有 outcome 又长得一样。
   */
  if ((row.type ?? '').toLowerCase() === 'prediction') {
    const title = row.eventTitle?.trim();
    if (title !== undefined && title !== '') return title;
    const question = row.description?.split(' · ')[0]?.trim();
    if (question !== undefined && question !== '') return question;
    return row.ticker;
  }
  const fromDescription = row.description?.split('/')[0]?.trim();
  if (fromDescription !== undefined && fromDescription !== '') {
    return fromDescription.replace(/\s+Perpetual$/i, '');
  }
  return row.ticker.replace(/[-_/]?(USDT|USDC|USD1|USDS|BUSD|USD|EUR|PERP)$/i, '') || row.ticker;
}

/** 这一行是不是分组自己的 root 行(`ticker === group`,root 本身不可加载)。 */
export function isGroupRow(row: Pick<SymbolRow, 'ticker' | 'group'>): boolean {
  return row.group != null && row.ticker === row.group;
}

/** 分组在场馆内的身份:两个场馆可以各有一个 `ES` root。 */
export function groupKeyOf(row: Pick<SymbolRow, 'group' | 'prefix' | 'provider'>): string {
  return `${(row.prefix ?? row.provider ?? '').toLowerCase()}:${(row.group ?? '').toUpperCase()}`;
}

/** 一个分组的成员行(池内顺序;root 自己不算成员)。 */
export function groupMembers(
  pool: readonly SymbolRow[],
  groupRow: SymbolRow,
): readonly SymbolRow[] {
  const key = groupKeyOf(groupRow);
  return pool.filter((row) => row.group != null && !isGroupRow(row) && groupKeyOf(row) === key);
}

/**
 * 选中 root 行时真正要加载的成员:唯一的 `default`,否则第一个列出的成员。
 * @param pool - 整个池(不是当前页)。
 * @param groupRow - root 行。
 * @returns 成员行;空分组返回 null。
 */
export function defaultMemberOf(
  pool: readonly SymbolRow[],
  groupRow: SymbolRow,
): SymbolRow | null {
  const members = groupMembers(pool, groupRow);
  const defaults = members.filter((member) => member.default === true);
  return (defaults.length === 1 ? defaults[0]! : members[0]) ?? null;
}

/**
 * 把成员折到 root 行下面:root 已经出现在它上方时,成员的独立行丢掉。
 *
 * 顺序敏感、只向前看:一条成员行的去留不依赖它下面的行,所以分页追加不会重排。
 * 没有对应 root 的成员保留自己的行(`ES2` 命中但 `ES` 没命中时它得能选)。
 * @param rows - 过滤后的行。
 * @returns 折叠后的行。
 */
export function foldGroups(rows: readonly SymbolRow[]): readonly SymbolRow[] {
  const groupsAbove = new Set<string>();
  const out: SymbolRow[] = [];
  for (const row of rows) {
    if (isGroupRow(row)) {
      groupsAbove.add(groupKeyOf(row));
      out.push(row);
    } else if (row.group == null || !groupsAbove.has(groupKeyOf(row))) {
      out.push(row);
    }
  }
  return out;
}
