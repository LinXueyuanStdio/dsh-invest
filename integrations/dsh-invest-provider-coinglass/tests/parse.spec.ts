import { describe, expect, it } from 'vitest';
import {
  businessCodeOf,
  dataArrayOf,
  parseEtfFlowPoints,
  parseFundingRatePoints,
  parseLiquidationPoints,
  parseOpenInterestPoints,
} from '../src/host/parse.ts';

/** docs.coinglass.com 的 OpenAPI 样例（2026-12-23 访问）。 */
const LIQUIDATION = [
  {
    time: 1792458000000,
    aggregated_long_liquidation_usd: 12165585.73,
    aggregated_short_liquidation_usd: 120906.06,
  },
  {
    time: 1792461600000,
    aggregated_long_liquidation_usd: 24862.58,
    aggregated_short_liquidation_usd: 45514.68,
  },
];

const OPEN_INTEREST = [
  { time: 1792458000000, open: '52535242819', high: '52637733397', low: '52281644124', close: '52637733397' },
  { time: 1792461600000, open: '52623215076', high: '52728310819', low: '52524463381', close: '52663720045' },
];

const FUNDING = [
  { time: 1792458000000, open: '0.008789', high: '0.009085', low: '0.008441', close: '0.009059' },
  { time: 1792461600000, open: '0.009059', high: '0.009473', low: '0.008494', close: '0.009473' },
];

const ETF = [
  {
    timestamp: 1704931200000,
    flow_usd: 655300000,
    price_usd: 46663,
    etf_flows: [
      { etf_ticker: 'GBTC', flow_usd: -95100000 },
      { etf_ticker: 'IBIT', flow_usd: 111700000 },
    ],
  },
  {
    timestamp: 1705017600000,
    flow_usd: 203000000,
    price_usd: 46337.9,
    etf_flows: [
      { etf_ticker: 'GBTC', flow_usd: -484100000 },
      { etf_ticker: 'IBIT', flow_usd: 386000000 },
    ],
  },
];

describe('businessCodeOf / dataArrayOf', () => {
  it('code 是字符串或数字 0，msg 缺失时为空串', () => {
    expect(businessCodeOf({ code: '0' })).toEqual({ code: '0', message: '' });
    expect(businessCodeOf({ code: '401', msg: 'API key missing.' })).toEqual({ code: '401', message: 'API key missing.' });
    expect(businessCodeOf({ code: 0 })).toEqual({ code: '0', message: '' });
    expect(businessCodeOf({})).toBeUndefined();
    expect(businessCodeOf('nope')).toBeUndefined();
  });

  it('data 必须是数组', () => {
    expect(dataArrayOf({ code: '0', data: [] })).toEqual([]);
    expect(dataArrayOf({ code: '0', data: [1] })).toHaveLength(1);
    expect(dataArrayOf({ code: '0' })).toBeUndefined();
    expect(dataArrayOf(null)).toBeUndefined();
  });
});

describe('parseLiquidationPoints', () => {
  it('docs 样例：两列 USD 转 number，按 time 升序', () => {
    expect(parseLiquidationPoints(LIQUIDATION)).toEqual([
      { time: 1792458000000, longUsd: 12165585.73, shortUsd: 120906.06 },
      { time: 1792461600000, longUsd: 24862.58, shortUsd: 45514.68 },
    ]);
  });

  it('字符串数字、乱序、重复时间（后者覆盖）都能收', () => {
    const rows = [
      { time: 2, aggregated_long_liquidation_usd: '5', aggregated_short_liquidation_usd: '6' },
      { time: 1, aggregated_long_liquidation_usd: 7, aggregated_short_liquidation_usd: 8 },
      { time: 2, aggregated_long_liquidation_usd: 9, aggregated_short_liquidation_usd: 10 },
    ];
    expect(parseLiquidationPoints(rows)).toEqual([
      { time: 1, longUsd: 7, shortUsd: 8 },
      { time: 2, longUsd: 9, shortUsd: 10 },
    ]);
  });

  it('空数组是合法空；非空但全坏 → undefined；混入坏行只丢那一行', () => {
    expect(parseLiquidationPoints([])).toEqual([]);
    expect(parseLiquidationPoints([{ time: 1 }, { nope: true }])).toBeUndefined();
    expect(parseLiquidationPoints([LIQUIDATION[0], { time: 1 }])).toEqual([
      { time: 1792458000000, longUsd: 12165585.73, shortUsd: 120906.06 },
    ]);
  });

  it('负的清算额与坏时间被丢掉', () => {
    expect(parseLiquidationPoints([
      { time: 1, aggregated_long_liquidation_usd: -1, aggregated_short_liquidation_usd: 2 },
    ])).toBeUndefined();
    expect(parseLiquidationPoints([
      { time: 0, aggregated_long_liquidation_usd: 1, aggregated_short_liquidation_usd: 2 },
    ])).toBeUndefined();
  });
});

describe('parseOpenInterestPoints', () => {
  it('docs 样例：字符串 OHLC 转 number', () => {
    expect(parseOpenInterestPoints(OPEN_INTEREST)).toEqual([
      { time: 1792458000000, open: 52535242819, high: 52637733397, low: 52281644124, close: 52637733397 },
      { time: 1792461600000, open: 52623215076, high: 52728310819, low: 52524463381, close: 52663720045 },
    ]);
  });

  it('最新的数字字段也接受；负数与缺字段行被丢掉', () => {
    expect(parseOpenInterestPoints([
      { time: 3, open: 1, high: 2, low: 0.5, close: 1.5 },
      { time: 4, open: -1, high: 2, low: 1, close: 1 },
      { time: 5, open: 1, high: 2, low: 1 },
    ])).toEqual([{ time: 3, open: 1, high: 2, low: 0.5, close: 1.5 }]);
  });
});

describe('parseFundingRatePoints', () => {
  it('docs 样例：百分数原样保留（不乘 100）', () => {
    expect(parseFundingRatePoints(FUNDING)).toEqual([
      { time: 1792458000000, open: 0.008789, high: 0.009085, low: 0.008441, close: 0.009059 },
      { time: 1792461600000, open: 0.009059, high: 0.009473, low: 0.008494, close: 0.009473 },
    ]);
  });

  it('负费率可以（不按非负过滤）', () => {
    expect(parseFundingRatePoints([
      { time: 1, open: '-0.01', high: '0.02', low: '-0.03', close: '-0.005' },
    ])).toEqual([{ time: 1, open: -0.01, high: 0.02, low: -0.03, close: -0.005 }]);
  });
});

describe('parseEtfFlowPoints', () => {
  it('docs 样例：TS 毫秒时间、逐只 ETF 与负数净流出', () => {
    expect(parseEtfFlowPoints(ETF, 90)).toEqual([
      {
        time: 1704931200000,
        flowUsd: 655300000,
        priceUsd: 46663,
        etfFlows: [
          { ticker: 'GBTC', flowUsd: -95100000 },
          { ticker: 'IBIT', flowUsd: 111700000 },
        ],
      },
      {
        time: 1705017600000,
        flowUsd: 203000000,
        priceUsd: 46337.9,
        etfFlows: [
          { ticker: 'GBTC', flowUsd: -484100000 },
          { ticker: 'IBIT', flowUsd: 386000000 },
        ],
      },
    ]);
  });

  it('days 只留最近 N 天（上游是全量）', () => {
    const rows = [1, 2, 3, 4, 5].map((day) => ({
      timestamp: day * 86_400_000,
      flow_usd: day,
      price_usd: 100,
      etf_flows: [],
    }));
    expect(parseEtfFlowPoints(rows, 2)!.map((one) => one.time)).toEqual([4 * 86_400_000, 5 * 86_400_000]);
  });

  it('逐只 flow_usd 缺失 → null（不是 0）；缺 ticker 的行丢掉', () => {
    const rows = [{
      timestamp: 1,
      flow_usd: 10,
      price_usd: 2,
      etf_flows: [
        { etf_ticker: 'GBTC' },
        { flow_usd: 5 },
        { etf_ticker: 'IBIT', flow_usd: 5 },
      ],
    }];
    expect(parseEtfFlowPoints(rows, 90)![0]!.etfFlows).toEqual([
      { ticker: 'GBTC', flowUsd: null },
      { ticker: 'IBIT', flowUsd: 5 },
    ]);
  });

  it('etf_flows 不是数组的那一行不认；空 data 是合法空', () => {
    expect(parseEtfFlowPoints([{ timestamp: 1, flow_usd: 1, price_usd: 1, etf_flows: 'x' }], 90)).toBeUndefined();
    expect(parseEtfFlowPoints([], 90)).toEqual([]);
  });
});
