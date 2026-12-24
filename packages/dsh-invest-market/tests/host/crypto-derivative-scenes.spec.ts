/**
 * 行情页「加密衍生品」场景的 validator 与注册。
 *
 * @module dsh-invest-market/tests/host/crypto-derivative-scenes
 */

import { describe, expect, it } from 'vitest';
import {
  CRYPTO_DERIVATIVE_SCENES,
  SCENE_CRYPTO_BASIS,
  SCENE_CRYPTO_ETF_FLOWS,
  SCENE_CRYPTO_EXCHANGE_BALANCE,
  SCENE_CRYPTO_EXCHANGE_RANK,
  SCENE_CRYPTO_LIQUIDATION_RANK,
  SCENE_CRYPTO_LONG_SHORT,
  SCENE_CRYPTO_MAX_PAIN,
  SCENE_CRYPTO_PERP_PAIRS,
  validateCryptoBasis,
  validateCryptoEtfFlows,
  validateCryptoExchangeBalance,
  validateCryptoExchangeRank,
  validateCryptoLiquidation,
  validateCryptoLongShort,
  validateCryptoMaxPain,
  validateCryptoPerpPairs,
} from '../../src/shared/crypto-derivative-scenes.ts';
import { MARKET_SCENES } from '../../src/shared/scenes.ts';

const LIQUIDATION = {
  rows: [{ symbol: 'BTC', liquidationUsd24h: 1, longLiquidationUsd24h: 0.6, shortLiquidationUsd24h: 0.4, liquidationUsd4h: 0.2 }],
};
const RANK = { rows: [{ exchange: 'Binance', openInterestUsd: 1, volumeUsd: 2, liquidationUsd24h: 3 }] };
const PERP = {
  coin: 'BTC',
  rows: [{
    exchange: 'Binance', instrumentId: 'BTCUSDT', symbol: 'BTC/USDT', price: 1,
    priceChangePct24h: 2, volumeUsd: 3, longVolumeUsd: 4, shortVolumeUsd: 5,
    openInterestUsd: 6, openInterestQuantity: 7, openInterestVolumeRatio: 8,
    fundingRate: 0.01,
  }],
};
const LONG_SHORT = {
  kind: 'global-account', exchange: 'Binance', symbol: 'BTCUSDT', interval: '1d',
  points: [{ time: 1, longPercent: 55, shortPercent: 45, ratio: 1.22 }],
};
const ETF = {
  asset: 'bitcoin', days: 30,
  points: [{ time: 1, flowUsd: 1, priceUsd: 2, etfFlows: [{ ticker: 'IBIT', flowUsd: null }] }],
};
const MAX_PAIN = {
  coin: 'BTC', exchange: 'Deribit',
  rows: [{
    date: '261020', maxPainPrice: 1, callOpenInterest: 2, putOpenInterest: 3,
    callOpenInterestNotional: 4, putOpenInterestNotional: 5,
  }],
};
const BALANCE = { coin: 'BTC', rows: [{ exchange: 'Binance', totalBalance: 1, balanceChangePercent1d: 2 }] };
const BASIS = {
  exchange: 'Binance', symbol: 'BTCUSDT', interval: '1d',
  points: [{ time: 1, openBasis: 2, closeBasis: 3, openChange: 4, closeChange: 5 }],
};

describe('crypto derivative scene validators', () => {
  it('八个场景都注册进 MARKET_SCENES', () => {
    const ids = CRYPTO_DERIVATIVE_SCENES.map((one) => one.id);
    expect(ids).toHaveLength(8);
    for (const id of ids) expect(MARKET_SCENES.some((one) => one.id === id)).toBe(true);
    expect(new Set(ids)).toEqual(new Set([
      SCENE_CRYPTO_LIQUIDATION_RANK, SCENE_CRYPTO_EXCHANGE_RANK, SCENE_CRYPTO_PERP_PAIRS,
      SCENE_CRYPTO_LONG_SHORT, SCENE_CRYPTO_ETF_FLOWS, SCENE_CRYPTO_MAX_PAIN,
      SCENE_CRYPTO_EXCHANGE_BALANCE, SCENE_CRYPTO_BASIS,
    ]));
  });

  it('合法样例通过', () => {
    expect(validateCryptoLiquidation(LIQUIDATION)).toBe(true);
    expect(validateCryptoExchangeRank(RANK)).toBe(true);
    expect(validateCryptoPerpPairs(PERP)).toBe(true);
    expect(validateCryptoLongShort(LONG_SHORT)).toBe(true);
    expect(validateCryptoEtfFlows(ETF)).toBe(true);
    expect(validateCryptoMaxPain(MAX_PAIN)).toBe(true);
    expect(validateCryptoExchangeBalance(BALANCE)).toBe(true);
    expect(validateCryptoBasis(BASIS)).toBe(true);
  });

  it('缺必需字段或类型不对时给可读原因', () => {
    expect(validateCryptoLiquidation({ rows: [{ symbol: 'BTC' }] })).toContain('liquidationUsd24h');
    expect(validateCryptoExchangeRank({ rows: [{ exchange: 'Binance', openInterestUsd: 'x' }] })).toContain('openInterestUsd');
    expect(validateCryptoPerpPairs({ coin: 'BTC', rows: [{ exchange: 'Binance' }] })).toContain('instrumentId');
    expect(validateCryptoLongShort({ ...LONG_SHORT, points: [{ time: 1 }] })).toContain('longPercent');
    expect(validateCryptoEtfFlows({ ...ETF, points: [{ time: 1, flowUsd: 1 }] })).toContain('priceUsd');
    expect(validateCryptoMaxPain({ ...MAX_PAIN, rows: [{ date: '261020' }] })).toContain('maxPainPrice');
    expect(validateCryptoExchangeBalance({ ...BALANCE, rows: [{ exchange: 'Binance' }] })).toContain('totalBalance');
    expect(validateCryptoBasis({ ...BASIS, points: [{ time: 1 }] })).toContain('openBasis');
  });

  it('etfFlows 的 null flowUsd 合法；非 null 非数字不合法', () => {
    expect(validateCryptoEtfFlows(ETF)).toBe(true);
    expect(validateCryptoEtfFlows({ ...ETF, points: [{ ...ETF.points[0], etfFlows: [{ ticker: 'IBIT', flowUsd: 'x' }] }] }))
      .toContain('flowUsd');
  });
});
