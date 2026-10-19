/**
 * GridTable 的接线:建/拆、推数据、点击/右键/键盘/滚动。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { GridTable } from '../../src/client/components/grid-table.tsx';
import { builtInColumns, resolveColumns, type ResolvedColumn } from '../../src/client/columns.ts';
import { DEFAULT_GRID_PRESENTATION } from '../../src/client/grid.ts';
import { DICT_EN, DICT_ZH } from '../../src/client/i18n.ts';
import { flush, mount } from './helpers/kit.ts';
import { gridFake } from './helpers/grid-fake.ts';
import type { WatchlistItem } from 'dsh-invest/client/service';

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
    const before = gridFake.setColumnsCalls;
    view.rerender(createElement(GridTable, props({ rows: [item(0), item(1), item(2)] })));
    await flush(async () => { await Promise.resolve(); });
    expect(gridFake.setColumnsCalls).toBeGreaterThan(before);
    view.unmount();
    expect(gridFake.destroyed).toBe(1);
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

  it('按列宽之和给容器最小宽度(窄面板横向滚动而不是裁列)', async () => {
    const view = mount(createElement(GridTable, props()));
    await flush(async () => { await Promise.resolve(); });
    const grid = view.query('[data-testid="watchlist-grid"]') as HTMLElement;
    expect(grid.style.minWidth).toBe('270px');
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
    ], undefined);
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
});
