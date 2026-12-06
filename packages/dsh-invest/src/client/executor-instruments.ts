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
  readonly ticker: string;
  readonly market?: string;
  readonly quote?: string;
  readonly status?: string;
  readonly description?: string;
  readonly name?: string;
}

/** 票据标的：执行器自己的裸 ticker 与展示名。 */
export interface TicketInstrument {
  readonly symbol: string;
  readonly label?: string;
}

export interface TicketInstrumentsInput {
  readonly rows: readonly CatalogInstrumentRow[];
  /** 执行器的规范市场键；缺席时不按市场收窄。 */
  readonly marketType?: string;
  /** 账户的记账币；同币种的交易对排在前面，默认标的不至于是个别的币种。 */
  readonly settleCurrency?: string | null;
}

/** 停牌/退市的标的下不了单，也没有盘口。 */
const UNTRADABLE = new Set(['halted', 'delisted']);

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

/**
 * 目录行 → 票据标的清单。
 * @param input - 目录行、执行器市场与记账币。
 * @returns 去重后的清单；市场过滤后一条不剩时退回未过滤的目录（老目录没有 market 字段）。
 */
export function ticketInstrumentsOf(input: TicketInstrumentsInput): readonly TicketInstrument[] {
  const market = input.marketType?.trim() ?? '';
  const scoped = market === '' ? input.rows : input.rows.filter((row) => row.market === undefined || row.market === market);
  const byMarket = scoped.length > 0 ? scoped : input.rows;
  const tradable = byMarket.filter((row) => !UNTRADABLE.has((row.status ?? '').trim().toLowerCase()));
  const usable = tradable.length > 0 ? tradable : byMarket;
  const preferredQuote = quoteKey(input.settleCurrency) || dominantQuoteOf(usable);
  const ordered = preferredQuote === ''
    ? usable
    : [
      ...usable.filter((row) => quoteKey(row.quote) === preferredQuote),
      ...usable.filter((row) => quoteKey(row.quote) !== preferredQuote),
    ];
  const seen = new Set<string>();
  const out: TicketInstrument[] = [];
  for (const row of ordered) {
    const symbol = tickerWithoutMarket(row.ticker);
    if (symbol === '' || seen.has(symbol)) continue;
    seen.add(symbol);
    const label = row.description ?? row.name;
    out.push({ symbol, ...(label === undefined || label === '' ? {} : { label }) });
  }
  return out;
}
