import type { DatasetProvider } from 'dsh-invest';
import { FUTURES_BASE } from '../shared/descriptor.ts';

function queryOf(params: unknown) {
  if (!params || typeof params !== 'object') return;
  const { exchange, kind, interval, symbol, limit } = params as Record<string, unknown>;
  if (exchange !== 'Binance' || kind !== 'global-account' || interval !== '1d'
    || typeof symbol !== 'string' || !/^[A-Z0-9]{2,15}USDT$/u.test(symbol)
    || typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 30) return;
  return { exchange, kind, interval, symbol, limit };
}

export const supportsRatio = (params: unknown) => !!queryOf(params);

function numeric(value: unknown) {
  return typeof value === 'string' && value.trim() ? Number(value) : typeof value === 'number' ? value : NaN;
}

/** Binance USDⓈ-M /futures/data/globalLongShortAccountRatio，账户占比是小数。 */
export const longShort: DatasetProvider = {
  id: 'binance:long-short',
  title: { zh: '币安合约多空人数比', en: 'Binance futures long/short account ratio' },
  description: { zh: 'USDT 永续合约全市场账户日线，最近 30 天内', en: 'Daily USDT perpetual account ratios over the last 30 days' },
  minIntervalMs: 300_000,
  cacheTtlMs: 300_000,
  classifyError: error => (error as { code?: string })?.code === 'rate-limited' ? 'rate-limited' : undefined,
  async read({ port, params }) {
    const query = queryOf(params);
    if (!query) throw Object.assign(new Error('Unsupported ratio query'), { code: 'bad-args' });
    const search = new URLSearchParams({ symbol: query.symbol, period: query.interval, limit: String(query.limit) });
    const { status, body } = await port.fetchJson(FUTURES_BASE + '/futures/data/globalLongShortAccountRatio?' + search);
    if (status === 429) throw Object.assign(new Error('Binance HTTP 429'), { code: 'rate-limited' });
    if (status !== 200 || !Array.isArray(body)) throw new Error('Invalid Binance account ratios');
    const points = body.flatMap(row => {
      if (row?.symbol !== query.symbol) return [];
      const time = numeric(row.timestamp);
      const long = numeric(row.longAccount);
      const short = numeric(row.shortAccount);
      const ratio = numeric(row.longShortRatio);
      if (!Number.isSafeInteger(time) || time <= 0 || !Number.isFinite(ratio) || ratio < 0
        || !(long >= 0 && long <= 1 && short >= 0 && short <= 1)) return [];
      return [{ time, longPercent: long * 100, shortPercent: short * 100, ratio }];
    }).sort((a, b) => a.time - b.time);
    if (!points.length) throw new Error('No valid Binance account ratios');
    return { ...query, points };
  },
};
