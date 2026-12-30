/**
 * 首页 A 股涨幅榜的载荷映射：新浪列表给 `code`/`amount`，首页要 `ticker`/`turnover`。
 *
 * @module tests/rankings
 */

import { describe, expect, it } from 'vitest';
import { aShareGainersOf, aShareMoversSceneOf } from '../src/host/rankings.ts';

describe('aShareGainersOf', () => {
  it('code → ticker、amount → turnover，其余字段原样', () => {
    const payload = { rows: [
      { code: '920505', name: '九菱科技', price: 28.28, change: 6.52, changePct: 29.963, amount: 111402715 },
    ] };
    expect(aShareGainersOf(payload)).toEqual({ rows: [
      {
        code: '920505', name: '九菱科技', price: 28.28, change: 6.52, changePct: 29.963,
        amount: 111402715, ticker: '920505', turnover: 111402715,
        target: { venue: 'sina.cn', ticker: 'bj920505' },
      },
    ] });
  });

  it('部分坏行可跳过，全坏行应拒绝，显式空数组保留', () => {
    const valid = { code: '600519', name: '贵州茅台', price: 1500, changePct: 1 };
    expect(aShareGainersOf({ rows: [{}, valid] }).rows).toHaveLength(1);
    expect(() => aShareGainersOf({ rows: [{ name: '坏行' }] })).toThrow();
    expect(aShareGainersOf({ rows: [] })).toEqual({ rows: [] });
  });
});

describe('aShareMoversSceneOf', () => {
  it('只把涨幅榜映射进场景，另外三榜标 unavailable', () => {
    expect(aShareMoversSceneOf({ rows: [
      { code: '920505', name: '九菱科技', price: 28.28, changePct: 29.963 },
    ] })).toEqual({
      gainers: [{ ticker: '920505', name: '九菱科技', price: 28.28, changePct: 29.963 }],
      losers: [],
      netInflow: [],
      netOutflow: [],
      unavailable: ['losers', 'netInflow', 'netOutflow'],
    });
  });

  it('全坏行不能映射成空涨幅榜', () => {
    expect(() => aShareMoversSceneOf({ rows: [{ name: '坏行' }] })).toThrow();
    expect(aShareMoversSceneOf({ rows: [] }).gainers).toEqual([]);
  });
});
