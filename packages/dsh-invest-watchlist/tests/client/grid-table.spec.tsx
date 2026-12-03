/**
 * GridTable 的接线:建/拆、推数据、点击/右键/键盘/滚动。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { fitColumnsToWidth, GridTable } from '../../src/client/components/grid-table.tsx';
import { builtInColumns, columnKind, resolveColumns, type ResolvedColumn } from '../../src/client/columns.ts';
import { DEFAULT_GRID_PRESENTATION } from '../../src/client/grid.ts';
import { DICT_EN, DICT_ZH } from '../../src/client/i18n.ts';
import { flush, mount } from './helpers/kit.ts';
import { gridFake } from './helpers/grid-fake.ts';
import type { WatchlistItem, WatchlistQuote } from 'dsh-invest/client/service';

vi.mock('../../src/client/grid-vendor.ts', async () => {
  const { gridFake: fake } = await import('./helpers/grid-fake.ts');
  return {
    createGrid: (container: HTMLElement, options: never) => fake.create(container, options),
    GRID_CREDIT_TEXT: 'Highcharts Grid Lite',
    GRID_LITE_VERSION: '3.2.0',
  };
});

const t = (key: string, params?: { n?: number }): string => (params?.n === undefined ? key : `${key}:${params.n}`);

/** 一行。 */
function item(index: number): WatchlistItem {
  return {
    id: `i-${index}`,
    instrumentId: `cn:${index}` as never,
    groupId: 'g',
    order: index,
    addedAt: 1,
  };
}

const columns = resolveColumns([
  { id: 'name', title: 'Name', width: 176, cell: () => '' },
  { id: 'price', title: 'Price', width: 94, cell: () => '' },
], undefined);

/**
 * 把给定的一组内建列全部显式可见。
 *
 * `resolveColumns(..., undefined)` 会按默认显隐藏掉 chg/funding 等列 —— 配色用例
 * 需要那些列真的在表里,显式 view 是唯一能绕开默认值的方式(也就是用户勾选的结果)。
 * @param ids - 列的短名。
 * @returns 解析后的列。
 */
function allVisible(...ids: string[]): ResolvedColumn[] {
  const contributions = ids.map((id) => ({ id, title: id, width: 88, cell: () => '' }));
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

/** 一只最小行情(只填配色/强度/费率用得到的字段)。 */
function quote(index: number, patch: Partial<WatchlistQuote> = {}): WatchlistQuote {
  const now = Date.now();
  return {
    instrumentId: `cn:${index}` as never,
    price: 10 + index,
    prevClose: 10,
    pct: 1,
    chg: 1,
    providerId: 'test:x',
    asOf: now,
    fetchedAt: now,
    stale: false,
    ...patch,
  };
}

/** 默认 props。 */
function props(patch: Record<string, unknown> = {}) {
  return {
    rows: [item(0), item(1)],
    quotes: new Map(),
    columns,
    selectedId: null,
    density: 'comfortable' as const,
    t,
    onSelect: vi.fn(),
    onVisibleRange: vi.fn(),
    onContextMenu: vi.fn(),
    onKeyDown: vi.fn(),
    ...patch,
  };
}

/**
 * jsdom 没有 PointerEvent 构造器:用 Event 拼一个带 pointerType 与坐标的指针事件。
 * @param type - 事件名。
 * @param init - 指针类型与客户端坐标。
 * @returns 事件。
 */
function pointerEvent(
  type: string,
  init: { pointerType?: string; x?: number; y?: number },
): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    pointerType: { value: init.pointerType ?? 'touch' },
    pointerId: { value: 1 },
    clientX: { value: init.x ?? 0 },
    clientY: { value: init.y ?? 0 },
  });
  return event;
}

/**
 * 真字典 + 真内建列的一帧。
 *
 * 表头文本是 title thunk 在**建表时**解析出来的,所以这里必须用真字典:拿 key
 * 透传的假 t 会让中英文解析成同一串,用例就永远绿。
 * @param locale - 语言 id。
 * @returns 该语言下的解析列与翻译函数。
 */
function localized(locale: 'zh' | 'en'): { columns: ResolvedColumn[]; t: (key: string) => string } {
  const t = (key: string): string => {
    const dictionary: Record<string, string> = locale === 'zh' ? DICT_ZH : DICT_EN;
    return dictionary[key] ?? key;
  };
  return { columns: resolveColumns(builtInColumns(() => t), undefined), t };
}

beforeEach(() => {
  gridFake.reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GridTable', () => {
  it('建表时开虚拟化、关掉 credit、把数据交给数据表', async () => {
    const view = mount(createElement(GridTable, props()));
    await flush(async () => { await Promise.resolve(); });
    expect(gridFake.instances).toHaveLength(1);
    expect(gridFake.options[0]?.rendering).toMatchObject({ rows: { virtualization: true } });
    // 排序只有 surface 一个权威:Grid 全局与列级都不许自己排。
    expect(gridFake.options[0]?.columnDefaults).toMatchObject({ sorting: { enabled: false } });
    expect(gridFake.options[0]?.columns?.every((column) => column.sorting?.enabled === false)).toBe(true);
    expect(gridFake.options[0]?.credits).toMatchObject({ enabled: false });
    expect(gridFake.setColumnsCalls).toBeGreaterThan(0);
    expect(view.query('tbody tr')).not.toBeNull();
    view.unmount();
  });

  it('首帧就按外层实测宽度摊列,不等测量回来再撑开', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    // jsdom 没有布局:直接给外层一个实测宽度。
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 400 });
    let root: ReturnType<typeof createRoot> | undefined;
    await act(async () => {
      root = createRoot(host);
      root.render(createElement(GridTable, props()));
      await Promise.resolve();
    });
    // name 176 + price 94 = 270;差额 130 由名称列吸收。
    const widths = (gridFake.options[0]?.columns ?? []).map((column) => [column.id, column.width]);
    expect(widths).toEqual([
      ['name', 306],
      ['price', 94],
    ]);
    act(() => { root?.unmount(); });
    host.remove();
  });

  it('横向滚动把偏移写进 --wl-sticky-x:表头第一格靠它反向抵消,和名称列一起粘住', async () => {
    const view = mount(createElement(GridTable, props()));
    await flush(async () => { await Promise.resolve(); });
    const grid = view.query('[data-testid="watchlist-grid"]') as HTMLElement;
    const tbody = view.query('tbody') as HTMLElement;
    // jsdom 没有真实滚动位置:直接给它一个读数。
    Object.defineProperty(tbody, 'scrollLeft', { configurable: true, value: 120 });
    tbody.dispatchEvent(new Event('scroll'));
    expect(grid.style.getPropertyValue('--wl-sticky-x')).toBe('120px');
    view.unmount();
  });

  it('分组标题行:标 is-section、点它不选中、选中/摘要都按数据行算', async () => {
    const onSelect = vi.fn();
    const onVisibleRange = vi.fn();
    const view = mount(createElement(GridTable, props({
      rows: [{ section: 'BINANCE', count: 2 }, item(0), item(1)],
      onSelect,
      onVisibleRange,
      selectedId: 'i-1',
    })));
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('tr[data-row-index="0"]')?.classList.contains('is-section')).toBe(true);
    expect(view.query('tr[data-row-index="1"]')?.classList.contains('is-section')).toBe(false);
    // 选中项在标题行之后:行号是 2,不是 membership 下标 1。
    expect(view.query('tr[data-row-index="2"]')?.getAttribute('aria-selected')).toBe('true');
    expect(view.query('tr[data-row-index="1"]')?.getAttribute('aria-selected')).toBe('false');
    // 点标题行不选中任何票。
    view.query('tr[data-row-index="0"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSelect).not.toHaveBeenCalled();
    view.query('tr[data-row-index="2"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'i-1' }));
    // 可见窗口只报 membership;标题行不进行情请求。
    expect(onVisibleRange).toHaveBeenLastCalledWith(['cn:0', 'cn:1']);
    // 读屏摘要数的是数据行(2),不是 3 行。
    expect(view.query('[id^="grid-screen-reader-region-before-"] > div')?.textContent)
      .toBe('surface.count:2');
    view.unmount();
  });

  it('点击行 → onSelect 对应的 membership', async () => {
    const onSelect = vi.fn();
    const view = mount(createElement(GridTable, props({ onSelect })));
    await flush(async () => { await Promise.resolve(); });
    view.query('tr[data-row-index="1"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'i-1' }));
    // 点非行区域不触发。
    view.query('thead')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('右键行 → onContextMenu(x,y);非行区域不拦截', async () => {
    const onContextMenu = vi.fn();
    const view = mount(createElement(GridTable, props({ onContextMenu })));
    await flush(async () => { await Promise.resolve(); });
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 11, clientY: 22 });
    view.query('tr[data-row-index="0"]')?.dispatchEvent(event);
    expect(onContextMenu).toHaveBeenCalledWith(expect.objectContaining({ id: 'i-0' }), 11, 22);
    expect(event.defaultPrevented).toBe(true);
    view.query('thead')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(onContextMenu).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('选中行有 aria-selected;键盘把选中 item 交给回调', async () => {
    const onKeyDown = vi.fn();
    const view = mount(createElement(GridTable, props({ selectedId: 'i-1', onKeyDown })));
    await flush(async () => { await Promise.resolve(); });
    const row = view.query('tr[data-row-index="1"]');
    expect(row?.getAttribute('aria-selected')).toBe('true');
    expect(row?.className).toContain('is-selected');
    view.query('tbody')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(onKeyDown).toHaveBeenCalledWith(expect.objectContaining({ key: 'ArrowDown' }), expect.objectContaining({ id: 'i-1' }));
    view.unmount();
  });

  it('滚动 → 可见范围内的 instrumentId', async () => {
    const onVisibleRange = vi.fn();
    const view = mount(createElement(GridTable, props({ onVisibleRange })));
    await flush(async () => { await Promise.resolve(); });
    const tbody = view.query('tbody') as HTMLElement;
    tbody.scrollTop = 34;
    tbody.dispatchEvent(new Event('scroll'));
    expect(onVisibleRange).toHaveBeenCalled();
    const ids = onVisibleRange.mock.calls.at(-1)?.[0] as string[];
    expect(ids).toContain('cn:0');
    view.unmount();
  });

  it('数据变化 → 再推一次;卸载 destroy', async () => {
    const view = mount(createElement(GridTable, props()));
    await flush(async () => { await Promise.resolve(); });
    const before = gridFake.setRowCalls;
    view.rerender(createElement(GridTable, props({ rows: [item(0), item(1), item(2)] })));
    await flush(async () => { await Promise.resolve(); });
    expect(gridFake.setRowCalls).toBeGreaterThan(before);
    view.unmount();
    expect(gridFake.destroyed).toBe(1);
  });

  it('行序不变时行情变化只走 setCell，不重建也不 setColumns', async () => {
    const view = mount(createElement(GridTable, props()));
    await flush(async () => { await Promise.resolve(); });
    const built = gridFake.instances.length;
    const columnsBefore = gridFake.setColumnsCalls;
    const cellsBefore = gridFake.setCellCalls;
    view.rerender(createElement(GridTable, props({
      quotes: new Map([['cn:0', quote(0, { price: 42 })]]),
    })));
    await flush(async () => { await Promise.resolve(); });
    expect(gridFake.instances.length).toBe(built);
    expect(gridFake.setColumnsCalls).toBe(columnsBefore);
    expect(gridFake.setCellCalls).toBeGreaterThan(cellsBefore);
    view.unmount();
  });

  it('末尾删行走 deleteRows，不整表 setColumns', async () => {
    const view = mount(createElement(GridTable, props({ rows: [item(0), item(1), item(2)] })));
    await flush(async () => { await Promise.resolve(); });
    const columnsBefore = gridFake.setColumnsCalls;
    const deletesBefore = gridFake.deleteRowsCalls;
    view.rerender(createElement(GridTable, props({ rows: [item(0), item(1)] })));
    await flush(async () => { await Promise.resolve(); });
    expect(gridFake.deleteRowsCalls).toBeGreaterThan(deletesBefore);
    expect(gridFake.setColumnsCalls).toBe(columnsBefore);
    view.unmount();
  });

  it('行/行情/列都没变的重渲染不重建载荷:注入列的 cell 不会被逐行重调', async () => {
    // 注入列的 cell 只在 buildGridPayload 里按行调用,拿它数载荷建了几次。
    const cell = vi.fn(() => 'x');
    const contributions = [
      { id: 'name', title: 'Name', width: 176, cell: () => '' },
      { id: 'acme:rank', title: 'Rank', width: 88, cell },
    ];
    const withInjected = resolveColumns(contributions, {
      sort: { key: 'order', dir: 'asc' },
      columns: contributions.map((contribution, index) => ({
        id: contribution.id, order: index, width: contribution.width, visible: true,
      })),
    });
    const stable = props({ columns: withInjected });
    const view = mount(createElement(GridTable, stable));
    await flush(async () => { await Promise.resolve(); });
    expect(cell).toHaveBeenCalledTimes(2);

    // 选中一行 + 表面新建一份呈现对象:载荷的输入一个都没变。
    view.rerender(createElement(GridTable, {
      ...stable,
      selectedId: 'i-1',
      presentation: { ...DEFAULT_GRID_PRESENTATION },
    }));
    await flush(async () => { await Promise.resolve(); });
    expect(cell).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  it('建表失败 → 有文本的失败态,不把整页炸掉', async () => {
    gridFake.fail = true;
    const view = mount(createElement(GridTable, props()));
    await flush(async () => { await Promise.resolve(); });
    expect(view.text()).toContain('error.unavailable');
    view.unmount();
  });

  it('换列重建后选中行仍有 aria-selected / is-selected', async () => {
    const view = mount(createElement(GridTable, props({ selectedId: 'i-1' })));
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('tr[data-row-index="1"]')?.getAttribute('aria-selected')).toBe('true');

    // 宽度换档 = 列集合变化 = 重建;新行必须重放选中状态。
    const fewer = resolveColumns([
      { id: 'name', title: 'Name', width: 176, cell: () => '' },
    ], undefined);
    view.rerender(createElement(GridTable, props({ selectedId: 'i-1', columns: fewer })));
    await flush(async () => { await Promise.resolve(); });

    const row = view.query('tr[data-row-index="1"]');
    expect(row?.getAttribute('aria-selected')).toBe('true');
    expect(row?.className).toContain('is-selected');
    expect(view.query('tr[data-row-index="0"]')?.getAttribute('aria-selected')).toBe('false');
    view.unmount();
  });

  it('不给网格设 min-width:横向溢出交给 Grid 的 tbody(表头靠它一起平移)', async () => {
    const view = mount(createElement(GridTable, props()));
    await flush(async () => { await Promise.resolve(); });
    const grid = view.query('[data-testid="watchlist-grid"]') as HTMLElement;
    expect(grid.style.minWidth).toBe('');
    view.unmount();
  });

  it('呈现选项交给建表的列:candleColors 挂表根类,colorBySign:false 换成次要色', async () => {
    const view = mount(createElement(GridTable, props({
      presentation: { ...DEFAULT_GRID_PRESENTATION, colorBySign: false, candleColors: true },
    })));
    await flush(async () => { await Promise.resolve(); });
    const grid = (): HTMLElement => view.query('[data-testid="watchlist-grid"]') as HTMLElement;
    expect(grid().classList.contains('is-candle-colors')).toBe(true);
    /** 最近一次建表时 price 列的配色。 */
    const priceColor = (): unknown => gridFake.options.at(-1)?.columns
      ?.find((column) => column.id === 'price')?.cells?.style
      ?.call({ value: 12, row: { data: {}, index: 0 }, column: { id: 'price' } });
    expect(priceColor()).toMatchObject({ color: 'var(--wl-text-soft)' });

    // 配色样式是**建表时**定下的:换呈现选项必须重建,只推数据会让颜色停在上一次。
    const built = gridFake.instances.length;
    view.rerender(createElement(GridTable, props({ presentation: DEFAULT_GRID_PRESENTATION })));
    await flush(async () => { await Promise.resolve(); });
    expect(gridFake.instances.length).toBe(built + 1);
    expect(grid().classList.contains('is-candle-colors')).toBe(false);
    expect(priceColor()).toMatchObject({ color: 'var(--wl-flat)' });
    view.unmount();
  });

  it('宿主方向换了也重建:spark 的色对是建表时烘进 data URI 的', async () => {
    const view = mount(createElement(GridTable, props({
      presentation: { ...DEFAULT_GRID_PRESENTATION, colorScheme: 'cn' },
    })));
    await flush(async () => { await Promise.resolve(); });

    const built = gridFake.instances.length;
    view.rerender(createElement(GridTable, props({
      presentation: { ...DEFAULT_GRID_PRESENTATION, colorScheme: 'intl' },
    })));
    await flush(async () => { await Promise.resolve(); });
    /*
     * Grid 不会重跑 cells.style,所以方向不进 `columnKey` 的话,换掉宿主 colorScheme
     * 之后 spark 会留在旧方向 —— 单元格已经是绿涨,走势还画成红涨。
     */
    expect(gridFake.instances.length).toBe(built + 1);
    view.unmount();
  });

  it('强度配色:空行情建表后推到有 pct 的行情,颜色不再是次要色;同一个桶内只推数据', async () => {
    const presentation = { ...DEFAULT_GRID_PRESENTATION, colorStrength: true };
    const withPct = allVisible('name', 'price', 'pct', 'chg');
    const rows = [item(0), item(1)];
    const render = (quotes: ReadonlyMap<string, WatchlistQuote>) => createElement(GridTable, props({
      rows,
      quotes,
      columns: withPct,
      presentation,
    }));
    /**
     * 最近一次建表的 price 配色(建表时的分母桶已烘进闭包)。
     * @param pct - 这一行的 pct 数据;缺省表示这一行没有行情。
     */
    const priceColor = (pct?: number): unknown => gridFake.options.at(-1)?.columns
      ?.find((column) => column.id === 'price')?.cells?.style
      ?.call({ value: 12, row: { data: pct === undefined ? {} : { pct }, index: 0 }, column: { id: 'price' } });

    const view = mount(render(new Map()));
    await flush(async () => { await Promise.resolve(); });
    // 空行情:这一行没有 pct(方向 flat),分母桶是 1 → 次要色。
    expect(priceColor()).toMatchObject({ color: 'var(--wl-text-soft)' });

    const built = gridFake.instances.length;
    view.rerender(render(new Map([
      ['cn:0', quote(0, { pct: 4, chg: 4 })],
      ['cn:1', quote(1, { pct: 2, chg: 2 })],
    ])));
    await flush(async () => { await Promise.resolve(); });
    /*
     * 桶 1 → 4:分母换了就得重建。不重建的话样式闭包还按 1 算(或更早的 0 分母
     * 全落次要色)—— 这正是「空行情首帧之后所有格子都是软色」的那处 bug。
     */
    expect(gridFake.instances.length).toBe(built + 1);
    expect(priceColor(4)).toMatchObject({ color: 'var(--wl-up)' });
    expect(priceColor(2)).toMatchObject({ color: 'color-mix(in srgb, var(--wl-up) 50%, var(--wl-text-soft))' });

    // 同一个桶内的报价变化(4 → 3.6,ceil 之后还是 4)不重建,只推数据。
    const same = gridFake.instances.length;
    const pushes = gridFake.setCellCalls;
    view.rerender(render(new Map([
      ['cn:0', quote(0, { pct: 3.6, chg: 3.6 })],
      ['cn:1', quote(1, { pct: 1.8, chg: 1.8 })],
    ])));
    await flush(async () => { await Promise.resolve(); });
    expect(gridFake.instances.length).toBe(same);
    expect(gridFake.setCellCalls).toBeGreaterThan(pushes);
    view.unmount();
  });

  it('资金费率红标进重建键:打开后同样的负费率变成下跌色', async () => {
    const fundingColumns = allVisible('name', 'price', 'funding');
    const rows = [item(0)];
    const quotes = new Map([['cn:0', quote(0, { funding: -0.01 })]]);
    const render = (presentation: typeof DEFAULT_GRID_PRESENTATION) => createElement(GridTable, props({
      rows,
      quotes,
      columns: fundingColumns,
      presentation,
    }));
    /** 最近一次建表的 funding 配色。 */
    const fundingColor = (): unknown => gridFake.options.at(-1)?.columns
      ?.find((column) => column.id === 'funding')?.cells?.style
      ?.call({ value: -0.01, row: { data: {}, index: 0 }, column: { id: 'funding' } });

    const view = mount(render(DEFAULT_GRID_PRESENTATION));
    await flush(async () => { await Promise.resolve(); });
    expect(fundingColor()).toMatchObject({ color: 'var(--wl-text-soft)' });

    // 这个开关也被烘进样式闭包:不重建的话打开它不会有任何视觉变化。
    const built = gridFake.instances.length;
    view.rerender(render({ ...DEFAULT_GRID_PRESENTATION, redNegativeFunding: true }));
    await flush(async () => { await Promise.resolve(); });
    expect(gridFake.instances.length).toBe(built + 1);
    expect(fundingColor()).toMatchObject({ color: 'var(--wl-down)' });
    view.unmount();
  });

  it('重建后把滚动位置放回去', async () => {
    const view = mount(createElement(GridTable, props()));
    await flush(async () => { await Promise.resolve(); });
    const before = view.query('tbody') as HTMLElement;
    before.scrollTop = 34;

    const fewer = resolveColumns([
      { id: 'name', title: 'Name', width: 176, cell: () => '' },
    ], undefined);
    view.rerender(createElement(GridTable, props({ columns: fewer })));
    await flush(async () => { await Promise.resolve(); });

    expect((view.query('tbody') as HTMLElement).scrollTop).toBe(34);
    view.unmount();
  });

  it('切换语言 → 重建 Grid,表头换成新语言(不会一半英文一半中文)', async () => {
    const view = mount(createElement(GridTable, props({ ...localized('zh'), locale: 'zh' })));
    await flush(async () => { await Promise.resolve(); });
    const headers = (): string[] => view.queryAll('thead th').map((th) => th.textContent ?? '');
    expect(headers()).toContain('名称 / 代码');
    expect(headers()).toContain('最新价');
    expect(headers()).toContain('走势');
    const built = gridFake.instances.length;

    view.rerender(createElement(GridTable, props({ ...localized('en'), locale: 'en' })));
    await flush(async () => { await Promise.resolve(); });

    // 语言是「列结构」的一部分:必须重建 Grid,而不是只推数据。
    expect(gridFake.instances.length).toBe(built + 1);
    expect(headers()).toContain('Name / Code');
    expect(headers()).toContain('Last');
    expect(headers()).toContain('Trend');
    expect(headers()).not.toContain('名称 / 代码');
    expect(headers()).not.toContain('最新价');
    view.unmount();
  });

  it('表头排序:当前列 aria-sort + 可见 ▲/▼,点击标题交给 onSort', async () => {
    const onSort = vi.fn();
    const view = mount(createElement(GridTable, props({
      onSort,
      sort: { key: 'price', dir: 'desc' },
    })));
    await flush(async () => { await Promise.resolve(); });
    const header = (id: string): HTMLElement => view.query(`th[data-column-id="${id}"]`) as HTMLElement;
    expect(header('price').getAttribute('aria-sort')).toBe('descending');
    expect(header('price').querySelector('.dsh-invest-watchlist-sort-caret')?.textContent).toBe('▼');
    expect(header('price').getAttribute('title')).toBe('chrome.sort');
    expect(header('name').getAttribute('aria-sort')).toBe('none');
    expect(header('name').querySelector('.dsh-invest-watchlist-sort-caret')).toBeNull();

    header('price').querySelector('.hcg-header-cell-content')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSort).toHaveBeenCalledWith('price');
    // 点 th 的空白(内边距)也算点了表头。
    header('price').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSort).toHaveBeenCalledTimes(2);
    // 列宽拖拽手柄上松手不该换排序。
    header('price').querySelector('.hcg-column-resizer')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSort).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  it('可排序表头可 Tab 聚焦:Enter / Space 与点击走同一条 onSort', async () => {
    const onSort = vi.fn();
    const onKeyDown = vi.fn();
    const view = mount(createElement(GridTable, props({ ...localized('zh'), onSort, onKeyDown })));
    await flush(async () => { await Promise.resolve(); });
    const header = (kind: string): HTMLElement => view.query(
      `th[data-column-id="dsh-invest-watchlist:${kind}"]`,
    ) as HTMLElement;
    // 可排序的 th 进入 Tab 序列;不可排序的(状态)退出,别多一次空聚焦。
    expect(header('price').tabIndex).toBe(0);
    expect(header('status').tabIndex).toBe(-1);
    expect(header('price').className).toContain('is-sortable');

    for (const key of ['Enter', ' ']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      header('price').dispatchEvent(event);
      expect(event.defaultPrevented, key).toBe(true);
    }
    expect(onSort.mock.calls.map((call) => call[0])).toEqual(['price', 'price']);
    // 表头按键不是行导航:不落到 onKeyDown。
    expect(onKeyDown).not.toHaveBeenCalled();

    header('status').dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', bubbles: true, cancelable: true,
    }));
    expect(onSort).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  it('排序方向换成 asc:aria-sort=ascending + ▲;换列后旧箭头消失', async () => {
    const view = mount(createElement(GridTable, props({ sort: { key: 'price', dir: 'desc' } })));
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('th[data-column-id="price"]')?.getAttribute('aria-sort')).toBe('descending');

    view.rerender(createElement(GridTable, props({ sort: { key: 'price', dir: 'asc' } })));
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('th[data-column-id="price"]')?.getAttribute('aria-sort')).toBe('ascending');
    expect(view.query('th[data-column-id="price"] .dsh-invest-watchlist-sort-caret')?.textContent).toBe('▲');

    view.rerender(createElement(GridTable, props({ sort: { key: 'name', dir: 'asc' } })));
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('th[data-column-id="price"]')?.getAttribute('aria-sort')).toBe('none');
    expect(view.query('th[data-column-id="price"] .dsh-invest-watchlist-sort-caret')).toBeNull();
    expect(view.query('th[data-column-id="name"] .dsh-invest-watchlist-sort-caret')?.textContent).toBe('▲');
    view.unmount();
  });

  it('没有排序语义的列(走势)点表头不调用 onSort', async () => {
    const onSort = vi.fn();
    const mixed = resolveColumns([
      { id: 'name', title: 'Name', width: 176, cell: () => '' },
      { id: 'spark', title: 'Spark', width: 88, cell: () => '' },
    ], undefined);
    const view = mount(createElement(GridTable, props({ columns: mixed, onSort })));
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('th[data-column-id="spark"]')?.getAttribute('aria-sort')).toBeNull();
    view.query('th[data-column-id="spark"] .hcg-header-cell-content')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    view.query('th[data-column-id="spark"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSort).not.toHaveBeenCalled();
    view.unmount();
  });

  it('排序后的行按下标对应新视图:点第 1 行拿到新顺序的第一只', async () => {
    const onSelect = vi.fn();
    const order = [item(2), item(1), item(0)];
    const view = mount(createElement(GridTable, props({
      onSelect,
      sort: { key: 'price', dir: 'desc' },
    })));
    await flush(async () => { await Promise.resolve(); });
    // surface 已经按排序结果把 items 交回来;Grid 不排序,行号 = 视图下标。
    view.rerender(createElement(GridTable, props({
      onSelect,
      rows: order,
      sort: { key: 'price', dir: 'desc' },
    })));
    await flush(async () => { await Promise.resolve(); });
    view.query('tr[data-row-index="0"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'i-2' }));
    view.unmount();
  });

  it('方向键/Home/End 从单元格(td)冒上来也交给 surface:捕获阶段先拦下 Grid 的消费', async () => {
    const onKeyDown = vi.fn();
    const view = mount(createElement(GridTable, props({ onKeyDown })));
    await flush(async () => { await Promise.resolve(); });
    const cell = view.query('tbody td') as HTMLElement;
    expect(cell).not.toBeNull();
    // 真 Grid 的单元格是 tabindex=0;替身里的 td 补一个才能聚焦。
    cell.tabIndex = 0;
    cell.focus();
    expect(document.activeElement).toBe(cell);

    // tbody 上的冒泡监听器模拟 Grid 自己的单元格 keydown:它不该再收到这些键。
    let bubbled = 0;
    view.query('tbody')?.addEventListener('keydown', () => { bubbled += 1; });
    for (const key of ['ArrowDown', 'Home', 'End']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      cell.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
    expect(onKeyDown).toHaveBeenCalledTimes(3);
    expect(onKeyDown.mock.calls.map((call) => (call[0] as KeyboardEvent).key))
      .toEqual(['ArrowDown', 'Home', 'End']);
    expect(bubbled).toBe(0);
    // 焦点固定在不随虚拟化回收的容器上(旧单元格会被回收,焦点不能跟着掉到 body)。
    expect(document.activeElement).toBe(view.query('[data-testid="watchlist-grid"]'));
    view.unmount();
  });

  it('键盘事件来自输入框时不抢方向键', async () => {
    const onKeyDown = vi.fn();
    const view = mount(createElement(GridTable, props({ onKeyDown })));
    await flush(async () => { await Promise.resolve(); });
    const input = document.createElement('input');
    view.query('[data-testid="watchlist-grid"]')?.appendChild(input);
    input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowDown', bubbles: true, cancelable: true,
    }));
    expect(onKeyDown).not.toHaveBeenCalled();
    view.unmount();
  });

  it('虚拟化揭示:选中行不在 DOM 里时调 Grid 的 scrollToRow(End/回卷与 Home)', async () => {
    const many = Array.from({ length: 10 }, (_, index) => item(index));
    const view = mount(createElement(GridTable, props({ rows: many })));
    await flush(async () => { await Promise.resolve(); });
    // 只有前 3 行在 DOM 里(替身默认窗口)。
    expect(view.queryAll('tbody tr')).toHaveLength(3);

    // End / ↓ 回卷:最后一行(下标 9)还没渲染 → 走滚动而不是静默不动。
    view.rerender(createElement(GridTable, props({ rows: many, selectedId: 'i-9' })));
    await flush(async () => { await Promise.resolve(); });
    expect(gridFake.scrollToRowCalls).toEqual([9]);

    // 窗口挪到底部(模拟滚动之后);Home 回到第 0 行,同样不在 DOM 里。
    gridFake.windowStart = 9;
    view.rerender(createElement(GridTable, props({ rows: [...many], selectedId: 'i-9' })));
    await flush(async () => { await Promise.resolve(); });
    view.rerender(createElement(GridTable, props({ rows: [...many], selectedId: 'i-0' })));
    await flush(async () => { await Promise.resolve(); });
    expect(gridFake.scrollToRowCalls).toEqual([9, 0]);
    view.unmount();
  });

  it('虚拟化揭示:夹着分组标题行时,scrollToRow 用的是数据行号', async () => {
    const many = Array.from({ length: 10 }, (_, index) => item(index));
    const rows = [{ section: 'A', count: 5 }, ...many];
    const view = mount(createElement(GridTable, props({ rows })));
    await flush(async () => { await Promise.resolve(); });
    view.rerender(createElement(GridTable, props({ rows, selectedId: 'i-9' })));
    await flush(async () => { await Promise.resolve(); });
    // 标题行占掉第 0 行:i-9 是第 10 行。
    expect(gridFake.scrollToRowCalls).toEqual([10]);
    view.unmount();
  });

  it('注入列短名撞上内建列也不可排序:没有 aria-sort/指针/箭头,点击不回调', async () => {
    const onSort = vi.fn();
    const mixed = resolveColumns([
      { id: 'name', title: 'Name', width: 176, cell: () => '' },
      { id: 'dsh-invest-watchlist:price', title: 'Price', width: 92, cell: () => '' },
      { id: 'acme:price', title: 'Ext price', width: 96, cell: () => '' },
      /*
       * 注入列默认隐藏（`visibleByDefault` 只认内建列）；要看它的表头，
       * 得先在视图里显式打开。
       */
    ], {
      sort: { key: 'name', dir: 'asc' },
      columns: [{ id: 'acme:price', order: 2, width: 96, visible: true }],
    } as never);
    // view.sort.key 指向注入列:内建 price 也不能因此被点亮。
    const view = mount(createElement(GridTable, props({
      columns: mixed,
      onSort,
      sort: { key: 'acme:price', dir: 'desc' },
    })));
    await flush(async () => { await Promise.resolve(); });
    const injected = view.query('th[data-column-id="acme:price"]') as HTMLElement;
    expect(injected.getAttribute('aria-sort')).toBeNull();
    expect(injected.className).not.toContain('is-sortable');
    expect(injected.querySelector('.dsh-invest-watchlist-sort-caret')).toBeNull();
    const builtIn = view.query('th[data-column-id="dsh-invest-watchlist:price"]') as HTMLElement;
    expect(builtIn.getAttribute('aria-sort')).toBe('none');
    expect(builtIn.querySelector('.dsh-invest-watchlist-sort-caret')).toBeNull();

    injected.querySelector('.hcg-header-cell-content')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSort).not.toHaveBeenCalled();
    view.unmount();
  });

  it('读屏摘要跟着行数更新:搜索到 1 行时不再念建表时的行数', async () => {
    const view = mount(createElement(GridTable, props()));
    await flush(async () => { await Promise.resolve(); });
    const caption = (): string =>
      view.query('[id^="grid-screen-reader-region-before-"] > div')?.textContent ?? '';
    expect(caption()).toBe('surface.count:2');

    view.rerender(createElement(GridTable, props({ rows: [item(0)] })));
    await flush(async () => { await Promise.resolve(); });
    expect(caption()).toBe('surface.count:1');
    view.unmount();
  });

  it('少见的边界:行索引越界/非数字时忽略', async () => {
    const onSelect = vi.fn();
    const view = mount(createElement(GridTable, props({ onSelect })));
    await flush(async () => { await Promise.resolve(); });
    const tbody = view.query('tbody');
    const fakeRow = document.createElement('tr');
    fakeRow.setAttribute('data-row-index', '99');
    fakeRow.innerHTML = '<td></td>';
    tbody?.appendChild(fakeRow);
    fakeRow.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSelect).not.toHaveBeenCalled();
    view.unmount();
  });
describe('触屏长按', () => {
  it('按住 600ms 开行菜单;补发的 click 不再选中(菜单不会背后压进详情页)', async () => {
    vi.useFakeTimers();
    try {
      const onContextMenu = vi.fn();
      const onSelect = vi.fn();
      const view = mount(createElement(GridTable, props({ onContextMenu, onSelect })));
      await flush(async () => { await Promise.resolve(); });
      const row = view.query('tr[data-row-index="0"]') as HTMLElement;

      row.dispatchEvent(pointerEvent('pointerdown', { x: 40, y: 60 }));
      vi.advanceTimersByTime(599);
      expect(onContextMenu).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(onContextMenu).toHaveBeenCalledWith(expect.objectContaining({ id: 'i-0' }), 40, 60);

      row.dispatchEvent(pointerEvent('pointerup', { x: 40, y: 60 }));
      row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(onSelect).not.toHaveBeenCalled();

      // 长按的尾巴过去之后,普通点按仍然只是「看详情」。
      vi.advanceTimersByTime(900);
      row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'i-0' }));
      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('手指一滑或提前抬起就取消:滚动列表不会弹出菜单', async () => {
    vi.useFakeTimers();
    try {
      const onContextMenu = vi.fn();
      const view = mount(createElement(GridTable, props({ onContextMenu })));
      await flush(async () => { await Promise.resolve(); });
      const row = view.query('tr[data-row-index="0"]') as HTMLElement;

      row.dispatchEvent(pointerEvent('pointerdown', { x: 10, y: 10 }));
      row.dispatchEvent(pointerEvent('pointermove', { x: 10, y: 30 }));
      vi.advanceTimersByTime(1000);
      expect(onContextMenu).not.toHaveBeenCalled();

      row.dispatchEvent(pointerEvent('pointerdown', { x: 10, y: 10 }));
      vi.advanceTimersByTime(300);
      row.dispatchEvent(pointerEvent('pointerup', { x: 10, y: 10 }));
      vi.advanceTimersByTime(1000);
      expect(onContextMenu).not.toHaveBeenCalled();
      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('鼠标按下不会开始长按;Android 长按后补的 contextmenu 不重复开菜单', async () => {
    vi.useFakeTimers();
    try {
      const onContextMenu = vi.fn();
      const view = mount(createElement(GridTable, props({ onContextMenu })));
      await flush(async () => { await Promise.resolve(); });
      const row = view.query('tr[data-row-index="0"]') as HTMLElement;

      row.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', x: 10, y: 10 }));
      vi.advanceTimersByTime(1000);
      expect(onContextMenu).not.toHaveBeenCalled();

      row.dispatchEvent(pointerEvent('pointerdown', { x: 20, y: 20 }));
      vi.advanceTimersByTime(600);
      expect(onContextMenu).toHaveBeenCalledTimes(1);
      const native = new MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, clientX: 20, clientY: 20,
      });
      row.dispatchEvent(native);
      expect(native.defaultPrevented).toBe(true);
      expect(onContextMenu).toHaveBeenCalledTimes(1);
      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('窄面板列自适应', () => {
  const cols = allVisible('name', 'price', 'pct', 'spark', 'status', 'amount');
  const kinds = (list: readonly ResolvedColumn[]): string[] => list.map((column) => columnKind(column.contribution.id));

  it('宽面板保留全部列', () => {
    expect(kinds(fitColumnsToWidth(cols, 600))).toEqual(['name', 'price', 'pct', 'spark', 'status', 'amount']);
  });

  it('390px 先保留名称/价格/涨跌/分时/状态,成交额让位', () => {
    expect(kinds(fitColumnsToWidth(cols, 390))).toEqual(['name', 'price', 'pct', 'spark', 'status']);
  });

  it('262px 只保留名称/价格/涨跌;220px 再让出涨跌', () => {
    expect(kinds(fitColumnsToWidth(cols, 262))).toEqual(['name', 'price', 'pct']);
    expect(kinds(fitColumnsToWidth(cols, 220))).toEqual(['name', 'price']);
  });

  it('还没量到宽度时不动列', () => {
    expect(fitColumnsToWidth(cols, 0)).toBe(cols);
  });
});

});
