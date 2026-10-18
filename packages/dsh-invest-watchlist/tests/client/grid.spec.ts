/**
 * 纯函数:Grid 数据/列、sparkline、可见窗口。
 */

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROW_HEIGHT,
  buildGridPayload,
  nodeToText,
  sparkDataUri,
  visibleInstrumentIds,
  visibleRange,
} from '../../src/client/grid.ts';
import { resolveColumns } from '../../src/client/columns.ts';
import type { WatchlistColumnContribution, WatchlistItem, WatchlistQuote } from 'dsh-invest/client/service';

const t = (key: string): string => key;

/** 一行。 */
function item(index: number, groupId = 'g'): WatchlistItem {
  return {
    id: `i-${index}`,
    instrumentId: `cn:${index}` as never,
    groupId,
    order: index,
    addedAt: 1,
  };
}

/** 一只行情。 */
function quote(index: number, patch: Partial<WatchlistQuote> = {}): WatchlistQuote {
  return {
    instrumentId: `cn:${index}` as never,
    code: `${index}`,
    name: `股票${index}`,
    price: 10 + index,
    prevClose: 10,
    pct: index % 2 === 0 ? 1 : -1,
    chg: index % 2 === 0 ? 1 : -1,
    amount: index * 1e8,
    turnover: 1.23,
    vr: 0.88,
    spark: [1, 2, 3],
    providerId: 'test:x',
    asOf: 1,
    fetchedAt: 1,
    stale: false,
    ...patch,
  };
}

/** 九个内建列。 */
function columns() {
  return resolveColumns([
    { id: 'name', title: 'Name', width: 176, cell: () => '' },
    { id: 'price', title: 'Price', width: 94, cell: () => '' },
    { id: 'pct', title: 'Pct', width: 88, cell: () => '' },
    { id: 'chg', title: 'Chg', width: 82, cell: () => '' },
    { id: 'amount', title: 'Amount', width: 104, cell: () => '' },
    { id: 'turnover', title: 'Turnover', width: 74, cell: () => '' },
    { id: 'vr', title: 'VR', width: 66, cell: () => '' },
    { id: 'spark', title: 'Spark', width: 140, cell: () => '' },
    { id: 'status', title: 'Status', width: 64, cell: () => '' },
  ], undefined);
}

describe('nodeToText', () => {
  it('字符串/数字/数组/简单元素/空值', () => {
    expect(nodeToText('x')).toBe('x');
    expect(nodeToText(1)).toBe('1');
    expect(nodeToText(null)).toBe('—');
    expect(nodeToText(true)).toBe('—');
    expect(nodeToText(['a', 1])).toBe('a1');
    expect(nodeToText({ props: { children: 'hi' } })).toBe('hi');
    expect(nodeToText({ props: {} })).toBe('—');
    expect(nodeToText({ type: 'div' })).toBe('—');
  });
});

describe('sparkline', () => {
  it('两点以上生成 data URI;不足/非数/常量序列', () => {
    expect(sparkDataUri([1, 2, 3], true)).toContain('data:image/svg+xml');
    expect(sparkDataUri([1, 2, 3], true)).toContain('%23f6465d');
    expect(sparkDataUri([1, 2, 3], false)).toContain('%230ecb81');
    expect(sparkDataUri([1], true)).toBeUndefined();
    expect(sparkDataUri(undefined, true)).toBeUndefined();
    expect(sparkDataUri([1, Number.NaN], true)).toBeUndefined();
    expect(sparkDataUri([5, 5, 5], true)).toContain('polyline');
  });
});

describe('buildGridPayload', () => {
  it('0/1/1,234/10,000 行列数一致,行数等于输入', () => {
    for (const count of [0, 1, 1234, 10_000]) {
      const items = Array.from({ length: count }, (_, index) => item(index));
      const quotes = new Map(items.map((one, index) => [String(one.instrumentId), quote(index)]));
      const payload = buildGridPayload(items, quotes, columns(), t);
      expect(payload.columns).toHaveLength(9);
      expect(payload.data['name']).toHaveLength(count);
      expect(payload.data['__code']).toHaveLength(count);
      expect(payload.data['__pct']).toHaveLength(count);
    }
  });

  it('数值/格式化/状态/spark 都进了数据表', () => {
    const payload = buildGridPayload([item(0)], new Map([['cn:0', { ...quote(0), amount: 1.5e8 }]]), columns(), t);
    expect(payload.data['price']?.[0]).toBe(10);
    expect(payload.data['pct']?.[0]).toBe(1);
    expect(payload.data['amount']?.[0]).toBe('1.50亿');
    expect(payload.data['turnover']?.[0]).toBe('1.23%');
    expect(payload.data['vr']?.[0]).toBe('0.88');
    expect(payload.data['spark']?.[0]).toBe('1,2,3');
    expect(payload.data['status']?.[0]).toBe('status.normal');
    expect(payload.data['name']?.[0]).toBe('股票0');
    expect(payload.data['__code']?.[0]).toBe('0');
  });

  it('没有行情时给出占位,不伪造价格', () => {
    const payload = buildGridPayload([item(0)], new Map(), columns(), t);
    expect(payload.data['price']?.[0]).toBe('—');
    expect(payload.data['pct']?.[0]).toBe('—');
    expect(payload.data['amount']?.[0]).toBe('—');
    expect(payload.data['spark']?.[0]).toBe('');
    expect(payload.data['status']?.[0]).toBe('—');
  });

  it('注入列调用 cell(),文本进入数据表;隐藏列不出现', () => {
    const injected: WatchlistColumnContribution = { id: 'alert:pe', title: 'PE', width: 60, cell: () => 'PE=1' };
    const resolved = resolveColumns([injected], {
      sort: { key: 'order', dir: 'asc' },
      columns: [{ id: 'alert:pe', order: 0, width: 60, visible: false }],
    });
    const hidden = buildGridPayload([item(0)], new Map(), resolved, t);
    expect(hidden.columns).toEqual([]);
    expect(hidden.data['alert:pe']).toBeUndefined();
    const visible = buildGridPayload([item(0)], new Map(), resolveColumns([injected], undefined), t);
    expect(visible.data['alert:pe']?.[0]).toBe('PE=1');
  });

  it('列配置里带 formatter/style,spark 用 backgroundImage', () => {
    const payload = buildGridPayload([item(0)], new Map([['cn:0', { ...quote(0), amount: 1.5e8 }]]), columns(), t);
    const spark = payload.columns.find((column) => column.id === 'spark');
    const style = spark?.cells?.style?.call({ value: '1,2,3', row: { data: {}, index: 0 }, column: { id: 'spark' } });
    expect(style).toMatchObject({ backgroundRepeat: 'no-repeat' });
    const price = payload.columns.find((column) => column.id === 'price');
    expect(price?.cells?.style?.call({
      value: 10,
      row: { data: { __pct: -1 }, index: 0 },
      column: { id: 'price' },
    })).toMatchObject({ color: 'var(--wl-down)' });
    const name = payload.columns.find((column) => column.id === 'name');
    expect(name?.cells?.formatter?.call({
      value: '<x>',
      row: { data: { __code: '<1>' }, index: 0 },
      column: { id: 'name' },
    })).toContain('&lt;x&gt;');
  });

  it('spark 的值非法时 style 返回 backgroundImage:none', () => {
    const payload = buildGridPayload([item(0)], new Map(), columns(), t);
    const spark = payload.columns.find((column) => column.id === 'spark');
    expect(spark?.cells?.style?.call({ value: '', row: { data: {}, index: 0 }, column: { id: 'spark' } }))
      .toEqual({ backgroundImage: 'none' });
  });
});

describe('可见窗口', () => {
  it('按滚动位置与行高算闭区间,带缓冲;total 0 时 0..0', () => {
    expect(visibleRange(0, 34, 340, 100, 0)).toEqual({ start: 0, end: 10 });
    expect(visibleRange(340, 34, 340, 100, 2)).toEqual({ start: 8, end: 22 });
    expect(visibleRange(-10, 0, 0, 0)).toEqual({ start: 0, end: 0 });
    expect(DEFAULT_ROW_HEIGHT).toBe(34);
  });

  it('取窗口内的 instrumentId 并去重;越界不抛', () => {
    const items = [item(1), item(2), item(2), item(3)];
    expect(visibleInstrumentIds(items, { start: 0, end: 3 })).toEqual(['cn:1', 'cn:2', 'cn:3']);
    expect(visibleInstrumentIds(items, { start: 2, end: 99 })).toEqual(['cn:2', 'cn:3']);
    expect(visibleInstrumentIds([], { start: 0, end: 0 })).toEqual([]);
  });
});
