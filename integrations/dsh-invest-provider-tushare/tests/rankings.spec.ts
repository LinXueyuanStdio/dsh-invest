/**
 * 首页榜的载荷映射：TuShare 的列名与首页「龙虎榜」的字段不同。
 *
 * @module tests/rankings
 */

import { describe, expect, it } from 'vitest';
import { lhbRowsOf, moneyflowNetOutflowOf } from '../src/host/rankings.ts';

describe('lhbRowsOf', () => {
  it('ts_code 剥成 6 位，net_amount 变 netBuy', () => {
    const payload = { api: 'top_list', fields: [], rows: [
      { ts_code: '600519.SH', name: '贵州茅台', net_amount: 1.2e8, pct_change: 3.1, reason: '日涨幅偏离' },
    ] };
    expect(lhbRowsOf(payload).rows).toEqual([
      { ticker: '600519', name: '贵州茅台', netBuy: 120000000, changePct: 3.1, reason: '日涨幅偏离' },
    ]);
  });

  it('缺代码或净额的行丢掉', () => {
    expect(lhbRowsOf({ rows: [{ name: '无码', net_amount: 1 }, { ts_code: '600519.SH', name: '茅台' }] }).rows)
      .toEqual([]);
    expect(lhbRowsOf({ rows: null }).rows).toEqual([]);
  });
});

describe('moneyflowNetOutflowOf', () => {
  it('netOutflow 的行补上首页的 netInflow 列名', () => {
    const payload = { netOutflow: [
      { ticker: '000001', name: '平安银行', mainNet: -88000000, mainPct: -6.1, changePct: -1.2 },
    ] };
    expect(moneyflowNetOutflowOf(payload)).toEqual({
      netOutflow: [
        { ticker: '000001', name: '平安银行', mainNet: -88000000, mainPct: -6.1, changePct: -1.2, netInflow: -88000000 },
      ],
    });
  });

  it('netOutflow 不是数组时给空数组', () => {
    expect(moneyflowNetOutflowOf({})).toEqual({ netOutflow: [] });
  });
});
