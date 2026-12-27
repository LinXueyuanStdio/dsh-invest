export const PLUGIN = 'dsh-invest-provider-baostock';
export const CALENDAR = 'baostock:trade-dates';
export const HEAT = 'baostock:a-share-heat';
export const BREADTH = 'baostock:market-breadth';
export const CONSTITUENTS = 'baostock:index-constituents';
export const PROFIT = 'baostock:profit';
export const DIVIDEND = 'baostock:dividend';
export const VALUATION = 'baostock:daily-basic';
export const INDEX_METHODS = {
  '000300': 'query_hs300_stocks',
  '000016': 'query_sz50_stocks',
  '000905': 'query_zz500_stocks',
} as const;
