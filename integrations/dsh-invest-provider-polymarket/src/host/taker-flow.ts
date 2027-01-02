import type { DatasetProvider } from 'dsh-invest';
import { DATA_API_BASE, PLUGIN_NAME } from '../shared/descriptor.ts';
import { classifyPolymarketError, errorOfStatus, PolymarketError } from './errors.ts';

const LIMIT = 500;

// 每笔只取吃单方。不同结果的买单方向可能相反，买卖差额不能解释为资金净流入。
export const takerFlow: DatasetProvider = {
  id: 'polymarket:taker-flow',
  plugin: PLUGIN_NAME,
  title: { zh: 'Polymarket 主动成交', en: 'Polymarket taker flow' },
  minIntervalMs: 60_000,
  cacheTtlMs: 30_000,
  classifyError: classifyPolymarketError,
  async read({ params, port, signal }) {
    if (Object.keys(params).length) throw new PolymarketError('bad-args', 'Unexpected trade filters');
    signal.throwIfAborted();
    const url = new URL('/v2/trades', DATA_API_BASE);
    url.searchParams.set('taker_only', 'true');
    url.searchParams.set('limit', String(LIMIT));
    const { status, body } = await port.fetchJson(url.href);
    if (status !== 200) throw errorOfStatus(status, 'data /v2/trades');
    const trades = body && typeof body === 'object' && 'data' in body ? body.data : undefined;
    if (!Array.isArray(trades) || trades.length > LIMIT) {
      throw new PolymarketError('upstream-error', 'Invalid trades page');
    }
    if (!trades.length) return { count: 0 };
    let buy = 0, sell = 0, start = Infinity, end = 0;
    for (const trade of trades) {
      const { side, price, size, timestamp } = trade ?? {};
      if ((side !== 'BUY' && side !== 'SELL') || !Number.isFinite(price) || price < 0 || price > 1
        || !Number.isFinite(size) || size <= 0 || !Number.isInteger(timestamp) || timestamp <= 0 || timestamp > 8.64e12) {
        throw new PolymarketError('upstream-error', 'Invalid trade');
      }
      if (side === 'BUY') buy += price * size;
      else sell += price * size;
      start = Math.min(start, timestamp * 1000);
      end = Math.max(end, timestamp * 1000);
    }
    if (!Number.isFinite(buy + sell)) throw new PolymarketError('upstream-error', 'Invalid trade amount');
    return { count: trades.length, buy, sell, start, end };
  },
};
