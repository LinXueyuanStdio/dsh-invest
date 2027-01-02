import { expect, it } from 'vitest';
import { distributionOf } from '../../../src/client/rankings/distribution.tsx';
import { formatRankingValue } from '../../../src/client/rankings/format.ts';
import { rowsOf } from '../../../src/client/rankings/rows.ts';
import { homeRankingBuiltins } from '../../../src/client/rankings/builtin.ts';

const column = { key: 'rank', path: 'rank', label: { zh: '名次变化', en: 'Rank change' }, kind: 'delta' } as const;
it('保留负数、最大值及重复值，忽略缺失值并按榜内样本计算中位数', () => {
  const rows = [null, -8, -1, '0', 1, 8, 8, ''].map((rank, i) => ({ key: String(i), name: String(i), values: { rank } }));
  const result = distributionOf(rows, column)!;
  expect(result.median).toBe(.5);
  expect(result.bins.flat().map(p => p.value)).toEqual([-8, -1, 0, 1, 8, 8]);
  expect(formatRankingValue(-8, column)).toBe('-8');
  expect(distributionOf(rows.slice(0, 4), column)).toBeUndefined();
});
it('热榜保留热度与概念标签', () => {
  const { entry } = homeRankingBuiltins().find(b => b.entry.id === 'dsh-invest-home:ths-hot')!;
  const rows = rowsOf({ items: [{ ticker: '002086', name: '东方海洋', heat: 102, tag: '持续上榜', concepts: ['预制菜'] }] }, entry);
  expect(rows?.[0]?.subtitle).toBe('持续上榜 · 预制菜');
  expect(rows?.[0]?.values.heat).toBe(102);
});

it('极端涨幅保留在尾部，负收益、平盘与常见涨幅仍能区分', () => {
  const rows = [-8, -3, 0, 2, 7, 197].map(rank => ({ key: String(rank), name: String(rank), values: { rank } }));
  const result = distributionOf(rows, { ...column, kind: 'percent' })!;
  expect(result.edges).toEqual([-5, -1, 1, 5]);
  expect(result.bins.map(bin => bin.length)).toEqual([1, 1, 1, 1, 2]);
  expect(result.max).toBe(197);
});
