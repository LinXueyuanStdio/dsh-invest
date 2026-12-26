/** 期货 dataset：产品、合约、交易时间表、快照、逐笔、报价与交易所。 */

import {
  dateParam,
  integerParam,
  massiveId,
  textParam,
  tickerPath,
  type MassiveDatasetSpec,
} from './factory.ts';

function upperOf(params: Readonly<Record<string, unknown>>, key: string): string | undefined {
  const value = textParam(params, key, { maxLength: 32 });
  return value === undefined ? undefined : value.toUpperCase();
}

/** 期货相关 dataset。 */
export function futuresDatasets(): readonly MassiveDatasetSpec[] {
  return [
    {
      id: massiveId('futures-products'),
      title: { zh: '期货品种', en: 'Futures products' },
      description: { zh: '产品代码、交易所、板块、计价单位与结算方式', en: 'Product code, venue, sector, unit of measure and settlement method' },
      bucket: 'futures',
      path: '/futures/v1/products',
      params: {
        productCode: { type: 'string', description: '产品代码，如 GC' },
        sector: { type: 'string', description: '板块' },
        assetClass: { type: 'string', description: '资产类别' },
        limit: { type: 'number', description: '返回条数（默认 100，最多 50000）' },
      },
      query: (params) => {
        const productCode = upperOf(params, 'productCode');
        const sector = textParam(params, 'sector', { maxLength: 64 });
        const assetClass = textParam(params, 'assetClass', { maxLength: 64 });
        return {
          ...(productCode === undefined ? {} : { product_code: productCode }),
          ...(sector === undefined ? {} : { sector }),
          ...(assetClass === undefined ? {} : { asset_class: assetClass }),
          limit: integerParam(params, 'limit', { min: 1, max: 50000, fallback: 100 }),
        };
      },
    },
    {
      id: massiveId('futures-contracts'),
      title: { zh: '期货合约', en: 'Futures contracts' },
      description: { zh: '合约规格：首个 / 最后交易日、结算日、最小波动与限价', en: 'Contract specs: first/last trade dates, settlement date, tick sizes and order limits' },
      bucket: 'futures',
      path: '/futures/v1/contracts',
      params: {
        productCode: { type: 'string', description: '产品代码，如 GC' },
        ticker: { type: 'string', description: '合约代码，如 GCZ6' },
        active: { type: 'boolean', description: '只看活跃合约' },
        limit: { type: 'number', description: '返回条数（默认 100，最多 1000）' },
      },
      query: (params) => {
        const productCode = upperOf(params, 'productCode');
        const ticker = upperOf(params, 'ticker');
        return {
          ...(productCode === undefined ? {} : { product_code: productCode }),
          ...(ticker === undefined ? {} : { ticker }),
          ...(typeof params['active'] === 'boolean' ? { active: params['active'] } : {}),
          limit: integerParam(params, 'limit', { min: 1, max: 1000, fallback: 100 }),
        };
      },
    },
    {
      id: massiveId('futures-schedules'),
      title: { zh: '期货交易时间表', en: 'Futures schedules' },
      description: { zh: '各产品按交易日的开市、休市与收盘事件时间', en: 'Open, halt and close event timestamps by product and session date' },
      bucket: 'futures',
      path: '/futures/v1/schedules',
      params: {
        productCode: { type: 'string', description: '产品代码，如 GC' },
        date: { type: 'string', description: '交易日 YYYY-MM-DD' },
        limit: { type: 'number', description: '返回条数（默认 100，最多 1000）' },
      },
      query: (params) => {
        const productCode = upperOf(params, 'productCode');
        const date = dateParam(params, 'date');
        return {
          ...(productCode === undefined ? {} : { product_code: productCode }),
          ...(date === undefined ? {} : { session_end_date: date }),
          limit: integerParam(params, 'limit', { min: 1, max: 1000, fallback: 100 }),
        };
      },
    },
    {
      id: massiveId('futures-snapshot'),
      title: { zh: '期货合约快照', en: 'Futures contracts snapshot' },
      description: { zh: '期货合约的最近成交、报价、当日 session 与分钟线快照', en: 'Latest trades, quotes, session stats and minute bars for futures contracts' },
      bucket: 'futures',
      path: '/futures/v1/snapshot',
      params: {
        ticker: { type: 'string', description: '合约代码，如 GCZ6' },
        productCode: { type: 'string', description: '产品代码，如 GC' },
        limit: { type: 'number', description: '返回条数（默认 20，最多 50000）' },
      },
      query: (params) => {
        const ticker = upperOf(params, 'ticker');
        const productCode = upperOf(params, 'productCode');
        return {
          ...(ticker === undefined ? {} : { ticker }),
          ...(productCode === undefined ? {} : { product_code: productCode }),
          limit: integerParam(params, 'limit', { min: 1, max: 50000, fallback: 20 }),
        };
      },
    },
    {
      id: massiveId('futures-trades'),
      title: { zh: '期货逐笔成交', en: 'Futures trades' },
      description: { zh: '一个期货合约的逐笔成交（时间、价格、数量与交易所）', en: 'Tick trades for one futures contract: time, price, size and exchange' },
      bucket: 'futures',
      path: (params) => `/futures/v1/trades/${tickerPath(params)}`,
      params: {
        ticker: { type: 'string', description: '合约代码，如 GCZ6' },
        limit: { type: 'number', description: '返回条数（默认 100，最多 50000）' },
      },
      query: (params) => ({
        limit: integerParam(params, 'limit', { min: 1, max: 50000, fallback: 100 }),
        sort: 'timestamp.desc',
      }),
    },
    {
      id: massiveId('futures-quotes'),
      title: { zh: '期货报价', en: 'Futures quotes' },
      description: { zh: '一个期货合约的买卖报价历史', en: 'Historical bid/ask quotes for one futures contract' },
      bucket: 'futures',
      path: (params) => `/futures/v1/quotes/${tickerPath(params)}`,
      params: {
        ticker: { type: 'string', description: '合约代码，如 GCZ6' },
        limit: { type: 'number', description: '返回条数（默认 100，最多 50000）' },
      },
      query: (params) => ({
        limit: integerParam(params, 'limit', { min: 1, max: 50000, fallback: 100 }),
        sort: 'timestamp.desc',
      }),
    },
    {
      id: massiveId('futures-exchanges'),
      title: { zh: '期货交易所', en: 'Futures exchanges' },
      description: { zh: 'Massive 支持的期货交易所代码与名称', en: 'Futures venue codes and names supported by Massive' },
      bucket: 'futures',
      path: '/futures/v1/exchanges',
    },
    {
      id: massiveId('futures-market-status'),
      title: { zh: '期货市场状态', en: 'Futures market status' },
      description: { zh: '各期货产品的当前状态：开盘、暂停或收盘', en: 'Current state per futures product: open, paused or closed' },
      bucket: 'futures',
      path: '/futures/v1/market-status',
    },
  ];
}
