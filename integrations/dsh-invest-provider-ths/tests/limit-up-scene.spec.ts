/**
 * `ths:limit-up` → 行情页涨停池场景的映射（文字连板、封单额、板型）。
 */

import { describe, expect, it } from 'vitest';
import { toLimitUpScene } from '../src/host/scene-adapt.ts';

describe('toLimitUpScene', () => {
  it('firstSealAt → time，文字连板原样，缺字段省略', () => {
    const payload = toLimitUpScene({
      date: '2026-12-03',
      items: [
        {
          ticker: '600212', name: '绿能慧充', price: 10.2, changePct: 10.02,
          streak: '2天2板', reason: '储能+充电桩', boardType: '换手板',
          sealAmount: 1.2e8, firstSealAt: '09:31:00',
        },
        { ticker: '000001', name: '平安银行' },
        { ticker: 'sh600001', name: '坏代码' },
      ],
    });
    expect(payload.date).toBe('2026-12-03');
    expect(payload.rows).toEqual([
      {
        ticker: '600212', name: '绿能慧充', price: 10.2, changePct: 10.02,
        streak: '2天2板', time: '09:31:00', reason: '储能+充电桩',
        boardType: '换手板', sealAmount: 120_000_000,
      },
      { ticker: '000001', name: '平安银行' },
    ]);
  });

  it('空池合法，损坏的载荷应让核心切源', () => {
    expect(toLimitUpScene({ items: [] })).toEqual({ rows: [] });
    expect(() => toLimitUpScene(null)).toThrow();
    expect(() => toLimitUpScene({ items: 'x' })).toThrow();
  });
});
