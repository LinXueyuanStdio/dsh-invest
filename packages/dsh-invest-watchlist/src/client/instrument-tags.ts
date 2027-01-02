/**
 * 自选名称格与独立列共用的标的标签。
 *
 * 板块与交收都不是上游给的结构化字段(目录行只有 `assetClass` / `type`),只能按
 * 代码段判定 —— 判据与执行器的 A 股规则同源:沪 60x/68x、深 00x/30x、北 43/83/87/92,
 * 场内基金按代码段与名称判交收。港股是 5 位代码、加密/美股代码不是 6 位数字,
 * 因此不会被这些规则命中。
 *
 * 判不出时**不给标签**:宁可少一条,也不要给错。
 *
 * @module dsh-invest-watchlist/client/instrument-tags
 */

import { ashareExchangeOf, ashareTickerOf, fundExchangeOf, fundIsT0 } from 'dsh-invest/identity';
import type { WatchlistItem } from 'dsh-invest/client/service';
import type { Translate } from './i18n.ts';
import type { DisplayName } from './query.ts';

/** A 股板块。 */
export type AshareBoard = 'main' | 'chinext' | 'star' | 'bse';

/** 交收方式。 */
export type AshareSettle = 't0' | 't1';

/** 一只标的的标签(都缺席表示不是 A 股,或判不出)。 */
export interface AshareTags {
  readonly exchange?: string;
  readonly board?: AshareBoard;
  readonly settle?: AshareSettle;
}

/** 判定输入。 */
export interface InstrumentTagsInput {
  /** 源侧 ticker(`sh600519` / `510300` / `BTC/USDT`)。 */
  readonly ticker: string;
  /** 显示名;深市 159 段要靠它区分跨境/债券/黄金 ETF。 */
  readonly name?: string;
  /** 市场家族(stock / etf / spot …)。缺省时只看代码段。 */
  readonly family?: string;
}

/** 沪市代码段。 */
const SH_MAIN = /^(?:600|601|603|605)/;
const SH_STAR = /^(?:688|689)/;
/** 上交所指数(000/950 开头);A 股个股没有这两个段。 */
const SH_INDEX = /^(?:000|950)/;

/** 深市代码段。 */
const SZ_MAIN = /^(?:000|001|002|003)/;
const SZ_CHINEXT = /^(?:300|301)/;
/** 深证指数。 */
const SZ_INDEX = /^399/;

/** 北交所:92 新号段与 43/83/87 老号段(88 是股转挂牌,不是北交所上市)。 */
const BJ_STOCK = /^(?:43|83|87|92)/;

/** 可以带标签的市场家族。缺省时按代码段判,兼容没有 family 的旧条目。 */
const TRADABLE_FAMILIES: ReadonlySet<string> = new Set(['stock', 'etf', 'fund']);

/**
 * 一只标的的 A 股标签。
 * @param input - ticker / 显示名 / 市场家族。
 * @returns 交易所、板块与交收;非 A 股或判不出时是空对象。
 */
export function ashareTagsOf(input: InstrumentTagsInput): AshareTags {
  const parsed = ashareTickerOf(input.ticker);
  if (parsed === undefined) return {};
  const { code } = parsed;
  const fund = fundExchangeOf(code);
  const exchange = parsed.exchange ?? fund ?? ashareExchangeOf(code)?.toLowerCase();
  if (exchange !== 'sh' && exchange !== 'sz' && exchange !== 'bj') return {};
  const family = input.family?.trim().toLowerCase();
  if (family !== undefined && family !== '' && !TRADABLE_FAMILIES.has(family)) return {};

  // 指数不是可交易标的,板块与 T+0/T+1 都不适用。
  if (exchange === 'sh' && SH_INDEX.test(code)) return { exchange };
  if (exchange === 'sz' && SZ_INDEX.test(code)) return { exchange };

  if (fund || family === 'etf' || family === 'fund') {
    // 声明成基金、代码却不是场内基金段(港美 ETF 等)时不给标签。
    if (fund !== exchange) return {};
    return { exchange, settle: fundIsT0(code, input.name) ? 't0' : 't1' };
  }

  if (exchange === 'bj') {
    return BJ_STOCK.test(code) ? { exchange, board: 'bse', settle: 't1' } : {};
  }
  if (exchange === 'sh') {
    if (SH_STAR.test(code)) return { exchange, board: 'star', settle: 't1' };
    if (SH_MAIN.test(code)) return { exchange, board: 'main', settle: 't1' };
    return {};
  }
  if (SZ_CHINEXT.test(code)) return { exchange, board: 'chinext', settle: 't1' };
  if (SZ_MAIN.test(code)) return { exchange, board: 'main', settle: 't1' };
  return {};
}

export const TAG_COLUMNS = ['source', 'exchange', 'board', 'settle', 'tradeType'] as const;
export type TagColumn = typeof TAG_COLUMNS[number];
export type TagTone = 'venue' | 'kind' | AshareBoard | AshareSettle;
export interface InstrumentTag {
  readonly tone: TagTone;
  readonly label: string;
}

export function isTagColumn(kind: string): kind is TagColumn {
  return TAG_COLUMNS.some((key) => key === kind);
}

export const TRADE_PREFIX = /^(spot|futures|swap|margin|perp)[:：]/i;

function tradeLabel(key: string, t: Translate): string | undefined {
  switch (key.toLowerCase()) {
    case 'spot': return t('filter.spot');
    case 'swap':
    case 'perp': return t('filter.perp');
    case 'futures':
    case 'future': return t('add.market.futures');
    case 'margin': return t('tag.margin');
    default: return undefined;
  }
}

export function instrumentTagsOf(
  item: WatchlistItem, display: DisplayName, t: Translate,
): Partial<Record<TagColumn, InstrumentTag>> {
  const source = item.venue.toUpperCase();
  const market = display.market?.trim().toUpperCase();
  const tags: Partial<Record<TagColumn, InstrumentTag>> = { source: { tone: 'venue', label: source } };
  const { board, settle, exchange: inferred } = ashareTagsOf({
    ticker: item.ticker,
    name: display.name,
    ...(item.family === undefined ? {} : { family: item.family }),
  });
  // 行情可能把来源回填到 market。裸码仅在已识别为 A 股或场内基金时推断交易所。
  const exchange = market && market !== source ? market : inferred?.toUpperCase();
  if (exchange) tags.exchange = { tone: 'venue', label: exchange };
  if (board) tags.board = { tone: board, label: t(`tag.board.${board}`) };
  if (settle) tags.settle = { tone: settle, label: t(`tag.settle.${settle}`) };
  const trade = tradeLabel(TRADE_PREFIX.exec(display.name)?.[1] ?? item.family ?? item.market ?? '', t);
  if (trade) tags.tradeType = { tone: 'kind', label: trade };
  return tags;
}
