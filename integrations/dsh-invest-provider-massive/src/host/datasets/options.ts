/** 期权 dataset：合约参考、快照、希腊字母、未平仓与 Gamma 敞口。 */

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

const CONTRACT_TYPES = ['call', 'put'] as const;

function upperOrUndefined(params: Readonly<Record<string, unknown>>, key: string): string | undefined {
  const value = textParam(params, key, { maxLength: 64 });
  return value === undefined ? undefined : value.toUpperCase();
}

/** 期权合约与期权分析 dataset。 */
export function optionDatasets(): readonly MassiveDatasetSpec[] {
  return [
    {
      id: massiveId('option-contracts'),
      title: { zh: '期权合约列表', en: 'Option contracts' },
      description: { zh: '按标的、到期日、行权价与看涨看跌筛选期权合约', en: 'Filter option contracts by underlying, expiration, strike and call/put' },
      bucket: 'options',
      path: '/v3/reference/options/contracts',
      params: {
        underlying: { type: 'string', description: '标的美股代码，如 AAPL' },
        contractType: { type: 'string', description: 'call / put' },
        expiration: { type: 'string', description: '到期日 YYYY-MM-DD' },
        strike: { type: 'number', description: '行权价' },
        expired: { type: 'boolean', description: '是否包含已到期合约，默认 false' },
        limit: { type: 'number', description: '返回条数（默认 20，最多 1000）' },
      },
      query: (params) => {
        const underlying = upperOrUndefined(params, 'underlying');
        const contractType = choiceParam(params, 'contractType', CONTRACT_TYPES);
        const expiration = dateParam(params, 'expiration');
        const strike = params['strike'];
        if (strike !== undefined && (typeof strike !== 'number' || !Number.isFinite(strike) || strike <= 0)) {
          throw new DatasetError('bad-args', 'strike 必须是正数');
        }
        return {
          ...(underlying === undefined ? {} : { underlying_ticker: underlying }),
          ...(contractType === undefined ? {} : { contract_type: contractType }),
          ...(expiration === undefined ? {} : { expiration_date: expiration }),
          ...(strike === undefined ? {} : { strike_price: strike }),
          ...(params['expired'] === undefined ? {} : { expired: params['expired'] === true }),
          limit: integerParam(params, 'limit', { min: 1, max: 1000, fallback: 20 }),
        };
      },
    },
    {
      id: massiveId('option-contract'),
      title: { zh: '期权合约详情', en: 'Option contract' },
      description: { zh: '一个期权合约的规格：到期日、行权价、类型、交割与交易所', en: 'One option contract’s specification: expiration, strike, type, settlement and exchange' },
      bucket: 'options',
      path: (params) => `/v3/reference/options/contracts/${tickerPath(params)}`,
      params: { ticker: { type: 'string', description: '期权合约代码，如 O:AAPL261228C00265000' } },
    },
    {
      id: massiveId('option-chain'),
      title: { zh: '期权链快照', en: 'Option chain snapshot' },
      description: { zh: '一个标的的期权链快照（含最新成交、报价、隐含波动率与 Greeks；需要期权订阅）', en: 'Option chain snapshot for an underlying with last trade, quote, IV and greeks (needs an options subscription)' },
      bucket: 'options',
      path: (params) => `/v3/snapshot/options/${tickerPath(params, 'underlying')}`,
      params: {
        underlying: { type: 'string', description: '标的美股代码，如 AAPL' },
        expiration: { type: 'string', description: '到期日 YYYY-MM-DD' },
        contractType: { type: 'string', description: 'call / put' },
        limit: { type: 'number', description: '返回条数（默认 20，最多 250）' },
      },
      query: (params) => {
        const contractType = choiceParam(params, 'contractType', CONTRACT_TYPES);
        const expiration = dateParam(params, 'expiration');
        return {
          ...(contractType === undefined ? {} : { contract_type: contractType }),
          ...(expiration === undefined ? {} : { expiration_date: expiration }),
          limit: integerParam(params, 'limit', { min: 1, max: 250, fallback: 20 }),
        };
      },
    },
    {
      id: massiveId('option-contract-snapshot'),
      title: { zh: '期权合约快照', en: 'Option contract snapshot' },
      description: { zh: '单个期权合约的最新成交、报价、隐含波动率与 Greeks', en: 'Latest trade, quote, IV and greeks for one option contract' },
      bucket: 'options',
      path: (params) => `/v3/snapshot/options/${tickerPath(params, 'underlying')}/${tickerPath(params)}`,
      params: {
        underlying: { type: 'string', description: '标的美股代码，如 AAPL' },
        ticker: { type: 'string', description: '期权合约代码，如 O:AAPL261228C00265000' },
      },
    },
    {
      id: massiveId('option-greeks-iv'),
      title: { zh: '期权 Greeks 与隐含波动率', en: 'Option greeks & IV' },
      description: { zh: '按日的历史 Greeks、隐含波动率、买卖价与行权价（需要期权订阅）', en: 'Daily historical greeks, implied volatility, quotes and strikes (needs an options subscription)' },
      bucket: 'options',
      path: '/options/v1/analytics',
      params: {
        underlying: { type: 'string', description: '标的美股代码，如 AAPL' },
        ticker: { type: 'string', description: '期权合约代码' },
        date: { type: 'string', description: '日期 YYYY-MM-DD' },
        limit: { type: 'number', description: '返回条数（默认 50，最多 50000）' },
      },
      query: (params) => {
        const underlying = upperOrUndefined(params, 'underlying');
        const ticker = upperOrUndefined(params, 'ticker');
        const date = dateParam(params, 'date');
        return {
          ...(underlying === undefined ? {} : { underlying_ticker: underlying }),
          ...(ticker === undefined ? {} : { ticker }),
          ...(date === undefined ? {} : { date }),
          limit: integerParam(params, 'limit', { min: 1, max: 50000, fallback: 50 }),
        };
      },
    },
    {
      id: massiveId('option-open-interest'),
      title: { zh: '期权未平仓（按合约）', en: 'Option open interest by contract' },
      description: { zh: '每个交易日期权合约的未平仓量、行权价、到期日与类型', en: 'Open interest per option contract with strike, expiration and type by date' },
      bucket: 'options',
      path: '/options/v1/open-interest',
      params: {
        ticker: { type: 'string', description: '期权合约代码' },
        underlying: { type: 'string', description: '标的美股代码 / root' },
        date: { type: 'string', description: '日期 YYYY-MM-DD' },
        limit: { type: 'number', description: '返回条数（默认 50，最多 50000）' },
      },
      query: (params) => {
        const ticker = upperOrUndefined(params, 'ticker');
        const root = upperOrUndefined(params, 'underlying');
        const date = dateParam(params, 'date');
        return {
          ...(ticker === undefined ? {} : { ticker }),
          ...(root === undefined ? {} : { root }),
          ...(date === undefined ? {} : { date }),
          limit: integerParam(params, 'limit', { min: 1, max: 50000, fallback: 50 }),
        };
      },
    },
    {
      id: massiveId('option-open-interest-by-underlying'),
      title: { zh: '期权未平仓（按标的）', en: 'Option open interest by underlying' },
      description: { zh: '按标的汇总的未平仓量：看涨、看跌与合计', en: 'Open interest aggregated per underlying: calls, puts and total' },
      bucket: 'options',
      path: '/options/v1/open-interest/underlying',
      params: {
        underlying: { type: 'string', description: '标的美股代码，如 AAPL' },
        date: { type: 'string', description: '日期 YYYY-MM-DD' },
        limit: { type: 'number', description: '返回条数（默认 50，最多 50000）' },
      },
      query: (params) => {
        const underlying = upperOrUndefined(params, 'underlying');
        const date = dateParam(params, 'date');
        return {
          ...(underlying === undefined ? {} : { underlying_ticker: underlying }),
          ...(date === undefined ? {} : { date }),
          limit: integerParam(params, 'limit', { min: 1, max: 50000, fallback: 50 }),
        };
      },
    },
    {
      id: massiveId('option-exposure'),
      title: { zh: '期权 Gamma 敞口（按标的）', en: 'Option gamma exposure by underlying' },
      description: { zh: '按标的汇总的 Gamma / Delta 敞口、看涨看跌墙与 put/call 比', en: 'Gamma and delta exposure by underlying with call/put walls and put/call ratio' },
      bucket: 'options',
      path: '/options/v1/analytics/underlying',
      params: {
        underlying: { type: 'string', description: '标的美股代码，如 AAPL' },
        date: { type: 'string', description: '日期 YYYY-MM-DD' },
        limit: { type: 'number', description: '返回条数（默认 20，最多 50000）' },
      },
      query: (params) => {
        const underlying = upperOrUndefined(params, 'underlying');
        const date = dateParam(params, 'date');
        return {
          ...(underlying === undefined ? {} : { underlying_ticker: underlying }),
          ...(date === undefined ? {} : { date }),
          limit: integerParam(params, 'limit', { min: 1, max: 50000, fallback: 20 }),
        };
      },
    },
    {
      id: massiveId('option-exposure-by-strike'),
      title: { zh: '期权 Gamma 敞口（按行权价）', en: 'Option gamma exposure by strike' },
      description: { zh: '一个标的按行权价拆分的 Gamma / Delta 敞口与未平仓量', en: 'Gamma and delta exposure and open interest per strike for an underlying' },
      bucket: 'options',
      path: '/options/v1/analytics/strike',
      params: {
        underlying: { type: 'string', description: '标的美股代码，如 AAPL' },
        date: { type: 'string', description: '日期 YYYY-MM-DD' },
        limit: { type: 'number', description: '返回条数（默认 50，最多 50000）' },
      },
      query: (params) => {
        const underlying = upperOrUndefined(params, 'underlying');
        const date = dateParam(params, 'date');
        return {
          ...(underlying === undefined ? {} : { underlying_ticker: underlying }),
          ...(date === undefined ? {} : { date }),
          limit: integerParam(params, 'limit', { min: 1, max: 50000, fallback: 50 }),
        };
      },
    },
    {
      id: massiveId('option-exposure-by-expiration'),
      title: { zh: '期权 Gamma 敞口（按到期日）', en: 'Option gamma exposure by expiration' },
      description: { zh: '一个标的按到期日拆分的 Gamma / Delta 敞口、未平仓量与 max pain', en: 'Gamma and delta exposure, open interest and max pain per expiration' },
      bucket: 'options',
      path: '/options/v1/analytics/expiration',
      params: {
        underlying: { type: 'string', description: '标的美股代码，如 AAPL' },
        date: { type: 'string', description: '日期 YYYY-MM-DD' },
        limit: { type: 'number', description: '返回条数（默认 20，最多 50000）' },
      },
      query: (params) => {
        const underlying = upperOrUndefined(params, 'underlying');
        const date = dateParam(params, 'date');
        return {
          ...(underlying === undefined ? {} : { underlying_ticker: underlying }),
          ...(date === undefined ? {} : { date }),
          limit: integerParam(params, 'limit', { min: 1, max: 50000, fallback: 20 }),
        };
      },
    },
    {
      id: massiveId('option-unusual-trades'),
      title: { zh: '期权异常成交', en: 'Unusual option trades' },
      description: { zh: '期权异常活动：满足多重条件的非典型成交', en: 'Unusual options activity: trades meeting multiple activity criteria' },
      bucket: 'options',
      path: '/options/v1/unusual-trades',
      params: {
        ticker: { type: 'string', description: '期权合约代码' },
        limit: { type: 'number', description: '返回条数（默认 50，最多 50000）' },
      },
      query: (params) => {
        const ticker = upperOrUndefined(params, 'ticker');
        return {
          ...(ticker === undefined ? {} : { ticker }),
          limit: integerParam(params, 'limit', { min: 1, max: 50000, fallback: 50 }),
        };
      },
    },
  ];
}
