/** 外汇与加密 dataset：报价、最近成交与汇率换算。 */

import { DatasetError, integerParam, massiveId, textParam, type MassiveDatasetSpec } from './factory.ts';

function currencyOf(params: Readonly<Record<string, unknown>>, key: string): string {
  const value = textParam(params, key, { required: true, maxLength: 12 });
  if (!value || !/^[a-z0-9]+$/i.test(value)) throw new DatasetError('bad-args', `${key} 必须是币种代码`);
  return value.toUpperCase();
}

/** 外汇与加密 dataset。 */
export function fxCryptoSymbolDatasets(): readonly MassiveDatasetSpec[] {
  return [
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
        if (amount !== undefined && (typeof amount !== 'number' || !Number.isFinite(amount))) {
          throw new DatasetError('bad-args', 'amount 必须是有限数值');
        }
        return { amount, precision: integerParam(params, 'precision', { min: 0 }) };
      },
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
