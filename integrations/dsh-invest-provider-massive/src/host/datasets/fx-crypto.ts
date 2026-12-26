/** 外汇与加密 dataset：报价、最近成交与汇率换算。 */

import { integerParam, massiveId, textParam, tickerPath, type MassiveDatasetSpec } from './factory.ts';

function currencyOf(params: Readonly<Record<string, unknown>>, key: string): string {
  const value = textParam(params, key, { required: true, maxLength: 12 });
  return value!.toUpperCase();
}

/** 外汇与加密 dataset。 */
export function fxCryptoSymbolDatasets(): readonly MassiveDatasetSpec[] {
  return [
    {
      id: massiveId('fx-quotes'),
      title: { zh: '外汇买卖报价', en: 'FX quotes' },
      description: { zh: '一个外汇货币对的 BBO 报价历史', en: 'Historical best bid/ask quotes for one FX pair' },
      bucket: 'currencies',
      path: (params) => `/v3/quotes/${tickerPath(params)}`,
      params: {
        ticker: { type: 'string', description: '外汇代码，如 C:EURUSD' },
        limit: { type: 'number', description: '返回条数（默认 100，最多 50000）' },
      },
      query: (params) => ({
        limit: integerParam(params, 'limit', { min: 1, max: 50000, fallback: 100 }),
        sort: 'timestamp.desc',
      }),
    },
    {
      id: massiveId('fx-last-quote'),
      title: { zh: '外汇最新报价', en: 'FX last quote' },
      description: { zh: '两个币种之间的最新买价与卖价', en: 'Latest bid and ask between two currencies' },
      bucket: 'currencies',
      path: (params) => `/v1/last_quote/currencies/${currencyOf(params, 'from')}/${currencyOf(params, 'to')}`,
      params: {
        from: { type: 'string', description: '基础币种，如 EUR' },
        to: { type: 'string', description: '计价币种，如 USD' },
      },
    },
    {
      id: massiveId('fx-conversion'),
      title: { zh: '汇率换算', en: 'Currency conversion' },
      description: { zh: '按最新汇率把一种货币换成另一种', en: 'Convert an amount from one currency to another at the latest rate' },
      bucket: 'currencies',
      path: (params) => `/v1/conversion/${currencyOf(params, 'from')}/${currencyOf(params, 'to')}`,
      params: {
        from: { type: 'string', description: '基础币种，如 EUR' },
        to: { type: 'string', description: '计价币种，如 USD' },
        amount: { type: 'number', description: '换算金额' },
        precision: { type: 'number', description: '小数位数（默认 2）' },
      },
      query: (params) => {
        const amount = params['amount'];
        const precision = params['precision'];
        return {
          ...(typeof amount === 'number' && Number.isFinite(amount) ? { amount } : {}),
          ...(typeof precision === 'number' && Number.isInteger(precision) ? { precision } : {}),
        };
      },
    },
    {
      id: massiveId('crypto-trades'),
      title: { zh: '加密逐笔成交', en: 'Crypto trades' },
      description: { zh: '一个加密货币对的逐笔成交（时间、价格、数量与交易所）', en: 'Tick trades for one crypto pair: time, price, size and exchange' },
      bucket: 'currencies',
      path: (params) => `/v3/trades/${tickerPath(params)}`,
      params: {
        ticker: { type: 'string', description: '加密代码，如 X:BTCUSD' },
        limit: { type: 'number', description: '返回条数（默认 100，最多 50000）' },
      },
      query: (params) => ({
        limit: integerParam(params, 'limit', { min: 1, max: 50000, fallback: 100 }),
        sort: 'participant_timestamp.desc',
      }),
    },
    {
      id: massiveId('crypto-last-trade'),
      title: { zh: '加密最新成交', en: 'Crypto last trade' },
      description: { zh: '一个加密货币对的最新一笔成交', en: 'Latest trade for one crypto pair' },
      bucket: 'currencies',
      path: (params) => `/v1/last/crypto/${currencyOf(params, 'from')}/${currencyOf(params, 'to')}`,
      params: {
        from: { type: 'string', description: '基础币种，如 BTC' },
        to: { type: 'string', description: '计价币种，如 USD' },
      },
    },
  ];
}
