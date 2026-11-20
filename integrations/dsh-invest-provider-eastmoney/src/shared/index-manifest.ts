/**
 * 指数/板块的 history-only venue。
 *
 * 它们没有 catalog/snapshot/detail：市场页只把它们当 K 线源；详情页的 header
 * 用 quoteHint，tab 用 dataset。这样不会把「一张指数快照」伪装成一条可交易标的。
 *
 * @module dsh-invest-provider-eastmoney/shared/index-manifest
 */

import type { VenueManifest } from 'dsh-invest';
import { eastmoneyIndexHistoryFacet } from '../host/index-history.ts';
import { eastmoneyMarkets } from '../host/facets.ts';

/** 两个只读 venue。 */
export function eastmoneyIndexManifests(): readonly VenueManifest[] {
  const stockMarket = eastmoneyMarkets('eastmoney.sh.stock')[0]!;
  const markets = (matches: (ticker: string) => boolean) => [{
    ...stockMarket,
    symbols: { matches },
  }];
  return [
    {
      id: 'eastmoney.index',
      display: { zh: '东财指数', en: 'Eastmoney index' },
      description: { zh: '指数 K 线（push2his），用于详情页图表', en: 'Index candles from push2his' },
      assetClass: 'index',
      marketType: 'stock',
      defaultMarket: 'stock',
      order: 80,
      markets: markets((ticker) => /^\d{6}$/.test(ticker)),
      facets: { history: eastmoneyIndexHistoryFacet('index') },
    },
    {
      id: 'eastmoney.board',
      display: { zh: '东财板块', en: 'Eastmoney board' },
      description: { zh: '板块 K 线与成员（push2his / slist）', en: 'Board candles and members' },
      // 板块是成分集合，不是个股；用 index 类避免被个股详情模板误匹配。
      assetClass: 'index',
      marketType: 'stock',
      defaultMarket: 'stock',
      order: 81,
      markets: markets((ticker) => /^BK\d{4}$/.test(ticker)),
      facets: { history: eastmoneyIndexHistoryFacet('board') },
    },
  ];
}
