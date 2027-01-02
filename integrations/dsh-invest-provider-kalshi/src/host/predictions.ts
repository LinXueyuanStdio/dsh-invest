/** Kalshi 的一个 ticker 只代表 YES。保留合约副标题以区分同一问题下的行权价。 */
import type { DatasetProvider } from 'dsh-invest';
import { PLUGIN_NAME } from '../shared/descriptor.ts';
import { readActivePage } from './catalog.ts';
import { KalshiError } from './errors.ts';
import { priceOf } from './quote.ts';

// /markets 不带事件分类。只按明确的系列代码归类，避免逐条请求 /events。
function seriesTopic(eventTicker?: string) {
  const series = eventTicker?.split('-')[0] ?? '';
  if (/^KX(?:NBA|WNBA|NFL|MLB|NHL|EFOOTBALL|ESOCCER|EBASKETBALL|DOTA2|THAIL1|VLEAGUE1|IDNSL)/u.test(series)) return 'sports';
  if (/^KX(?:BTC|ETH|SOL)(?:D|15M|MAXH?|MINH?)?$/u.test(series)) return 'crypto';
  if (/^KXTEMP[A-Z]+$/u.test(series)) return 'weather';
  return undefined;
}

export const predictions: DatasetProvider = {
  id: 'kalshi:predictions',
  plugin: PLUGIN_NAME,
  title: { zh: 'Kalshi 活跃合约', en: 'Active Kalshi contracts' },
  minIntervalMs: 60_000,
  async read({ port, params }) {
    const cursor = params['cursor'];
    if (cursor !== undefined && (typeof cursor !== 'string' || !cursor.trim() || cursor.length > 1024)) {
      throw new KalshiError('bad-args', 'Invalid market cursor');
    }
    const { markets, cursor: next } = await readActivePage(port, cursor);
    const seen = new Set<string>();
    const rows = markets.flatMap((market) => {
      const { ticker, title, yesSubTitle, closeTime, volume24h } = market;
      const question = title ?? yesSubTitle;
      const price = priceOf(market);
      if (!question || price === undefined || price < 0 || price > 1) return [];
      if (seen.has(ticker)) return [];
      seen.add(ticker);
      const topic = seriesTopic(market.eventTicker);
      const endsAt = Date.parse(closeTime ?? '');
      return [{
        id: ticker, question,
        ...(topic ? { topics: [topic] } : {}),
        outcomes: [{ ticker, label: yesSubTitle && yesSubTitle !== question ? yesSubTitle : 'Yes', price }],
        ...(Number.isFinite(endsAt) ? { endsAt } : {}),
        ...(volume24h !== undefined && volume24h >= 0 ? { volume: volume24h } : {}),
      }];
    });
    return { rows, ...(next && next !== cursor ? { nextCursor: next } : {}) };
  },
};
