import { isAssetClass } from '../../../shared/market/ids.ts';
import { hostVenueInfo } from '../../chart/host-provider.ts';
import { marketIdentityIn } from '../../chart/venue-market.ts';
import type { SymbolSearchEntry } from '../../components/symbol-search-panel.tsx';
import { sameDetailTarget } from '../target.ts';
import type { DetailContext, InstrumentDetailTarget } from '../types.ts';

/** 已在翻页序列里的标的直接跳转，序列外的标的临时占用当前位置。 */
export function detailSelectionOf(ctx: DetailContext, row: SymbolSearchEntry) {
  const identity = marketIdentityIn(hostVenueInfo(row.venue), row.market);
  const assetClass = row.sourceAssetClass ?? row.type;
  const target: InstrumentDetailTarget = {
    venue: row.venue, ticker: row.ticker, name: row.name ?? row.ticker,
    ...(row.market ? { market: row.market } : {}),
    ...(identity ? { family: identity.family } : {}),
    ...(isAssetClass(assetClass) ? { assetClass } : {}),
  };
  const symbols = ctx.symbols.some((item) => sameDetailTarget(item, target))
    ? ctx.symbols
    : ctx.symbols.map((item) => sameDetailTarget(item, ctx.target) ? target : item);
  return { target, symbols };
}
