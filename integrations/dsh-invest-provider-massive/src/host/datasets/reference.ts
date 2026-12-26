/** 参考数据与市场运营 dataset。 */

import { choiceParam, dateParam, integerParam, massiveId, textParam, tickerPath, type MassiveDatasetSpec } from './factory.ts';

const ASSET_CLASSES = ['stocks', 'options', 'indices', 'crypto', 'fx'] as const;
const LOCALES = ['us', 'global'] as const;

/** 参考 / 市场运营的 dataset。 */
export function referenceDatasets(): readonly MassiveDatasetSpec[] {
  return [
    {
      id: massiveId('market-status'),
      title: { zh: '市场状态', en: 'Market status' },
      description: {
        zh: '各交易所与指数的当前状态：开盘、盘前盘后、隔夜与休市',
        en: 'Current state of exchanges and index groups: open, pre/post-market, overnight and closed',
      },
      bucket: 'reference',
      path: '/v1/marketstatus/now',
    },
    {
      id: massiveId('market-holidays'),
      title: { zh: '市场假期', en: 'Market holidays' },
      description: { zh: '未来休市日与对应的开闭市时间', en: 'Upcoming market holidays with their open and close times' },
      bucket: 'reference',
      path: '/v1/marketstatus/upcoming',
    },
    {
      id: massiveId('exchanges'),
      title: { zh: '交易所列表', en: 'Exchanges' },
      description: { zh: 'Massive 覆盖的交易所：代码、MIC、名称与资产类别', en: 'Exchanges covered by Massive: code, MIC, name and asset class' },
      bucket: 'reference',
      path: '/v3/reference/exchanges',
      params: {
        assetClass: { type: 'string', description: 'stocks / options / indices / crypto / fx' },
        locale: { type: 'string', description: 'us / global' },
      },
      query: (params) => {
        const assetClass = choiceParam(params, 'assetClass', ASSET_CLASSES);
        const locale = choiceParam(params, 'locale', LOCALES);
        return {
          ...(assetClass === undefined ? {} : { asset_class: assetClass }),
          ...(locale === undefined ? {} : { locale }),
        };
      },
    },
    {
      id: massiveId('condition-codes'),
      title: { zh: '成交条件码', en: 'Condition codes' },
      description: { zh: '成交与报价条件码的说明，可按资产类别与数据类型过滤', en: 'Trade and quote condition code reference, filterable by asset class and data type' },
      bucket: 'reference',
      path: '/v3/reference/conditions',
      params: {
        assetClass: { type: 'string', description: 'stocks / options / indices / crypto / fx' },
        dataType: { type: 'string', description: 'trade / quote' },
        limit: { type: 'number', description: '返回条数（默认 200，最多 1000）' },
      },
      query: (params) => {
        const assetClass = choiceParam(params, 'assetClass', ASSET_CLASSES);
        const dataType = textParam(params, 'dataType', { maxLength: 16 });
        return {
          ...(assetClass === undefined ? {} : { asset_class: assetClass }),
          ...(dataType === undefined ? {} : { data_type: dataType }),
          limit: integerParam(params, 'limit', { min: 1, max: 1000, fallback: 200 }),
        };
      },
    },
    {
      id: massiveId('ticker-types'),
      title: { zh: '标的类型', en: 'Ticker types' },
      description: { zh: 'Massive 的标的类型码（CS / ETF / ADRC 等）与说明', en: 'Massive ticker type codes (CS, ETF, ADRC, …) and their descriptions' },
      bucket: 'reference',
      path: '/v3/reference/tickers/types',
      params: {
        assetClass: { type: 'string', description: 'stocks / options / indices / crypto / fx' },
        locale: { type: 'string', description: 'us / global' },
      },
      query: (params) => {
        const assetClass = choiceParam(params, 'assetClass', ASSET_CLASSES);
        const locale = choiceParam(params, 'locale', LOCALES);
        return {
          ...(assetClass === undefined ? {} : { asset_class: assetClass }),
          ...(locale === undefined ? {} : { locale }),
        };
      },
    },
    {
      id: massiveId('related-tickers'),
      title: { zh: '相关标的', en: 'Related tickers' },
      description: { zh: '按新闻与收益相关性推荐的相关美股代码', en: 'Related US tickers derived from news coverage and return correlation' },
      bucket: 'stocks',
      path: (params) => `/v1/related-companies/${tickerPath(params)}`,
      params: { ticker: { type: 'string', description: '美股代码，如 AAPL' } },
    },
    {
      id: massiveId('stock-day-bar'),
      title: { zh: '美股单日行情', en: 'US stock daily bar' },
      description: { zh: '某只美股某一天的開收高低与盘前盘后价格', en: 'One US stock’s open/high/low/close for a date with pre-market and after-hours prices' },
      bucket: 'stocks',
      path: (params) => `/v1/open-close/${tickerPath(params)}/${dateParam(params, 'date', { required: true })}`,
      params: {
        ticker: { type: 'string', description: '美股代码，如 AAPL' },
        date: { type: 'string', description: '日期 YYYY-MM-DD' },
        adjusted: { type: 'boolean', description: '是否按拆股调整，默认 true' },
      },
      query: (params) => {
        const adjusted = params['adjusted'];
        return adjusted === undefined ? {} : { adjusted: adjusted === true };
      },
    },
  ];
}
