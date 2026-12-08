/**
 * 行情页场景的载荷校验：形状不对必须被挡在记账之前。
 *
 * @module tests/host/scenes
 */

import { describe, expect, it } from 'vitest';
import {
  MARKET_SCENES,
  validateBreadth,
  validateGlobal,
  validateIndexFundamental,
  validateIndexQuotes,
  validateTopCoins,
} from '../../src/shared/scenes.ts';

describe('行情场景校验', () => {
  it('场景 id 唯一且版本一致', () => {
    const ids = MARKET_SCENES.map((scene) => scene.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(MARKET_SCENES.every((scene) => scene.version === 1)).toBe(true);
  });

  it('index valuation 富字段优先、官方文件兜底；两种载荷都过校验', () => {
    const scene = MARKET_SCENES.find((one) => one.id === 'market:index-valuation');
    expect(scene?.order).toEqual([
      'lixinger:index-fundamental',
      'tushare:index-valuation',
      'cnindex:index-valuation',
    ]);
    expect(validateIndexFundamental({ market: 'cn', index: '000300', peTtm: 12.3 })).toBe(true);
    expect(validateIndexFundamental({ market: 'cn', index: '000300', peTtm: '12.3' })).toMatch(/peTtm/u);
    expect(validateIndexFundamental({
      market: 'cn', index: '000300', asOf: '2026-11-19',
      peTotal: 13.77, peCalculation: 15,
      dividendYieldTotalPercent: 3.04, dividendYieldCalculationPercent: 2.73,
    })).toBe(true);
    expect(validateIndexFundamental({ market: 'cn', index: '000300', peTotal: '13.77' })).toMatch(/peTotal/u);
  });

  it('global 由新浪主供、腾讯兜底，载荷要求 id/price/change/changePct', () => {
    const scene = MARKET_SCENES.find((one) => one.id === 'market:global');
    expect(scene?.order).toEqual(['sina:global', 'tencent:global']);
    const quote = { id: 'sse', price: 1, change: 0.1, changePct: 0.5 };
    expect(validateGlobal({ quotes: [quote], unavailable: [] })).toBe(true);
    expect(validateGlobal({ quotes: [{ ...quote, price: '1' }] })).toMatch(/price/u);
  });

  it('A 股指数场景把腾讯列为先验主源、东财为第二源', () => {
    const aShare = MARKET_SCENES.find((scene) => scene.id === 'market:a-share-indices');
    expect(aShare?.order).toEqual(['tencent:index-quotes', 'eastmoney:index-quotes']);
  });

  it('index quotes 要求 marketStatus 与 ticker', () => {
    const quote = { id: 'sse', ticker: 'sh000001', price: 1, changePct: 0.5 };
    expect(validateIndexQuotes({ marketStatus: 'trading', quotes: [quote] })).toBe(true);
    expect(validateIndexQuotes({ quotes: [quote] })).toMatch(/marketStatus/u);
    expect(validateIndexQuotes({ marketStatus: 'trading', quotes: [{ ...quote, ticker: '' }] }))
      .toMatch(/ticker/u);
  });

  it('breadth 要求三个有限数', () => {
    expect(validateBreadth({ rising: 1, falling: 2, flat: 0 })).toBe(true);
    expect(validateBreadth({ rising: 1, falling: 2, flat: '0' })).toMatch(/flat/u);
  });

  it('top coins 要求 rows 的必需字段', () => {
    const row = { id: 'bitcoin', symbol: 'btc', name: 'Bitcoin', rank: 1, price: 1, changePct24h: 0.1 };
    expect(validateTopCoins({ rows: [row] })).toBe(true);
    expect(validateTopCoins({ rows: [{ ...row, rank: '1' }] })).toMatch(/rank/u);
  });
});

describe('详情页场景校验', () => {
  it('instrument:index-constituents 接受三种来源形状（market / exchange / 都没有）', () => {
    const scene = MARKET_SCENES.find((one) => one.id === 'instrument:index-constituents');
    expect(scene?.version).toBe(1);
    expect(scene?.order).toEqual([
      'eastmoney:index-constituents',
      'cnindex:csi-constituents',
      'cnindex:cni-constituents',
      'sina:index-constituents',
      'lixinger:index-constituents',
    ]);
    const validate = scene!.validate;
    // 东财 / 新浪：market 号
    expect(validate({ index: '000300', rows: [{ code: '600519', name: '贵州茅台', market: 1 }] })).toBe(true);
    // 中证 / 国证：交易所原文 + 权重
    expect(validate({
      index: '000300', asOf: '2026-11-19', source: 'csi',
      rows: [{ code: '600519', name: '贵州茅台', exchange: '上海证券交易所', weightPercent: 0.5 }],
    })).toBe(true);
    // 理杏仁：只有代码与名称
    expect(validate({ market: 'cn', index: '000300', rows: [{ code: '600519', name: '贵州茅台' }] })).toBe(true);
    // 空表是合法结果（这一天没有成分/上游给了空文件）
    expect(validate({ index: '000300', rows: [] })).toBe(true);
  });

  it('instrument:index-constituents 挡掉形状不对的载荷', () => {
    const validate = MARKET_SCENES.find((one) => one.id === 'instrument:index-constituents')!.validate;
    expect(validate(null)).toMatch(/对象/u);
    expect(validate({ rows: [] })).toMatch(/index/u);
    expect(validate({ index: '000300' })).toMatch(/rows/u);
    expect(validate({ index: '000300', rows: [{ name: '缺代码' }] })).toMatch(/code/u);
    expect(validate({ index: '000300', rows: [{ code: '600519', name: '茅台', market: 'sh' }] })).toMatch(/market/u);
    expect(validate({ index: '000300', rows: [{ code: '600519', name: '茅台', weightPercent: '0.5' }] }))
      .toMatch(/weightPercent/u);
  });
});

describe('龙虎榜场景校验', () => {
  it('market:a-share-lhb 接受三家形状：只要求 ticker/name', () => {
    const scene = MARKET_SCENES.find((one) => one.id === 'market:a-share-lhb');
    expect(scene?.version).toBe(1);
    expect(scene?.order).toEqual(['eastmoney:lhb', 'sse:dragon-tiger', 'tushare:top-list']);
    const validate = scene!.validate;
    // 东财：净买入与买卖额都有
    expect(validate({
      date: '2026-12-03',
      rows: [{ ticker: '600212', name: '绿能慧充', reason: '涨幅偏离', netBuy: 1, buy: 2, sell: 1, changePct: 10.02 }],
    })).toBe(true);
    // 上交所：只有成交金额
    expect(validate({ date: '2026-12-03', rows: [{ ticker: '600212', name: '绿能慧充', amount: 35_779_200 }] })).toBe(true);
    // TuShare：没有顶层 date
    expect(validate({ rows: [{ ticker: '600212', name: '绿能慧充', netBuy: -1 }] })).toBe(true);
  });

  it('market:a-share-lhb 挡掉缺 ticker/name 或非数值字段', () => {
    const validate = MARKET_SCENES.find((one) => one.id === 'market:a-share-lhb')!.validate;
    expect(validate({})).toMatch(/rows/u);
    expect(validate({ rows: [{ name: '缺代码' }] })).toMatch(/ticker/u);
    expect(validate({ rows: [{ ticker: '600212' }] })).toMatch(/name/u);
    expect(validate({ rows: [{ ticker: '600212', name: 'x', netBuy: '1' }] })).toMatch(/netBuy/u);
    expect(validate({ date: 20261203, rows: [] })).toMatch(/date/u);
  });
});

describe('详情页财务与分红场景校验', () => {
  it('instrument:financials 接受理杏仁与 TuShare 两种形状', () => {
    const scene = MARKET_SCENES.find((one) => one.id === 'instrument:financials');
    expect(scene?.version).toBe(1);
    expect(scene?.order).toEqual(['lixinger:company-financials', 'tushare:financials']);
    const validate = scene!.validate;
    expect(validate({
      ticker: '600519',
      rows: [{ period: '2025-12-31', revenue: 1, netProfit: 2, roePercent: 32.5, eps: 3 }],
    })).toBe(true);
    // TuShare 只有营收/净利与 EPS，ROE 缺
    expect(validate({ ticker: '600519', rows: [{ period: '2025-12-31', revenue: 1, netProfit: 2 }] })).toBe(true);
    expect(validate({ ticker: '600519', rows: [] })).toBe(true);
  });

  it('instrument:financials 挡掉形状不对的载荷', () => {
    const validate = MARKET_SCENES.find((one) => one.id === 'instrument:financials')!.validate;
    expect(validate(null)).toMatch(/对象/u);
    expect(validate({ rows: [] })).toMatch(/ticker/u);
    expect(validate({ ticker: '600519' })).toMatch(/rows/u);
    expect(validate({ ticker: '600519', rows: [{ revenue: 1 }] })).toMatch(/period/u);
    expect(validate({ ticker: '600519', rows: [{ period: 'x', revenue: '1' }] })).toMatch(/revenue/u);
  });

  it('instrument:dividend 接受理杏仁与 TuShare 两种形状', () => {
    const scene = MARKET_SCENES.find((one) => one.id === 'instrument:dividend');
    expect(scene?.version).toBe(1);
    expect(scene?.order).toEqual(['lixinger:company-dividend', 'tushare:dividend']);
    const validate = scene!.validate;
    expect(validate({
      ticker: '600519',
      rows: [{ date: '2025-06-20', exDate: '2025-06-26', dividendPerShare: 23.8 }],
    })).toBe(true);
    expect(validate({ ticker: '600519', rows: [{ date: '2024-06-19', content: '末期息HKD 5.30' }] })).toBe(true);
    expect(validate({ ticker: '600519', rows: [{ dividendPerShare: 1 }] })).toMatch(/date/u);
    expect(validate({ ticker: '600519', rows: [{ date: 'x', dividendPerShare: '1' }] })).toMatch(/dividendPerShare/u);
  });
});

describe('两融场景校验', () => {
  it('market:a-share-margin 接受上交所口径（融券余额可缺）', () => {
    const scene = MARKET_SCENES.find((one) => one.id === 'market:a-share-margin');
    expect(scene?.version).toBe(1);
    expect(scene?.order).toEqual(['sse:margin-trading', 'eastmoney:margin-trading']);
    const validate = scene!.validate;
    expect(validate({
      date: '2026-12-03',
      rows: [{ ticker: '600519', name: '贵州茅台', marginBalance: 1.2e10, marginBuy: 3e8 }],
    })).toBe(true);
    expect(validate({ date: '2026-12-03', rows: [{ ticker: '600000', name: '浦发银行', marginBalance: 5e9, shortBalance: 1.5e7 }] })).toBe(true);
  });

  it('market:a-share-margin 挡掉缺字段或非数值', () => {
    const validate = MARKET_SCENES.find((one) => one.id === 'market:a-share-margin')!.validate;
    expect(validate({ rows: [] })).toMatch(/date/u);
    expect(validate({ date: '2026-12-03' })).toMatch(/rows/u);
    expect(validate({ date: '2026-12-03', rows: [{ name: '缺代码', marginBalance: 1 }] })).toMatch(/ticker/u);
    expect(validate({ date: '2026-12-03', rows: [{ ticker: '600519', name: 'x' }] })).toMatch(/marginBalance/u);
    expect(validate({ date: '2026-12-03', rows: [{ ticker: '600519', name: 'x', marginBalance: 1, shortBalance: null }] }))
      .toMatch(/shortBalance/u);
  });
});

describe('涨停池场景校验', () => {
  it('market:a-share-limit-up 接受东财数字连板与同花顺文字连板', () => {
    const scene = MARKET_SCENES.find((one) => one.id === 'market:a-share-limit-up');
    expect(scene?.version).toBe(1);
    expect(scene?.order).toEqual(['eastmoney:limit-up', 'ths:limit-up']);
    const validate = scene!.validate;
    expect(validate({ count: 23, rows: [{ ticker: '600212', name: 'x', price: 10, changePct: 10, streak: 2 }] })).toBe(true);
    expect(validate({ date: '2026-12-03', rows: [{ ticker: '600212', name: 'x', streak: '2天2板', sealAmount: 1 }] })).toBe(true);
    expect(validate({ rows: [] })).toBe(true);
    expect(validate({ rows: [{ ticker: '600212' }] })).toMatch(/name/u);
    expect(validate({ rows: [{ ticker: '600212', name: 'x', streak: true }] })).toMatch(/streak/u);
    expect(validate({ rows: [{ ticker: '600212', name: 'x', price: '1' }] })).toMatch(/price/u);
  });
});

describe('ETF 持仓场景校验', () => {
  it('instrument:etf-holdings 接受东财/FMP 形状，也接受不带 ticker 的上游', () => {
    const scene = MARKET_SCENES.find((one) => one.id === 'instrument:etf-holdings');
    expect(scene?.version).toBe(1);
    expect(scene?.order).toEqual([
      'eastmoney:etf-holdings',
      'fmp:etf-holdings',
      'finnhub:etf-holdings',
    ]);
    const validate = scene!.validate;
    expect(validate({
      ticker: '510050',
      asOf: '2026-09-30',
      rows: [{ code: '600519', name: '贵州茅台', weightPercent: 9.12 }],
    })).toBe(true);
    expect(validate({ rows: [{ code: 'AAPL', name: 'Apple', weightPercent: 7.1 }] })).toBe(true);
    expect(validate({ rows: [] })).toBe(true);
  });

  it('instrument:etf-holdings 挡掉缺 code/name 或非数值权重', () => {
    const validate = MARKET_SCENES.find((one) => one.id === 'instrument:etf-holdings')!.validate;
    expect(validate(null)).toMatch(/对象/u);
    expect(validate({})).toMatch(/rows/u);
    expect(validate({ rows: [{ name: '缺代码' }] })).toMatch(/code/u);
    expect(validate({ rows: [{ code: '600519' }] })).toMatch(/name/u);
    expect(validate({ rows: [{ code: '600519', name: 'x', weightPercent: '9' }] })).toMatch(/weightPercent/u);
  });
});

describe('股东户数场景校验', () => {
  it('instrument:shareholder-count 接受东财与 TuShare 形状', () => {
    const scene = MARKET_SCENES.find((one) => one.id === 'instrument:shareholder-count');
    expect(scene?.version).toBe(1);
    expect(scene?.order).toEqual(['eastmoney:stock-ownership', 'tushare:holder-number']);
    const validate = scene!.validate;
    expect(validate({
      ticker: '600519',
      rows: [{ date: '2026-09-30', holderNum: 120000, changeRatio: -3.2 }],
    })).toBe(true);
    expect(validate({ ticker: '600519', rows: [{ date: '2026-06-30', holderNum: 130000 }] })).toBe(true);
    expect(validate({ ticker: '600519', rows: [] })).toBe(true);
  });

  it('instrument:shareholder-count 挡掉缺字段或非数值', () => {
    const validate = MARKET_SCENES.find((one) => one.id === 'instrument:shareholder-count')!.validate;
    expect(validate(null)).toMatch(/对象/u);
    expect(validate({ rows: [] })).toMatch(/ticker/u);
    expect(validate({ ticker: '600519' })).toMatch(/rows/u);
    expect(validate({ ticker: '600519', rows: [{ holderNum: 1 }] })).toMatch(/date/u);
    expect(validate({ ticker: '600519', rows: [{ date: '2026-09-30', holderNum: '1' }] })).toMatch(/holderNum/u);
    expect(validate({ ticker: '600519', rows: [{ date: '2026-09-30', holderNum: 1, changeRatio: '1' }] }))
      .toMatch(/changeRatio/u);
  });
});

describe('个股四榜场景校验', () => {
  it('market:a-share-movers 接受东财四榜与新浪的部分兜底', () => {
    const scene = MARKET_SCENES.find((one) => one.id === 'market:a-share-movers');
    expect(scene?.version).toBe(1);
    expect(scene?.order).toEqual(['eastmoney:a-share-movers', 'sina:a-share-movers']);
    const validate = scene!.validate;
    const row = { ticker: '600519', name: '贵州茅台', price: 1500, changePct: 3.5, netInflow: 1 };
    expect(validate({
      gainers: [row], losers: [], netInflow: [row], netOutflow: [], unavailable: [],
    })).toBe(true);
    expect(validate({
      gainers: [row], losers: [], netInflow: [], netOutflow: [],
      unavailable: ['losers', 'netInflow', 'netOutflow'],
    })).toBe(true);
  });

  it('market:a-share-movers 挡掉缺行字段或非法 unavailable', () => {
    const validate = MARKET_SCENES.find((one) => one.id === 'market:a-share-movers')!.validate;
    const empty = { gainers: [], losers: [], netInflow: [], netOutflow: [], unavailable: [] };
    expect(validate(null)).toMatch(/对象/u);
    expect(validate({ ...empty, gainers: [{ name: '缺代码', price: 1, changePct: 1 }] })).toMatch(/ticker/u);
    expect(validate({ ...empty, losers: [{ ticker: '600519', name: 'x', price: 1, changePct: '1' }] }))
      .toMatch(/changePct/u);
    expect(validate({ ...empty, unavailable: ['nope'] })).toMatch(/unavailable/u);
  });
});
