/**
 * `eastmoney:stock-ownership` → `instrument:shareholder-count` 的映射。
 *
 * @module tests/scene-adapt
 */

import { describe, expect, it } from 'vitest';
import { toHolderCountScene } from '../src/host/scene-adapt.ts';

describe('toHolderCountScene', () => {
  it('从五段 bundle 里挑出 holders，并保留环比', () => {
    expect(toHolderCountScene({
      ticker: '600519',
      sections: {
        holders: {
          status: 'ready',
          rows: [
            { date: '2026-09-30', holderNum: 120000, changeRatio: -3.2 },
            { date: '2026-06-30', holderNum: 124000 },
          ],
        },
        margin: { status: 'ready', rows: [] },
      },
    })).toEqual({
      ticker: '600519',
      rows: [
        { date: '2026-09-30', holderNum: 120000, changeRatio: -3.2 },
        { date: '2026-06-30', holderNum: 124000 },
      ],
    });
  });

  it('坏行丢掉；没有 holders 段给空表', () => {
    expect(toHolderCountScene({
      ticker: '600519',
      sections: { holders: { status: 'ready', rows: [{ date: '', holderNum: 1 }, { date: 'x', holderNum: Number.NaN }] } },
    })).toEqual({ ticker: '600519', rows: [] });
    expect(toHolderCountScene({ ticker: '600519', sections: {} })).toEqual({ ticker: '600519', rows: [] });
  });
});
