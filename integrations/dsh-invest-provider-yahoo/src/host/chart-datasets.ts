import type { DatasetProvider, DatasetReadContext } from 'dsh-invest';
import { PLUGIN_NAME } from '../shared/descriptor.ts';
import { barsOf, chartResult, classifyYahooError, dayOf, numberOf, readYahoo, record, YahooError } from './parse.ts';
import { datasetSymbol } from './symbol.ts';
import { chartUrl } from './url.ts';

const ranges = ['1mo', '3mo', '6mo', '1y', '2y', '5y', '10y'];
const types = ['all', 'dividend', 'split', 'capitalGain'];
const symbolParam = { type: 'string', description: 'Yahoo symbol, e.g. AAPL, 0700.HK or ^GSPC' };
const historyParams = { symbol: symbolParam, range: { type: 'string', enum: ranges, default: '1y' } };
const common = { plugin: PLUGIN_NAME, classifyError: classifyYahooError };
const daily = { ...common, minIntervalMs: 3600_000, cacheTtlMs: 3600_000 };
const latest = { ...common, params: { symbol: symbolParam }, minIntervalMs: 60_000, cacheTtlMs: 60_000 };

function choice(value: unknown, allowed: string[], fallback: string): string {
  if (value === undefined) return fallback;
  if (typeof value === 'string' && allowed.includes(value)) return value;
  throw Object.assign(new Error('Expected ' + allowed.join(', ')), { code: 'bad-args' });
}

async function chart(ctx: DatasetReadContext, mode: 'history' | 'info' | 'extended') {
  const symbol = datasetSymbol(ctx.params.symbol);
  if (!symbol) throw Object.assign(new Error('Invalid Yahoo symbol'), { code: 'bad-args' });
  const extended = mode === 'extended';
  const range = mode === 'history' ? choice(ctx.params.range, ranges, '1y') : extended ? '5d' : '1d';
  ctx.signal?.throwIfAborted();
  const body = await readYahoo(ctx.port, chartUrl({
    symbol, range, timeframe: extended ? '5m' : '1d', extended, capitalGains: mode === 'history',
  }));
  ctx.signal?.throwIfAborted();
  const result = chartResult(body);
  if (!result) throw new YahooError('Yahoo has no data for ' + symbol, 'not-covered');
  const meta = result.meta;
  if (!record(meta) || meta.symbol !== symbol) throw new YahooError('Unexpected Yahoo symbol', 'upstream-error');
  const identity = {
    symbol, currency: text(meta.currency), timezone: text(meta.exchangeTimezoneName),
  };
  return { body, result, identity, meta };
}

function text(value: unknown) {
  return typeof value === 'string' && value.length ? value : undefined;
}

function millis(seconds: unknown) {
  return typeof seconds === 'number' && Number.isInteger(seconds) && Math.abs(seconds) < 1e11
    ? seconds * 1000 : undefined;
}

export const corporateActions: DatasetProvider = {
  ...daily, id: 'yahoo:corporate-actions',
  title: { zh: '分红、拆股与资本利得分配', en: 'Dividends, splits and capital gains distributions' },
  params: { ...historyParams, type: { type: 'string', enum: types, default: 'all' } },
  async read(ctx) {
    const filter = choice(ctx.params.type, types, 'all');
    const { result, identity, meta } = await chart(ctx, 'history');
    const events = record(result.events) ? result.events : {};
    const localDay = dayOf(meta);
    const actions = [];
    for (const [key, type] of [['dividends', 'dividend'], ['splits', 'split'], ['capitalGains', 'capitalGain']] as const) {
      const group = events[key];
      if (!record(group) || (filter !== 'all' && type !== filter)) continue;
      for (const event of Object.values(group)) {
        if (!record(event)) continue;
        const timestamp = millis(event.date);
        if (timestamp === undefined) continue;
        const date = new Date(localDay(timestamp)).toISOString().slice(0, 10);
        if (type === 'split') {
          const numerator = numberOf(event.numerator);
          const denominator = numberOf(event.denominator);
          if (numerator && numerator > 0 && denominator && denominator > 0)
            actions.push({ type, timestamp, date, numerator, denominator });
        } else {
          const amount = numberOf(event.amount);
          if (amount !== undefined && amount >= 0) actions.push({ type, timestamp, date, amount, currency: text(event.currency) });
        }
      }
    }
    return { ...identity, actions: actions.sort((a, b) => a.timestamp - b.timestamp) };
  },
};

export const adjustedCloses: DatasetProvider = {
  ...daily, id: 'yahoo:adjusted-closes',
  title: { zh: '日收盘价与复权收盘价', en: 'Daily close and adjusted close' },
  params: historyParams,
  async read(ctx) {
    const { result, identity, meta } = await chart(ctx, 'history');
    const indicators = record(result.indicators) ? result.indicators : {};
    const closes: unknown = Array.isArray(indicators.quote) && indicators.quote[0]?.close;
    const adjusted: unknown = Array.isArray(indicators.adjclose) && indicators.adjclose[0]?.adjclose;
    if (!Array.isArray(adjusted)) throw new YahooError('No adjusted prices', 'not-covered');
    if (!Array.isArray(result.timestamp) || !Array.isArray(closes)) throw new Error('Invalid Yahoo daily series');
    const localDay = dayOf(meta);
    const prices = new Map<number, { eventTime: number; close: number; adjustedClose: number }>();
    for (const [index, t] of result.timestamp.entries()) {
      const timestamp = millis(t);
      const close = numberOf(closes[index]);
      const adjustedClose = numberOf(adjusted[index]);
      if (timestamp === undefined || close === undefined || adjustedClose === undefined) continue;
      const eventTime = localDay(timestamp);
      prices.set(eventTime, { eventTime, close, adjustedClose });
    }
    return { ...identity, prices: [...prices.values()].sort((a, b) => a.eventTime - b.eventTime) };
  },
};

function periods(source: unknown) {
  const sessions = [];
  if (!record(source)) return [];
  for (const phase of ['pre', 'regular', 'post'] as const) {
    const rows = source[phase];
    for (const row of Array.isArray(rows) ? rows.flat() : [rows]) {
      if (!record(row)) continue;
      const start = millis(row.start);
      const end = millis(row.end);
      if (start !== undefined && end !== undefined && start < end) sessions.push({ phase, start, end });
    }
  }
  return sessions.sort((a, b) => a.start - b.start);
}

export const marketInfo: DatasetProvider = {
  ...latest, id: 'yahoo:market-info',
  title: { zh: '标的信息、交易时段与 52 周区间', en: 'Instrument, trading hours and 52-week range' },
  async read(ctx) {
    const { meta, identity } = await chart(ctx, 'info');
    return {
      ...identity, name: text(meta.longName) ?? text(meta.shortName), exchange: text(meta.fullExchangeName) ?? text(meta.exchangeName),
      instrumentType: text(meta.instrumentType), firstTradeTime: millis(meta.firstTradeDate),
      price: numberOf(meta.regularMarketPrice), timestamp: millis(meta.regularMarketTime),
      yearHigh: numberOf(meta.fiftyTwoWeekHigh), yearLow: numberOf(meta.fiftyTwoWeekLow),
      hasExtendedHours: meta.hasPrePostMarketData === true, sessions: periods(meta.currentTradingPeriod),
    };
  },
};

export const extendedHours: DatasetProvider = {
  ...latest, id: 'yahoo:extended-hours',
  title: { zh: '近五个交易日盘前盘后 5 分钟线', en: 'Pre- and post-market 5m bars over five trading days' },
  async read(ctx) {
    const { body, meta, identity } = await chart(ctx, 'extended');
    const sessions = periods(meta.tradingPeriods).filter((s) => s.phase !== 'regular');
    if (!sessions.length) throw new YahooError('No extended sessions', 'not-covered');
    const bars = barsOf(body, '5m').flatMap((bar) => {
      const session = sessions.find((s) => bar.eventTime >= s.start && bar.eventTime < s.end);
      return session ? [{ ...bar, phase: session.phase }] : [];
    });
    return { ...identity, bars };
  },
};
