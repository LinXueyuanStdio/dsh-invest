import type { EgressPort, QuoteFacet, SnapshotFacet } from 'dsh-invest';
import { BaoClient, BaoError, type DatasetScope, type Row } from './client.ts';
import { classifyError, dateOf, dayOf, DAY, stockCode, type Exchange } from './market.ts';

export const CLOSE = 7 * 3_600_000; // 北京时间 15:00
export const today = () => dateOf(Date.now() + 8 * 3_600_000);

export function calendarRows(rows: Row[], start: string, end: string) {
  const dates = new Map<string, boolean>();
  for (const row of rows) {
    const date = row.calendar_date ?? '';
    dayOf(date);
    if (date < start || date > end || dates.has(date) || !['0', '1'].includes(row.is_trading_day ?? '')) {
      throw new BaoError('upstream-error', '交易日历记录无效');
    }
    dates.set(date, row.is_trading_day === '1');
  }
  return [...dates].sort(([a], [b]) => a.localeCompare(b)).map(([date, trading]) => ({ date, trading }));
}

/** 明确指定日期时不回退。盘后当天可能尚未发布，只接受最近三个已收盘交易日的完整截面。 */
export async function dailyStocks(client: BaoClient, port: EgressPort, scope?: DatasetScope, date?: string) {
  const read = (method: 'query_trade_dates' | 'query_daily_history_k_AStock', args: string[]) =>
    date ? client.read(port, method, args, scope?.signal) : client.market(port, method, args, scope);
  let candidates: string[];
  if (date) candidates = [date];
  else {
    const end = dateOf(Date.now() - CLOSE);
    const start = dateOf(dayOf(end) - 20 * DAY);
    const days = calendarRows(await read('query_trade_dates', [start, end]), start, end);
    candidates = days.filter(day => day.trading).slice(-3).reverse().map(day => day.date);
  }
  for (const day of candidates) {
    let rows: Row[];
    try {
      rows = await read('query_daily_history_k_AStock', [day]);
    } catch (error) {
      if (!date && error instanceof BaoError && error.code === 'not-covered') continue;
      throw error;
    }
    if (rows.some(row => row.date !== day)) throw new BaoError('upstream-error', '截面交易日不一致');
    if (rows.length || date) return { date: day, rows };
  }
  throw new BaoError('not-covered', '未收到近期盘后行情');
}

export function numberOf(raw?: string) {
  return raw && Number.isFinite(Number(raw)) ? Number(raw) : undefined;
}

export function activeStocks(rows: Row[]) {
  const quotes = new Map<string, ReturnType<typeof quoteOf>>();
  for (const row of rows) {
    const code = stockCode(row.code ?? '');
    const price = numberOf(row.close);
    if (!code || row.tradestatus === '0' || price === undefined || price <= 0) continue;
    quotes.set(code, quoteOf(row, price));
  }
  return quotes;
}

function quoteOf(row: Row, price: number) {
  const prevClose = numberOf(row.preclose);
  const volume = numberOf(row.volume);
  return {
    price, prevClose, open: numberOf(row.open), high: numberOf(row.high), low: numberOf(row.low),
    volume: volume === undefined ? undefined : volume / 100, quoteVolume: numberOf(row.amount),
    changePct: numberOf(row.pctChg) ?? (prevClose ? (price - prevClose) / prevClose * 100 : undefined),
  };
}

export function snapshotOf(client: BaoClient, exchange: Exchange): SnapshotFacet {
  return {
    caps: { markets: ['stock'] }, classifyError,
    async read(port) {
      const { rows } = await dailyStocks(client, port);
      const tickers = [...activeStocks(rows)].flatMap(([code, values]) =>
        code.startsWith(exchange + '.') ? [{ ticker: code.slice(3), ...values }] : []);
      if (!tickers.length) throw new BaoError('not-covered', '没有该市场的盘后行情');
      return { tickers, asOf: Date.now() };
    },
  };
}

export function quotesOf(client: BaoClient, venue: string, exchange: Exchange): QuoteFacet {
  return {
    caps: { markets: ['stock'] },
    async quote(targets, port) {
      const page = await dailyStocks(client, port);
      const byCode = activeStocks(page.rows);
      const timestamp = dayOf(page.date) + CLOSE;
      const missing = [];
      const rows = [];
      for (const target of targets) {
        const code = stockCode(target.ticker);
        const q = target.venue === venue && (!target.market || target.market === 'stock')
          && code?.startsWith(exchange + '.') ? byCode.get(code) : undefined;
        if (!q) { missing.push(target); continue; }
        rows.push({
          ...target, price: q.price, prevClose: q.prevClose, pct: q.changePct,
          chg: q.prevClose === undefined ? undefined : q.price - q.prevClose,
          amount: q.quoteVolume, volume: q.volume, timestamp,
        });
      }
      return { rows, missing, asOf: Date.now() };
    },
  };
}
