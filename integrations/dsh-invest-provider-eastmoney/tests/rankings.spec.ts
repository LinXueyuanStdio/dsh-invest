/**
 * 首页榜的载荷映射：把东财的 dataset 载荷折成首页场景声明的形状。
 *
 * @module tests/rankings
 */

import { describe, expect, it } from 'vitest';
import { popularityItemsOf } from '../src/host/rankings.ts';

describe('popularityItemsOf', () => {
  it('rows 映射成首页人气榜的 items，字段原样保留', () => {
    const payload = { count: 1, enriched: true, rows: [
      { ticker: '600519', name: '贵州茅台', price: 1500, changePct: 1.2, rank: 1, rankChange: 3 },
    ] };
    expect(popularityItemsOf(payload)).toEqual({ items: [payload.rows[0]] });
  });

  it('过滤坏行，保留未补全名称和价格的真实排名', () => {
    expect(popularityItemsOf({ rows: [{ name: '坏行' }, { ticker: '600519', rank: 1 }] }))
      .toEqual({ items: [{ ticker: '600519', rank: 1 }] });
  });

  it('明确空榜可通过首页场景', () => {
    expect(popularityItemsOf({ count: 0, enriched: true, rows: [] })).toEqual({ items: [] });
    expect(popularityItemsOf({ rows: [] })).toEqual({ items: [] });
  });

  it.each([null, { unrelated: true }, { rows: 'nope' }, { count: 1, rows: [] },
    { rows: [null, {}] }, { rows: [{ ticker: '600519' }] }, { rows: [{ ticker: 'bad', rank: 1 }] },
  ])('损坏的载荷 %j 不能映射成空榜', (payload) => {
    expect(() => popularityItemsOf(payload)).toThrow(expect.objectContaining({ code: 'upstream-error' }));
  });
});
