/**
 * 新浪期货的 manifest：一个身份 + 静态目录 + 一条 history 切面。
 *
 * 行情快照（`sina:futures` / `sina:metals`）与 K 线是**两套身份**：
 * 快照没有标的与周期轴，塞进 venue 会把「一张表」写成「N 条序列」。所以这里只
 * 注册 K 线与它的静态目录 —— 没有盘口、没有快照。目录就是已认过的连续合约表，
 * 不额外请求上游；否则标的搜索里这一页永远是空的。
 *
 * 市场家族用 `stock`：连续合约（`AU0` / `GC`）没有到期日，而 `future` 家族的
 * `MarketDecl` 必须带 `ContractSpec`（expiry）。把连续合约写成 `future` 只能编
 * 一个假到期日；`assetClass: 'future'` 才是给界面看的正确分类。
 *
 * @module dsh-invest-provider-sina/shared/manifest
 */

import type { VenueManifest } from 'dsh-invest';
import { sinaFuturesCatalogFacet } from '../host/futures-catalog.ts';
import { sinaFuturesHistoryFacet } from '../host/futures-history.ts';
import { createSinaStream } from '../host/stream.ts';
import { createSinaQuoteFacet } from '../host/datasets.ts';
import { sinaFuturesAccepts } from './futures.ts';

/** venue id；行情页的详情 target 用它。 */
export const SINA_FUTURES_VENUE = 'sina.futures';

/** 新浪期货的注册项。 */
export function sinaManifests(): readonly VenueManifest[] {
  return [{
    id: SINA_FUTURES_VENUE,
    display: { zh: '新浪期货', en: 'Sina futures' },
    description: {
      zh: '中金所 / 国内商品连续合约与纽约、伦敦、新加坡外盘期货的日线（周/月由日线聚合）',
      en: 'Daily candles for CFFEX / domestic continuous contracts and overseas futures; weekly and monthly are aggregated',
    },
    assetClass: 'future',
    marketType: 'future',
    // 腾讯 10、东财 20 起：期货排在它们之后，设置页不抢前面几行。
    order: 40,
    markets: [{
      family: 'stock',
      display: { zh: '期货连续合约', en: 'Futures continuous contracts' },
      symbols: { matches: (ticker: string) => sinaFuturesAccepts(ticker) },
    }],
    facets: {
      catalog: sinaFuturesCatalogFacet(),
      history: sinaFuturesHistoryFacet(),
      stream: createSinaStream(),
      quote: createSinaQuoteFacet(),
    },
  }];
}
