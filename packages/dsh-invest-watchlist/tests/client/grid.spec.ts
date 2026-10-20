/**
 * 纯函数:Grid 数据/列、格式化/配色、sparkline、宽度裁列、可见窗口。
 */

import { describe, expect, it } from 'vitest';
import {
  CANDLE_SPARK_PALETTE,
  COLUMN_MIN_WIDTHS,
  DEFAULT_GRID_PRESENTATION,
  DEFAULT_ROW_HEIGHT,
  DEFAULT_SPARK_PALETTE,
  INTL_SPARK_PALETTE,
  buildGridPayload,
  columnMinWidth,
  columnPriority,
  fitColumnsToWidth,
  isSectionRow,
  maxPriorityForWidth,
  presentationClass,
  SECTION_MARK,
  nodeToText,
  signOf,
  sparkDataUri,
  sparkPaletteOf,
  strengthBucketOf,
  visibleInstrumentIds,
  visibleRange,
  type GridPayload,
  type GridPresentation,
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

/** 用例里的「现在」:行情默认是这一秒的。 */
const NOW = 1_700_000_000_000;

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
    asOf: NOW,
    fetchedAt: NOW,
    stale: false,
    ...patch,
  };
}

/** 十个内建列;显式全部可见,格式化用例不受默认显隐影响。 */
function columns(): ResolvedColumn[] {
  const contributions: WatchlistColumnContribution[] = [
    { id: 'name', title: 'Name', width: 152, cell: () => '' },
    { id: 'price', title: 'Price', width: 92, cell: () => '' },
    { id: 'pct', title: 'Pct', width: 80, cell: () => '' },
    { id: 'chg', title: 'Chg', width: 84, cell: () => '' },
    { id: 'amount', title: 'Amount', width: 96, cell: () => '' },
    { id: 'turnover', title: 'Turnover', width: 72, cell: () => '' },
    { id: 'vr', title: 'VR', width: 68, cell: () => '' },
    { id: 'spark', title: 'Spark', width: 88, cell: () => '' },
    { id: 'status', title: 'Status', width: 56, cell: () => '' },
    { id: 'funding', title: 'Funding', width: 84, cell: () => '' },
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

/** 带一只行情的载荷(价格配色需要真实的 pct)。 */
function payloadWith(patch: Partial<WatchlistQuote>, locale = 'en'): GridPayload {
  const one = { ...quote(0), ...patch };
  return buildGridPayload([item(0)], new Map([['cn:0', one]]), columns(), t, undefined, locale);
}

/** 带呈现选项与一只行情的载荷。 */
function presented(
  presentation: Partial<GridPresentation>,
  patch: Partial<WatchlistQuote> = {},
  locale = 'en',
): GridPayload {
  return buildGridPayload(
    [item(0)],
    new Map([['cn:0', { ...quote(0), ...patch }]]),
    columns(),
    t,
    undefined,
    locale,
    NOW,
    undefined,
    { ...DEFAULT_GRID_PRESENTATION, ...presentation },
  );
}

/** 多行载荷(强度配色的分母来自整个载荷)。 */
function presentedRows(
  rows: readonly WatchlistItem[],
  quotes: ReadonlyMap<string, WatchlistQuote>,
  presentation: Partial<GridPresentation>,
): GridPayload {
  return buildGridPayload(
    rows,
    quotes,
    columns(),
    t,
    undefined,
    'en',
    NOW,
    undefined,
    { ...DEFAULT_GRID_PRESENTATION, ...presentation },
  );
}

/** 第一行在 `row.data` 里的样子(键就是数据表的列键)。 */
function rowDataOf(payload: GridPayload, index = 0): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [key, values] of Object.entries(payload.data)) row[key] = values[index];
  return row;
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
    expect(sparkDataUri([5, 5, 5], true)).toContain('polygon');
  });

  it('尺寸可覆盖(添加标的弹层用 96×26),缺省仍是 120×26', () => {
    // SVG 在 data URI 里被 encodeURIComponent 转义,`width="96"` 写成 `width%3D%2296%22`。
    expect(sparkDataUri([1, 2, 3], true, { width: 96 })).toContain('width%3D%2296%22');
    expect(sparkDataUri([1, 2, 3], true)).toContain('width%3D%22120%22');
  });

  it('涨跌色对可注入:烛台配色用同一对状态色', () => {
    const candle = { up: '#0ecb81', down: '#f6465d' };
    expect(sparkDataUri([1, 2, 3], true, { palette: candle })).toContain('%230ecb81');
    expect(sparkDataUri([1, 2, 3], false, { palette: candle })).toContain('%23f6465d');
  });

  it('色对随宿主 colorScheme:cn 红涨绿跌,intl 绿涨红跌', () => {
    expect(sparkPaletteOf()).toBe(DEFAULT_SPARK_PALETTE);
    expect(sparkPaletteOf({ ...DEFAULT_GRID_PRESENTATION, colorScheme: 'cn' }))
      .toBe(DEFAULT_SPARK_PALETTE);
    expect(sparkPaletteOf({ ...DEFAULT_GRID_PRESENTATION, colorScheme: 'intl' }))
      .toBe(INTL_SPARK_PALETTE);
    /*
     * 烛台配色优先:它明确写着「与图表同一对」,而宿主方向只是界面语言的默认约定。
     * 两份字面量今天相同,所以用**常量身份**钉住「选了哪一份」,而不是比颜色值。
     */
    expect(sparkPaletteOf({ ...DEFAULT_GRID_PRESENTATION, colorScheme: 'cn', candleColors: true }))
      .toBe(CANDLE_SPARK_PALETTE);
    expect(sparkPaletteOf({ ...DEFAULT_GRID_PRESENTATION, colorScheme: 'intl', candleColors: true }))
      .toBe(CANDLE_SPARK_PALETTE);
  });
});

describe('数值格式化', () => {
  const payload = payloadOf('en');

  it('价格:千分位、0 与 >=1 两位小数、<1 四位小数;字符串也认', () => {
    expect(format(payload, 'price', 81_491.04)).toBe('81,491.04');
    expect(format(payload, 'price', '81491.04')).toBe('81,491.04');
    expect(format(payload, 'price', 1_000)).toBe('1,000.00');
    expect(format(payload, 'price', 0.123_45)).toBe('0.1235');
    expect(format(payload, 'price', 0)).toBe('0.00');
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
    expect(format(payload, 'amount', 1.5e8)).toBe('$150M');
    expect(format(payloadOf('zh'), 'amount', 1.5e8)).toBe('$1.5亿');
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
  it('价格的方向只来自可见的 pct 数据列(数据由 payload 派生)', () => {
    const down = payloadWith({ pct: -0.15 });
    const downRow = rowDataOf(down);
    expect(styleOf(down, 'price', downRow['price'], downRow)).toMatchObject({ color: 'var(--wl-down)' });

    const up = payloadWith({ pct: 0.15 });
    const upRow = rowDataOf(up);
    expect(styleOf(up, 'price', upRow['price'], upRow)).toMatchObject({ color: 'var(--wl-up)' });

    const flat = payloadWith({ pct: 0 });
    const flatRow = rowDataOf(flat);
    expect(styleOf(flat, 'price', flatRow['price'], flatRow)).toMatchObject({ color: 'var(--wl-flat)' });
  });

  it('生产路径:命名空间数据键下价格也上色(不是 `pct`,不是 `__pct`)', () => {
    const payload = buildGridPayload(
      [item(0)],
      new Map([['cn:0', { ...quote(0), pct: -0.15 }]]),
      resolveColumns(builtInColumns(() => t), undefined),
      t,
      undefined,
      'en',
    );
    const row = rowDataOf(payload);
    expect(row['dsh-invest-watchlist:pct']).toBe(-0.15);
    expect(row['pct']).toBeUndefined();
    // 派生出的 `row.data` 就是 Grid 交给 style 的那一份。
    expect(styleOf(payload, 'dsh-invest-watchlist:price', row['dsh-invest-watchlist:price'], row))
      .toMatchObject({ color: 'var(--wl-down)' });
    // 旧的短键(以及 `__pct`)不能再生效。
    expect(styleOf(payload, 'dsh-invest-watchlist:price', 100, { pct: -0.15 }))
      .toMatchObject({ color: 'var(--wl-flat)' });
    expect(styleOf(payload, 'dsh-invest-watchlist:price', 100, { __pct: -0.15 }))
      .toMatchObject({ color: 'var(--wl-flat)' });
    // pct 列被裁掉(不在 payload 里)时不猜方向。
    const noPct = payload.columns.filter((column) => column.id !== 'dsh-invest-watchlist:pct');
    const withoutPct = buildGridPayload(
      [item(0)],
      new Map([['cn:0', { ...quote(0), pct: -0.15 }]]),
      resolveColumns(builtInColumns(() => t), undefined).filter((column) => column.contribution.id !== 'dsh-invest-watchlist:pct'),
      t,
      undefined,
      'en',
    );
    expect(noPct).toHaveLength(payload.columns.length - 1);
    expect(styleOf(withoutPct, 'dsh-invest-watchlist:price', 100, rowDataOf(withoutPct)))
      .toMatchObject({ color: 'var(--wl-flat)' });
  });

  it('pct/chg 按自己的符号;零是中性', () => {
    for (const [value, color] of [[0.15, 'var(--wl-up)'], [-0.15, 'var(--wl-down)'], [0, 'var(--wl-flat)']] as const) {
      const payload = payloadWith({ pct: value, chg: value });
      const row = rowDataOf(payload);
      expect(styleOf(payload, 'pct', row['pct'])).toMatchObject({ color });
      expect(styleOf(payload, 'chg', row['chg'])).toMatchObject({ color });
    }
    expect(styleOf(payloadOf('en'), 'pct', '+0.15')).toMatchObject({ color: 'var(--wl-up)' });
  });

  it('数值列右对齐 + tabular-nums;成交额/换手/量比/资金费率是次要色', () => {
    const payload = payloadOf('en');
    for (const id of ['price', 'pct', 'chg', 'amount', 'turnover', 'vr', 'funding']) {
      expect(styleOf(payload, id, 1)).toMatchObject({ textAlign: 'right', fontVariantNumeric: 'tabular-nums' });
    }
    expect(styleOf(payload, 'amount', 1.5e8)).toMatchObject({ color: 'var(--wl-text-soft)' });
    expect(styleOf(payload, 'turnover', 1.23)).toMatchObject({ color: 'var(--wl-text-soft)' });
    expect(styleOf(payload, 'vr', 0.88)).toMatchObject({ color: 'var(--wl-text-soft)' });
    expect(styleOf(payload, 'funding', 0.01)).toMatchObject({ color: 'var(--wl-text-soft)' });
  });
});

describe('呈现选项', () => {
  it('colorBySign:false 时价格/涨跌幅/涨跌额一律次要色,colorStrength 也救不回来', () => {
    for (const presentation of [{ colorBySign: false }, { colorBySign: false, colorStrength: true }]) {
      const payload = presented(presentation, { pct: 1.5, chg: 1.5 });
      const row = rowDataOf(payload);
      for (const id of ['price', 'pct', 'chg']) {
        expect(styleOf(payload, id, row[id], row), `${id} ${JSON.stringify(presentation)}`)
          .toMatchObject({ color: 'var(--wl-text-soft)' });
      }
    }
  });

  it('colorStrength:true 按**桶化**的最大幅度取色阶:满桶纯色、桶内按比例混合、0 次要色', () => {
    // 两行 pct 4 / 2:桶 = ceil(4) = 4,第二行正好是一半。
    const rows = [item(0), item(1)];
    const quotes = new Map([
      ['cn:0', { ...quote(0), pct: 4, chg: 4 }],
      ['cn:1', { ...quote(1), pct: 2, chg: 2 }],
    ]);
    const payload = presentedRows(rows, quotes, { colorStrength: true });

    const top = rowDataOf(payload, 0);
    for (const id of ['price', 'pct', 'chg']) {
      expect(styleOf(payload, id, top[id], top)).toMatchObject({ color: 'var(--wl-up)' });
    }
    const half = rowDataOf(payload, 1);
    for (const id of ['price', 'pct', 'chg']) {
      expect(styleOf(payload, id, half[id], half))
        .toMatchObject({ color: 'color-mix(in srgb, var(--wl-up) 50%, var(--wl-text-soft))' });
    }
    /*
     * 分母是桶(向上取整到整百分点),不是最大幅度本身:单行 pct -1.5 的桶是 2,
     * 所以它是 75% 的下跌色,不是纯色。这正是「同一个桶内报价怎么动都不重建」的
     * 代价 —— 见 grid-table.spec.tsx 的重建键用例。
     */
    const down = presented({ colorStrength: true }, { pct: -1.5, chg: -1.5 });
    const downRow = rowDataOf(down);
    expect(styleOf(down, 'pct', downRow['pct'], downRow))
      .toMatchObject({ color: 'color-mix(in srgb, var(--wl-down) 75%, var(--wl-text-soft))' });

    // 幅度 0 落回次要色:没涨也没跌,不该按满格上色。
    const zero = presented({ colorStrength: true }, { pct: 0, chg: 0 });
    const zeroRow = rowDataOf(zero);
    for (const id of ['price', 'pct', 'chg']) {
      expect(styleOf(zero, id, zeroRow[id], zeroRow)).toMatchObject({ color: 'var(--wl-text-soft)' });
    }
  });

  it('strengthBucketOf:向上取整到整百分点,最小 1(空行情也是 1,永不除零)', () => {
    expect(strengthBucketOf(0)).toBe(1);
    expect(strengthBucketOf(0.4)).toBe(1);
    expect(strengthBucketOf(1)).toBe(1);
    expect(strengthBucketOf(1.000_1)).toBe(2);
    expect(strengthBucketOf(1.5)).toBe(2);
    expect(strengthBucketOf(4)).toBe(4);
    expect(strengthBucketOf(4.2)).toBe(5);
    expect(strengthBucketOf(Number.NaN)).toBe(1);
    expect(strengthBucketOf(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it('分母桶进载荷:关掉分强度是 0;打开后是桶化的最大幅度,空行情是 1', () => {
    expect(presented({}).strengthBucket).toBe(0);
    expect(presented({ colorStrength: true }).strengthBucket).toBe(1);
    expect(presented({ colorStrength: true }, { pct: 4 }).strengthBucket).toBe(4);
    // 空行情建表 → 推到有 pct 的载荷:桶从 1 变成 ceil(2),同一份样式闭包不能再读旧桶。
    const empty = presented({ colorStrength: true });
    const filled = presented({ colorStrength: true }, { pct: 2 });
    expect(empty.strengthBucket).toBe(1);
    expect(filled.strengthBucket).toBe(2);
    const row = rowDataOf(filled);
    expect(styleOf(filled, 'pct', row['pct'], row)).toMatchObject({ color: 'var(--wl-up)' });
  });

  it('pct 列被隐藏时 chg 用自己的幅度上色(price 仍保持中性)', () => {
    const withoutPct = columns().filter((column) => columnKind(column.contribution.id) !== 'pct');
    const payload = buildGridPayload(
      [item(0)],
      new Map([['cn:0', { ...quote(0), pct: 4, chg: 2 }]]),
      withoutPct,
      t,
      undefined,
      'en',
      NOW,
      undefined,
      { ...DEFAULT_GRID_PRESENTATION, colorStrength: true },
    );
    const row = rowDataOf(payload);
    expect(row['pct']).toBeUndefined();
    // 桶来自行情里的 |pct|(=4),chg 的幅度是自己的 2 → 50%。
    expect(payload.strengthBucket).toBe(4);
    expect(styleOf(payload, 'chg', row['chg'], row))
      .toMatchObject({ color: 'color-mix(in srgb, var(--wl-up) 50%, var(--wl-text-soft))' });
    // 价格是绝对水平:没有可见 pct 列就仍然不猜方向。
    expect(styleOf(payload, 'price', row['price'], row))
      .toMatchObject({ color: 'var(--wl-text-soft)' });
  });

  it('资金费率:redNegativeFunding 只把**负**费率染成 down 色', () => {
    const off = presented({ redNegativeFunding: false }, { funding: -0.01 });
    const offRow = rowDataOf(off);
    expect(offRow['funding']).toBe(-0.01);
    expect(styleOf(off, 'funding', offRow['funding'], offRow))
      .toMatchObject({ color: 'var(--wl-text-soft)' });

    const on = presented({ redNegativeFunding: true }, { funding: -0.01 });
    const onRow = rowDataOf(on);
    expect(styleOf(on, 'funding', onRow['funding'], onRow)).toMatchObject({ color: 'var(--wl-down)' });

    const positive = presented({ redNegativeFunding: true }, { funding: 0.01 });
    expect(styleOf(positive, 'funding', 0.01, rowDataOf(positive)))
      .toMatchObject({ color: 'var(--wl-text-soft)' });
  });

  it('资金费率:带符号与百分号;没有行情时是 —', () => {
    const payload = presented({});
    expect(format(payload, 'funding', 0.01)).toBe('+0.01%');
    expect(format(payload, 'funding', -0.0123)).toBe('-0.01%');
    expect(format(payload, 'funding', 0)).toBe('0.00%');
    expect(format(payload, 'funding', undefined)).toBe('—');
    // 没有行情时数据表里就是 undefined(formatter 落到占位),不伪造 0。
    const missing = buildGridPayload([item(0)], new Map(), columns(), t);
    expect(missing.data['funding']?.[0]).toBeUndefined();
    expect(format(missing, 'funding', missing.data['funding']?.[0])).toBe('—');
  });

  it('资金费率列能被显式打开:数据是原始数字,负值在 redNegativeFunding 下染 down 色', () => {
    const contributions = builtInColumns(() => t);
    const resolved = resolveColumns(contributions, {
      sort: { key: 'order', dir: 'asc' },
      // 资金费率默认隐藏;用户勾上就是显式可见,这里钉住「打开后真的画得出来」。
      columns: contributions.map((column, index) => ({
        id: column.id,
        order: index,
        width: column.width,
        visible: true,
      })),
    });
    const id = 'dsh-invest-watchlist:funding';
    expect(resolved.find((column) => column.contribution.id === id)?.visible).toBe(true);
    const payload = buildGridPayload(
      [item(0)],
      new Map([['cn:0', { ...quote(0), funding: -0.0123 }]]),
      resolved,
      t,
      undefined,
      'en',
      NOW,
      undefined,
      { ...DEFAULT_GRID_PRESENTATION, redNegativeFunding: true },
    );
    const row = rowDataOf(payload);
    // 数据表里是原始符号的数字(格式化只在 formatter),不是已带符号的字符串。
    expect(payload.data[id]?.[0]).toBe(-0.0123);
    expect(format(payload, id, row[id])).toBe('-0.01%');
    expect(styleOf(payload, id, row[id], row))
      .toMatchObject({ color: 'var(--wl-down)', textAlign: 'right' });
  });

  it('DEFAULT_GRID_PRESENTATION 被冻结:默认值不会被某个调用方就地改掉', () => {
    expect(Object.isFrozen(DEFAULT_GRID_PRESENTATION)).toBe(true);
  });

  it('candleColors:true 时表根挂 is-candle-colors;其余情况不挂', () => {
    expect(presentationClass({ ...DEFAULT_GRID_PRESENTATION, candleColors: true }))
      .toBe(' is-candle-colors');
    expect(presentationClass(DEFAULT_GRID_PRESENTATION)).toBe('');
    expect(presentationClass()).toBe('');
  });

  it('fullNames:代码下再显示完整名称', () => {
    const off = presented({ fullNames: false });
    expect(format(off, 'name', '比特币\u0000BTCUSDT\u0000BINANCE')).not.toContain('比特币 · BTCUSDT');
    const on = presented({ fullNames: true });
    const html = format(on, 'name', '比特币\u0000BTCUSDT\u0000BINANCE');
    expect(html).toContain('比特币 · BTCUSDT · BINANCE');
  });
});

describe('名称单元格', () => {
  const payload = payloadOf('en');
  const nameOf = (value: string): string => format(payload, 'name', value);

  it('第一行是短代码与资产图标,第二行保留完整代码与市场', () => {
    const html = nameOf('BTCUSDT\u0000BTCUSDT\u0000BINANCE');
    expect(html).toContain('dsh-invest-watchlist-asset-icon');
    expect(html).toContain('>BTC<');
    expect(html).toContain('BTCUSDT · BINANCE');
    expect(html).not.toContain('· USDT');
    expect(html.match(/BTCUSDT/g)).toHaveLength(1);
  });

  it('没有市场时仍保留完整代码作为第二行', () => {
    const html = nameOf('BTCUSDT\u0000BTCUSDT\u0000');
    expect(html).toContain('>BTC<');
    expect(html).toContain('dsh-invest-watchlist-code');
    expect(html).toContain('BTCUSDT');
  });

  it('名称与代码不同:短代码做标题,完整身份放第二行,原名进 title', () => {
    const html = nameOf('比特币\u0000BTCUSDT\u0000BINANCE');
    expect(html).toContain('title="比特币"');
    expect(html).toContain('>BTC<');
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
    expect(payload.columns).toHaveLength(10);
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
  it('涨跌额/换手/量比默认隐藏;24H 成交额可见', () => {
    const resolved = resolveColumns(builtInColumns(() => t), undefined);
    expect(resolved.filter((column) => column.visible)).toHaveLength(6);
    expect(kinds(resolved.filter((column) => !column.visible))).toEqual(['chg', 'turnover', 'vr', 'funding']);
    expect(kinds(resolved.filter((column) => column.visible)))
      .toEqual(['name', 'price', 'amount', 'pct', 'spark', 'status']);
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

  it('档位边界:0 不裁、<430 保留到 2、<552 保留到 4、其余全开', () => {
    expect(maxPriorityForWidth(0)).toBe(Number.POSITIVE_INFINITY);
    expect(maxPriorityForWidth(429)).toBe(2);
    expect(maxPriorityForWidth(430)).toBe(4);
    expect(maxPriorityForWidth(551)).toBe(4);
    // 552 正好放得下 status(552px 的内容宽度),552–559 不该再被误藏。
    expect(maxPriorityForWidth(552)).toBe(Number.POSITIVE_INFINITY);
    expect(maxPriorityForWidth(559)).toBe(Number.POSITIVE_INFINITY);
  });

  it('窄档只剩 name/price/spark;中档加 amount/pct(不含 status);全开才加 status', () => {
    expect(kinds(fitColumnsToWidth(resolved, 400))).toEqual(['name', 'price', 'spark']);
    expect(kinds(fitColumnsToWidth(resolved, 500))).toEqual(['name', 'price', 'amount', 'pct', 'spark']);
    expect(kinds(fitColumnsToWidth(resolved, 700))).toEqual(['name', 'price', 'amount', 'pct', 'spark', 'status']);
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

  it('显式勾选的列越过档位:窄表面仍保留涨跌额,未勾选时被裁掉', () => {
    const untouched = resolveColumns(builtInColumns(() => t), undefined);
    expect(kinds(fitColumnsToWidth(untouched, 343))).not.toContain('chg');
    // 用户列菜单里勾上 chg(默认隐藏)→ 显式选择优先于自动裁列。
    const explicit = resolveColumns(builtInColumns(() => t), {
      sort: { key: 'order', dir: 'asc' },
      columns: [{ id: 'dsh-invest-watchlist:chg', order: 5, width: 80, visible: true }],
    });
    const fitted = fitColumnsToWidth(explicit, 343);
    expect(kinds(fitted)).toContain('chg');
    // 放不下时横向滚动的依据:列宽之和大于视口,由 Grid 容器的 min-width 承担。
    const sum = fitted.reduce((total, column) => total + (COLUMN_MIN_WIDTHS[columnKind(column.contribution.id)] ?? 0), 0);
    expect(sum).toBeGreaterThan(343);
    // 用户取消勾选 → 显式选择是「不显示」,自动裁列也不会把它拉回来。
    const hidden = resolveColumns(builtInColumns(() => t), {
      sort: { key: 'order', dir: 'asc' },
      columns: [{ id: 'dsh-invest-watchlist:chg', order: 5, width: 80, visible: false }],
    });
    expect(kinds(fitColumnsToWidth(hidden, 343))).not.toContain('chg');
  });

  it('状态列被自动隐藏(500px)时,名字格的状态点仍能区分过期行', () => {
    // 生产默认(amount/turnover/vr 默认隐藏,其余按档位裁),不是本文件那个全显列集。
    const fitted = fitColumnsToWidth(resolveColumns(builtInColumns(() => t), undefined), 500);
    expect(kinds(fitted)).not.toContain('status');
    const nameId = fitted.find((column) => columnKind(column.contribution.id) === 'name')!.contribution.id;
    const payloadOfQuote = (patch: Partial<WatchlistQuote>): GridPayload => buildGridPayload(
      [item(0)],
      new Map([['cn:0', { ...quote(0), ...patch }]]),
      fitted,
      t,
      undefined,
      'en',
      NOW,
    );
    const nameCell = (payload: GridPayload): string =>
      format(payload, nameId, payload.data[nameId]?.[0]);
    const stale = nameCell(payloadOfQuote({ asOf: NOW - 31 * 60_000 }));
    expect(stale).toContain('dsh-invest-watchlist-row-status is-stale');
    expect(stale).toContain('title="status.stale"');
    expect(stale).toContain('aria-label="status.stale"');
    const live = nameCell(payloadOfQuote({}));
    // 实时行不点绿点,状态列已经说了「实时」。
    expect(live).not.toContain('dsh-invest-watchlist-row-status');
    expect(live).not.toContain('is-stale');
  });

  it('按内容宽度分档:343px→name+price+spark=324,498px→+pct+amount=488,552px→+status=544', () => {
    const widthOf = (kind: string): number => COLUMN_MIN_WIDTHS[kind] ?? 0;
    const sumOf = (list: readonly string[]): number => list.reduce((sum, kind) => sum + widthOf(kind), 0);
    expect(sumOf(['name', 'price', 'spark'])).toBe(324);
    expect(sumOf(['name', 'price', 'spark', 'pct', 'amount'])).toBe(488);
    expect(sumOf(['name', 'price', 'spark', 'pct', 'amount', 'status'])).toBe(544);
    expect(sumOf(['name', 'price', 'spark'])).toBeLessThanOrEqual(343);
    expect(sumOf(['name', 'price', 'spark', 'pct', 'amount'])).toBeLessThanOrEqual(498);
    expect(sumOf(['name', 'price', 'spark', 'pct', 'amount', 'status'])).toBeLessThanOrEqual(552);
  });
});

describe('注入列与内建列短名撞车', () => {
  const injected: WatchlistColumnContribution[] = [
    { id: 'x:amount', title: 'X amount', width: 50, cell: () => 'A' },
    { id: 'x:price', title: 'X price', width: 50, cell: () => 'P' },
    { id: 'x:pct', title: 'X pct', width: 50, cell: () => 'Q' },
  ];

  it('默认可见(不继承 amount 的默认隐藏)', () => {
    const resolved = resolveColumns([...builtInColumns(() => t), ...injected], undefined);
    const byId = new Map(resolved.map((column) => [column.contribution.id, column]));
    expect(byId.get('x:amount')?.visible).toBe(true);
    expect(byId.get('x:price')?.visible).toBe(true);
    expect(byId.get('x:pct')?.visible).toBe(true);
  });

  it('优先级按注入列(4),不继承 price 的 1 / amount 的 6', () => {
    expect(columnPriority('x:price')).toBe(4);
    expect(columnPriority('x:amount')).toBe(4);
    expect(columnPriority('dsh-invest-watchlist:price')).toBe(1);
    expect(columnPriority('dsh-invest-watchlist:amount')).toBe(4);
  });

  it('没有最小宽度,也不走内建列的格式化/配色', () => {
    expect(columnMinWidth('x:price')).toBe(0);
    const resolved = resolveColumns([...builtInColumns(() => t), ...injected], undefined);
    const payload = buildGridPayload([item(0)], new Map([['cn:0', quote(0)]]), resolved, t);
    const xPrice = payload.columns.find((column) => column.id === 'x:price');
    expect(xPrice?.width).toBe(50);
    // cell() 的文本,而不是价格格式化后的 "11.00"。
    expect(payload.data['x:price']?.[0]).toBe('P');
    expect(payload.data['x:amount']?.[0]).toBe('A');
    expect(xPrice?.cells?.style?.call({
      value: 'P',
      row: { data: rowDataOf(payload), index: 0 },
      column: { id: 'x:price' },
    })).toMatchObject({ color: 'var(--wl-text-soft)' });
  });

  it('窄档按注入列优先级裁掉,而不是当成内建 price 保留', () => {
    const resolved = resolveColumns([...builtInColumns(() => t), ...injected], undefined);
    const ids = fitColumnsToWidth(resolved, 400).map((column) => column.contribution.id);
    expect(ids).not.toContain('x:price');
    expect(ids).toContain('dsh-invest-watchlist:price');
  });
});

describe('buildGridPayload', () => {
  it('0/1/1,234/10,000 行列数一致,行数等于输入', () => {
    for (const count of [0, 1, 1234, 10_000]) {
      const items = Array.from({ length: count }, (_, index) => item(index));
      const quotes = new Map(items.map((one, index) => [String(one.instrumentId), quote(index)]));
      const payload = buildGridPayload(items, quotes, columns(), t);
      expect(payload.columns).toHaveLength(10);
      expect(payload.data['name']).toHaveLength(count);
    }
  });

  it('数据表里是原始数字(格式化只发生在 formatter)', () => {
    const payload = buildGridPayload(
      [item(0)],
      new Map([['cn:0', { ...quote(0), amount: 1.5e8 }]]),
      columns(),
      t,
      undefined,
      undefined,
      NOW,
    );
    expect(payload.data['price']?.[0]).toBe(10);
    expect(payload.data['pct']?.[0]).toBe(1);
    expect(payload.data['chg']?.[0]).toBe(1);
    expect(payload.data['amount']?.[0]).toBe(1.5e8);
    expect(payload.data['turnover']?.[0]).toBe(1.23);
    expect(payload.data['vr']?.[0]).toBe(0.88);
    expect(payload.data['spark']?.[0]).toBe('1,2,3');
    expect(payload.data['status']?.[0]).toBe('status.live');
    expect(payload.data['name']?.[0]).toBe('股票0\u00000\u0000CN\u0000live');
  });

  it('名称单元格带市场与状态(第三、四段)', () => {
    const payload = buildGridPayload(
      [item(0)],
      new Map([['cn:0', { ...quote(0), market: 'CN' }]]),
      columns(),
      t,
      undefined,
      undefined,
      NOW,
    );
    expect(payload.data['name']?.[0]).toBe('股票0\u00000\u0000CN\u0000live');
  });

  it('没有行情时给出占位,不伪造价格', () => {
    const payload = buildGridPayload([item(0)], new Map(), columns(), t);
    expect(payload.data['price']?.[0]).toBe('—');
    expect(payload.data['pct']?.[0]).toBe('—');
    expect(payload.data['amount']?.[0]).toBeUndefined();
    expect(payload.data['turnover']?.[0]).toBeUndefined();
    expect(payload.data['vr']?.[0]).toBeUndefined();
    expect(payload.data['spark']?.[0]).toBe('');
    // 没有行情是「无行情」,不是破折号:缺数据和「不知道」要能分开读。
    expect(payload.data['status']?.[0]).toBe('status.noQuote');
  });

  it('状态列:新鲜 / 延迟 / 过期 / 模拟 与 bar 年龄一致', () => {
    const cases: Array<[Partial<WatchlistQuote>, string]> = [
      [{}, 'status.live'],
      [{ asOf: NOW - 10 * 60_000 }, 'status.delayed'],
      [{ asOf: NOW - 31 * 60_000 }, 'status.stale'],
      [{ providerId: 'dsh-invest:simulated' }, 'status.simulated'],
    ];
    for (const [patch, expected] of cases) {
      const payload = buildGridPayload(
        [item(0)],
        new Map([['cn:0', quote(0, patch)]]),
        columns(),
        t,
        undefined,
        undefined,
        NOW,
      );
      expect(payload.data['status']?.[0]).toBe(expected);
    }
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

  it('分组标题行:只写第一列;formatter 输出标签与计数,其它列不写值', () => {
    const rows = [{ section: 'BINANCE', count: 2 }, item(0)];
    const payload = buildGridPayload(rows, new Map(), columns(), t);
    expect(payload.data['name']).toHaveLength(2);
    expect(payload.data['name']?.[0]).toBe(`${SECTION_MARK}BINANCE\u00002`);
    expect(payload.data['price']?.[0]).toBe('');
    expect(payload.data['status']?.[0]).toBe('');
    expect(isSectionRow(rows[0]!)).toBe(true);
    expect(isSectionRow(rows[1]!)).toBe(false);
    const html = format(payload, 'name', payload.data['name']?.[0]);
    expect(html).toContain('dsh-invest-watchlist-section-label">BINANCE');
    expect(html).toContain('dsh-invest-watchlist-section-count">2');
  });

  it('聚合行把真实场所数写进名字格的第五段;平表不写', () => {
    const tWithParams = (key: string, params?: Record<string, string | number>): string =>
      (params === undefined ? key : `${key}:${String(params['n'])}`);
    const quotes = new Map([['cn:0', quote(0)]]);
    const merged = buildGridPayload(
      [item(0)], quotes, columns(), tWithParams, undefined, 'en', NOW, new Map([['i-0', 2]]),
    );
    expect(String(merged.data['name']?.[0]).split('\u0000')).toHaveLength(5);
    expect(format(merged, 'name', merged.data['name']?.[0])).toContain('rowMode.venues:2');
    const flat = buildGridPayload([item(0)], quotes, columns(), tWithParams, undefined, 'en', NOW);
    expect(String(flat.data['name']?.[0]).split('\u0000')).toHaveLength(4);
    expect(format(flat, 'name', flat.data['name']?.[0])).not.toContain('rowMode.venues');
  });

  it('spark 用 backgroundImage;非法值退回 none', () => {
    const payload = buildGridPayload([item(0)], new Map([['cn:0', quote(0)]]), columns(), t);
    const spark = payload.columns.find((column) => column.id === 'spark');
    expect(spark?.cells?.style?.call({ value: '1,2,3', row: { data: {}, index: 0 }, column: { id: 'spark' } }))
      .toMatchObject({ backgroundRepeat: 'no-repeat' });
    expect(spark?.cells?.style?.call({ value: '', row: { data: {}, index: 0 }, column: { id: 'spark' } }))
      .toEqual({ backgroundImage: 'none' });
  });

  it('candleColors:true 时 sparkline 换成烛台那对涨跌色', () => {
    /** 蜡烛配色的 spark 背景图(data URI 里颜色是 encodeURIComponent 转义过的)。 */
    const sparkImage = (presentation: typeof DEFAULT_GRID_PRESENTATION): string => {
      const payload = buildGridPayload(
        [item(0)], new Map([['cn:0', quote(0)]]), columns(), t,
        undefined, 'en', NOW, undefined, presentation,
      );
      const spark = payload.columns.find((column) => column.id === 'spark');
      const style = spark?.cells?.style?.call({
        value: '1,2,3', row: { data: {}, index: 0 }, column: { id: 'spark' },
      }) as Record<string, string>;
      return style['backgroundImage'] ?? '';
    };
    // 默认(红涨绿跌):上涨序列是红。
    expect(sparkImage(DEFAULT_GRID_PRESENTATION)).toContain('%23f6465d');
    // 烛台配色(绿涨红跌):同一段上涨序列换成绿 —— 与样式表 is-candle-colors 同一对。
    expect(sparkImage({ ...DEFAULT_GRID_PRESENTATION, candleColors: true })).toContain('%230ecb81');
  });

  it('Intl 部署的 spark 不反色:绿涨的那一段不是红的', () => {
    /** 同上,但按宿主 direction 画。 */
    const sparkImage = (presentation: typeof DEFAULT_GRID_PRESENTATION): string => {
      const payload = buildGridPayload(
        [item(0)], new Map([['cn:0', quote(0)]]), columns(), t,
        undefined, 'en', NOW, undefined, presentation,
      );
      const spark = payload.columns.find((column) => column.id === 'spark');
      const style = spark?.cells?.style?.call({
        value: '1,2,3', row: { data: {}, index: 0 }, column: { id: 'spark' },
      }) as Record<string, string>;
      return style['backgroundImage'] ?? '';
    };
    // cn(默认):上涨是红。
    expect(sparkImage({ ...DEFAULT_GRID_PRESENTATION, colorScheme: 'cn' })).toContain('%23f6465d');
    // intl:同一个上涨序列必须是绿 —— 否则单元格(走 CSS 的 is-intl)与 spark 方向相反。
    expect(sparkImage({ ...DEFAULT_GRID_PRESENTATION, colorScheme: 'intl' })).toContain('%230ecb81');
    // 两个开关同时开:烛台那份仍然赢。
    expect(sparkImage({ ...DEFAULT_GRID_PRESENTATION, colorScheme: 'cn', candleColors: true }))
      .toContain('%230ecb81');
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

  it('可见窗口跳过分组标题行,不为它取行情', () => {
    const rows = [{ section: 'A', count: 1 }, item(1), { section: 'B', count: 1 }, item(2)];
    expect(visibleInstrumentIds(rows, { start: 0, end: 3 })).toEqual(['cn:1', 'cn:2']);
  });
});
