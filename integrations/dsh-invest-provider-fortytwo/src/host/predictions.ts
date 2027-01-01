/** 结果代币按 USDT 报价，不归一化为概率。 */
import type { DatasetProvider } from 'dsh-invest';
import { PLUGIN_NAME } from '../shared/descriptor.ts';
import { FortyTwoError } from './errors.ts';
import { readLivePage } from './catalog.ts';
import { parseTicker, tickerOf } from './ticker.ts';

export const predictions: DatasetProvider = {
  id: 'fortytwo:predictions',
  plugin: PLUGIN_NAME,
  title: { zh: '42.space 活跃市场', en: 'Active 42.space markets' },
  minIntervalMs: 60_000,
  async read({ port, params }) {
    const cursor = params['cursor'];
    if (cursor !== undefined && (typeof cursor !== 'string' || !/^[1-9]\d{0,14}$/u.test(cursor))) {
      throw new FortyTwoError('bad-args', 'Invalid market offset');
    }
    const offset = Number(cursor ?? 0);
    const { markets, hasMore, rawCount } = await readLivePage(port, offset);
    const rows = [];
    const seen = new Set<string>();
    for (const market of markets) {
      const { address, title, endDate, volume } = market;
      if (market.status !== 'live' || seen.has(address)) continue;
      const outcomes = market.outcomes.flatMap(({ name, tokenId, price }) => {
        const ticker = tickerOf(address, tokenId);
        return price === undefined || price < 0 || !parseTicker(ticker) ? [] : [{ ticker, label: name, price }];
      });
      if (!outcomes.length) continue;
      seen.add(address);
      const endsAt = Date.parse(endDate ?? '');
      rows.push({
        id: address, question: title, outcomes,
        ...(market.categories ? { topics: market.categories } : {}),
        ...(Number.isFinite(endsAt) ? { endsAt } : {}),
        ...(volume !== undefined && volume >= 0 ? { volume } : {}),
      });
    }
    return { rows, ...(hasMore && rawCount ? { nextCursor: String(offset + rawCount) } : {}) };
  },
};
