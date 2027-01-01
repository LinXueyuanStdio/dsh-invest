import type { DatasetProvider, EgressPort } from 'dsh-invest';
import { SINA_REFERER, USER_AGENT } from '../shared/datasets.ts';
import { sinaFuturesHistoryOf } from '../shared/futures.ts';
import { futuresCloses } from './futures-closes.ts';
import { KLINE_BASE, parseJsonpArray } from './futures-history.ts';
import { sinaStockHistoryFacet } from './stock-history.ts';

const stock = sinaStockHistoryFacet();
const securities = new Map([
  ['000001', 'sh000001'], ['000016', 'sh000016'], ['399296', 'sz399296'], ['GC001', 'sh204001'],
]);
const symbols = [...securities.keys(), 'turnover', 'USDCNY', 'a50', 'ym', 't', 'ts'];
const forex = 'https://vip.stock.finance.sina.com.cn/forex/api/jsonp.php/var%20_dsh=/'
  + 'NewForexService.getMinKline?symbol=fx_susdcny&scale=1&datalen=1440';

type Point = { date: string; value: number };

// Intraday timestamps are Beijing civil time. Keep the full date across midnight.
function minute(date: unknown, value: unknown): Point {
  const price = typeof value === 'string' || typeof value === 'number' ? Number(value) : NaN;
  if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d (?:[01]\d|2[0-3]):[0-5]\d:00$/.test(date)
    || !Number.isFinite(price) || price <= 0) throw new Error('Invalid minute price');
  return { date: date.slice(0, 16), value: price };
}

function latest(points: Point[], fx = false) {
  // The onshore USD/CNY session continues until 03:00 the next morning.
  const session = (p: Point) => fx
    ? Math.floor((Date.parse(p.date.replace(' ', 'T') + 'Z') - 6 * 3600_000) / 86400_000)
    : p.date.slice(0, 10);
  const last = points.at(-1);
  if (!last) return [];
  const key = session(last);
  return points.filter(p => session(p) === key);
}

async function derivatives(port: EgressPort, symbol: string) {
  const contract = sinaFuturesHistoryOf(symbol);
  const global = contract?.service === 'global';
  const method = global ? 'GlobalFuturesService.getGlobalFuturesMinLine' : 'InnerFuturesNewService.getFewMinLine';
  const url = symbol === 'USDCNY' ? forex : KLINE_BASE + method + '?symbol=' + contract!.symbol + '&type=1';
  const { body, status } = await port.fetchJson(url, { headers: { referer: SINA_REFERER, 'user-agent': USER_AGENT } });
  if (status !== 200) throw new Error('Minute prices HTTP ' + status);
  let rows: unknown;
  if (global) {
    // minLine_1d contains a single exchange session. Its first row has four extra header fields.
    const match = typeof body === 'string' && /_dsh\s*=\s*\((\{[\s\S]*\})\);?\s*$/.exec(body);
    rows = match && JSON.parse(match[1]!).minLine_1d;
  } else {
    rows = parseJsonpArray(body);
  }
  if (!Array.isArray(rows)) throw new Error('Missing minute series');
  const prices = new Map<string, Point>();
  for (const row of rows) {
    if (global && (!Array.isArray(row) || (row.length !== 6 && row.length !== 10))) {
      throw new Error('Invalid global futures minute');
    }
    const p = global ? minute(row.at(-1), row.at(-5)) : minute(row?.d, row?.c);
    prices.set(p.date, p);
  }
  const sorted = [...prices.values()].sort((a, b) => a.date.localeCompare(b.date));
  return global ? sorted : latest(sorted, symbol === 'USDCNY');
}

async function bars(port: EgressPort, symbol: string, timeframe: '1m' | '1d') {
  const result = await stock.fetch({
    series: { venue: 'sina.cn', family: 'stock', symbol, timeframe }, limit: timeframe === '1m' ? 300 : 120,
  }, port);
  return result.bars;
}

async function mainland(port: EgressPort, symbol: string, turnover = false) {
  const rows = await bars(port, symbol, '1m');
  const points = latest(rows.map(bar => ({
    date: new Date(bar.eventTime + 8 * 3600_000).toISOString().slice(0, 16).replace('T', ' '),
    value: turnover ? bar.amount ?? NaN : bar.close,
  })));
  if (turnover) {
    let total = 0;
    for (const p of points) {
      if (!Number.isFinite(p.value) || p.value < 0) throw new Error('Missing minute turnover');
      total += p.value;
      p.value = total;
    }
  }
  return points;
}

async function minutePrices(port: EgressPort, symbol: string) {
  if (symbol === 'turnover') {
    // Sina's 399001 minute amounts cover the constituent sample. 399106 covers the Shenzhen market.
    const [sh, sz] = await Promise.all([mainland(port, 'sh000001', true), mainland(port, 'sz399106', true)]);
    const amounts = new Map(sz.map(p => [p.date, p.value]));
    return sh.filter(p => amounts.has(p.date)).map(p => ({ date: p.date, value: p.value + amounts.get(p.date)! }));
  }
  const code = securities.get(symbol);
  return code ? mainland(port, code) : derivatives(port, symbol);
}

const minutes: DatasetProvider = {
  id: 'sina:signal-minutes',
  title: { zh: '大盘指标分时', en: 'Market indicators by minute' },
  params: { symbol: { type: 'string', enum: symbols } },
  minIntervalMs: 60_000, cacheTtlMs: 60_000,
  async read({ params, port }) {
    const symbol = params.symbol;
    if (typeof symbol !== 'string' || !symbols.includes(symbol)) {
      throw Object.assign(new Error('Unknown minute series'), { code: 'bad-args' });
    }
    const points = await minutePrices(port, symbol);
    if (!points.length) throw new Error('No common session or missing minute prices');
    return { symbol, points };
  },
};

const reverseRepo: DatasetProvider = {
  id: 'sina:reverse-repo-closes',
  title: { zh: '隔夜国债逆回购日线', en: 'Overnight reverse repo daily closes' },
  minIntervalMs: 3_600_000, cacheTtlMs: 3_600_000,
  async read({ port }) {
    const rows = await bars(port, securities.get('GC001')!, '1d');
    if (!rows.length) throw new Error('Missing reverse repo closes');
    return { symbol: 'GC001', points: rows.map(bar => ({
      date: new Date(bar.eventTime).toISOString().slice(0, 10), close: bar.close,
    })) };
  },
};

// These datasets share a per-origin budget, including both legs of turnover. Never queue a stale selection.
export function signalPrices(now = Date.now): DatasetProvider[] {
  const budgets = new Map<string, { starts: number[]; active: number; until: number }>();
  return [futuresCloses, minutes, reverseRepo].map(provider => ({
    ...provider,
    classifyError: error => error instanceof Error && error.message.includes('HTTP 429') ? 'rate-limited' : undefined,
    read(ctx) {
      const fetchJson: EgressPort['fetchJson'] = async (url, init) => {
        ctx.signal.throwIfAborted();
        const origin = new URL(url).origin;
        const budget = budgets.get(origin) ?? { starts: [], active: 0, until: 0 };
        budgets.set(origin, budget);
        const at = now();
        budget.starts = budget.starts.filter(t => t > at - 5000);
        if (at < budget.until || budget.active >= 5 || budget.starts.length >= 8) {
          throw Object.assign(new Error('Signal prices HTTP 429'), { code: 'rate-limited' });
        }
        budget.starts.push(at);
        budget.active++;
        try {
          const response = await ctx.port.fetchJson(url, init);
          if (response.status === 429) budget.until = now() + 60_000;
          ctx.signal.throwIfAborted();
          return response;
        } finally {
          budget.active--;
        }
      };
      return provider.read({ ...ctx, port: { ...ctx.port, fetchJson } });
    },
  }));
}
