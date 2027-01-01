/** 概览和平台页共享首屏，后续每个游标对应独立场景参数。 */
import type { DatasetProvider } from 'dsh-invest';
import { PLUGIN_NAME } from '../shared/descriptor.ts';
import { errorOfStatus, PolymarketError } from './errors.ts';
import { finiteNumberOf, parseGammaMarket, rowsOfMarket } from './parse.ts';
import { predictionListUrl } from './urls.ts';

export const predictions: DatasetProvider = {
  id: 'polymarket:predictions',
  plugin: PLUGIN_NAME,
  title: { zh: 'Polymarket 活跃市场', en: 'Active Polymarket markets' },
  minIntervalMs: 60_000,
  async read({ port, params }) {
    const cursor = params['cursor'];
    if (cursor !== undefined && (typeof cursor !== 'string' || !cursor.trim() || cursor.length > 1024)) {
      throw new PolymarketError('bad-args', 'Invalid market cursor');
    }
    const { status, body } = await port.fetchJson(predictionListUrl(cursor));
    if (status !== 200) throw errorOfStatus(status, 'gamma /markets/keyset');
    if (!body || typeof body !== 'object' || !('markets' in body) || !Array.isArray(body.markets)) {
      throw new PolymarketError('upstream-error', 'Invalid Gamma markets');
    }
    const next = 'next_cursor' in body ? body.next_cursor : undefined;
    if (next != null && typeof next !== 'string') throw new PolymarketError('upstream-error', 'Invalid Gamma cursor');
    const rows = [];
    const seen = new Set<string>();
    let recognized = false;
    for (const entry of body.markets) {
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
    if (body.markets.length > 0 && !recognized) {
      throw new PolymarketError('upstream-error', 'Gamma markets missing market IDs');
    }
    return { rows, ...(next && next !== cursor ? { nextCursor: next } : {}) };
  },
};
