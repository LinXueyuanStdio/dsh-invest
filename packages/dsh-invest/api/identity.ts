// 1.0.0 对外导出。只做编译检查，不生成运行时代码。
export {
  EXECUTION_MODES, MARKET_FAMILIES, ashareExchangeOf, ashareTickerOf, convertibleExchangeOf,
  executorIdOf, fundExchangeOf, fundIsT0, instrumentKeyOf, instrumentRefKey, instrumentSymbolOf,
  isExecutionMode, marketKey, marketKeyOf, marketOfKey, parseInstrument, parseInstrumentRef,
  servedMarketTypeOf, splitTickerMarket, velaSymbolOf, venueId,
} from 'dsh-invest/identity';
export type {
  Adjust, ContractSpec, InstrumentParts, InstrumentRef, MarketFamily, MarketIdentity, MarketKey,
  SeriesKey, SeriesKind, VenueId,
} from 'dsh-invest/identity';
