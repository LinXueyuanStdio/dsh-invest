/**
 * 执行会话票据的标的清单：从目录行折成「这个执行器真能下单」的一份。
 *
 * 目录是 venue 级的（Binance 一份目录里混着现货与各合约市场，字母序靠前的
 * 常常是停牌对）。票据默认选清单第一行，于是默认标的可能不在执行器的市场里、
 * 或者是停牌对 —— 盘口/报价永远等不到帧，下单页看起来「没连通」。
 *
 * @module dsh-invest/client/executor-instruments
 */

import { tickerWithoutMarket } from './chart/venue-market.ts';

/** 目录行里本模块用得到的字段（`/catalog/search` 的 wire 形状）。 */
export interface CatalogInstrumentRow {
  readonly venue?: string;
  readonly ticker: string;
  readonly market?: string;
  readonly quote?: string;
  readonly status?: string;
  readonly description?: string;
  readonly name?: string;
}

/** 标的的结构化身份：目录行给的原样字段，不从串里反解。 */
export interface TicketInstrumentRef {
  readonly venue: string;
  readonly market?: string;
  readonly ticker: string;
}

/** 票据标的：交给票据的 symbol，加一份结构化身份。 */
export interface TicketInstrument extends TicketInstrumentRef {
  readonly symbol: string;
  readonly label?: string;
}

export interface TicketInstrumentsInput {
  /** 清单所属的 venue（执行器的 pluginId）；目录行没写 venue 时用它。 */
  readonly venue: string;
  readonly rows: readonly CatalogInstrumentRow[];
  /** 执行器的规范市场键；缺席时不按市场收窄。 */
  readonly marketType?: string;
  /** 账户的记账币；同币种的交易对排在前面，默认标的不至于是个别的币种。 */
  readonly settleCurrency?: string | null;
  /** 上次在这个 agent session 里选中的标的；命中就排到第一（默认选中它）。 */
  readonly restore?: TicketInstrumentRef;
}

/** 停牌/退市的标的下不了单，也没有盘口。 */
const UNTRADABLE = new Set(['halted', 'delisted']);

/**
 * 票据默认顺序里的主流标的：交易者最先看这几只，而不是字母序最靠前的币。
 * 只在同一计价币内排序用；不在表里的按标的字母序排在后面。
 */
const MAJOR_BASES: readonly string[] = [
  'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'AVAX', 'LINK', 'LTC',
  'DOT', 'TRX', 'TON', 'SUI', 'HBAR', 'BCH', 'NEAR', 'UNI', 'APT', 'FIL',
  'ATOM', 'ARB', 'OP', 'INJ', 'TIA',
];

/** 标的里的基础资产段（`BTC/USDT` → `BTC`）；只服务排序，不构造身份。 */
function baseOf(symbol: string): string {
  const slash = symbol.indexOf('/');
  return (slash > 0 ? symbol.slice(0, slash) : symbol).toUpperCase();
}

function majorRankOf(row: CatalogInstrumentRow): number {
  const index = MAJOR_BASES.indexOf(baseOf(tickerWithoutMarket(row.ticker)));
  return index === -1 ? MAJOR_BASES.length : index;
}

function quoteKey(value: string | undefined | null): string {
  return (value ?? '').trim().toUpperCase();
}

/** 记账币未知时，用目录里最常见的计价币当默认（Binance 现货是 USDT）。 */
function dominantQuoteOf(rows: readonly CatalogInstrumentRow[]): string {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const quote = quoteKey(row.quote);
    if (quote === '') continue;
    counts.set(quote, (counts.get(quote) ?? 0) + 1);
  }
  let best = '';
  let bestCount = 0;
  for (const [quote, count] of counts) {
    if (count > bestCount) {
      best = quote;
      bestCount = count;
    }
  }
  return best;
}

function sortTradable(rows: readonly CatalogInstrumentRow[]): CatalogInstrumentRow[] {
  return [...rows].sort((left, right) => {
    const rank = majorRankOf(left) - majorRankOf(right);
    if (rank !== 0) return rank;
    const a = tickerWithoutMarket(left.ticker);
    const b = tickerWithoutMarket(right.ticker);
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

function sameInstrument(instrument: TicketInstrument, restore: TicketInstrumentRef): boolean {
  return instrument.venue === restore.venue
    && (instrument.market ?? '') === (restore.market ?? '')
    && instrument.ticker === restore.ticker;
}

/**
 * 目录行 → 票据标的清单。
 * @param input - venue、目录行、执行器市场、记账币与上次的选择。
 * @returns 去重并排序后的清单；上次选中的标的存在时排在第一。
 */
export function ticketInstrumentsOf(input: TicketInstrumentsInput): readonly TicketInstrument[] {
  const market = input.marketType?.trim() ?? '';
  const scoped = market === '' ? input.rows : input.rows.filter((row) => row.market === undefined || row.market === market);
  const byMarket = scoped.length > 0 ? scoped : input.rows;
  const tradable = byMarket.filter((row) => !UNTRADABLE.has((row.status ?? '').trim().toLowerCase()));
  const usable = tradable.length > 0 ? tradable : byMarket;
  const preferredQuote = quoteKey(input.settleCurrency) || dominantQuoteOf(usable);
  const ordered = preferredQuote === ''
    ? sortTradable(usable)
    : [
      ...sortTradable(usable.filter((row) => quoteKey(row.quote) === preferredQuote)),
      ...sortTradable(usable.filter((row) => quoteKey(row.quote) !== preferredQuote)),
    ];
  const seen = new Set<string>();
  const out: TicketInstrument[] = [];
  for (const row of ordered) {
    const symbol = tickerWithoutMarket(row.ticker);
    if (symbol === '' || seen.has(symbol)) continue;
    seen.add(symbol);
    const label = row.description ?? row.name;
    out.push({
      symbol,
      ...(label === undefined || label === '' ? {} : { label }),
      venue: row.venue ?? input.venue,
      ...(row.market === undefined ? {} : { market: row.market }),
      ticker: symbol,
    });
  }
  const restore = input.restore;
  if (restore === undefined) return out;
  const selected = out.find((instrument) => sameInstrument(instrument, restore));
  if (selected !== undefined) return [selected, ...out.filter((instrument) => instrument !== selected)];
  /*
   * 用户可能从标的搜索里选了一只不在这一页目录里的标的（例如刚上架的合约）。
   * 记下来的结构化身份仍然有效，恢复时把它放回清单第一，而不是悄悄回落到别的票。
   */
  if (restore.venue !== input.venue || restore.ticker.trim() === '') return out;
  return [{
    symbol: restore.ticker,
    venue: restore.venue,
    ...(restore.market === undefined ? {} : { market: restore.market }),
    ticker: restore.ticker,
  }, ...out];
}
