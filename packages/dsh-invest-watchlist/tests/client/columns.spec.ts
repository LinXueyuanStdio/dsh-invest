/**
 * 列合并与视图持久化。
 */

import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_COLUMN_IDS,
  builtInColumns,
  clampWidth,
  columnTitle,
  moveColumn,
  resolveColumns,
  syncViewColumns,
  withColumnVisibility,
  withColumnWidth,
  withSort,
} from '../../src/client/columns.ts';
import type { WatchlistColumnContribution, WatchlistView } from 'dsh-invest/client/service';
import { interpolate } from '../../src/client/i18n.ts';
import { DICT_ZH } from '../../src/client/i18nZh.ts';

const t = (key: string): string => interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key);

/** 注入列。 */
function injected(id = 'alert:pe'): WatchlistColumnContribution {
  return { id, title: 'PE', width: 80, cell: () => '—' };
}

describe('内建列', () => {
  it('9 列、顺序固定、标题跟随语言', () => {
    const columns = builtInColumns(() => t);
    expect(columns.map((column) => column.id)).toEqual([...BUILT_IN_COLUMN_IDS]);
    expect(columns).toHaveLength(9);
    expect(columnTitle(columns[0]!.title)).toBe('名称 / 代码');
    expect(columnTitle(columns[0]!.title)).toBe(t('column.name'));
    expect(columns[0]!.cell({ item: { id: 'i', instrumentId: 'cn:1' as never, groupId: 'g', order: 0, addedAt: 1 }, t })).toBe('cn:1');
  });

  it('内建列的 cell 对缺行情给出可读占位', () => {
    const columns = builtInColumns(() => t);
    const byId = new Map(columns.map((column) => [column.id, column]));
    const item = { id: 'i', instrumentId: 'cn:1' as never, groupId: 'g', order: 0, addedAt: 1 };
    expect(byId.get('dsh-invest-watchlist:price')?.cell({ item, t })).toBe('—');
    expect(byId.get('dsh-invest-watchlist:spark')?.cell({ item, t })).toBe('');
    expect(byId.get('dsh-invest-watchlist:status')?.cell({ item, t })).toBe('—');
  });
});

describe('宽度', () => {
  it('夹到 40–600,非数回落到 120', () => {
    expect(clampWidth(Number.NaN)).toBe(120);
    expect(clampWidth(-1)).toBe(40);
    expect(clampWidth(601)).toBe(600);
    expect(clampWidth(176)).toBe(176);
  });
});

describe('合并', () => {
  it('没有 view 时按注册顺序,宽度来自贡献', () => {
    const resolved = resolveColumns([injected('a:a'), injected('b:b')], undefined);
    expect(resolved.map((column) => column.contribution.id)).toEqual(['a:a', 'b:b']);
    expect(resolved[0]?.width).toBe(80);
    expect(resolved[0]?.visible).toBe(true);
  });

  it('view 的 order/width/visible 生效;未知列 id 不影响渲染但会被写回保留', () => {
    const view: WatchlistView = {
      sort: { key: 'pct', dir: 'desc' },
      columns: [
        { id: 'b:b', order: 0, width: 100, visible: false },
        { id: 'a:a', order: 1, width: 10, visible: true },
        { id: 'gone:x', order: 2, width: 90, visible: true },
      ],
    };
    const resolved = resolveColumns([injected('a:a'), injected('b:b')], view);
    expect(resolved.map((column) => column.contribution.id)).toEqual(['b:b', 'a:a']);
    expect(resolved[0]).toMatchObject({ width: 100, visible: false });
    expect(resolved[1]?.width).toBe(40);
    const synced = syncViewColumns(view, resolved);
    expect(synced.map((entry) => entry.id)).toEqual(['b:b', 'a:a', 'gone:x']);
    expect(synced[2]?.width).toBe(90);
  });

  it('显示顺序相同时按 id 排,避免注册顺序不稳定', () => {
    const view: WatchlistView = {
      sort: { key: 'order', dir: 'asc' },
      columns: [
        { id: 'b:b', order: 0, width: 100, visible: true },
        { id: 'a:a', order: 0, width: 100, visible: true },
      ],
    };
    expect(resolveColumns([injected('a:a'), injected('b:b')], view).map((column) => column.contribution.id))
      .toEqual(['a:a', 'b:b']);
  });
});

describe('视图写回', () => {
  const view: WatchlistView = {
    sort: { key: 'pct', dir: 'desc' },
    columns: [{ id: 'a:a', order: 0, width: 80, visible: true }],
  };
  const columns = resolveColumns([injected('a:a'), injected('b:b')], view);

  it('改显隐', () => {
    const next = withColumnVisibility(view, columns, 'b:b', false);
    expect(next.sort).toEqual(view.sort);
    expect(next.columns.find((entry) => entry.id === 'b:b')?.visible).toBe(false);
  });

  it('改宽度(夹住)', () => {
    expect(withColumnWidth(view, columns, 'a:a', 999).columns.find((entry) => entry.id === 'a:a')?.width).toBe(600);
    expect(withColumnWidth(undefined, columns, 'a:a', 100).columns[0]?.width).toBe(100);
  });

  it('上移/下移;边界与不存在 id 时原样写回', () => {
    expect(moveColumn(view, columns, 'b:b', -1).columns.map((entry) => entry.id)).toEqual(['b:b', 'a:a']);
    expect(moveColumn(view, columns, 'a:a', -1).columns.map((entry) => entry.id)).toEqual(['a:a', 'b:b']);
    expect(moveColumn(view, columns, 'nope', 1).columns.map((entry) => entry.id)).toEqual(['a:a', 'b:b']);
    expect(moveColumn(undefined, [], 'nope', 1).sort).toEqual({ key: 'order', dir: 'asc' });
  });

  it('改排序保留未知列', () => {
    const withUnknown: WatchlistView = {
      sort: { key: 'order', dir: 'asc' },
      columns: [{ id: 'gone:x', order: 9, width: 90, visible: true }],
    };
    expect(withSort(withUnknown, 'price', 'desc')).toEqual({
      sort: { key: 'price', dir: 'desc' },
      columns: withUnknown.columns,
    });
    expect(withSort(undefined, 'pct', 'asc')).toEqual({ sort: { key: 'pct', dir: 'asc' }, columns: [] });
  });
});
