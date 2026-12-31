import type { DatasetProvider } from 'dsh-invest';
import { sinaFuturesHistoryFacet } from './futures-history.ts';

const history = sinaFuturesHistoryFacet();
const contracts = ['a50', 'ym', 't', 'ts'];

// Reuse the venue's symbol map, parser and egress port. No separate HTTP client.
export const futuresCloses: DatasetProvider = {
  id: 'sina:futures-closes', plugin: 'dsh-invest-provider-sina',
  title: { zh: '股指与国债期货日收盘价', en: 'Equity and Treasury futures daily closes' },
  params: { symbol: { type: 'string', enum: contracts } },
  minIntervalMs: 3_600_000, cacheTtlMs: 3_600_000,
  classifyError: error => error instanceof Error && /HTTP 429/.test(error.message) ? 'rate-limited' : undefined,
  async read({ params, port, signal }) {
    const symbol = params.symbol;
    if (typeof symbol !== 'string' || !contracts.includes(symbol)) {
      throw Object.assign(new Error('Unknown futures contract'), { code: 'bad-args' });
    }
    signal.throwIfAborted();
    const { bars } = await history.fetch({
      series: { venue: 'sina.futures', family: 'stock', symbol, timeframe: '1d' }, limit: 270,
    }, port);
    signal.throwIfAborted();
    return { symbol, points: bars.map(bar => ({
      date: new Date(bar.eventTime).toISOString().slice(0, 10), close: bar.close,
    })) };
  },
};
