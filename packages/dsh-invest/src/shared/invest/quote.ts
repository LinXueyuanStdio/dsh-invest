/**
 * 批量报价契约：provider 的 `QuoteFacet` 与 host 的通用 quote 面共用。
 *
 * 这是行情面，不属于 detail；`QuoteRow` 只保留行情字段，name/stale/spark 等
 * 自选展示字段由消费方补。
 *
 * @module dsh-invest/shared/invest/quote
 */

import { parseInstrumentRef, type MarketKey } from './identity.ts';

/** 行契约：`WatchlistQuote` 的非可选字段，订阅总是带上。 */
export const ROW_CONTRACT_FIELDS = ['price', 'prev-close', 'pct', 'chg'] as const;

/** 可选基础字段：只随可见列请求。 */
export const OPTIONAL_QUOTE_FIELDS = ['amount', 'volume'] as const;

/** 基础字段全集（旧 `read(ids)` 路径与 `caps.fields` 的默认支持集）。 */
export const BASE_QUOTE_FIELDS = [...ROW_CONTRACT_FIELDS, ...OPTIONAL_QUOTE_FIELDS] as const;

/** 字段 id：小写 kebab，可选 `<plugin>:` 前缀。 */
const QUOTE_FIELD_ID = /^[a-z][a-z0-9-]*(?::[a-z][a-z0-9-]*)?$/;

/**
 * 一个值是不是合法字段 id。
 * @param value - 待判定的值。
 * @returns 合法时为 true。
 */
export function isQuoteFieldId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 64 && QUOTE_FIELD_ID.test(value);
}

/** 一条订阅行：`id` 是 instrumentId；其余字段是显式提示，缺省才从 id 拆。 */
export interface QuoteReadRow {
  /** 回包对齐键；**不是**身份来源。 */
  readonly id: string;
  /** 场所 id（归一后必有）。 */
  readonly venue: string;
  /** 源侧 ticker（归一后必有；不含 venue 段）。 */
  readonly ticker: string;
  readonly market?: string;
}

/**
 * 一次报价请求里的**单行输入**（wire 形态）。
 *
 * 结构化字段可缺省：只有 `id` 的旧调用方仍然能问价，宿主在
 * `normalizeQuotesKey` 里用 `parseInstrumentRef` 拆**一次**，之后全链路只读
 * {@link QuoteReadRow} 的 `venue`/`ticker`。
 */
export interface QuoteRowInput {
  readonly id: string;
  readonly venue?: string;
  readonly ticker?: string;
  readonly market?: string;
}

/**
 * wire 行 → 归一后的行：结构化字段给了就用，缺的从 `id` 拆**一次**。
 *
 * 这是全链路唯一的拆串点；报价服务与订阅只读 `venue`/`ticker`。裸 id（没有 venue
 * 段）拆不出场所，返回 undefined —— 它本来也找不到报价源。
 * @param input - wire 行。
 * @returns 归一后的行；拆不出场所时 undefined。
 */
export function quoteRowOf(input: QuoteRowInput): QuoteReadRow | undefined {
  const id = input.id.trim();
  if (id === '') return undefined;
  const givenVenue = input.venue?.trim() ?? '';
  const givenTicker = input.ticker?.trim() ?? '';
  const givenMarket = input.market?.trim() ?? '';
  const parts = parseInstrumentRef(id);
  // 显式场所优先（持仓/成交派生的裸 id `BTC/USDT` 没有 venue 段）。
  const venue = givenVenue !== '' ? givenVenue : parts?.venue;
  if (venue === undefined || venue === '') return undefined;
  /*
   * 显式 ticker 就是源侧写法；缺省时取 id 的 ticker 段，裸 id 整串就是 ticker。
   * 不拿两者互相校验 —— `id` 只是回包对齐键，身份来自结构化字段。
   */
  const ticker = givenTicker !== '' ? givenTicker : (parts?.ticker ?? id);
  const market = givenMarket !== '' ? givenMarket : parts?.market;
  return { id, venue, ticker, ...(market === undefined || market === '' ? {} : { market }) };
}

/**
 * 批量报价的一个目标。
 *
 * `ticker` 由调用方给出（目录/自选条目本来就有），provider 直接用它 —— 从
 * `instrumentId` 里剥 venue 对三/四段 id（`BINANCE:linear-usdt:BTC/USDT:USDT`）
 * 会把市场段留在 ticker 里。
 */
export interface QuoteTarget {
  /** `<venue>[:<market>]:<ticker>`；回填到 `QuoteRow.instrumentId`。 */
  readonly instrumentId: string;
  /** 这一批所属的 venue（facet 已按它分组）。 */
  readonly venue: string;
  /** 源侧 ticker。 */
  readonly ticker: string;
  /** 规范市场键；同一 venue 多市场时用它。 */
  readonly market?: MarketKey;
}

/** 一次批量读取的字段与市场提示。 */
export interface QuoteReadOptions {
  /** 只返回这些字段；缺省 = 基础字段。 */
  readonly fields?: readonly string[];
  /** id → 规范市场键；同一 venue 多市场时用它。 */
  readonly markets?: Readonly<Record<string, string>>;
}

/** 一条最小行情行。 */
export interface QuoteRow {
  /** `<venue>:<ticker>`；与自选 membership 的身份同形。 */
  readonly instrumentId: string;
  readonly price: number;
  /** 昨收；源没给时缺省，不补 0。 */
  readonly prevClose?: number;
  /** 涨跌幅（百分数）；可由 price/prevClose 反推时核心会补。 */
  readonly pct?: number;
  /** 涨跌额。 */
  readonly chg?: number;
  /** 成交额。 */
  readonly amount?: number;
  /** 成交量。 */
  readonly volume?: number;
  /** 非基础字段的稀疏映射；缺席 = 不知道，不补 0。 */
  readonly cells?: Readonly<Record<string, number | string>>;
  /** 数据点时间（epoch ms）；不是取数时间。 */
  readonly timestamp: number;
}

/** 一批报价。 */
export interface QuoteBatch {
  readonly rows: readonly QuoteRow[];
  readonly asOf: number;
  /** 批量源没覆盖到的 id；调用方据此决定是否回退。 */
  readonly missing?: readonly string[];
}

/** 批量报价能力。 */
export interface QuoteCaps {
  /** 支持的市场；缺省 = manifest 声明的全部市场。 */
  readonly markets?: readonly MarketKey[];
  /** 单次最多多少只；缺省不限制。 */
  readonly batch?: number;
  /** **额外**能填的字段；缺省 = 只基础字段。 */
  readonly fields?: readonly string[];
}
