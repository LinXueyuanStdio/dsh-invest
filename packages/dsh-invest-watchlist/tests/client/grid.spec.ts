/**
 * 纯函数:Grid 数据/列、格式化/配色、sparkline、宽度裁列、可见窗口。
 */

import { describe, expect, it } from 'vitest';
import {
  COLUMN_MIN_WIDTHS,
  DEFAULT_ROW_HEIGHT,
  buildGridPayload,
  columnMinWidth,
  fitColumnsToWidth,
  maxPriorityForWidth,
  nodeToText,
  signOf,
  sparkDataUri,
  visibleInstrumentIds,
  visibleRange,
  type GridPayload,
} from '../../src/client/grid.ts';
import {
  builtInColumns,
  columnKind,
  resolveColumns,
  type ResolvedColumn,
} from '../../src/client/columns.ts';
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

/** 九个内建列;显式全部可见,格式化用例不受默认显隐影响。 */
function columns(): ResolvedColumn[] {
  const contributions: WatchlistColumnContribution[] = [
    { id: 'name', title: 'Name', width: 148, cell: () => '' },
    { id: 'price', title: 'Price', width: 92, cell: () => '' },
    { id: 'pct', title: 'Pct', width: 80, cell: () => '' },
    { id: 'chg', title: 'Chg', width: 84, cell: () => '' },
    { id: 'amount', title: 'Amount', width: 96, cell: () => '' },
    { id: 'turnover', title: 'Turnover', width: 72, cell: () => '' },
    { id: 'vr', title: 'VR', width: 60, cell: () => '' },
    { id: 'spark', title: 'Spark', width: 88, cell: () => '' },
    { id: 'status', title: 'Status', width: 56, cell: () => '' },
  ];
  return resolveColumns(contributions, {
    sort: { key: 'order', dir: 'asc' },
    columns: contributions.map((column, index) => ({
      id: column.id,
      order: index,
      width: column.width,
      visible: true,
    })),
  });
}

/** 一列的单元格 formatter。 */
function format(payload: GridPayload, id: string, value: unknown): string {
  const column = payload.columns.find((one) => one.id === id);
  if (column?.cells?.formatter === undefined) throw new Error(`no formatter for ${id}`);
  return column.cells.formatter.call({ value, row: { data: {}, index: 0 }, column: { id } });
}

/** 一列的单元格 style。 */
function styleOf(payload: GridPayload, id: string, value: unknown, data: Record<string, unknown> = {}): Record<string, string> {
  const column = payload.columns.find((one) => one.id === id);
  if (column?.cells?.style === undefined) throw new Error(`no style for ${id}`);
  return column.cells.style.call({ value, row: { data, index: 0 }, column: { id } });
}

/** 只用来取 formatter/style 的载荷。 */
function payloadOf(locale = 'en'): GridPayload {
  return buildGridPayload([item(0)], new Map(), columns(), t, undefined, locale);
}

/** 列的短名。 */
function kinds(list: readonly ResolvedColumn[]): string[] {
  return list.map((column) => columnKind(column.contribution.id));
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

describe('数值格式化', () => {
  const payload = payloadOf('en');

  it('价格:千分位、>=1 两位小数、<1 四位小数;字符串也认', () => {
    expect(format(payload, 'price', 81_491.04)).toBe('81,491.04');
    expect(format(payload, 'price', '81491.04')).toBe('81,491.04');
    expect(format(payload, 'price', 1_000)).toBe('1,000.00');
    expect(format(payload, 'price', 0.123_45)).toBe('0.1235');
    expect(format(payload, 'price', 0)).toBe('0.0000');
    expect(format(payload, 'price', '—')).toBe('—');
    expect(format(payload, 'price', undefined)).toBe('—');
  });

  it('涨跌幅:非零带符号,零不带', () => {
    expect(format(payload, 'pct', 0.15)).toBe('+0.15%');
    expect(format(payload, 'pct', '-0.15')).toBe('-0.15%');
    expect(format(payload, 'pct', 0)).toBe('0.00%');
    expect(format(payload, 'pct', undefined)).toBe('—');
  });

  it('涨跌额:与百分比同一套符号', () => {
    expect(format(payload, 'chg', 0.31)).toBe('+0.31');
    expect(format(payload, 'chg', -0.31)).toBe('-0.31');
    expect(format(payload, 'chg', 0)).toBe('0.00');
  });

  it('成交额/换手/量比:紧凑记法随语言变,缺值是 —', () => {
    expect(format(payload, 'amount', 1.5e8)).toBe('150M');
    expect(format(payloadOf('zh'), 'amount', 1.5e8)).toBe('1.5亿');
    expect(format(payload, 'turnover', 1.23)).toBe('1.23%');
    expect(format(payload, 'vr', 0.88)).toBe('0.88');
    expect(format(payload, 'amount', undefined)).toBe('—');
    expect(format(payload, 'turnover', undefined)).toBe('—');
    expect(format(payload, 'vr', undefined)).toBe('—');
  });

  it('signOf:0/缺失是 flat,字符串也认', () => {
    expect(signOf(1)).toBe('up');
    expect(signOf('-0.15')).toBe('down');
    expect(signOf(0)).toBe('flat');
    expect(signOf('0')).toBe('flat');
    expect(signOf(undefined)).toBe('flat');
    expect(signOf('—')).toBe('flat');
  });
});

describe('数值配色', () => {
  const payload = payloadOf('en');

  it('价格的方向只来自可见的 pct 数据列', () => {
    expect(styleOf(payload, 'price', '81491.04', { pct: '-0.15' })).toMatchObject({ color: 'var(--wl-down)' });
    expect(styleOf(payload, 'price', '81491.04', { pct: 0.15 })).toMatchObject({ color: 'var(--wl-up)' });
    expect(styleOf(payload, 'price', '81491.04', { pct: 0 })).toMatchObject({ color: 'var(--wl-flat)' });
    // `__pct` 不是数据键:读它会让所有价格都变成中性。
    expect(styleOf(payload, 'price', '81491.04', { __pct: -1 })).toMatchObject({ color: 'var(--wl-flat)' });
    // pct 列被裁掉/隐藏时不猜方向。
    expect(styleOf(payload, 'price', '81491.04')).toMatchObject({ color: 'var(--wl-flat)' });
  });

  it('pct/chg 按自己的符号;零是中性', () => {
    expect(styleOf(payload, 'pct', '+0.15')).toMatchObject({ color: 'var(--wl-up)' });
    expect(styleOf(payload, 'pct', -0.15)).toMatchObject({ color: 'var(--wl-down)' });
    expect(styleOf(payload, 'pct', 0)).toMatchObject({ color: 'var(--wl-flat)' });
    expect(styleOf(payload, 'chg', 0.31)).toMatchObject({ color: 'var(--wl-up)' });
    expect(styleOf(payload, 'chg', '-0.31')).toMatchObject({ color: 'var(--wl-down)' });
  });

  it('数值列右对齐 + tabular-nums;成交额/换手/量比是次要色', () => {
    for (const id of ['price', 'pct', 'chg', 'amount', 'turnover', 'vr']) {
      expect(styleOf(payload, id, 1)).toMatchObject({ textAlign: 'right', fontVariantNumeric: 'tabular-nums' });
    }
    expect(styleOf(payload, 'amount', 1.5e8)).toMatchObject({ color: 'var(--wl-text-soft)' });
    expect(styleOf(payload, 'turnover', 1.23)).toMatchObject({ color: 'var(--wl-text-soft)' });
    expect(styleOf(payload, 'vr', 0.88)).toMatchObject({ color: 'var(--wl-text-soft)' });
  });
});

describe('名称单元格', () => {
  const payload = payloadOf('en');
  const nameOf = (value: string): string => format(payload, 'name', value);

  it('名称与代码相同:符号只写一次,第二行是 市场 · 代码', () => {
    const html = nameOf('BTCUSDT\u0000BTCUSDT\u0000BINANCE');
    expect(html).toContain('>BTCUSDT<');
    expect(html).toContain('BINANCE · BTCUSDT');
    // 纯 ticker 只出现一次(BTCUSDT 的第二次出现带市场前缀)。
    expect(html.match(/>BTCUSDT</g)).toHaveLength(1);
  });

  it('同名且没有市场:不写重复的第二行', () => {
    const html = nameOf('BTCUSDT\u0000BTCUSDT\u0000');
    expect(html).toContain('>BTCUSDT<');
    expect(html).not.toContain('dsh-invest-watchlist-code');
    expect(html.match(/BTCUSDT/g)).toHaveLength(1);
  });

  it('名称与代码不同:name + 代码 · 市场', () => {
    const html = nameOf('比特币\u0000BTCUSDT\u0000BINANCE');
    expect(html).toContain('>比特币<');
    expect(html).toContain('BTCUSDT · BINANCE');
  });

  it('转义两个字段', () => {
    const html = nameOf('<x>\u0000<1>\u0000<bin>');
    expect(html).toContain('&lt;x&gt;');
    expect(html).toContain('&lt;1&gt;');
    expect(html).not.toContain('<x>');
  });
});

describe('列定义', () => {
  it('全部关闭 Grid 自己的排序(surface 是唯一排序权威)并带最小宽度', () => {
    const payload = buildGridPayload([item(0)], new Map(), columns(), t);
    expect(payload.columns).toHaveLength(9);
    for (const column of payload.columns) {
      expect(column.sorting).toEqual({ enabled: false });
      expect(column.width).toBeGreaterThanOrEqual(columnMinWidth(column.id));
    }
    expect(payload.columns.find((column) => column.id === 'price')?.width).toBe(92);
    expect(COLUMN_MIN_WIDTHS['name']).toBe(148);
  });

  it('用户把列改得比最小宽度还窄时,Grid 仍按最小宽度画', () => {
    const resolved = resolveColumns(
      [{ id: 'price', title: 'Price', width: 92, cell: () => '' }],
      { sort: { key: 'order', dir: 'asc' }, columns: [{ id: 'price', order: 0, width: 40, visible: true }] },
    );
    const payload = buildGridPayload([item(0)], new Map(), resolved, t);
    expect(payload.columns[0]?.width).toBe(92);
  });
});

describe('默认显隐', () => {
  it('成交额/换手/量比默认隐藏,其余可见', () => {
    const resolved = resolveColumns(builtInColumns(() => t), undefined);
    expect(resolved.filter((column) => column.visible)).toHaveLength(6);
    expect(kinds(resolved.filter((column) => !column.visible))).toEqual(['amount', 'turnover', 'vr']);
    expect(kinds(resolved.filter((column) => column.visible)))
      .toEqual(['name', 'price', 'pct', 'chg', 'spark', 'status']);
  });

  it('显式 view 优先于默认值', () => {
    const resolved = resolveColumns(builtInColumns(() => t), {
      sort: { key: 'order', dir: 'asc' },
      columns: [
        { id: 'dsh-invest-watchlist:amount', order: 0, width: 96, visible: true },
        { id: 'dsh-invest-watchlist:name', order: 1, width: 148, visible: false },
      ],
    });
    const byId = new Map(resolved.map((column) => [column.contribution.id, column.visible]));
    expect(byId.get('dsh-invest-watchlist:amount')).toBe(true);
    expect(byId.get('dsh-invest-watchlist:name')).toBe(false);
  });
});

describe('宽度裁列', () => {
  const resolved = resolveColumns(builtInColumns(() => t), undefined);
  const injected: WatchlistColumnContribution = { id: 'alert:pe', title: 'PE', width: 60, cell: () => '—' };

  it('档位边界:0 不裁、<430 保留到 3、<560 保留到 5、其余全开', () => {
    expect(maxPriorityForWidth(0)).toBe(Number.POSITIVE_INFINITY);
    expect(maxPriorityForWidth(429)).toBe(3);
    expect(maxPriorityForWidth(430)).toBe(5);
    expect(maxPriorityForWidth(559)).toBe(5);
    expect(maxPriorityForWidth(560)).toBe(Number.POSITIVE_INFINITY);
  });

  it('窄档只留 name/price/pct/spark;中档加 chg/status', () => {
    expect(kinds(fitColumnsToWidth(resolved, 400))).toEqual(['name', 'price', 'pct', 'spark']);
    expect(kinds(fitColumnsToWidth(resolved, 500))).toEqual(['name', 'price', 'pct', 'chg', 'spark', 'status']);
    expect(kinds(fitColumnsToWidth(resolved, 700))).toEqual(['name', 'price', 'pct', 'chg', 'spark', 'status']);
  });

  it('注入列按优先级 4:窄档隐藏、中档回来', () => {
    const withInjected = resolveColumns([...builtInColumns(() => t), injected], undefined);
    expect(kinds(fitColumnsToWidth(withInjected, 400))).not.toContain('pe');
    expect(kinds(fitColumnsToWidth(withInjected, 500))).toContain('pe');
  });

  it('用户隐藏优先于宽度:任何档位都不回来', () => {
    const hidden = resolveColumns(builtInColumns(() => t), {
      sort: { key: 'order', dir: 'asc' },
      columns: [{ id: 'dsh-invest-watchlist:pct', order: 0, width: 80, visible: false }],
    });
    expect(kinds(fitColumnsToWidth(hidden, 700))).not.toContain('pct');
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
    }
  });

  it('数据表里是原始数字(格式化只发生在 formatter)', () => {
    const payload = buildGridPayload([item(0)], new Map([['cn:0', { ...quote(0), amount: 1.5e8 }]]), columns(), t);
    expect(payload.data['price']?.[0]).toBe(10);
    expect(payload.data['pct']?.[0]).toBe(1);
    expect(payload.data['chg']?.[0]).toBe(1);
    expect(payload.data['amount']?.[0]).toBe(1.5e8);
    expect(payload.data['turnover']?.[0]).toBe(1.23);
    expect(payload.data['vr']?.[0]).toBe(0.88);
    expect(payload.data['spark']?.[0]).toBe('1,2,3');
    expect(payload.data['status']?.[0]).toBe('status.normal');
    expect(payload.data['name']?.[0]).toBe('股票0\u00000\u0000');
  });

  it('名称单元格带市场(第三段)', () => {
    const payload = buildGridPayload(
      [item(0)],
      new Map([['cn:0', { ...quote(0), market: 'CN' }]]),
      columns(),
      t,
    );
    expect(payload.data['name']?.[0]).toBe('股票0\u00000\u0000CN');
  });

  it('没有行情时给出占位,不伪造价格', () => {
    const payload = buildGridPayload([item(0)], new Map(), columns(), t);
    expect(payload.data['price']?.[0]).toBe('—');
    expect(payload.data['pct']?.[0]).toBe('—');
    expect(payload.data['amount']?.[0]).toBeUndefined();
    expect(payload.data['turnover']?.[0]).toBeUndefined();
    expect(payload.data['vr']?.[0]).toBeUndefined();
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

  it('spark 用 backgroundImage;非法值退回 none', () => {
    const payload = buildGridPayload([item(0)], new Map([['cn:0', quote(0)]]), columns(), t);
    const spark = payload.columns.find((column) => column.id === 'spark');
    expect(spark?.cells?.style?.call({ value: '1,2,3', row: { data: {}, index: 0 }, column: { id: 'spark' } }))
      .toMatchObject({ backgroundRepeat: 'no-repeat' });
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
