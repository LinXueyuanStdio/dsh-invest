/**
 * 标的搜索的跨源身份、市场归类与优先级。
 *
 * SQLite 索引和客户端自选列表使用相同的身份规则。
 *
 * @module dsh-invest/shared/invest/symbol-search
 */

import type { LocalizedText } from '../locale.ts';

/** 市场 tab 的展示顺序；同时用作搜索结果的同档排序。 */
export const MARKET_ORDER = [
  'cn', 'hk', 'us', 'hkUs', 'jp', 'in', 'kr', 'tw', 'sg',
  'etf', 'index', 'futures', 'commodity', 'fx', 'crypto', 'prediction',
  'bond', 'fund', 'macro', 'equity', 'other',
] as const;

export type MarketOrderKey = (typeof MARKET_ORDER)[number];

/** 标的搜索需要读的源元数据；`/sources` 投影与 host manifest 都能给出。 */
export interface SymbolSearchSource {
  readonly id: string;
  readonly label: LocalizedText;
  readonly description?: LocalizedText;
  readonly assetClass?: string;
  readonly marketType?: string;
  readonly order?: number;
  readonly aliases?: readonly string[];
  readonly venue?: {
    readonly marketNames?: readonly LocalizedText[];
  };
}

/** 认地区只需要这些字段；类别标记与分组键共用。 */
export interface SymbolRegionEntry {
  readonly ticker: string;
  readonly market?: string;
  readonly type?: string;
}

/** 跨源分组键需要稳定代码与事件身份。 */
export interface SymbolIdentityEntry extends SymbolRegionEntry {
  readonly base: string;
  readonly eventId?: string;
  readonly venue: string;
}

/** 常见计价币：同一代码有多个交易对时，代表条目优先选它。 */
const QUOTE_PRIORITY: readonly string[] = ['USDT', 'USDC', 'USD', 'FDUSD', 'BUSD', 'TUSD', 'CNY', 'HKD', 'EUR', 'JPY'];

/** 搜索归一：大小写与分隔符（`BTC/USDT` 与 `BTCUSDT` 等价）。 */
export function foldSearchText(value: string): string {
  return value.trim().toUpperCase().replace(/[\s/\-_.:]+/gu, '');
}

/** 计价币优先级；不在表里的排在已知币后面。 */
export function quoteRankOf(quote: string | undefined): number {
  const index = QUOTE_PRIORITY.indexOf((quote ?? '').trim().toUpperCase());
  return index === -1 ? QUOTE_PRIORITY.length : index;
}

/** 加密里交易者最先看这几只。 */
export const MAJOR_BASES: readonly string[] = [
  'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'AVAX', 'LINK', 'LTC',
  'DOT', 'TRX', 'TON', 'SUI', 'HBAR', 'BCH', 'NEAR', 'UNI', 'APT', 'FIL',
  'ATOM', 'ARB', 'OP', 'INJ', 'TIA',
];

/** 基础资产的展示名次；不在表里时排最后。 */
export function majorRankOfBase(base: string): number {
  const index = MAJOR_BASES.indexOf(base.trim().toUpperCase());
  return index === -1 ? MAJOR_BASES.length : index;
}

/** 一个源/一段文本里出现的股票地区；`港美股` 就是一种同时包含港股与美股的写法。 */
const COMBINED_EQUITY = /(港美股|hk\s*\/\s*us)/u;

/** 期货源的说明里出现这些词，说明它同时供大宗商品：商品行与股指/国债行要分席。 */
const COMMODITY_TEXT = /(商品|commodit)/u;

/** 行自己的品种类别：同一个源里商品与股指/国债是两种行。 */
const COMMODITY_ROW = 'commodity';

/** 地区关键词按优先级排列：同一个名字里出现多个词时先认靠前的（`hkUs` 另行先认）。 */
const REGION_PATTERNS: ReadonlyArray<{ readonly key: MarketOrderKey; readonly pattern: RegExp }> = [
  { key: 'hk', pattern: /(港股|hong\s*kong|\bhk\b)/u },
  { key: 'us', pattern: /(美股|us\s+equities|united\s+states|\bus\b|nasdaq|nyse)/u },
  { key: 'cn', pattern: /(a\s*股|a-shares|china\s+a|沪市|深市|沪股|深股|沪深|北交所|\bcn\b|\bsse\b|\bszse\b|\bbse\b|tencent|eastmoney|cninfo|tushare)/u },
  { key: 'jp', pattern: /(日股|japan|\bjp\b|tse)/u },
  { key: 'in', pattern: /(印股|india|\bin\b|nse)/u },
  { key: 'kr', pattern: /(韩股|korea|\bkr\b|krx)/u },
  { key: 'tw', pattern: /(台股|taiwan|\btw\b|twse)/u },
  { key: 'sg', pattern: /(新加坡|singapore|\bsg\b)/u },
];

const REGION_KEYS: ReadonlySet<string> = new Set([
  'cn', 'hk', 'us', 'hkUs', 'jp', 'in', 'kr', 'tw', 'sg',
]);

/**
 * 下推之后还要按行自己的 region 筛的 tab。
 *
 * 这些 tab 的源可能同时产出两种行：跨市场源的港股/美股行，期货源的商品/
 * 股指国债行。其余 tab 一个源只产一种行，venue 子集已经够用。
 */
export const ROW_SPLIT_TABS: ReadonlySet<string> = new Set([...REGION_KEYS, 'futures', 'commodity']);

/** 源 id + 展示名 + alias,用于认市场;统一小写。 */
function sourceTextOf(source: SymbolSearchSource): string {
  const markets = (source.venue?.marketNames ?? []).flatMap((name) => [name.zh, name.en]);
  return [source.id, source.label.zh, source.label.en, ...(source.aliases ?? []), ...markets]
    .join(' ').toLowerCase();
}

/** 源的说明文字：展示名认不出地区时（`通达信盘后包`）用它兜底。 */
function sourceDescriptionOf(source: SymbolSearchSource): string {
  return source.description === undefined
    ? ''
    : `${source.description.zh} ${source.description.en}`.toLowerCase();
}

/**
 * 一段文本能认出的市场 tab。
 * @param text - 已小写的源文本。
 * @returns 市场键；认不出时 undefined。
 */
export function marketKeyOfText(text: string): MarketOrderKey | undefined {
  if (COMBINED_EQUITY.test(text)) return 'hkUs';
  for (const { key, pattern } of REGION_PATTERNS) {
    if (pattern.test(text)) return key;
  }
  // 没声明 assetClass 的指数源（旧宿主）：展示名里的「指数」是最后一档。
  if (/(指数|indices|index)/u.test(text)) return 'index';
  return undefined;
}

/**
 * 一个源归到哪个市场 tab。
 * @param source - 一条源元数据。
 * @returns 市场键。
 */
export function marketKeyOfSource(source: SymbolSearchSource): MarketOrderKey {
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
  return marketKeyOfText(sourceTextOf(source))
    ?? marketKeyOfText(sourceDescriptionOf(source))
    ?? 'equity';
}

/**
 * 一个源占哪几个市场 tab。
 * @param source - 一条源元数据。
 * @returns 至少一项的市场键。
 */
export function marketKeysOfSource(source: SymbolSearchSource): readonly MarketOrderKey[] {
  const key = marketKeyOfSource(source);
  if (key === 'hkUs') {
    const text = sourceTextOf(source);
    const keys = new Set<MarketOrderKey>();
    if (COMBINED_EQUITY.test(text)) {
      keys.add('hk');
      keys.add('us');
    }
    for (const { key: region, pattern } of REGION_PATTERNS) {
      if (pattern.test(text)) keys.add(region);
    }
    return keys.size === 0
      ? ['hkUs']
      : MARKET_ORDER.filter((region) => keys.has(region));
  }
  if (key === 'futures' && COMMODITY_TEXT.test(`${sourceTextOf(source)} ${sourceDescriptionOf(source)}`)) {
    return ['futures', 'commodity'];
  }
  return [key];
}

/** 从文本认地区;港美股先认,避免被「港股」抢先。 */
export function regionOfText(text: string): string | undefined {
  if (COMBINED_EQUITY.test(text)) return 'hkUs';
  for (const { key, pattern } of REGION_PATTERNS) {
    if (pattern.test(text)) return key;
  }
  return undefined;
}

/** 代码自身带的市场:前缀(`hk09988`)或后缀(`000002.SZ`)。 */
export function regionOfTicker(ticker: string): string | undefined {
  const prefix = /^(HK|SH|SZ|BJ)(?=\d)/iu.exec(ticker);
  if (prefix !== null) {
    const key = prefix[1]!.toUpperCase();
    return key === 'HK' ? 'hk' : key === 'US' ? 'us' : 'cn';
  }
  const suffix = /\.(HK|SZ|SS|SH|BJ|US|T|KS|KQ|TW|NS|BO|SG)$/iu.exec(ticker);
  if (suffix === null) return undefined;
  const key = suffix[1]!.toUpperCase();
  if (key === 'HK') return 'hk';
  if (key === 'SZ' || key === 'SS' || key === 'SH' || key === 'BJ') return 'cn';
  if (key === 'US') return 'us';
  if (key === 'T') return 'jp';
  if (key === 'KS' || key === 'KQ') return 'kr';
  if (key === 'TW') return 'tw';
  if (key === 'NS' || key === 'BO') return 'in';
  if (key === 'SG') return 'sg';
  return undefined;
}

/** 一条候选属于哪个市场:行自己的品种类别 → 代码前缀/后缀 → 行 market → 源文本 → 源的资产类别。 */
export function regionOfEntry(entry: SymbolRegionEntry, source: SymbolSearchSource | undefined): string {
  // 商品行优先于源的 `future`：新浪期货一个源里既有商品也有股指/国债。
  if ((entry.type ?? '').trim().toLowerCase() === COMMODITY_ROW) return COMMODITY_ROW;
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
export function canonicalCode(base: string, region: string): string {
  let code = base.trim().toUpperCase();
  code = code.replace(/^(HK|SH|SZ|BJ)(?=\d)/u, '');
  code = code.replace(/\.(HK|SZ|SS|SH|BJ|US|T|KS|KQ|TW|NS|BO|SG)$/u, '');
  if (region === 'hk') {
    const digits = code.replace(/^0+(?=\d)/u, '');
    return digits === '' ? code : digits;
  }
  if (region === 'cn' && /^\d+$/u.test(code)) return code.padStart(6, '0');
  return code;
}

/** 跨源聚合键:预测市场按事件,其余按「市场 + 规范代码」。 */
export function identityOf(entry: SymbolIdentityEntry, source: SymbolSearchSource | undefined): string {
  if (entry.eventId !== undefined) return `event:${entry.venue}:${entry.eventId}`;
  const region = regionOfEntry(entry, source);
  return `${region}:${canonicalCode(entry.base, region)}`;
}
