/**
 * 表格宽度:列宽之和不足时由名称列吸收,不能把空白留在右侧。
 */
import { describe, expect, it } from 'vitest';
import { fitColumnsToWidth, stretchColumnsToWidth } from '../../src/client/components/grid-table.tsx';
import type { ResolvedColumn } from '../../src/client/columns.ts';

function column(id: string, width: number): ResolvedColumn {
  return { contribution: { id }, width, visible: true } as unknown as ResolvedColumn;
}

describe('stretchColumnsToWidth', () => {
  it('差额均分给所有列,不再全给名称列', () => {
    const columns = [column('dsh-invest-watchlist:name', 152), column('dsh-invest-watchlist:price', 92)];
    const stretched = stretchColumnsToWidth(columns, 400);
    expect(stretched[0]?.width).toBe(230);
    expect(stretched[1]?.width).toBe(170);
    expect(stretched.reduce((sum, one) => sum + one.width, 0)).toBe(400);
  });

  it('没有名称列时同样均分', () => {
    const stretched = stretchColumnsToWidth([column('price', 92), column('status', 56)], 200);
    expect(stretched[0]?.width).toBe(118);
    expect(stretched[1]?.width).toBe(82);
  });

  it('窄面板不压缩,继续横向滚动', () => {
    const columns = [column('name', 152), column('price', 92)];
    expect(stretchColumnsToWidth(columns, 100)).toBe(columns);
  });
});

it('窄面板放得下用户勾选的标签列时保留它', () => {
  const name = column('name', 152);
  const source = column('dsh-invest-watchlist:source', 100);
  const settle = column('dsh-invest-watchlist:settle', 96);
  expect(fitColumnsToWidth([name, source, settle], 260)).toEqual([name, source]);
  expect(fitColumnsToWidth([name, settle, source], 350)).toEqual([name, settle, source]);
});

it('按实际列宽保留走势，窄屏让出成交额，宽度足够后再显示', () => {
  const columns = [column('name', 152), column('price', 92), column('amount', 92), column('spark', 84)];
  expect(fitColumnsToWidth(columns, 390).map((one) => one.contribution.id)).toEqual(['name', 'price', 'spark']);
  expect(fitColumnsToWidth(columns, 420)).toEqual(columns);
});
