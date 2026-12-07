/**
 * TuShare 原始表格 → 详情页场景的映射。
 *
 * @module tests/scene-adapt
 */

import { describe, expect, it } from 'vitest';
import { toHolderCountScene } from '../src/host/scene-adapt.ts';

describe('toHolderCountScene', () => {
  it('按日期升序、把 holder_num 映射成 holderNum，并算环比', () => {
    expect(toHolderCountScene({
      ticker: '600519',
      rows: [
        { end_date: '20260630', holder_num: '124000' },
        { end_date: '20260930', holder_num: '120000' },
      ],
    })).toEqual({
      ticker: '600519',
      rows: [
        { date: '2026-06-30', holderNum: 124000 },
        { date: '2026-09-30', holderNum: 120000, changeRatio: (120000 - 124000) / 124000 * 100 },
      ],
    });
  });

  it('没有日期/户数的行丢掉；没有 ticker 时从 ts_code 取', () => {
    expect(toHolderCountScene({
      rows: [
        { ts_code: '600519.SH', ann_date: '20260930', holder_num: 120000 },
        { ann_date: '20260930' },
      ],
    })).toEqual({ ticker: '600519', rows: [{ date: '2026-09-30', holderNum: 120000 }] });
  });
});
