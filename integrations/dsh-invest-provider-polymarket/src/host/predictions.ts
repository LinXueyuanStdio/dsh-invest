/** 行情页只读成交额靠前的一页，避免为几张卡遍历整个事件目录。 */
import type { DatasetProvider } from 'dsh-invest';
import { PLUGIN_NAME } from '../shared/descriptor.ts';
import { errorOfStatus, PolymarketError } from './errors.ts';
import { finiteNumberOf, parseGammaMarket, rowsOfMarket } from './parse.ts';
import { marketListUrl } from './urls.ts';

export const predictions: DatasetProvider = {
  id: 'polymarket:predictions',
  plugin: PLUGIN_NAME,
  title: { zh: 'Polymarket 活跃市场', en: 'Active Polymarket markets' },
  minIntervalMs: 60_000,
  async read({ port }) {
    const url = new URL(marketListUrl(0, undefined, 'volume24hr'));
    url.searchParams.set('include_tag', 'true');
    const response = await port.fetchJson(url.href);
    if (response.status !== 200) throw errorOfStatus(response.status, 'gamma /markets');
    if (!Array.isArray(response.body)) throw new PolymarketError('upstream-error', 'Invalid Gamma markets');
    const rows = [];
    const seen = new Set<string>();
    let recognized = false;
    for (const entry of response.body) {
      const market = parseGammaMarket(entry);
      if (!market) continue;
      recognized = true;
      if (market.active === false) continue;
      const quotes = rowsOfMarket(market, 128);
      const first = quotes[0];
      if (!first || seen.has(first.marketId)) continue;
      const delta = finiteNumberOf(market.oneDayPriceChange);
      const outcomes = quotes.flatMap(({ ticker, outcome, price, outcomeIndex }) => {
        if (price === undefined || price < 0 || price > 1) return [];
        return [{
          ticker, label: outcome, price,
          // Gamma 只给首个结果的绝对价格变化，不能套给其它结果。
          ...(outcomeIndex === 0 && delta !== undefined && Math.abs(delta) <= 1 ? { delta } : {}),
        }];
      });
      if (!outcomes.length) continue;
      seen.add(first.marketId);
      const endsAt = Date.parse(first.endDate ?? '');
      const topics = Array.isArray(market.tags) ? market.tags.flatMap(tag =>
        typeof tag?.slug === 'string' && tag.slug.trim() ? [tag.slug.trim()] : []) : [];
      rows.push({
        ...(topics.length ? { topics } : {}),
        id: first.marketId, question: first.question, outcomes,
        ...(Number.isFinite(endsAt) ? { endsAt } : {}),
        ...(first.quoteVolume !== undefined && first.quoteVolume >= 0 ? { volume: first.quoteVolume } : {}),
      });
    }
    if (response.body.length > 0 && !recognized) {
      throw new PolymarketError('upstream-error', 'Gamma markets missing market IDs');
    }
    return { rows };
  },
};
