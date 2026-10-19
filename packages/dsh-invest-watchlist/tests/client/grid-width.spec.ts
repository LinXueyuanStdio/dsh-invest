/**
 * 表格宽度:列宽之和不足时由名称列吸收,不能把空白留在右侧。
 */
import { describe, expect, it } from 'vitest';
import { stretchColumnsToWidth } from '../../src/client/components/grid-table.tsx';
import type { ResolvedColumn } from '../../src/client/columns.ts';

function column(id: string, width: number): ResolvedColumn {
  return { contribution: { id }, width, explicit: true } as unknown as ResolvedColumn;
}

describe('stretchColumnsToWidth', () => {
  it('把差额加到名称列', () => {
    const columns = [column('dsh-invest-watchlist:name', 152), column('dsh-invest-watchlist:price', 92)];
    const stretched = stretchColumnsToWidth(columns, 400);
    expect(stretched[0]?.width).toBe(308);
    expect(stretched[1]?.width).toBe(92);
    expect(stretched.reduce((sum, one) => sum + one.width, 0)).toBe(400);
  });

  it('没有名称列时给第一列', () => {
    const stretched = stretchColumnsToWidth([column('price', 92), column('status', 56)], 200);
    expect(stretched[0]?.width).toBe(144);
  });

  it('窄面板不压缩,继续横向滚动', () => {
    const columns = [column('name', 152), column('price', 92)];
    expect(stretchColumnsToWidth(columns, 100)).toBe(columns);
  });
});
