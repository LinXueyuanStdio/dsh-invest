/** 美股的公司行动、卖空数据、财务与派生指标 dataset。 */

import {
  choiceParam,
  DatasetError,
  dateParam,
  integerParam,
  massiveId,
  textParam,
  tickerPath,
  type MassiveDatasetSpec,
} from './factory.ts';

function dates(params: Readonly<Record<string, unknown>>, key: string): Readonly<Record<string, string>> {
  const from = dateParam(params, 'from');
  const to = dateParam(params, 'to');
  return {
    ...(from === undefined ? {} : { [`${key}.gte`]: from }),
    ...(to === undefined ? {} : { [`${key}.lte`]: to }),
  };
}

const DATE_PARAMS = {
  from: { type: 'string', description: '起始日期 YYYY-MM-DD' },
  to: { type: 'string', description: '结束日期 YYYY-MM-DD' },
};

const STATEMENT_TIMEFRAMES = ['annual', 'quarterly', 'trailing_twelve_months'] as const;

/** 财务三表共用的查询：`tickers` 取单只股票，timeframe 缺省 annual。 */
function statementQuery(
  params: Readonly<Record<string, unknown>>,
  sortField: string,
): Readonly<Record<string, string | number | boolean | undefined>> {
  const ticker = textParam(params, 'ticker', { required: true, maxLength: 24 })!.toUpperCase();
  const timeframe = choiceParam(params, 'timeframe', STATEMENT_TIMEFRAMES);
  const fiscalYear = integerParam(params, 'fiscalYear', { min: 1900, max: 2200 });
  const fiscalQuarter = integerParam(params, 'fiscalQuarter', { min: 1, max: 4 });
  return {
    tickers: ticker,
    ...(timeframe === undefined ? {} : { timeframe }),
    ...(fiscalYear === undefined ? {} : { fiscal_year: fiscalYear }),
    ...(fiscalQuarter === undefined ? {} : { fiscal_quarter: fiscalQuarter }),
    limit: integerParam(params, 'limit', { min: 1, max: 5000, fallback: 20 }),
    sort: `${sortField}.desc`,
  };
}

const STATEMENT_PARAMS = {
  ticker: { type: 'string', description: '美股代码，如 AAPL' },
  timeframe: { type: 'string', description: 'annual / quarterly / trailing_twelve_months' },
  fiscalYear: { type: 'number', description: '财年' },
  fiscalQuarter: { type: 'number', description: '财季 1–4' },
  limit: { type: 'number', description: '返回条数（默认 20，最多 5000）' },
};

/** 四个技术指标共用的参数。 */
const INDICATOR_PARAMS = {
  ticker: { type: 'string', description: '美股代码，如 AAPL' },
  timeframe: { type: 'string', description: '1d / 1h / 5m …（默认 1d）' },
  window: { type: 'number', description: '窗口（默认 14）' },
  limit: { type: 'number', description: '返回条数（默认 50，最多 5000）' },
};

const TIMESPAN_OF: Readonly<Record<string, string>> = {
  '1m': 'minute',
  '5m': 'minute',
  '15m': 'minute',
  '30m': 'minute',
  '1h': 'hour',
  '1d': 'day',
  '1w': 'week',
  '1M': 'month',
};

function indicatorQuery(params: Readonly<Record<string, unknown>>, kind: 'sma' | 'ema' | 'rsi' | 'macd'): Readonly<Record<string, string | number | boolean | undefined>> {
  const timeframe = textParam(params, 'timeframe') ?? '1d';
  const timespan = TIMESPAN_OF[timeframe];
  if (timespan === undefined) throw new DatasetError('bad-args', `timeframe 只认 ${Object.keys(TIMESPAN_OF).join(' / ')}`);
  const window = integerParam(params, 'window', { min: 2, max: 1000 });
  return {
    timespan,
    limit: integerParam(params, 'limit', { min: 1, max: 5000, fallback: 50 }),
    order: 'desc',
    series_type: 'close',
    adjusted: true,
    ...(window === undefined ? {} : { window }),
    ...(kind === 'macd' && window !== undefined ? { short_window: window, signal_window: 9, long_window: 26 } : {}),
  };
}

/** 美股公司行动、卖空、财务、指标 dataset。 */
export function stockDatasets(): readonly MassiveDatasetSpec[] {
  return [
    {
      id: massiveId('dividends'),
      title: { zh: '美股分红', en: 'US dividends' },
      description: { zh: '现金分红记录：除息日、发放日、金额与频率', en: 'Cash dividend records: ex-date, pay date, amount and frequency' },
      bucket: 'stocks',
      path: '/stocks/v1/dividends',
      params: {
        ticker: { type: 'string', description: '美股代码，如 AAPL' },
        ...DATE_PARAMS,
        limit: { type: 'number', description: '返回条数（默认 50，最多 5000）' },
      },
      query: (params) => ({
        ...(textParam(params, 'ticker', { maxLength: 24 }) === undefined
          ? {}
          : { ticker: textParam(params, 'ticker', { maxLength: 24 })!.toUpperCase() }),
        ...dates(params, 'ex_dividend_date'),
        limit: integerParam(params, 'limit', { min: 1, max: 5000, fallback: 50 }),
        sort: 'ex_dividend_date.desc',
      }),
    },
    {
      id: massiveId('splits'),
      title: { zh: '美股拆股', en: 'US splits' },
      description: { zh: '拆股与合股事件：执行日、拆分比例与调整因子', en: 'Split and reverse-split events: execution date, ratio and adjustment factor' },
      bucket: 'stocks',
      path: '/stocks/v1/splits',
      params: {
        ticker: { type: 'string', description: '美股代码，如 AAPL' },
        ...DATE_PARAMS,
        limit: { type: 'number', description: '返回条数（默认 50，最多 5000）' },
      },
      query: (params) => ({
        ...(textParam(params, 'ticker', { maxLength: 24 }) === undefined
          ? {}
          : { ticker: textParam(params, 'ticker', { maxLength: 24 })!.toUpperCase() }),
        ...dates(params, 'execution_date'),
        limit: integerParam(params, 'limit', { min: 1, max: 5000, fallback: 50 }),
        sort: 'execution_date.desc',
      }),
    },
    {
      id: massiveId('short-interest'),
      title: { zh: '美股空头持仓', en: 'US short interest' },
      description: { zh: 'FINRA 双周空头持仓、平均日成交与覆盖天数', en: 'FINRA biweekly short interest with average daily volume and days to cover' },
      bucket: 'stocks',
      path: '/stocks/v1/short-interest',
      params: {
        ticker: { type: 'string', description: '美股代码，如 AAPL' },
        ...DATE_PARAMS,
        limit: { type: 'number', description: '返回条数（默认 50，最多 5000）' },
      },
      query: (params) => ({
        ...(textParam(params, 'ticker', { maxLength: 24 }) === undefined
          ? {}
          : { ticker: textParam(params, 'ticker', { maxLength: 24 })!.toUpperCase() }),
        ...dates(params, 'settlement_date'),
        limit: integerParam(params, 'limit', { min: 1, max: 5000, fallback: 50 }),
        sort: 'settlement_date.desc',
      }),
    },
    {
      id: massiveId('short-volume'),
      title: { zh: '美股空头成交量', en: 'US short volume' },
      description: { zh: 'FINRA 每个交易日的空头成交量与占比（含各交易所拆分）', en: 'Daily FINRA short volume and ratio, broken down by venue' },
      bucket: 'stocks',
      path: '/stocks/v1/short-volume',
      params: {
        ticker: { type: 'string', description: '美股代码，如 AAPL' },
        ...DATE_PARAMS,
        limit: { type: 'number', description: '返回条数（默认 50，最多 5000）' },
      },
      query: (params) => ({
        ...(textParam(params, 'ticker', { maxLength: 24 }) === undefined
          ? {}
          : { ticker: textParam(params, 'ticker', { maxLength: 24 })!.toUpperCase() }),
        ...dates(params, 'date'),
        limit: integerParam(params, 'limit', { min: 1, max: 5000, fallback: 50 }),
        sort: 'date.desc',
      }),
    },
    {
      id: massiveId('ratios'),
      title: { zh: '美股财务比率', en: 'US financial ratios' },
      description: { zh: '市盈率、市净率、市销率、ROE、流动比率等估值与盈利指标', en: 'Valuation and profitability ratios: P/E, P/B, P/S, ROE, current ratio and more' },
      bucket: 'stocks',
      path: '/stocks/financials/v1/ratios',
      params: {
        ticker: { type: 'string', description: '美股代码，如 AAPL' },
        limit: { type: 'number', description: '返回条数（默认 20，最多 5000）' },
      },
      query: (params) => ({
        ...(textParam(params, 'ticker', { maxLength: 24 }) === undefined
          ? {}
          : { ticker: textParam(params, 'ticker', { maxLength: 24 })!.toUpperCase() }),
        limit: integerParam(params, 'limit', { min: 1, max: 5000, fallback: 20 }),
      }),
    },
    {
      id: massiveId('income-statements'),
      title: { zh: '美股利润表', en: 'US income statements' },
      description: { zh: '营业收入、毛利、营业利润、净利润与每股收益', en: 'Revenue, gross profit, operating income, net income and EPS' },
      bucket: 'stocks',
      path: '/stocks/financials/v1/income-statements',
      params: STATEMENT_PARAMS,
      query: (params) => statementQuery(params, 'period_end'),
    },
    {
      id: massiveId('balance-sheets'),
      title: { zh: '美股资产负债表', en: 'US balance sheets' },
      description: { zh: '总资产、负债、权益、现金、存货与商誉', en: 'Total assets, liabilities, equity, cash, inventories and goodwill' },
      bucket: 'stocks',
      path: '/stocks/financials/v1/balance-sheets',
      params: STATEMENT_PARAMS,
      query: (params) => statementQuery(params, 'period_end'),
    },
    {
      id: massiveId('cash-flow-statements'),
      title: { zh: '美股现金流量表', en: 'US cash flow statements' },
      description: { zh: '经营、投资与筹资现金流，资本开支与自由现金流', en: 'Operating, investing and financing cash flows, capex and free cash flow' },
      bucket: 'stocks',
      path: '/stocks/financials/v1/cash-flow-statements',
      params: STATEMENT_PARAMS,
      query: (params) => statementQuery(params, 'period_end'),
    },
    {
      id: massiveId('sma'),
      title: { zh: '简单移动平均', en: 'Simple moving average' },
      description: { zh: 'Massive 计算的股票 SMA 序列（timespan 由 timeframe 映射）', en: 'Massive-computed SMA series for a US stock (timespan from timeframe)' },
      bucket: 'stocks',
      path: (params) => `/v1/indicators/sma/${tickerPath(params)}`,
      params: INDICATOR_PARAMS,
      query: (params) => indicatorQuery(params, 'sma'),
    },
    {
      id: massiveId('ema'),
      title: { zh: '指数移动平均', en: 'Exponential moving average' },
      description: { zh: 'Massive 计算的股票 EMA 序列', en: 'Massive-computed EMA series for a US stock' },
      bucket: 'stocks',
      path: (params) => `/v1/indicators/ema/${tickerPath(params)}`,
      params: INDICATOR_PARAMS,
      query: (params) => indicatorQuery(params, 'ema'),
    },
    {
      id: massiveId('rsi'),
      title: { zh: '相对强弱指标', en: 'Relative strength index' },
      description: { zh: 'Massive 计算的股票 RSI 序列', en: 'Massive-computed RSI series for a US stock' },
      bucket: 'stocks',
      path: (params) => `/v1/indicators/rsi/${tickerPath(params)}`,
      params: INDICATOR_PARAMS,
      query: (params) => indicatorQuery(params, 'rsi'),
    },
    {
      id: massiveId('macd'),
      title: { zh: 'MACD 指标', en: 'MACD indicator' },
      description: { zh: 'Massive 计算的股票 MACD 序列', en: 'Massive-computed MACD series for a US stock' },
      bucket: 'stocks',
      path: (params) => `/v1/indicators/macd/${tickerPath(params)}`,
      params: INDICATOR_PARAMS,
      query: (params) => indicatorQuery(params, 'macd'),
    },
  ];
}
