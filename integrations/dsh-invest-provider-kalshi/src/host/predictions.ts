/** Kalshi 的一个 ticker 只代表 YES。保留合约副标题以区分同一问题下的行权价。 */
import type { DatasetProvider } from 'dsh-invest';
import { PLUGIN_NAME } from '../shared/descriptor.ts';
import { fetchActiveMarkets } from './catalog.ts';
import { priceOf } from './quote.ts';

export const predictions: DatasetProvider = {
  id: 'kalshi:predictions',
  plugin: PLUGIN_NAME,
  title: { zh: 'Kalshi 活跃合约', en: 'Active Kalshi contracts' },
  minIntervalMs: 60_000,
  async read({ port }) {
    const markets = await fetchActiveMarkets(port, { pages: 1 });
    const rows = markets.flatMap((market) => {
      const { ticker, title, yesSubTitle, closeTime, volume24h } = market;
      const question = title ?? yesSubTitle;
      const price = priceOf(market);
      if (!question || price === undefined || price < 0 || price > 1) return [];
      const endsAt = Date.parse(closeTime ?? '');
      return [{
        id: ticker, question,
        outcomes: [{ ticker, label: yesSubTitle && yesSubTitle !== question ? yesSubTitle : 'Yes', price }],
        ...(Number.isFinite(endsAt) ? { endsAt } : {}),
        ...(volume24h !== undefined && volume24h >= 0 ? { volume: volume24h } : {}),
      }];
    });
    return { rows };
  },
};
