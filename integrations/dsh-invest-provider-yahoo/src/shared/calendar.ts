import data from './holidays.json' with { type: 'json' };

export const CN_MARKET_HOLIDAYS: readonly string[] = Object.values(data).flat().sort();

// 以下市场只收 2027 年工作日全天休市。提前收盘和推迟开盘的日期仍有日线。
// Euronext 现金市场与 BME 同日休市。Xetra 在平安夜和除夕也休市。
// https://www.euronext.com/en/trading/trading-hours-holidays
// https://www.bolsasymercados.es/es/bme-exchange/negociar/calendario-del-mercado.html
// https://cashmarket.deutsche-boerse.com/cash-en/trading/trading-calendar-and-trading-hours
export const EURONEXT_HOLIDAYS = ['2027-01-01', '2027-03-26', '2027-03-29'] as const;
export const XETRA_HOLIDAYS = [...EURONEXT_HOLIDAYS, '2027-12-24', '2027-12-31'] as const;

// https://www.londonstockexchange.com/en/resources/markets-products/business-days
export const LSE_HOLIDAYS = [
  '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31',
  '2027-08-30', '2027-12-27', '2027-12-28',
] as const;

// https://www.tsx.com/en/trading/calendars-and-trading-hours/calendar
export const TSX_HOLIDAYS = [
  '2027-01-01', '2027-02-15', '2027-03-26', '2027-05-24', '2027-07-01',
  '2027-08-02', '2027-09-06', '2027-10-11', '2027-12-27', '2027-12-28',
] as const;

// https://www.asx.com.au/markets/market-resources/trading-hours-calendar/cash-market-trading-hours/trading-calendar
export const ASX_HOLIDAYS = [
  '2027-01-01', '2027-01-26', '2027-03-26', '2027-03-29', '2027-06-14', '2027-12-27', '2027-12-28',
] as const;

// B3 Ofício Circular 057/2026-VNC，2 月 10 日延后开盘。
export const B3_HOLIDAYS = [
  '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-26', '2027-04-21', '2027-05-27',
  '2027-09-07', '2027-10-12', '2027-11-02', '2027-11-15', '2027-12-24', '2027-12-31',
] as const;

// https://www.six-group.com/dam/download/the-swiss-stock-exchange/trading/trading-provisions/regulation/trading-guides/trading-calendar-2027.pdf
export const SIX_HOLIDAYS = [
  '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-06', '2027-05-17', '2027-12-24', '2027-12-31',
] as const;
