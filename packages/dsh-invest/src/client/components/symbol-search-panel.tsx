/**
 * 「添加标的」多选弹窗。
 *
 * 版式参考 `docs/watchlist/screenshots/add.png`:顶部搜索、市场 tab、左侧
 * 结果列表、右侧市场多选、底部键盘提示与添加按钮。
 *
 * 标的目录与市场名**全部来自宿主投影**:`/sources` 给出有哪些源，`/data/:venue/symbols`
 * 给出每个源的目录。客户端不写死交易所、代码或「某个代码在别处也叫什么」的映射；
 * 取不到就是空态，并提供重试。
 *
 * @module dsh-invest-watchlist/client/components/add-symbol-dialog
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type UIEvent,
} from 'react';
import { ArrowLeft, ChevronDown, Search, Star } from 'lucide-react';
import type { WatchlistQuote } from '../../shared/watchlist.ts';
import type { Translate } from '../i18n.ts';

/** 首屏先加载多少个源(按声明的 order)。其余长尾源在主源预热完后自动补。 */
const PRIMARY_SOURCE_LIMIT = 20;

/** 客户端源目录缓存:关掉弹窗再打开不重拉;10 分钟后允许重新验证。 */
const SOURCE_CACHE_TTL_MS = 10 * 60_000;

/** 服务端搜索结果缓存:同一查询在会话内立即出结果,网络请求仍会刷新。 */
const SEARCH_CACHE_TTL_MS = 30_000;

/**
 * 一次目录查询取多少行。
 *
 * 500 行大约折成几百个标的,足够填满弹窗几十屏;宿主单次上限是 2000。
 */
const PAGE_LIMIT = 500;

/** 首屏渲染多少个标的;之后按滚动一屏屏追加。 */
const INITIAL_ROWS = 40;
/** 每次滚动到底追加多少个标的。 */
const ROWS_PER_STEP = 60;
/** 已渲染的标的离已加载末尾还剩多少时先预取下一页(用户滚到时数据已经在路上)。 */
const PRELOAD_ROWS = 80;
/** 离列表底部多少像素就当作「到底了」。 */
const PRELOAD_PX = 240;
/** 旧路径没有索引,补源时一次并发几个上游。 */
const LEGACY_BATCH = 8;

interface CachedSource {
  readonly at: number;
  readonly entries: readonly SymbolSearchEntry[];
}

interface CachedSearch {
  readonly at: number;
  readonly rows: readonly SymbolCatalogRow[];
  readonly total: number;
}

const SOURCE_CACHE = new WeakMap<SymbolCatalogPort, Map<string, CachedSource>>();
const SEARCH_CACHE = new WeakMap<SymbolCatalogPort, Map<string, CachedSearch>>();

/** 取某个 API 实例自己的会话缓存(测试/多实例之间不串)。 */
function sourceCacheFor(api: SymbolCatalogPort): Map<string, CachedSource> {
  let cache = SOURCE_CACHE.get(api);
  if (cache === undefined) { cache = new Map(); SOURCE_CACHE.set(api, cache); }
  return cache;
}

function searchCacheFor(api: SymbolCatalogPort): Map<string, CachedSearch> {
  let cache = SEARCH_CACHE.get(api);
  if (cache === undefined) { cache = new Map(); SEARCH_CACHE.set(api, cache); }
  return cache;
}

/** 会话内的搜索结果最多留 12 条查询;每次最多 800 行,不清会随输入累积。 */
const SEARCH_CACHE_MAX = 12;

/** 单选模式/未提供自选集合时的空集。 */
const EMPTY_IDS: ReadonlySet<string> = new Set();

/** `/sources` 的一条数据源投影(面板只保留用到的字段)。 */
export interface SymbolSourceInfo {
  readonly id: string;
  readonly label: { readonly zh: string; readonly en: string };
  readonly assetClass?: string;
  readonly marketType?: string;
  readonly order?: number;
  readonly aliases?: readonly string[];
  readonly venue?: { readonly capabilities?: { readonly enumerate: boolean } };
}

/** 目录索引里的一行。 */
export interface SymbolCatalogRow {
  readonly venue: string;
  readonly market?: string;
  readonly ticker: string;
  readonly description?: string;
  readonly type?: string;
  readonly base?: string;
  readonly quote?: string;
  readonly name?: string;
  /** 预测市场的事件与结果轴。 */
  readonly eventId?: string;
  readonly eventTitle?: string;
  readonly outcomeIndex?: number;
  readonly price?: number;
}

/** 目录预热进度。 */
export interface SymbolWarmInfo {
  readonly running: boolean;
  readonly total: number;
  readonly done: number;
  readonly failed: number;
  readonly pending: number;
  readonly active: number;
  readonly startedAt?: number;
  readonly finishedAt?: number;
  readonly lastError?: string;
  readonly failures?: readonly { readonly venue: string; readonly message: string }[];
}

/** 目录索引状态。 */
export interface SymbolCatalogIndex {
  readonly available: boolean;
  readonly rows?: number;
  readonly venues?: readonly { readonly venue: string; readonly rows: number; readonly fetchedAt: number }[];
  readonly updatedAt?: number;
  readonly message?: string;
}

/** 一次目录搜索结果。 */
export type SymbolSearchResult =
  | {
    readonly ok: true;
    readonly q: string;
    readonly rows: readonly SymbolCatalogRow[];
    readonly total: number;
    readonly limit: number;
    readonly warming?: SymbolWarmInfo;
  }
  | { readonly ok: false; readonly code: string; readonly message: string };

/** 目录索引状态结果。 */
export type SymbolStatusResult =
  | { readonly ok: true; readonly index: SymbolCatalogIndex; readonly warming?: SymbolWarmInfo }
  | { readonly ok: false; readonly code: string; readonly message: string };

/** 预热结果。 */
export type SymbolWarmResult =
  | { readonly ok: true; readonly warming: SymbolWarmInfo }
  | { readonly ok: false; readonly code: string; readonly message: string };

/** 搜索面板需要的最小目录面。 */
export interface SymbolCatalogPort {
  sources(): Promise<readonly SymbolSourceInfo[]>;
  symbols(venue: string): Promise<ReadonlyArray<{
    ticker: string;
    market?: string;
    description?: string;
    type?: string;
  }>>;
  catalogSearch(
    q: string,
    limit?: number,
    offset?: number,
    venues?: readonly string[],
  ): Promise<SymbolSearchResult>;
  catalogStatus(): Promise<SymbolStatusResult>;
  catalogWarm(venues: readonly string[], force?: boolean): Promise<SymbolWarmResult>;
}

/** 一个可写入的自选分组。 */
export interface SymbolSearchGroup {
  readonly id: string;
  readonly label: string;
}

/** 手动输入一行的解析结论。 */
export type SymbolManualParse =
  | { readonly ok: true; readonly instrumentId: string }
  | { readonly ok: false; readonly reason: 'sources-unavailable' }
  | { readonly ok: false; readonly reason: 'bad-format' }
  | { readonly ok: false; readonly reason: 'unknown-venue'; readonly venue: string };

/** 手动输入的解析器(自选包提供;面板不写死 venue 规则)。 */
export type SymbolManualParser = (raw: string, sources?: readonly SymbolSourceInfo[]) => SymbolManualParse;

/** 一个可添加/可选的标的(来自某个源的真实目录)。 */
export interface SymbolSearchEntry {
  readonly instrumentId: string;
  readonly venue: string;
  /** 数据源 id:加入自选时随条目一起存下来,读取期不再按来源顺序猜。 */
  readonly provider: string;
  /** 规范市场键;宿主 `/symbols` 给出了才带。 */
  readonly market?: string;
  readonly venueLabel: string;
  readonly sourceAssetClass?: string;
  readonly sourceMarketType?: string;
  readonly ticker: string;
  readonly base: string;
  readonly quote: string;
  readonly name?: string;
  /** 预测市场:事件 id / 标题 / outcome 下标 / 概率(0..1)。 */
  readonly eventId?: string;
  readonly eventTitle?: string;
  readonly outcomeIndex?: number;
  readonly price?: number;
  /** 源的声明顺序;只用于让代表条目稳定,不显示。 */
  readonly sourceOrder?: number;
}

/** 同一代码在多个源的目录里出现时,聚成一个可展开的行。 */
interface CatalogSymbol {
  readonly base: string;
  readonly name?: string;
  readonly eventId?: string;
  readonly eventTitle?: string;
  readonly entries: readonly SymbolSearchEntry[];
}

/** 列表主文案:预测市场用事件标题,股票用名称,都没有才退回代码。 */
function displayNameOf(symbol: CatalogSymbol): string {
  return symbol.eventTitle ?? symbol.name ?? symbol.base;
}

/** 预测市场一个 outcome 的名字:`问题 · outcome` 只留后半段。 */
function outcomeLabelOf(entry: SymbolSearchEntry): string {
  const name = entry.name?.trim() ?? '';
  const parts = name.split(' · ');
  const label = parts.length > 1 ? parts[parts.length - 1]!.trim() : name;
  return label !== '' ? label : entry.ticker;
}

/** 预测市场的概率(目录给 0..1;兼容上游给百分数)。 */
function probabilityOf(entry: SymbolSearchEntry): number | undefined {
  if (entry.price === undefined || !Number.isFinite(entry.price)) return undefined;
  return entry.price > 1 ? entry.price / 100 : entry.price;
}

/** 添加一条标的(多选模式的提交项)。 */
export interface SymbolSearchAddItem {
  readonly instrumentId: string;
  readonly provider?: string;
  readonly ticker?: string;
  readonly market?: string;
  readonly groupId: string;
}

/** 通用搜索面板入参。 */
export interface SymbolSearchPanelProps {
  readonly t: Translate;
  readonly api: SymbolCatalogPort;
  /** 当前语言:数据源 label 是双语的,只在这里折平。 */
  readonly locale?: string;
  /** 打开时预填的查询词(图表弹窗用;关闭后状态自然丢弃)。 */
  readonly initialQuery?: string;
  /** `/sources` 的投影;缺席时面板自己读。 */
  readonly sources?: readonly SymbolSourceInfo[];
  /** 读 `/sources` 失败：与「还在读」分开，给可重试的错误空态。 */
  readonly sourcesFailed?: boolean;
  /** 重新读 `/sources`（父级拥有 sources 时用）。 */
  readonly onReloadSources?: () => Promise<unknown>;
  /** 父级已经拿到的行情；`loadQuotes` 负责补缺。 */
  readonly quotes?: ReadonlyMap<string, WatchlistQuote>;
  /** 按需读行情;缺席时行里没有价格。 */
  readonly loadQuotes?: (ids: readonly string[]) => Promise<ReadonlyMap<string, WatchlistQuote>>;
  /** `multiple` 是多选添加(自选页);`single` 是选中一个(首页搜索)。 */
  readonly selection?: 'multiple' | 'single';
  /** `dialog` 是带遮罩的弹窗;`panel` 嵌进页面栈的整页。 */
  readonly mode?: 'dialog' | 'panel';
  /** 已在自选里的标的(多选模式;单选可省)。 */
  readonly existingIds?: ReadonlySet<string>;
  /** 自选集合(星标筛选;仅多选模式)。 */
  readonly watchlistIds?: ReadonlySet<string>;
  /** 多选模式:确认添加。 */
  readonly onAdd?: (items: ReadonlyArray<SymbolSearchAddItem>) => Promise<boolean>;
  /** 行内星标可写回的自选分组；缺席时不画分割按钮。 */
  readonly groups?: readonly SymbolSearchGroup[];
  /** 行内星标/分组下拉的写入入口；`instrumentIds` 可含多选集合。 */
  readonly onAddToGroup?: (instrumentIds: readonly string[], groupId: string) => Promise<boolean>;
  /** 多选模式的添加目标分组;缺席时添加按钮禁用。 */
  readonly groupId?: string;
  /** 单选模式:选中一个标的。 */
  readonly onPick?: (instrumentId: string, entry: SymbolSearchEntry) => void;
  /**
   * 只保留匹配的候选。叠加面板用它把列表限制在可叠加的价格 K 线上；
   * 不传时不过滤。过滤发生在候选进入列表之前，所以分页/去重看到的都是过滤后的集合。
   */
  readonly acceptEntry?: (entry: SymbolSearchEntry) => boolean;
  /** 行图标(HTML logo);缺席时用首字母。 */
  readonly iconFor?: (base: string) => string | undefined;
  /** 迷你走势的 data URI;缺席时不画。 */
  readonly sparkFor?: (quote: WatchlistQuote | undefined) => string | undefined;
  /** 价格格式化;缺席时 `String(value)`。 */
  readonly formatPrice?: (value: number) => string;
  /** 手动输入解析器;缺席时隐藏手动输入(首页不需要)。 */
  readonly manual?: SymbolManualParser;
  readonly onClose: () => void;
}

/** 资产类别标记:列表里没有真实 logo 时,显示「A / HK / ETF」而不是代码首字。 */
interface CategoryMark {
  readonly key: string;
  readonly label: string;
}

/** 从目录行推类别;A 股按代码/市场识别,其余按资产类别与市场。 */
function categoryMarkOf(entry: SymbolSearchEntry): CategoryMark {
  const asset = (entry.sourceAssetClass ?? '').toLowerCase();
  const market = (entry.market ?? '').toLowerCase();
  const ticker = entry.ticker.toUpperCase();
  const venue = entry.venue.toLowerCase();
  const aShare = /^(cn|a|ashare|a-share|sh|sz|sse|szse|bj)([-_].*)?$/.test(market)
    || /\.(SS|SH|SZ|BJ)$/.test(ticker)
    || (/^\d{6}$/.test(ticker) && /^(tencent|eastmoney|sse|szse|cninfo|lixinger)$/.test(venue));
  if (aShare && !asset.includes('etf') && !asset.includes('index')) return { key: 'a-share', label: 'A' };
  if (asset.includes('etf') || asset.includes('fund')) return { key: 'etf', label: 'ETF' };
  if (asset.includes('crypto') || market.includes('crypto')) return { key: 'crypto', label: 'C' };
  if (asset.includes('future') || asset.includes('option')) return { key: 'future', label: 'F' };
  if (asset.includes('fx') || asset.includes('forex') || asset.includes('currency')) return { key: 'fx', label: 'FX' };
  if (asset.includes('prediction')) return { key: 'prediction', label: 'P' };
  if (asset.includes('index')) return { key: 'index', label: 'I' };
  if (asset.includes('bond') || asset.includes('convertible')) return { key: 'bond', label: 'B' };
  if (asset.includes('commodity')) return { key: 'commodity', label: 'C' };
  const marketMark = market.toUpperCase();
  if (marketMark.startsWith('HK') || ticker.endsWith('.HK')) return { key: 'hk', label: 'HK' };
  if (marketMark.startsWith('US') || marketMark === 'NASDAQ' || marketMark === 'NYSE') return { key: 'us', label: 'US' };
  if (marketMark.startsWith('JP') || marketMark === 'TSE') return { key: 'jp', label: 'JP' };
  if (marketMark.startsWith('KR') || marketMark === 'KRX') return { key: 'kr', label: 'KR' };
  if (marketMark.startsWith('TW') || marketMark === 'TWSE') return { key: 'tw', label: 'TW' };
  if (marketMark.startsWith('IN') || marketMark === 'NSE') return { key: 'in', label: 'IN' };
  if (asset.includes('equity') || asset.includes('stock')) {
    return marketMark === '' ? { key: 'equity', label: 'STK' } : { key: `equity-${marketMark}`, label: marketMark.slice(0, 2) };
  }
  return { key: 'other', label: '?' };
}

/** 资产图标(真实 logo 资源未随包分发时的稳定替代)。 */
function AssetMark({ entry, base, size = 28, iconFor }: {
  entry?: SymbolSearchEntry;
  base?: string;
  size?: number;
  iconFor?: (base: string) => string | undefined;
}): ReactElement {
  const key = entry?.base ?? base ?? '';
  const logo = iconFor?.(key);
  if (logo !== undefined) {
    return (
      <span
        className="dsh-invest-watchlist-asset-icon is-logo"
        style={{ width: size, height: size }}
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: logo }}
      />
    );
  }
  const mark = entry === undefined ? { key: 'other', label: key.slice(0, 1).toUpperCase() || '?' } : categoryMarkOf(entry);
  const glyphSize = size * (mark.label.length >= 3 ? 0.3 : mark.label.length === 2 ? 0.38 : 0.48);
  return (
    <span
      className={`dsh-invest-watchlist-asset-icon is-mark mark-${mark.key}`}
      style={{ width: size, height: size, fontSize: glyphSize }}
      aria-hidden="true"
    >
      {mark.label}
    </span>
  );
}

/** 一行迷你走势。 */
function Spark({ quote, sparkFor }: {
  quote?: WatchlistQuote;
  sparkFor?: (quote: WatchlistQuote | undefined) => string | undefined;
}): ReactElement {
  const uri = sparkFor?.(quote);
  return (
    <span
      className="dsh-invest-watchlist-add-spark"
      style={uri === undefined ? undefined : { backgroundImage: uri }}
      aria-hidden="true"
    />
  );
}

/** 数据源 label 按当前语言折平;形状不认识时退回 id。 */
function sourceLabelOf(source: SymbolSourceInfo, locale: string | undefined): string {
  return (locale === 'zh' ? source.label.zh : source.label.en) || source.id;
}

/** 扁平市场 tab 的顺序;只渲染当前源里真的存在的市场。 */
const MARKET_ORDER = [
  'cn', 'hk', 'us', 'hkUs', 'jp', 'in', 'kr', 'tw', 'sg',
  'etf', 'index', 'futures', 'fx', 'crypto', 'prediction',
  'bond', 'fund', 'macro', 'equity', 'other',
] as const;

type MarketKey = typeof MARKET_ORDER[number] | 'all';

/**
 * 一个源归到哪个市场 tab。
 *
 * 先看 `assetClass`(ETF / 加密 / 期货…),股票再按源 id、展示名与 alias 认
 * A 股 / 港股 / 美股 / 日股…。认不出的股票落到「股票」,不硬塞进某个市场。
 */
function marketKeyOfSource(source: SymbolSourceInfo): Exclude<MarketKey, 'all'> {
  const asset = (source.assetClass ?? '').toLowerCase();
  const marketType = (source.marketType ?? '').toLowerCase();
  if (asset === 'etf') return 'etf';
  if (asset === 'crypto') return 'crypto';
  if (asset === 'future' || asset === 'option') return 'futures';
  if (asset === 'fx' || marketType === 'fx') return 'fx';
  if (asset === 'prediction') return 'prediction';
  if (asset === 'macro') return 'macro';
  if (asset === 'bond' || asset === 'convertible') return 'bond';
  if (asset === 'fund') return 'fund';
  if (asset === 'index') return 'index';
  const text = [
    source.id,
    source.label.zh,
    source.label.en,
    ...(source.aliases ?? []),
  ].join(' ').toLowerCase();
  if (/(港美股|hk\s*\/\s*us)/u.test(text)) return 'hkUs';
  if (/(港股|hong\s*kong|\bhk\b)/u.test(text)) return 'hk';
  if (/(美股|us\s+equities|united\s+states|\bus\b|nasdaq|nyse)/u.test(text)) return 'us';
  if (/(a\s*股|a-shares|china\s+a|沪市|深市|北交所|\bcn\b|\bsse\b|\bszse\b|\bbse\b|tencent|eastmoney|cninfo|tushare)/u.test(text)) return 'cn';
  if (/(日股|japan|\bjp\b|tse)/u.test(text)) return 'jp';
  if (/(印股|india|\bin\b|nse)/u.test(text)) return 'in';
  if (/(韩股|korea|\bkr\b|krx)/u.test(text)) return 'kr';
  if (/(台股|taiwan|\btw\b|twse)/u.test(text)) return 'tw';
  if (/(新加坡|singapore|\bsg\b)/u.test(text)) return 'sg';
  if (/(指数|indices|index)/u.test(text)) return 'index';
  return 'equity';
}

const REGION_KEYS: ReadonlySet<string> = new Set([
  'cn', 'hk', 'us', 'hkUs', 'jp', 'in', 'kr', 'tw', 'sg',
]);

/** 源 id + 展示名 + alias,用于认市场;统一小写。 */
function sourceTextOf(source: SymbolSourceInfo): string {
  return [source.id, source.label.zh, source.label.en, ...(source.aliases ?? [])]
    .join(' ').toLowerCase();
}

/** 从文本认地区;港美股先认,避免被「港股」抢先。 */
function regionOfText(text: string): string | undefined {
  if (/(港美股|hk\s*\/\s*us)/u.test(text)) return 'hkUs';
  if (/(港股|hong\s*kong|\bhk\b)/u.test(text)) return 'hk';
  if (/(美股|us\s+equities|united\s+states|\bus\b|nasdaq|nyse)/u.test(text)) return 'us';
  if (/(a\s*股|a-shares|china\s+a|沪市|深市|北交所|\bcn\b|\bsse\b|\bszse\b|\bbse\b|tencent|eastmoney|cninfo|tushare)/u.test(text)) return 'cn';
  if (/(日股|japan|\bjp\b|tse)/u.test(text)) return 'jp';
  if (/(印股|india|\bin\b|nse)/u.test(text)) return 'in';
  if (/(韩股|korea|\bkr\b|krx)/u.test(text)) return 'kr';
  if (/(台股|taiwan|\btw\b|twse)/u.test(text)) return 'tw';
  if (/(新加坡|singapore|\bsg\b)/u.test(text)) return 'sg';
  return undefined;
}

/** 代码自身带的市场:前缀(`hk09988`)或后缀(`000002.SZ`)。 */
function regionOfTicker(ticker: string): string | undefined {
  const prefix = /^(HK|SH|SZ|BJ)(?=\d)/iu.exec(ticker);
  if (prefix !== null) {
    const key = prefix[1]!.toUpperCase();
    return key === 'HK' ? 'hk' : key === 'US' ? 'us' : 'cn';
  }
  const suffix = /\.(HK|SZ|SS|SH|BJ|US|T|KS|KQ|TW|NS|BO)$/iu.exec(ticker);
  if (suffix === null) return undefined;
  const key = suffix[1]!.toUpperCase();
  if (key === 'HK') return 'hk';
  if (key === 'SZ' || key === 'SS' || key === 'SH' || key === 'BJ') return 'cn';
  if (key === 'US') return 'us';
  if (key === 'T') return 'jp';
  if (key === 'KS' || key === 'KQ') return 'kr';
  if (key === 'TW') return 'tw';
  if (key === 'NS' || key === 'BO') return 'in';
  return undefined;
}

/** 一条候选属于哪个市场:代码前缀/后缀 → 行 market → 源文本 → 源的资产类别。 */
function regionOfEntry(entry: SymbolSearchEntry, source: SymbolSourceInfo | undefined): string {
  // ETF / 指数 / 期货 / 加密等按资产类别分桶;股票再按代码与地区分。
  const sourceMarket = source === undefined ? undefined : marketKeyOfSource(source);
  if (sourceMarket !== undefined && !REGION_KEYS.has(sourceMarket)
    && sourceMarket !== 'equity' && sourceMarket !== 'other') return sourceMarket;
  const byTicker = regionOfTicker(entry.ticker);
  if (byTicker !== undefined) return byTicker;
  const market = (entry.market ?? '').toLowerCase();
  if (REGION_KEYS.has(market)) return market;
  if (market === 'ashare' || market === 'a-share' || market === 'sh' || market === 'sz'
    || market === 'bj' || market === 'sse' || market === 'szse') return 'cn';
  if (source === undefined) return 'other';
  const byText = regionOfText(sourceTextOf(source));
  if (byText !== undefined) return byText;
  return marketKeyOfSource(source);
}

/**
 * 同一只股票在不同源里的代码规范化。
 *
 * 港交所代码统一去前导零(`00005` / `0005` / `hk09988` → `5` / `9988`);
 * A 股保留六位(`000002` / `000002.SZ` → `000002`);交易所前后缀先剥掉。
 */
function canonicalCode(base: string, region: string): string {
  let code = base.trim().toUpperCase();
  code = code.replace(/^(HK|SH|SZ|BJ)(?=\d)/u, '');
  code = code.replace(/\.(HK|SZ|SS|SH|BJ|US|T|KS|KQ|TW|NS|BO)$/u, '');
  if (region === 'hk') {
    const digits = code.replace(/^0+(?=\d)/u, '');
    return digits === '' ? code : digits;
  }
  if (region === 'cn' && /^\d+$/u.test(code)) return code.padStart(6, '0');
  return code;
}

/** 跨源聚合键:预测市场按事件,其余按「市场 + 规范代码」。 */
function identityOf(entry: SymbolSearchEntry, source: SymbolSourceInfo | undefined): string {
  if (entry.eventId !== undefined) return `event:${entry.venue}:${entry.eventId}`;
  const region = regionOfEntry(entry, source);
  return `${region}:${canonicalCode(entry.base, region)}`;
}

/**
 * 一个源的目录行 → 一条候选。
 *
 * 宿主目录索引会给 `base` / `quote` / `name`(在写索引时拆好);旧宿主没有这三项,
 * 才在客户端按描述里的 `BASE / QUOTE` 拆 —— 两条路径给出同一个形状。
 */
function entryOf(
  source: SymbolSourceInfo,
  locale: string | undefined,
  row: {
    readonly ticker: string;
    readonly market?: string;
    readonly description?: string;
    readonly base?: string;
    readonly quote?: string;
    readonly name?: string;
    readonly eventId?: string;
    readonly eventTitle?: string;
    readonly outcomeIndex?: number;
    readonly price?: number;
  },
): SymbolSearchEntry {
  const description = row.description?.trim() ?? '';
  const paired = description.includes('/');
  const [pairBase = '', pairQuote = ''] = description.split('/').map((part) => part.trim());
  const base = row.base !== undefined && row.base.trim() !== ''
    ? row.base.trim()
    : paired && pairBase !== '' ? pairBase : row.ticker;
  const quote = row.quote !== undefined ? row.quote.trim() : paired ? pairQuote : '';
  const name = row.name?.trim();
  return {
    instrumentId: `${source.id}:${row.ticker}`,
    venue: source.id,
    provider: source.id,
    ...(row.market === undefined ? {} : { market: row.market }),
    venueLabel: sourceLabelOf(source, locale),
    ...(source.assetClass === undefined ? {} : { sourceAssetClass: source.assetClass }),
    ...(source.marketType === undefined ? {} : { sourceMarketType: source.marketType }),
    ticker: row.ticker,
    base,
    quote,
    ...(name !== undefined && name !== ''
      ? { name }
      : paired || description === '' ? {} : { name: description }),
    ...(row.eventId === undefined ? {} : { eventId: row.eventId }),
    ...(row.eventTitle === undefined ? {} : { eventTitle: row.eventTitle }),
    ...(row.outcomeIndex === undefined ? {} : { outcomeIndex: row.outcomeIndex }),
    ...(row.price === undefined ? {} : { price: row.price }),
    ...(source.order === undefined ? {} : { sourceOrder: source.order }),
  };
}

/** 把服务端目录索引的一行折成候选;源不在当前 `/sources` 里时跳过。 */
function entryFromIndexRow(
  row: SymbolCatalogRow,
  source: SymbolSourceInfo,
  locale: string | undefined,
): SymbolSearchEntry {
  return entryOf(source, locale, row);
}

/** 通用 symbol search 面板:多选添加(自选页)或单选(首页搜索)。 */
export function SymbolSearchPanel(props: SymbolSearchPanelProps): ReactElement {
  const { t } = props;
  const priceText = (value: number): string => props.formatPrice?.(value) ?? String(value);
  const pick = (props.selection ?? 'multiple') === 'single';
  const panel = props.mode === 'panel';
  const existingIds = props.existingIds ?? EMPTY_IDS;
  const watchlistIds = props.watchlistIds ?? EMPTY_IDS;
  const onAdd = props.onAdd;
  /** 父级没给 `/sources` 时(首页搜索)自己读;自选页由父级拥有并负责刷新。 */
  const [ownSources, setOwnSources] = useState<readonly SymbolSourceInfo[] | undefined>(undefined);
  const [ownSourcesFailed, setOwnSourcesFailed] = useState(false);
  const sources = props.sources ?? ownSources;
  const sourcesFailed = props.sourcesFailed ?? ownSourcesFailed;
  const parentOwnsSources = props.sources !== undefined || props.onReloadSources !== undefined;
  const loadSources = useCallback(async (): Promise<void> => {
    try {
      const rows = await props.api.sources();
      setOwnSources(rows);
      setOwnSourcesFailed(false);
    } catch {
      setOwnSourcesFailed(true);
    }
  }, [props.api]);
  useEffect(() => {
    if (!parentOwnsSources && ownSources === undefined) void loadSources();
  }, [parentOwnsSources, ownSources, loadSources]);
  const reloadSources = props.onReloadSources ?? loadSources;
  const [catalog, setCatalog] = useState<readonly SymbolSearchEntry[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const [query, setQuery] = useState(props.initialQuery ?? '');
  const [tab, setTab] = useState('all');
  const [star, setStar] = useState(false);
  const [venueFilter, setVenueFilter] = useState('all');
  const [focused, setFocused] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saveMenuFor, setSaveMenuFor] = useState<string | undefined>(undefined);
  const [savedIds, setSavedIds] = useState<ReadonlySet<string>>(new Set());
  const [quotes, setQuotes] = useState<Map<string, WatchlistQuote>>(new Map());
  const [manual, setManual] = useState('');
  const [manualError, setManualError] = useState<string | undefined>(undefined);
  const requested = useRef<Set<string>>(new Set());
  const inputRef = useRef<HTMLInputElement>(null);
  /** 目录来源:先探测宿主索引,不可用才退回逐源 `/symbols`。 */
  const [mode, setMode] = useState<'checking' | 'index' | 'legacy'>('checking');
  const [warming, setWarming] = useState<SymbolWarmInfo | undefined>(undefined);
  /** 长尾源在后台补充(不挡首屏)。 */
  const [background, setBackground] = useState(false);
  /** 当前渲染到第几个标的(渲染窗口),滚动到底再追加。 */
  const [shown, setShown] = useState(INITIAL_ROWS);
  /** 宿主/旧路径的目录已经取完,再滚也没有更多。 */
  const [exhausted, setExhausted] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const modeRef = useRef<'checking' | 'index' | 'legacy'>('checking');
  const primaryRef = useRef<readonly SymbolSourceInfo[]>([]);
  const longTailRef = useRef<readonly SymbolSourceInfo[]>([]);
  const allIdsRef = useRef<readonly string[]>([]);
  const loadedSources = useRef<Set<string>>(new Set());
  const warmedAll = useRef(false);
  const searchSeq = useRef(0);
  const queryRef = useRef('');
  const fingerprintRef = useRef('');
  const warmingRef = useRef<SymbolWarmInfo | undefined>(undefined);
  /** 长尾源是否已经排进过预热队列(每次打开/重试只排一次)。 */
  const longTailAsked = useRef(false);
  const backgroundBusy = useRef(false);
  /** 预热结束的刷新撞上正在取页时,记下来等这一页回来再跑。 */
  const refreshWanted = useRef(false);
  const refreshRef = useRef<() => void>(() => { /* 首次渲染前挂上 */ });
  /**
   * 上一页的行标识(venue:ticker)。
   *
   * 旧宿主不认识 `offset`,对任何偏移都回同一页;靠「这一页和上一页一模一样」
   * 认出来,把它当作到底,而不是让用户对着一个永远不动的「加载更多」反复点。
   */
  const lastPageIds = useRef<readonly string[]>([]);
  /**
   * 当前查询的分页游标。
   *
   * `key` 把「查询词 + 语言」绑在一起:换查询词就从第 0 行重来,而索引预热期间
   * 的刷新**不重置**它 —— 用户翻到的深度不能被后台刷新吃掉。
   */
  const pageRef = useRef({
    key: '', offset: 0, started: false, exhausted: false, busy: false,
  });
  const alive = useRef(true);
  const generation = useRef(0);
  queryRef.current = query;

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    // 面板模式的 Esc 归页面栈;弹窗模式自己关。
    if (panel) return undefined;
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') props.onClose();
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); };
  }, [panel, props.onClose]);

  useEffect(() => {
    if (!panel) return undefined;
    // 触屏不自动聚焦(避免键盘弹出);桌面面板仍把焦点放进搜索框。
    const coarse = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(pointer: coarse)').matches;
    if (!coarse) inputRef.current?.focus();
    return undefined;
  }, [panel]);

  /** venue id → 当前 `/sources` 投影;服务端索引行要靠它补 label/assetClass。 */
  const sourceById = useMemo(() => new Map((sources ?? []).map((source) => [source.id, source])), [sources]);

  /**
   * 扁平市场 tab:由当前源列表直接生成(A 股 / 港股 / 美股 / ETF / 加密…)。
   *
   * 一个市场可以对应多个源;tab 的源子集必须下推给宿主索引,不能在已加载的
   * 几百行里筛,否则目标源排在字母序后面时永远看不到内容。
   */
  const marketTabs = useMemo((): ReadonlyArray<{
    readonly id: string;
    readonly venues: readonly string[];
  }> => {
    const byMarket = new Map<string, string[]>();
    for (const source of sources ?? []) {
      if (source.venue?.capabilities?.enumerate !== true) continue;
      const key = marketKeyOfSource(source);
      const list = byMarket.get(key) ?? [];
      list.push(source.id);
      byMarket.set(key, list);
    }
    const tabs = MARKET_ORDER
      .filter((key) => byMarket.has(key))
      .map((key) => ({
        id: key,
        venues: [...new Set(byMarket.get(key)!)].sort(),
      }));
    return [{ id: 'all', venues: [] }, ...tabs];
  }, [sources]);

  const selectedMarket = marketTabs.find((one) => one.id === tab) ?? marketTabs[0]!;
  const tabVenues = selectedMarket.id === 'all' ? undefined : selectedMarket.venues;

  // 源重载后当前市场 tab 消失了:回到 All。
  useEffect(() => {
    if (marketTabs.some((one) => one.id === tab)) return;
    setTab('all');
  }, [marketTabs, tab]);

  /** 可选的 venue(只列可枚举的源);当前市场 tab 下只列该市场的源。 */
  const venueOptions = useMemo(() => (sources ?? [])
    .filter((source) => source.venue?.capabilities?.enumerate === true)
    .filter((source) => tabVenues === undefined || tabVenues.includes(source.id))
    .sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER)
      || a.id.localeCompare(b.id)), [sources, tabVenues]);

  // tab 换了、当前 venue 不在新列表里:回到 All,避免「选了但查不到」。
  useEffect(() => {
    if (venueFilter === 'all') return;
    if (venueOptions.some((source) => source.id === venueFilter)) return;
    setVenueFilter('all');
  }, [venueFilter, venueOptions]);

  /** 下推到宿主的源子集:venue 单选优先,否则按市场 tab。 */
  const queryVenues = useMemo((): readonly string[] | undefined => (
    venueFilter === 'all' ? tabVenues : [venueFilter]
  ), [tabVenues, venueFilter]);
  /** 回调里读当前源子集(不把 tab/venue 塞进每个回调的依赖)。 */
  const queryVenuesRef = useRef<readonly string[] | undefined>(queryVenues);
  queryVenuesRef.current = queryVenues;

  /** 数据集键里的 tab 段:`*` = 全部,空串 = 这个 tab 一个源都没有。 */
  const venueKeyOf = (venues: readonly string[] | undefined): string =>
    venues === undefined ? '*' : venues.join(',');

  /** 一次目录查询的数据集键:查询词 + 语言 + tab 的源子集。 */
  const datasetKeyOf = useCallback((q: string): string =>
    `${q}\u0000${props.locale ?? ''}\u0000${venueKeyOf(queryVenuesRef.current)}`, [props.locale]);

  /** 服务端索引行 → 候选;源已从 `/sources` 消失时跳过。 */
  const rowsToEntries = useCallback((rows: readonly SymbolCatalogRow[]): SymbolSearchEntry[] => {
    const byId = new Map<string, SymbolSearchEntry>();
    for (const row of rows) {
      const source = sourceById.get(row.venue);
      if (source === undefined) continue;
      const entry = entryFromIndexRow(row, source, props.locale);
      if (props.acceptEntry !== undefined && !props.acceptEntry(entry)) continue;
      byId.set(entry.instrumentId, entry);
    }
    return [...byId.values()];
  }, [props.acceptEntry, props.locale, sourceById]);

  /** 逐源结果追加进当前列表(不覆盖已经显示的源)。 */
  const appendEntries = useCallback((entries: readonly SymbolSearchEntry[]): void => {
    if (entries.length === 0) return;
    const accepted = props.acceptEntry === undefined ? entries : entries.filter(props.acceptEntry);
    if (accepted.length === 0) return;
    setCatalog((current) => {
      const seen = new Set(current.map((entry) => entry.instrumentId));
      const next = [...current];
      for (const entry of accepted) {
        if (seen.has(entry.instrumentId)) continue;
        seen.add(entry.instrumentId);
        next.push(entry);
      }
      return next;
    });
  }, [props.acceptEntry]);

  /**
   * 旧路径:逐源读 `/data/:venue/symbols`。
   *
   * 源逐个返回就逐个显示(渐进加载),不再等全部源;每个源在会话内缓存 10 分钟。
   * 首屏只传主源,长尾由搜索触发。
   */
  const loadLegacySources = useCallback(async (
    list: readonly SymbolSourceInfo[],
    options: { readonly replace?: boolean; readonly background?: boolean; readonly generation?: number } = {},
  ): Promise<void> => {
    const background = options.background === true;
    const gen = options.generation ?? generation.current;
    const stale = (): boolean => !alive.current || gen !== generation.current;
    if (stale()) return;
    if (options.replace === true) setCatalog([]);
    if (!background) setCatalogLoading(true);
    if (list.length === 0) {
      if (!background) { setCatalogLoading(false); setCatalogFailed(false); }
      setBackground(false);
      return;
    }
    let failed = 0;
    let produced = 0;
    await Promise.all(list.map(async (source) => {
      if (stale() || loadedSources.current.has(source.id)) return;
      const cacheKey = `${source.id}\u0000${props.locale ?? ''}`;
      const cached = sourceCacheFor(props.api).get(cacheKey);
      const at = Date.now();
      if (cached !== undefined && at - cached.at < SOURCE_CACHE_TTL_MS) {
        loadedSources.current.add(source.id);
        produced += cached.entries.length;
        if (!stale()) appendEntries(cached.entries);
        return;
      }
      try {
        const rows = await props.api.symbols(source.id);
        if (stale()) return;
        const entries = rows.map((row) => entryOf(source, props.locale, row));
        sourceCacheFor(props.api).set(cacheKey, { at, entries });
        loadedSources.current.add(source.id);
        produced += entries.length;
        if (!stale()) appendEntries(entries);
      } catch {
        failed += 1;
      }
    }));
    if (stale()) return;
    if (!background) {
      setCatalogFailed(produced === 0 && failed === list.length);
      setCatalogLoading(false);
      // 没有长尾源时,首屏这一轮就是全部;否则等滚动/预加载再去补。
      setExhausted(loadedSources.current.size >= primaryRef.current.length + longTailRef.current.length);
    }
    setBackground(false);
  }, [appendEntries, props.api, props.locale]);

  /**
   * 旧路径的后台补充:把还没加载的源补进来。
   *
   * 一次只跑一轮;失败的源留到「加载更多」再重试 —— 自动重试会让一个稳定
   * 失败的源在后台无限重连。
   */
  const loadMoreLegacy = useCallback((): void => {
    if (modeRef.current !== 'legacy' || backgroundBusy.current) return;
    const all = [...primaryRef.current, ...longTailRef.current];
    if (loadedSources.current.size >= all.length) { setExhausted(true); return; }
    backgroundBusy.current = true;
    setBackground(true);
    setLoadMoreFailed(false);
    void (async () => {
      /*
       * 一次只并发 8 个源:旧宿主没有索引,这条路径要对着几十个上游逐个读目录,
       * 一把全发出去容易被限流。源返回就追加,列表是渐进长出来的。
       */
      try {
        for (let index = 0; index < all.length; index += LEGACY_BATCH) {
          if (!alive.current) return;
          // 每批都会把 background 收掉;批次之间保持「还在补」的提示。
          setBackground(true);
          await loadLegacySources(
            all.slice(index, index + LEGACY_BATCH),
            { background: true, generation: generation.current },
          );
        }
      } finally {
        backgroundBusy.current = false;
        if (!alive.current) return;
        const complete = loadedSources.current.size >= all.length;
        setExhausted(complete);
        if (!complete) setLoadMoreFailed(true);
      }
    })();
  }, [loadLegacySources]);

  /** 预热进度存两份:轮询要比较上一刻的 running,不能等下一次渲染。 */
  const applyWarming = useCallback((info: SymbolWarmInfo | undefined): void => {
    warmingRef.current = info;
    setWarming(info);
  }, []);

  /**
   * 索引模式的长尾预热。
   *
   * 主源预热完(或本来就新鲜)之后自动排一次:只预热前 20 个源时,浏览列表
   * 永远只有这几个源,往下翻也翻不出别的交易所 —— 这正是「索引没把标的加载完」
   * 的来源。每次打开只排一次;用户提前输入两个字符会先排全部源。
   */
  const warmLongTail = useCallback((): void => {
    if (modeRef.current !== 'index' || longTailAsked.current) return;
    if (longTailRef.current.length === 0) return;
    longTailAsked.current = true;
    void props.api.catalogWarm(longTailRef.current.map((source) => source.id)).then((result) => {
      if (!alive.current) return;
      if (!result.ok) { longTailAsked.current = false; return; }
      applyWarming(result.warming);
    }).catch(() => { longTailAsked.current = false; });
  }, [applyWarming, props.api]);

  /** 取下一页目录行。偏移由 `pageRef` 记住,重复调用不会取到同一页。 */
  const loadNextPage = useCallback(async (): Promise<void> => {
    const q = queryRef.current.trim();
    const venues = queryVenuesRef.current;
    const key = datasetKeyOf(q);
    const page = pageRef.current;
    if (modeRef.current !== 'index' || page.busy || page.exhausted || !page.started || page.key !== key) return;
    const gen = generation.current;
    page.busy = true;
    setLoadingMore(true);
    setLoadMoreFailed(false);
    const offset = page.offset;
    try {
      const result = await props.api.catalogSearch(q, PAGE_LIMIT, offset, venues);
      if (!alive.current || gen !== generation.current || pageRef.current !== page || pageRef.current.key !== key) return;
      if (!result.ok) { setLoadMoreFailed(true); return; }
      const pageIds = result.rows.map((row) => `${row.venue}:${row.ticker}`);
      const repeated = offset > 0 && pageIds.length > 0
        && pageIds.length === lastPageIds.current.length
        && pageIds.every((id, position) => id === lastPageIds.current[position]);
      applyWarming(result.warming);
      appendEntries(rowsToEntries(result.rows));
      if (repeated) {
        // 旧宿主不认 offset:同一页反复回来。别再推进游标,当作到底。
        page.exhausted = true;
        setExhausted(true);
        return;
      }
      lastPageIds.current = pageIds;
      page.offset = offset + result.rows.length;
      page.exhausted = result.rows.length === 0 || page.offset >= result.total;
      setExhausted(page.exhausted);
    } finally {
      page.busy = false;
      if (alive.current) setLoadingMore(false);
      if (refreshWanted.current) { refreshWanted.current = false; refreshRef.current(); }
    }
  }, [appendEntries, applyWarming, datasetKeyOf, props.api, rowsToEntries]);

  /**
   * 预热期间只把第 0 页重取一遍。
   *
   * 索引边写边长,`total` 也在长;第 0 页的变化能让新行立刻出现在列表里,而
   * 不用重取用户已经翻过的所有页。
   */
  const refreshFirstPage = useCallback(async (): Promise<void> => {
    const q = queryRef.current.trim();
    const venues = queryVenuesRef.current;
    const key = datasetKeyOf(q);
    const page = pageRef.current;
    if (modeRef.current !== 'index' || page.busy || page.key !== key) return;
    const gen = generation.current;
    const result = await props.api.catalogSearch(q, PAGE_LIMIT, 0, venues);
    if (!alive.current || gen !== generation.current || pageRef.current !== page || pageRef.current.key !== key) return;
    if (!result.ok) return;
    appendEntries(rowsToEntries(result.rows));
    applyWarming(result.warming);
  }, [appendEntries, applyWarming, datasetKeyOf, props.api, rowsToEntries]);

  /**
   * 索引又长出新行后,把**已经加载的那几页**按同一偏移重取一遍并合并。
   *
   * 只补第 0 页不够:用户可能已经翻到很下面,而新行是按 base 顺序插入的。
   * 重取从 0 前进到 `page.offset`,合并时按 instrumentId 去重,所以不会重复显示,
   * 也不会跳过偏移量之前的新行。
   */
  const refreshLoadedPages = useCallback(async (): Promise<void> => {
    const q = queryRef.current.trim();
    const venues = queryVenuesRef.current;
    const key = datasetKeyOf(q);
    const page = pageRef.current;
    if (modeRef.current !== 'index' || page.key !== key) return;
    if (page.busy) { refreshWanted.current = true; return; }
    const gen = generation.current;
    const before = page.offset;
    page.busy = true;
    setLoadingMore(true);
    try {
      let fetched = 0;
      let total = 0;
      for (let offset = 0; offset < Math.max(before, PAGE_LIMIT); offset += PAGE_LIMIT) {
        const result = await props.api.catalogSearch(q, PAGE_LIMIT, offset, venues);
        if (!alive.current || gen !== generation.current || pageRef.current !== page || pageRef.current.key !== key) return;
        if (!result.ok) break;
        appendEntries(rowsToEntries(result.rows));
        applyWarming(result.warming);
        fetched += result.rows.length;
        total = result.total;
        if (result.rows.length === 0) break;
      }
      if (!alive.current || gen !== generation.current || pageRef.current !== page || pageRef.current.key !== key) return;
      page.offset = Math.max(before, fetched);
      page.exhausted = page.offset >= total;
      setExhausted(page.exhausted);
    } finally {
      page.busy = false;
      if (alive.current) setLoadingMore(false);
      if (refreshWanted.current) { refreshWanted.current = false; refreshRef.current(); }
    }
  }, [appendEntries, applyWarming, props.api, props.locale, rowsToEntries]);

  refreshRef.current = () => { void refreshLoadedPages(); };

  /** 重试预热失败的源(它们没成功过,不需要 force)。 */
  const retryFailedSources = useCallback((venues: readonly string[]): void => {
    if (venues.length === 0) return;
    void props.api.catalogWarm(venues).then((result) => {
      if (!alive.current) return;
      if (result.ok) applyWarming(result.warming);
    }).catch(() => { /* 下一次预热还会再试 */ });
  }, [applyWarming, props.api]);

  /** 「加载更多」按钮与滚动到底共用的入口。 */
  const requestMore = useCallback((): void => {
    if (modeRef.current === 'index') { void loadNextPage(); return; }
    loadMoreLegacy();
  }, [loadMoreLegacy, loadNextPage]);

  /**
   * 新路径:一次服务端索引查询(第 0 页)。
   *
   * 索引不可用(旧宿主/数据库坏了)时退回逐源加载;索引还在预热时先显示已有行,
   * 轮询到进度后自动刷新。翻页由 `loadNextPage` 负责,这里只重置/接管游标。
   */
  const runIndexSearch = useCallback(async (q: string): Promise<void> => {
    const gen = generation.current;
    const seq = ++searchSeq.current;
    const venues = queryVenuesRef.current;
    const key = datasetKeyOf(q);
    const cached = searchCacheFor(props.api).get(key);
    const at = Date.now();
    if (cached !== undefined && at - cached.at < SEARCH_CACHE_TTL_MS && alive.current && gen === generation.current) {
      setCatalog(rowsToEntries(cached.rows));
      setCatalogFailed(false);
      setCatalogLoading(false);
    }
    const result = await props.api.catalogSearch(q, PAGE_LIMIT, 0, venues);
    if (!alive.current || gen !== generation.current || seq !== searchSeq.current) return;
    if (!result.ok) {
      if (modeRef.current === 'index') {
        // 旧宿主没有 /catalog/*,或索引暂时不可用:退回逐源加载,不让弹窗卡死。
        modeRef.current = 'legacy';
        setMode('legacy');
        warmedAll.current = false;
        applyWarming(undefined);
        void loadLegacySources(primaryRef.current, { generation: gen });
      } else {
        setCatalogFailed(true);
        setCatalogLoading(false);
      }
      return;
    }
    const entries = rowsToEntries(result.rows);
    setCatalog(entries);
    lastPageIds.current = result.rows.map((row) => `${row.venue}:${row.ticker}`);
    {
      const page = pageRef.current;
      page.offset = result.rows.length;
      page.started = true;
      page.exhausted = result.rows.length === 0 || page.offset >= result.total;
      setExhausted(page.exhausted);
    }
    {
      const cache = searchCacheFor(props.api);
      cache.set(key, { at: Date.now(), rows: result.rows, total: result.total });
      while (cache.size > SEARCH_CACHE_MAX) {
        const oldest = cache.keys().next().value;
        if (oldest === undefined) break;
        cache.delete(oldest);
      }
    }
    applyWarming(result.warming);
    const stillWarming = result.warming?.running === true;
    setCatalogFailed(entries.length === 0 && !stillWarming && (result.warming?.failed ?? 0) > 0);
    // 索引还在补且一条都没有:继续显示 loading,别先闪一下「无结果」。
    setCatalogLoading(entries.length === 0 && stillWarming);
    if (!stillWarming) warmLongTail();
  }, [applyWarming, datasetKeyOf, loadLegacySources, props.api, rowsToEntries, warmLongTail]);

  /*
   * 打开弹窗时探测宿主目录索引,并按需预热主源。
   *
   * 索引不可用 → 退回旧路径;可用 → 只发一条 `/catalog/warm` + 后续搜索请求,
   * 浏览器不再对 90 多个源逐个发 `/symbols`。
   */
  useEffect(() => {
    if (sources === undefined) { setCatalogLoading(true); return undefined; }
    let cancelled = false;
    const gen = ++generation.current;
    const catalogSources = sources
      .filter((source) => source.venue?.capabilities?.enumerate === true)
      .filter((source) => venueFilter === 'all' || source.id === venueFilter)
      .sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER)
        || a.id.localeCompare(b.id));
    primaryRef.current = catalogSources.slice(0, PRIMARY_SOURCE_LIMIT);
    longTailRef.current = catalogSources.slice(PRIMARY_SOURCE_LIMIT);
    allIdsRef.current = venueFilter === 'all' ? catalogSources.map((source) => source.id) : [venueFilter];
    loadedSources.current.clear();
    warmedAll.current = false;
    longTailAsked.current = false;
    backgroundBusy.current = false;
    fingerprintRef.current = '';
    pageRef.current = { key: '', offset: 0, started: false, exhausted: false, busy: false };
    lastPageIds.current = [];
    modeRef.current = 'checking';
    setMode('checking');
    setCatalog([]);
    setCatalogFailed(false);
    setCatalogLoading(catalogSources.length > 0);
    setBackground(false);
    applyWarming(undefined);
    setShown(INITIAL_ROWS);
    setExhausted(false);
    setLoadingMore(false);
    setLoadMoreFailed(false);
    if (catalogSources.length === 0) {
      modeRef.current = 'legacy';
      setMode('legacy');
      setCatalogLoading(false);
      return () => { cancelled = true; };
    }
    void (async () => {
      const status = await props.api.catalogStatus();
      if (cancelled || generation.current !== gen) return;
      if (status.ok && status.index.available) {
        const warm = await props.api.catalogWarm(primaryRef.current.map((source) => source.id));
        if (cancelled || generation.current !== gen) return;
        modeRef.current = 'index';
        setMode('index');
        applyWarming(warm.ok ? warm.warming : undefined);
        // 主源本来就新鲜(或已经排完):直接补长尾,浏览列表才可能完整。
        if (!warm.ok || warm.warming.running !== true) warmLongTail();
        return;
      }
      modeRef.current = 'legacy';
      setMode('legacy');
      void loadLegacySources(primaryRef.current, { generation: gen });
    })();
    return () => { cancelled = true; };
  }, [applyWarming, loadLegacySources, props.api, props.locale, retryToken, sources, venueFilter, warmLongTail]);

  /* 索引模式:查询词或市场 tab 变化后从第 0 行重来,再去抖 200ms 发一次搜索。 */
  useEffect(() => {
    if (mode !== 'index') return undefined;
    const q = query.trim();
    const key = datasetKeyOf(q);
    if (pageRef.current.key !== key) {
      pageRef.current = { key, offset: 0, started: false, exhausted: false, busy: false };
      lastPageIds.current = [];
      setExhausted(false);
      setLoadMoreFailed(false);
    }
    const timer = setTimeout(() => { void runIndexSearch(q); }, 200);
    return () => { clearTimeout(timer); };
  }, [datasetKeyOf, mode, query, queryVenues, runIndexSearch, tab]);

  /* 索引模式:输入两个字符就把全部源排进预热队列;首屏不等它们。 */
  useEffect(() => {
    if (mode !== 'index' || query.trim().length < 2 || longTailAsked.current) return;
    longTailAsked.current = true;
    void props.api.catalogWarm(allIdsRef.current).then((result) => {
      if (!alive.current) return;
      if (result.ok) applyWarming(result.warming);
      else longTailAsked.current = false;
    });
  }, [applyWarming, mode, props.api, query]);

  /* 索引模式:监听核心的 catalog DOM 事件;换代/提交后刷新页,不再轮询。 */
  useEffect(() => {
    if (mode !== 'index') return undefined;
    const onEvent = (raw: Event): void => {
      const event = (raw as CustomEvent).detail as { type?: string } | undefined;
      if (event?.type !== 'revision') return;
      void (async () => {
        const status = await props.api.catalogStatus();
        if (!alive.current) return;
        if (status.ok) applyWarming(status.warming);
        void refreshLoadedPages();
        warmLongTail();
      })();
    };
    window.addEventListener('dsh-invest:catalog', onEvent);
    return () => { window.removeEventListener('dsh-invest:catalog', onEvent); };
  }, [applyWarming, mode, props.api, refreshLoadedPages, warmLongTail]);

  /* 旧路径:输入两个字符就补长尾源;首屏不等它们。 */
  useEffect(() => {
    if (mode !== 'legacy' || query.trim().length < 2 || warmedAll.current) return;
    warmedAll.current = true;
    loadMoreLegacy();
  }, [loadMoreLegacy, mode, query]);

  const symbols = useMemo(() => {
    const byBase = new Map<string, SymbolSearchEntry[]>();
    // 代表条目按源声明顺序选(而不是网络返回顺序/字母序):同一 base 优先落
    // Binance(order 0),不落注册更早的 Coinbase。
    const ordered = [...catalog].sort((a, b) => (a.sourceOrder ?? Number.MAX_SAFE_INTEGER)
      - (b.sourceOrder ?? Number.MAX_SAFE_INTEGER) || a.ticker.localeCompare(b.ticker));
    for (const entry of ordered) {
      const key = identityOf(entry, sourceById.get(entry.venue));
      const list = byBase.get(key);
      if (list === undefined) byBase.set(key, [entry]);
      else list.push(entry);
    }
    return [...byBase.values()]
      .map((entries): CatalogSymbol => {
        const event = entries.find((entry) => entry.eventId !== undefined);
        const name = event?.eventTitle ?? entries.find((entry) => entry.name !== undefined)?.name;
        return {
          base: event?.eventId === undefined ? entries[0]!.base : `event:${event.venue}:${event.eventId}`,
          ...(name === undefined ? {} : { name }),
          ...(event?.eventId === undefined ? {} : { eventId: event.eventId }),
          ...(event?.eventTitle === undefined ? {} : { eventTitle: event.eventTitle }),
          entries,
        };
      })
      .sort((a, b) => (a.name ?? a.base).localeCompare(b.name ?? b.base));
  }, [catalog, sourceById]);

  const filtered = useMemo(() => {
    const needle = query.trim().toUpperCase();
    const tabVenueSet = new Set(tabVenues ?? []);
    const list = symbols.filter((symbol) => {
      if (star && !symbol.entries.some((entry) => watchlistIds.has(entry.instrumentId))) return false;
      if (tab !== 'all' && !symbol.entries.some((entry) => tabVenueSet.has(entry.venue))) return false;
      if (needle === '') return true;
      if ((symbol.name ?? '').toUpperCase().includes(needle)) return true;
      return symbol.entries.some((entry) =>
        entry.ticker.toUpperCase().includes(needle)
        || entry.base.toUpperCase().includes(needle)
        || (entry.name ?? '').toUpperCase().includes(needle)
        || entry.venueLabel.toUpperCase().includes(needle));
    });
    return list;
  }, [symbols, query, tab, tabVenues, star, watchlistIds]);

  const focusedSymbol = filtered.find((one) => one.base === focused) ?? filtered[0];
  const venueRows = focusedSymbol === undefined
    ? []
    : [...focusedSymbol.entries].sort((a, b) => (a.outcomeIndex ?? 0) - (b.outcomeIndex ?? 0));

  /* 筛选条件变了就回到列表头部:渲染窗口按新结果的头部算。 */
  useEffect(() => {
    setShown(INITIAL_ROWS);
  }, [query, tab, star, venueFilter]);

  /**
   * 自动加载:已加载的标的全渲染完了(列表还撑不满一屏)就接着取下一页。
   *
   * 只看「渲染窗口是否吃掉了全部已加载数据」,不看请求状态:`loadingMore` 变化
   * 不进依赖,否则每一页回来都会再触发一次,一个筛不出东西的 tab 会把整个索引
   * 在后台翻一遍。
   */
  useEffect(() => {
    if (mode === 'checking' || catalogLoading) return;
    if (exhausted || loadMoreFailed) return;
    if (filtered.length === 0 || filtered.length > shown) return;
    if (mode === 'index' && !pageRef.current.started) return;
    requestMore();
  }, [catalogLoading, exhausted, filtered.length, loadMoreFailed, mode, requestMore, shown]);

  /**
   * 滚动到底:先多渲染一屏;已加载的数据见底时由上面的预加载 effect 取下一页。
   *
   * 不靠「加载更多」按钮驱动,是因为目录有上万行 —— 滚到哪看到哪才是浏览。
   */
  const onListScroll = (event: UIEvent<HTMLElement>): void => {
    const element = event.currentTarget;
    if (element.scrollTop + element.clientHeight < element.scrollHeight - PRELOAD_PX) return;
    setShown((current) => (current >= filtered.length ? current : Math.min(filtered.length, current + ROWS_PER_STEP)));
    // 上一页失败时把重试留给「加载更多」按钮;滚动不该悄悄重试一个失败的上游。
    if (!loadMoreFailed && filtered.length <= shown + PRELOAD_ROWS) requestMore();
  };

  /* 键盘 ↑↓ 走到渲染窗口之外时把窗口撑到那一行,别让键盘焦点停在看不见的地方。 */
  useEffect(() => {
    if (focused === '') return;
    const index = filtered.findIndex((symbol) => symbol.base === focused);
    if (index >= shown) setShown(index + 1);
  }, [focused, filtered, shown]);

  /**
   * 一行(按 base 聚合)的代表条目。
   *
   * 用户输入了完整 ticker 时,精确命中的条目优先:`BTCUSDT` 是 Binance 的现货写法,
   * 而 Coinbase 的目录里只有 `BTC/USDT`。两者 base 相同,不能让「来源注册顺序」
   * 把用户点到的行换成另一个交易所。
   */
  const primaryOf = useCallback((symbol: CatalogSymbol): SymbolSearchEntry | undefined => {
    const needle = query.trim().toUpperCase();
    if (needle !== '') {
      const exact = symbol.entries.find((entry) => entry.ticker.toUpperCase() === needle);
      if (exact !== undefined) return exact;
    }
    return symbol.entries[0];
  }, [query]);

  const addToGroup = useCallback(async (symbol: CatalogSymbol, groupId: string): Promise<void> => {
    const onAddToGroup = props.onAddToGroup;
    const primary = primaryOf(symbol);
    if (onAddToGroup === undefined || primary === undefined) return;
    const ids = selected.size > 0 ? [...selected] : [primary.instrumentId];
    const ok = await onAddToGroup(ids, groupId);
    if (ok) setSavedIds((current) => new Set([...current, ...ids]));
    setSaveMenuFor(undefined);
  }, [primaryOf, props.onAddToGroup, selected]);

  const rowSaveControl = (symbol: CatalogSymbol, primary: SymbolSearchEntry): ReactElement | null => {
    const groups = props.groups;
    if (groups === undefined || groups.length === 0 || props.onAddToGroup === undefined) return null;
    const ids = selected.size > 0 ? [...selected] : [primary.instrumentId];
    const saved = ids.every((id) => watchlistIds.has(id) || savedIds.has(id));
    const menuOpen = saveMenuFor === symbol.base;
    const defaultGroup = groups[0]!;
    return (
      <span className="dsh-invest-watchlist-add-save" onClick={(event) => { event.stopPropagation(); }}>
        <button
          type="button"
          className={`dsh-invest-watchlist-add-save-star${saved ? ' is-saved' : ''}`}
          aria-label={t('add.save')}
          title={t('add.save')}
          disabled={saved}
          data-testid="add-row-save"
          onClick={() => { void addToGroup(symbol, defaultGroup.id); }}
        >
          <Star size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="dsh-invest-watchlist-add-save-more"
          aria-label={t('add.chooseGroup')}
          title={t('add.chooseGroup')}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          data-testid="add-row-save-menu"
          onClick={() => { setSaveMenuFor(menuOpen ? undefined : symbol.base); }}
        >
          <ChevronDown size={12} strokeWidth={2} aria-hidden="true" />
        </button>
        {menuOpen ? (
          <span className="dsh-invest-watchlist-add-save-groups" role="menu">
            {groups.map((group) => (
              <button
                key={group.id}
                type="button"
                role="menuitem"
                className="dsh-invest-watchlist-add-save-group"
                data-testid={`add-row-save-group-${group.id}`}
                onClick={() => { void addToGroup(symbol, group.id); }}
              >{group.label}</button>
            ))}
          </span>
        ) : null}
      </span>
    );
  };

  const quoteOf = useCallback(
    (instrumentId: string): WatchlistQuote | undefined =>
      quotes.get(instrumentId) ?? props.quotes?.get(instrumentId),
    [quotes, props.quotes],
  );
  const loadQuotes = props.loadQuotes;
  const requestQuotes = useCallback((ids: readonly string[]): void => {
    if (loadQuotes === undefined) return;
    const missing = ids.filter((id) => !requested.current.has(id) && quoteOf(id) === undefined);
    if (missing.length === 0) return;
    for (const id of missing) requested.current.add(id);
    void loadQuotes(missing).then((next) => {
      if (next.size === 0) return;
      setQuotes((current) => new Map([...current, ...next]));
    }).catch(() => undefined);
  }, [loadQuotes, quoteOf]);

  useEffect(() => {
    requestQuotes(filtered.slice(0, 10)
      .map((symbol) => primaryOf(symbol)?.instrumentId)
      .filter((id): id is string => id !== undefined));
  }, [filtered, primaryOf, requestQuotes]);

  useEffect(() => {
    requestQuotes(venueRows.map((row) => row.instrumentId));
  }, [requestQuotes, venueRows]);

  const toggle = (instrumentId: string): void => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(instrumentId)) next.delete(instrumentId); else next.add(instrumentId);
      return next;
    });
  };
  const toggleSymbol = (symbol: CatalogSymbol): void => {
    const chosen = symbol.entries.find((entry) => selected.has(entry.instrumentId));
    if (chosen !== undefined) {
      setSelected((current) => {
        const next = new Set(current);
        next.delete(chosen.instrumentId);
        return next;
      });
    } else {
      const primary = primaryOf(symbol);
      if (primary !== undefined) toggle(primary.instrumentId);
    }
  };

  /** 预测事件行:勾选/取消该 event 的全部 outcome。 */
  const toggleEvent = (symbol: CatalogSymbol): void => {
    const ids = symbol.entries.map((entry) => entry.instrumentId);
    const allSelected = ids.every((id) => selected.has(id) || existingIds.has(id));
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (allSelected) next.delete(id);
        else if (!existingIds.has(id)) next.add(id);
      }
      return next;
    });
  };

  /** 单选模式:把一行交给调用方(首页打开详情,不在这里退栈/关窗)。 */
  const pickEntry = useCallback((entry: SymbolSearchEntry): void => {
    props.onPick?.(entry.instrumentId, entry);
  }, [props.onPick]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      // Esc 由上面的弹窗监听处理;面板模式归页面栈,这里不重复关。
      if (event.key === 'Escape') return;
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Enter') return;
      event.preventDefault();
      const index = focusedSymbol === undefined
        ? -1
        : filtered.findIndex((symbol) => symbol.base === focusedSymbol.base);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (filtered.length === 0) return;
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const next = (index + delta + filtered.length) % filtered.length;
        setFocused(filtered[next]!.base);
        return;
      }
      if (focusedSymbol === undefined) return;
      if (pick) {
        const primary = primaryOf(focusedSymbol);
        if (primary !== undefined) pickEntry(primary);
      } else {
        toggleSymbol(focusedSymbol);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); };
  }, [filtered, focusedSymbol, panel, pick, pickEntry, props.onClose, selected]);

  const count = selected.size;
  /** 空态的重试:既重读源列表,也重读目录。 */
  const retry = (): void => {
    void reloadSources();
    sourceCacheFor(props.api).clear();
    searchCacheFor(props.api).clear();
    loadedSources.current.clear();
    warmedAll.current = false;
    longTailAsked.current = false;
    backgroundBusy.current = false;
    fingerprintRef.current = '';
    pageRef.current = { key: '', offset: 0, started: false, exhausted: false, busy: false };
    applyWarming(undefined);
    setRetryToken((value) => value + 1);
  };
  const submit = async (): Promise<void> => {
    if (count === 0 || props.groupId === undefined || onAdd === undefined) return;
    const byId = new Map(catalog.map((entry) => [entry.instrumentId, entry]));
    const ok = await onAdd([...selected].map((instrumentId) => {
      const entry = byId.get(instrumentId);
      return {
        instrumentId,
        ...(entry === undefined ? {} : { provider: entry.provider, ticker: entry.ticker }),
        ...(entry?.market === undefined ? {} : { market: entry.market }),
        groupId: props.groupId!,
      };
    }));
    if (ok) props.onClose();
  };

  /**
   * 手动输入一行直接加入当前分组。
   *
   * 不关弹窗:用户经常一次加几只。失败**不**清空输入,用户可以就地改一个字符重试。
   */
  const addManual = async (): Promise<void> => {
    // 源还没到 / 一个源都没注册：连「这是哪个交易所」都无法回答，先给可重试提示。
    if (sources === undefined || sources.length === 0) {
      setManualError(t('add.manualSources'));
      return;
    }
    const parsed = props.manual?.(manual, sources);
    if (parsed === undefined) {
      setManualError(t('add.manualInvalid'));
      return;
    }
    if (!parsed.ok) {
      // 三种失败的原因不同、下一步也不同：源没到要重试，前缀不认识要改字，
      // 形状不对是输入本身的问题。合成一句「格式不对」会让用户改错地方。
      setManualError(parsed.reason === 'sources-unavailable'
        ? t('add.manualSources')
        : parsed.reason === 'unknown-venue'
          ? t('add.manualUnknownVenue', { venue: parsed.venue })
          : t('add.manualInvalid'));
      return;
    }
    if (props.groupId === undefined || onAdd === undefined) {
      setManualError(t('add.manualNoGroup'));
      return;
    }
    const ok = await onAdd([{
      instrumentId: parsed.instrumentId,
      provider: parsed.instrumentId.slice(0, parsed.instrumentId.indexOf(':')),
      groupId: props.groupId,
    }]);
    if (!ok) {
      setManualError(t('add.manualFailed'));
      return;
    }
    setManual('');
    setManualError(undefined);
  };

  const sourcesReady = sources !== undefined;
  const noSources = sourcesReady && sources!.length === 0;
  const indexing = warming?.running === true;
  const indexingText = indexing
    ? t('add.indexing', { done: warming.done, total: warming.total })
    : background
      ? t('add.indexingLongTail')
      : '';
  /** 预热失败的源(宿主新字段;旧宿主没有就是空)。 */
  const warmFailures = warming?.failures ?? [];
  const failedVenues = warmFailures.map((one) => one.venue);
  /** 当前渲染窗口。滚到底只加窗口,不重新分组 —— 分组是整份已加载目录的投影。 */
  const visible = filtered.slice(0, shown);
  const listReady = sourcesReady && !noSources && sourcesFailed !== true && !catalogFailed && !catalogLoading;

  const dialog = (
      <div
        className={`dsh-invest-watchlist-adddialog${panel ? ' is-panel' : ''}`}
        {...(panel ? { role: 'region' } : { role: 'dialog', 'aria-modal': true })}
        aria-label={t(pick ? 'pick.title' : 'add.title')}
        data-testid="batch-dialog"
      >
        <header className="dsh-invest-watchlist-add-search">
          {panel ? (
            <button
              type="button"
              className="dsh-invest-watchlist-add-back"
              aria-label={t('pageStack.back')}
              onClick={props.onClose}
            >
              <ArrowLeft size={18} strokeWidth={1.8} aria-hidden="true" />
            </button>
          ) : null}
          <span className="dsh-invest-watchlist-add-search-icon" aria-hidden="true"><Search size={18} strokeWidth={1.8} /></span>
          {focusedSymbol === undefined ? null : (
            <span className="dsh-invest-watchlist-add-chip">{focusedSymbol.base}</span>
          )}
          <input
            ref={inputRef}
            data-testid="batch-input"
            value={query}
            placeholder={t('add.searchPlaceholder')}
            aria-label={t('add.searchPlaceholder')}
            onChange={(event) => setQuery(event.target.value)}
          />
          <span className="dsh-invest-watchlist-add-results">
            {t('add.results', { n: exhausted ? filtered.length : `${filtered.length}+` })}
            {indexingText === '' ? null : <small className="dsh-invest-watchlist-add-indexing">{indexingText}</small>}
          </span>
          {pick && !panel ? (
            <button
              type="button"
              className="dsh-invest-watchlist-add-close"
              aria-label={t('symbolSearch.close')}
              onClick={props.onClose}
            >×</button>
          ) : null}
        </header>

        {pick || props.manual === undefined ? null : (
          <div className="dsh-invest-watchlist-add-manual">
            <input
              data-testid="batch-manual-input"
              value={manual}
              placeholder={t('add.manualPlaceholder')}
              aria-label={t('add.manualPlaceholder')}
              spellCheck={false}
              onChange={(event) => {
                setManual(event.target.value);
                setManualError(undefined);
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                // 弹窗的全局键处理也听 Enter:不拦住会把焦点里的标的也选上。
                event.stopPropagation();
                void addManual();
              }}
            />
            <button
              type="button"
              data-testid="batch-manual-add"
              className="dsh-invest-watchlist-add-manual-action"
              onClick={() => { void addManual(); }}
            >
              {t('add.manualAction')}
            </button>
          </div>
        )}
        {pick || manualError === undefined ? null : (
          <p className="dsh-invest-watchlist-add-manual-error" role="alert">{manualError}</p>
        )}

        <div className="dsh-invest-watchlist-add-tabs">
          <div className="dsh-invest-watchlist-add-tab-scroll">
            {pick ? null : (
              <button
                type="button"
                className={`dsh-invest-watchlist-add-star${star ? ' is-active' : ''}`}
                aria-label={t('add.favourites')}
                title={t('add.favourites')}
                onClick={() => setStar((value) => !value)}
              >☆</button>
            )}
            {marketTabs.map(({ id }) => (
              <button
                key={id}
                type="button"
                className={`dsh-invest-watchlist-add-tab${tab === id ? ' is-active' : ''}`}
                onClick={() => setTab(id)}
              >{id === 'all' ? t('add.tabAll') : t(`add.market.${id}`)}</button>
            ))}
          </div>
          <select
            className="dsh-invest-watchlist-add-market"
            value={venueFilter}
            aria-label={t('add.venueFilter')}
            onChange={(event) => setVenueFilter(event.target.value)}
          >
            <option value="all">{t('add.venueAll')}</option>
            {venueOptions.map((source) => (
              <option key={source.id} value={source.id}>{sourceLabelOf(source, props.locale)}</option>
            ))}
          </select>
        </div>

        <div className="dsh-invest-watchlist-add-body">
          <section
            className="dsh-invest-watchlist-add-list"
            data-testid="add-list"
            onScroll={onListScroll}
          >
            <div className="dsh-invest-watchlist-add-section">{t('add.sourcesSection')}</div>
            {warmFailures.length > 0 && warming?.running !== true ? (
              <p className="dsh-invest-watchlist-add-end" data-testid="add-index-failed">
                {t('add.indexFailed', {
                  n: warmFailures.length,
                  venues: failedVenues.slice(0, 3).join(', '),
                })}
                {' '}
                <button
                  type="button"
                  className="dsh-invest-watchlist-add-more"
                  data-testid="add-index-retry"
                  onClick={() => retryFailedSources(failedVenues)}
                >{t('symbolSearch.retry')}</button>
              </p>
            ) : null}
            {sourcesFailed === true ? (
              <p className="dsh-invest-watchlist-add-empty" data-testid="add-sources-unavailable">
                {t('add.sourcesReadFailed')}
                {' '}
                <button type="button" className="dsh-invest-watchlist-add-more" onClick={retry}>{t('symbolSearch.retry')}</button>
              </p>
            ) : !sourcesReady || catalogLoading || (loadingMore && filtered.length === 0) ? (
              <p className="dsh-invest-watchlist-add-empty">
                {t('symbolSearch.loading')}
                {indexingText === '' ? null : <small className="dsh-invest-watchlist-add-indexing">{indexingText}</small>}
              </p>
            ) : noSources ? (
              <p className="dsh-invest-watchlist-add-empty" data-testid="add-no-sources">
                {t('symbolSearch.noSources')}
                {' '}
                <button type="button" className="dsh-invest-watchlist-add-more" onClick={retry}>{t('symbolSearch.retry')}</button>
              </p>
            ) : catalogFailed ? (
              <p className="dsh-invest-watchlist-add-empty" data-testid="add-sources-failed">
                {t('add.sourcesUnavailable')}
                {' '}
                <button type="button" className="dsh-invest-watchlist-add-more" onClick={retry}>{t('symbolSearch.retry')}</button>
              </p>
            ) : filtered.length === 0 && catalog.length === 0 && indexingText !== '' ? (
              <p className="dsh-invest-watchlist-add-empty" data-testid="add-indexing">
                {t('symbolSearch.loading')}
                <small className="dsh-invest-watchlist-add-indexing">{indexingText}</small>
              </p>
            ) : filtered.length === 0 ? (
              <p className="dsh-invest-watchlist-add-empty" data-testid="add-empty">{t('add.empty')}</p>
            ) : visible.map((symbol) => {
              const primary = primaryOf(symbol);
              if (primary === undefined) return null;
              const quote = quoteOf(primary.instrumentId);
              const checked = symbol.eventId === undefined
                ? symbol.entries.some((entry) => selected.has(entry.instrumentId))
                : symbol.entries.every((entry) => selected.has(entry.instrumentId) || existingIds.has(entry.instrumentId));
              const topProbability = symbol.eventId === undefined
                ? undefined
                : symbol.entries.reduce<number | undefined>((best, entry) => {
                  const value = probabilityOf(entry);
                  return value !== undefined && (best === undefined || value > best) ? value : best;
                }, undefined);
              return (
                <div
                  key={symbol.base}
                  className={`dsh-invest-watchlist-add-row${focusedSymbol?.base === symbol.base ? ' is-focused' : ''}`}
                  onClick={() => setFocused(symbol.base)}
                >
                  {pick ? null : (
                    <input
                      type="checkbox"
                      checked={checked || existingIds.has(primary.instrumentId)}
                      disabled={existingIds.has(primary.instrumentId)}
                      aria-label={primary.ticker}
                      onClick={(event) => event.stopPropagation()}
                      onChange={() => symbol.eventId === undefined ? toggleSymbol(symbol) : toggleEvent(symbol)}
                    />
                  )}
                  <AssetMark entry={primary} iconFor={props.iconFor} />
                  <span className="dsh-invest-watchlist-add-name">
                    <strong>{displayNameOf(symbol)}</strong>
                    <small>
                      {symbol.eventId === undefined
                        ? `${displayNameOf(symbol) === symbol.base ? '' : `${symbol.base} · `}${primary.venueLabel} · ${t('add.venues', { n: symbol.entries.length })}`
                        : t('add.outcomes', { n: symbol.entries.length })}
                    </small>
                  </span>
                  <Spark quote={quote} sparkFor={props.sparkFor} />
                  <span className="dsh-invest-watchlist-add-price">
                    <strong>
                      {quote !== undefined
                        ? priceText(quote.price)
                        : topProbability === undefined ? '—' : `${Math.round(topProbability * 100)}%`}
                    </strong>
                    <small className={quote === undefined ? 'is-flat' : quote.pct >= 0 ? 'is-up' : 'is-down'}>
                      {quote !== undefined
                        ? `${quote.pct >= 0 ? '↑' : '↓'} ${Math.abs(quote.pct).toFixed(2)}%`
                        : topProbability === undefined ? '—' : t('add.chance')}
                    </small>
                  </span>
                  {rowSaveControl(symbol, primary)}
                  <span className="dsh-invest-watchlist-add-chevron" aria-hidden="true">›</span>
                </div>
              );
            })}
            {!listReady ? null : loadMoreFailed ? (
              <p className="dsh-invest-watchlist-add-end" data-testid="add-load-more-failed">
                {t('add.loadMoreFailed')}
                {' '}
                <button
                  type="button"
                  className="dsh-invest-watchlist-add-more"
                  onClick={() => { setLoadMoreFailed(false); setExhausted(false); requestMore(); }}
                >{t('symbolSearch.retry')}</button>
              </p>
            ) : loadingMore ? (
              <p className="dsh-invest-watchlist-add-end" data-testid="add-loading-more">{t('add.loadingMore')}</p>
            ) : exhausted ? (
              filtered.length === 0
                ? null
                : <p className="dsh-invest-watchlist-add-end" data-testid="add-loaded-all">{t('add.loadedAll', { n: filtered.length })}</p>
            ) : (
              <button type="button" className="dsh-invest-watchlist-add-more" data-testid="add-load-more" onClick={requestMore}>
                {t('add.loadMore')} ›
              </button>
            )}
          </section>

          <aside className="dsh-invest-watchlist-add-detail">
            {focusedSymbol === undefined ? (
              <p className="dsh-invest-watchlist-add-empty">{t('add.empty')}</p>
            ) : (
              <>
                <header className="dsh-invest-watchlist-add-detail-head">
                  <AssetMark entry={primaryOf(focusedSymbol)} base={focusedSymbol.base} size={44} iconFor={props.iconFor} />
                  <span>
                    <strong>{displayNameOf(focusedSymbol)}</strong>
                    <small>
                      {focusedSymbol.eventId === undefined
                        ? `${focusedSymbol.base} · ${primaryOf(focusedSymbol)?.venueLabel ?? ''}`
                        : primaryOf(focusedSymbol)?.venueLabel ?? ''}
                    </small>
                  </span>
                </header>
                <div className="dsh-invest-watchlist-add-detail-meta">
                  <span>{t(focusedSymbol.eventId === undefined ? 'add.venues' : 'add.outcomes', { n: venueRows.length })}</span>
                  <span>{t(focusedSymbol.eventId === undefined
                    ? pick ? 'pick.venuesHint' : 'add.venuesHint'
                    : pick ? 'pick.outcomesHint' : 'add.outcomesHint')}</span>
                </div>
                <div className="dsh-invest-watchlist-add-venues">
                  {venueRows.map((row) => {
                    const quote = quoteOf(row.instrumentId);
                    const checked = selected.has(row.instrumentId);
                    const probability = row.eventId === undefined
                      ? undefined
                      : probabilityOf(row) ?? (quote !== undefined && quote.price <= 1 ? quote.price : undefined);
                    return (
                      <label
                        key={row.instrumentId}
                        className={`dsh-invest-watchlist-add-venue${pick ? ' is-pick' : ''}`}
                        data-instrument-id={row.instrumentId}
                        {...(pick
                          ? {
                            role: 'button',
                            tabIndex: 0,
                            onClick: () => pickEntry(row),
                            onKeyDown: (event: ReactKeyboardEvent<HTMLLabelElement>) => {
                              if (event.key !== 'Enter' && event.key !== ' ') return;
                              event.preventDefault();
                              pickEntry(row);
                            },
                          }
                          : {})}
                      >
                        {pick ? null : (
                          <input
                            type="checkbox"
                            checked={checked || existingIds.has(row.instrumentId)}
                            disabled={existingIds.has(row.instrumentId)}
                            onChange={() => toggle(row.instrumentId)}
                          />
                        )}
                        <span className="dsh-invest-watchlist-add-venue-mark" aria-hidden="true">◆</span>
                        <span className="dsh-invest-watchlist-add-venue-name">
                          <strong>{row.eventId === undefined ? row.ticker : outcomeLabelOf(row)}</strong>
                          <small>{row.venueLabel}{row.quote === '' ? null : <em>{row.quote}</em>}</small>
                        </span>
                        <Spark quote={quote} sparkFor={props.sparkFor} />
                        <span className="dsh-invest-watchlist-add-price">
                          <strong>
                            {probability !== undefined
                              ? `${Math.round(probability * 100)}%`
                              : quote !== undefined ? priceText(quote.price) : '—'}
                          </strong>
                          <small className={probability !== undefined || quote === undefined ? 'is-flat' : quote.pct >= 0 ? 'is-up' : 'is-down'}>
                            {probability !== undefined
                              ? t('add.chance')
                              : quote !== undefined ? `${quote.pct >= 0 ? '↑' : '↓'} ${Math.abs(quote.pct).toFixed(2)}%` : '—'}
                          </small>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </>
            )}
          </aside>
        </div>

        {pick ? null : (
          <footer className="dsh-invest-watchlist-add-footer">
            <span className="dsh-invest-watchlist-add-hints">
              <kbd>↑↓</kbd> {t('add.nav')} <kbd>Enter</kbd> {t('add.select')} <kbd>Esc</kbd> {t('add.close')}
            </span>
            <span className="dsh-invest-watchlist-add-summary">
              {count === 0 ? t('add.chooseHint') : t('add.selected', { n: count })}
            </span>
            <button type="button" className="dsh-invest-watchlist-add-reset" onClick={() => setSelected(new Set())}>
              {t('add.reset')}
            </button>
            <button type="button" className="dsh-invest-watchlist-add-cancel" onClick={props.onClose}>
              {t('add.cancel')}
            </button>
            <button type="submit" className="dsh-invest-watchlist-add-submit" data-testid="batch-submit" disabled={count === 0 || props.groupId === undefined} onClick={() => { void submit(); }}>
              {t('add.add', { n: count })}
            </button>
          </footer>
        )}
      </div>
  );
  if (panel) return dialog;
  return (
    <div
      className="dsh-invest-watchlist-add-backdrop"
      onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}
    >
      {dialog}
    </div>
  );
}
