import { describe, expect, it } from 'vitest';
import {
  etfFlowsHistoryUrl,
  etfFlowsParamsOf,
  fundingRateHistoryUrl,
  fundingRateParamsOf,
  liquidationHistoryUrl,
  liquidationParamsOf,
  openInterestHistoryUrl,
  openInterestParamsOf,
} from '../src/host/params.ts';
import { CoinglassError } from '../src/host/errors.ts';

/** 抓 `CoinglassError` 的 `code`。 */
function codeOf(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return undefined;
}

describe('liquidationParamsOf', () => {
  it('缺省值适用于全部套餐：1d / 90 / Binance,OKX,Bybit；coin 折成大写', () => {
    expect(liquidationParamsOf({ coin: 'btc' })).toEqual({
      coin: 'BTC',
      exchanges: ['Binance', 'OKX', 'Bybit'],
      interval: '1d',
      limit: 90,
    });
  });

  it('接受显式参数，exchanges 去重并 trim', () => {
    expect(liquidationParamsOf({
      coin: 'ETH',
      exchanges: ' Binance, OKX , Binance ',
      interval: '4h',
      limit: 1000,
    })).toEqual({
      coin: 'ETH',
      exchanges: ['Binance', 'OKX'],
      interval: '4h',
      limit: 1000,
    });
  });

  it('coin 缺失或形状不对 → bad-args', () => {
    for (const params of [{}, { coin: '' }, { coin: 7 }, { coin: 'bad coin' }]) {
      expect(codeOf(() => liquidationParamsOf(params))).toBe('bad-args');
    }
  });

  it('exchanges 空串、只有逗号、数组、非字符串 → bad-args', () => {
    for (const exchanges of ['', ',', 'Binance,', ['Binance'], 7, null]) {
      expect(codeOf(() => liquidationParamsOf({ coin: 'BTC', exchanges }))).toBe('bad-args');
    }
  });

  it('interval 大小写归一；不在枚举的 → bad-args', () => {
    expect(liquidationParamsOf({ coin: 'BTC', interval: '4H' }).interval).toBe('4h');
    for (const interval of ['2d', '1D2', '', 7, null]) {
      expect(codeOf(() => liquidationParamsOf({ coin: 'BTC', interval }))).toBe('bad-args');
    }
  });

  it('limit 边界 1 / 1000 可用；0 / 1001 / 小数 / 字符串 → bad-args', () => {
    expect(liquidationParamsOf({ coin: 'BTC', limit: 1 }).limit).toBe(1);
    expect(liquidationParamsOf({ coin: 'BTC', limit: 1000 }).limit).toBe(1000);
    for (const limit of [0, 1001, 1.5, '10', null]) {
      expect(codeOf(() => liquidationParamsOf({ coin: 'BTC', limit }))).toBe('bad-args');
    }
  });
});

describe('openInterestParamsOf', () => {
  it('defaults：unit=usd、limit=365', () => {
    expect(openInterestParamsOf({ coin: 'btc' })).toEqual({
      coin: 'BTC',
      interval: '1d',
      limit: 365,
      unit: 'usd',
    });
    expect(openInterestParamsOf({ coin: 'BTC', unit: 'coin' }).unit).toBe('coin');
  });

  it('unit 只接受小写 usd / coin', () => {
    for (const unit of ['USD', 'BTC', '', 1]) {
      expect(codeOf(() => openInterestParamsOf({ coin: 'BTC', unit }))).toBe('bad-args');
    }
  });
});

describe('fundingRateParamsOf', () => {
  it('exchange / symbol 必填，缺省 interval=1d、limit=90', () => {
    expect(fundingRateParamsOf({ exchange: ' Binance ', symbol: ' BTCUSDT ' })).toEqual({
      exchange: 'Binance',
      symbol: 'BTCUSDT',
      interval: '1d',
      limit: 90,
    });
    expect(codeOf(() => fundingRateParamsOf({}))).toBe('bad-args');
    expect(codeOf(() => fundingRateParamsOf({ exchange: '', symbol: 'BTCUSDT' }))).toBe('bad-args');
    expect(codeOf(() => fundingRateParamsOf({ exchange: 'Binance' }))).toBe('bad-args');
  });

  it('接受 BTC-USDT 这类交易对写法', () => {
    expect(fundingRateParamsOf({ exchange: 'OKX', symbol: 'BTC-USDT-SWAP' }).symbol).toBe('BTC-USDT-SWAP');
  });
});

describe('etfFlowsParamsOf', () => {
  it('defaults asset=bitcoin、days=90', () => {
    expect(etfFlowsParamsOf({})).toEqual({ asset: 'bitcoin', days: 90 });
    expect(etfFlowsParamsOf({ asset: 'Ethereum', days: 1 })).toEqual({ asset: 'ethereum', days: 1 });
  });

  it('asset 不在枚举 → bad-args', () => {
    for (const asset of ['doge', '', 7]) {
      expect(codeOf(() => etfFlowsParamsOf({ asset }))).toBe('bad-args');
    }
  });

  it('days 边界 1 / 365 可用；0 / 366 / 1.5 → bad-args', () => {
    expect(etfFlowsParamsOf({ days: 1 }).days).toBe(1);
    expect(etfFlowsParamsOf({ days: 365 }).days).toBe(365);
    for (const days of [0, 366, 1.5, '90']) {
      expect(codeOf(() => etfFlowsParamsOf({ days }))).toBe('bad-args');
    }
  });
});

describe('请求 URL', () => {
  it('清算历史：exchange_list / symbol / interval / limit', () => {
    const url = new URL(liquidationHistoryUrl(liquidationParamsOf({ coin: 'btc', exchanges: 'Binance,Bybit' })));
    expect(url.origin).toBe('https://open-api-v4.coinglass.com');
    expect(url.pathname).toBe('/api/futures/liquidation/aggregated-history');
    expect(url.searchParams.get('exchange_list')).toBe('Binance,Bybit');
    expect(url.searchParams.get('symbol')).toBe('BTC');
    expect(url.searchParams.get('interval')).toBe('1d');
    expect(url.searchParams.get('limit')).toBe('90');
  });

  it('未平仓合约：aggregated-history，带 unit', () => {
    const url = new URL(openInterestHistoryUrl(openInterestParamsOf({ coin: 'BTC', unit: 'coin' })));
    expect(url.pathname).toBe('/api/futures/open-interest/aggregated-history');
    expect(url.searchParams.get('symbol')).toBe('BTC');
    expect(url.searchParams.get('unit')).toBe('coin');
    expect(url.searchParams.get('limit')).toBe('365');
  });

  it('资金费率：history，带 exchange / symbol', () => {
    const url = new URL(fundingRateHistoryUrl(fundingRateParamsOf({ exchange: 'OKX', symbol: 'BTC-USDT-SWAP' })));
    expect(url.pathname).toBe('/api/futures/funding-rate/history');
    expect(url.searchParams.get('exchange')).toBe('OKX');
    expect(url.searchParams.get('symbol')).toBe('BTC-USDT-SWAP');
    expect(url.searchParams.get('interval')).toBe('1d');
  });

  it('ETF 流量只按资产拼路径，不带查询串', () => {
    const url = new URL(etfFlowsHistoryUrl(etfFlowsParamsOf({ asset: 'solana' })));
    expect(url.pathname).toBe('/api/etf/solana/flow-history');
    expect(url.search).toBe('');
  });
});

describe('CoinglassError', () => {
  it('带 code 与 name', () => {
    const error = new CoinglassError('bad-args', 'x');
    expect(error.code).toBe('bad-args');
    expect(error.name).toBe('CoinglassError');
    expect(error.message).toBe('x');
  });
});
