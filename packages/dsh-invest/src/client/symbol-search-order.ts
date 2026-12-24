/**
 * 客户端仍从这里读标的搜索的身份/排序判据；算法在 shared 里，host 边也用它。
 *
 * @module dsh-invest/client/symbol-search-order
 */

export {
  MARKET_ORDER,
  compareSymbolSearchRows,
  foldSearchText,
  majorRankOfBase,
  matchTierOf,
  quoteRankOf,
  type MarketOrderKey,
  type SymbolOrderEntry,
  type SymbolOrderRow,
} from '../shared/invest/symbol-search.ts';
