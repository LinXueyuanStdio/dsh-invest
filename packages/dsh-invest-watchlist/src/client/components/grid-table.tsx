/**
 * Grid Lite 主表的 React 接线。
 *
 * 组件只做四件事:建/拆表、把新数据推给数据表、把可见范围与交互回调出去、
 * 给选中行加类。**不渲染任何行** —— 10,000 行时 DOM 由 Grid 的虚拟化决定,
 * 我们唯一能保证的是「不把 items 映射成 JSX」。
 *
 * Grid 的加载点在 `grid-vendor.ts`(测试可整体替换);jsdom 里没有真实尺寸,
 * 所以这一层的用例用替身验证接线,真实虚拟化由 DSH 里的验收覆盖。
 *
 * @module dsh-invest-watchlist/client/components/grid-table
 */

import { createElement, useEffect, useRef, useState, type ReactElement } from 'react';
import type { WatchlistItem, WatchlistQuote, WatchlistLabel } from 'dsh-invest/client/service';
import type { ResolvedColumn } from '../columns.ts';
import type { Translate } from '../i18n.ts';
import { buildGridPayload, DEFAULT_ROW_HEIGHT, visibleInstrumentIds, visibleRange } from '../grid.ts';
import { createGrid, GRID_CREDIT_TEXT, type GridInstance } from '../grid-vendor.ts';

/** GridTable 的 props。 */
export interface GridTableProps {
  readonly items: readonly WatchlistItem[];
  readonly quotes: ReadonlyMap<string, WatchlistQuote>;
  readonly labels?: Readonly<Record<string, WatchlistLabel>>;
  readonly columns: readonly ResolvedColumn[];
  readonly selectedId: string | null;
  readonly density: 'compact' | 'comfortable';
  readonly t: Translate;
  /** 插件语言(决定数字区域,例如 `1.5亿` vs `150M`);缺省按英文区域。 */
  readonly locale?: string;
  onSelect(item: WatchlistItem): void;
  onVisibleRange(instrumentIds: readonly string[]): void;
  onContextMenu(item: WatchlistItem, x: number, y: number): void;
  onKeyDown?(event: KeyboardEvent, item: WatchlistItem | undefined): void;
}

/** 行索引 → item(超出范围时 undefined)。 */
function itemAt(items: readonly WatchlistItem[], index: number): WatchlistItem | undefined {
  if (!Number.isInteger(index) || index < 0 || index >= items.length) return undefined;
  return items[index];
}

/**
 * 主表。
 * @param props - 行、行情、列与回调。
 * @returns 表格容器。
 */
export function GridTable(props: GridTableProps): ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<GridInstance | undefined>(undefined);
  const itemsRef = useRef(props.items);
  const callbacksRef = useRef(props);
  /** 重建会清空 DOM;滚动位置先记下来,新表建好后放回去。 */
  const scrollTopRef = useRef(0);
  const [failed, setFailed] = useState(false);
  itemsRef.current = props.items;
  callbacksRef.current = props;

  const payload = buildGridPayload(
    props.items,
    props.quotes,
    props.columns,
    props.t,
    props.labels,
    props.locale,
  );
  const payloadRef = useRef(payload);
  payloadRef.current = payload;
  // 列 id/宽度变了就重建表(Grid 没有稳定的"就地改列"公开面)。
  const columnKey = payload.columns.map((column) => `${column.id}:${column.width}`).join('|');

  /**
   * 把选中状态写回当前 DOM 的行。
   *
   * 重建(宽度换档、列显隐)会换掉所有行,而行上只有 `data-row-index`;不重放的话
   * 新行既没有 `aria-selected` 也没有 `is-selected`,键盘还按 aria 找选中行 ——
   * 于是方向键拿到 undefined。
   */
  const applySelection = (): void => {
    const container = containerRef.current;
    if (container === null) return;
    const selectedId = callbacksRef.current.selectedId;
    const target = selectedId === null
      ? -1
      : itemsRef.current.findIndex((item) => item.id === selectedId);
    container.querySelectorAll('tr[data-row-index]').forEach((row) => {
      const selected = Number(row.getAttribute('data-row-index')) === target;
      row.setAttribute('aria-selected', String(selected));
      row.classList.toggle('is-selected', selected);
    });
  };

  /** 把最新数据推给数据表。 */
  const pushData = (grid: GridInstance): void => {
    try {
      const table = grid.dataProvider.getDataTable();
      if (table.rowCount > 0) table.deleteRows(0, table.rowCount);
      table.setColumns(payloadRef.current.data, 0);
      grid.querying.shouldBeUpdated = true;
      if (grid.viewport?.updateRows !== undefined) grid.viewport.updateRows();
      else grid.redraw?.();
      applySelection();
      callbacksRef.current.onVisibleRange(
        visibleInstrumentIds(itemsRef.current, rangeOf(containerRef.current)),
      );
    } catch {
      setFailed(true);
    }
  };

  /** 当前可见范围。 */
  const rangeOf = (container: HTMLDivElement | null): ReturnType<typeof visibleRange> => {
    const tbody = container?.querySelector('tbody');
    const rowHeight = tbody?.querySelector('tr')?.getBoundingClientRect().height
      || (props.density === 'compact' ? 28 : DEFAULT_ROW_HEIGHT);
    return visibleRange(
      tbody?.scrollTop ?? 0,
      rowHeight,
      tbody?.clientHeight ?? container?.clientHeight ?? 0,
      itemsRef.current.length,
    );
  };

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return undefined;
    container.innerHTML = '';
    let grid: GridInstance;
    try {
      grid = createGrid(container, {
        data: { columns: payloadRef.current.data },
        columns: payloadRef.current.columns,
        rendering: {
          rows: { virtualization: true, bufferSize: 8, strictHeights: true },
        },
        credits: { enabled: true, text: GRID_CREDIT_TEXT, href: 'https://www.highcharts.com' },
        lang: { noData: props.t('surface.empty') },
      });
    } catch {
      setFailed(true);
      return undefined;
    }
    gridRef.current = grid;
    setFailed(false);
    const freshBody = container.querySelector('tbody');
    if (freshBody !== null && scrollTopRef.current > 0) freshBody.scrollTop = scrollTopRef.current;

    const onClick = (event: Event): void => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const row = target.closest('tr[data-row-index]');
      if (!(row instanceof HTMLElement)) return;
      const item = itemAt(itemsRef.current, Number(row.getAttribute('data-row-index')));
      if (item !== undefined) callbacksRef.current.onSelect(item);
    };
    const onContext = (event: MouseEvent): void => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const row = target.closest('tr[data-row-index]');
      if (!(row instanceof HTMLElement)) return;
      const item = itemAt(itemsRef.current, Number(row.getAttribute('data-row-index')));
      if (item === undefined) return;
      event.preventDefault();
      callbacksRef.current.onContextMenu(item, event.clientX, event.clientY);
    };
    const onKey = (event: KeyboardEvent): void => {
      const row = container.querySelector('tr[data-row-index][aria-selected="true"]');
      const index = row === null ? -1 : Number(row.getAttribute('data-row-index'));
      callbacksRef.current.onKeyDown?.(event, itemAt(itemsRef.current, index));
    };
    const onScroll = (): void => {
      callbacksRef.current.onVisibleRange(
        visibleInstrumentIds(itemsRef.current, rangeOf(container)),
      );
    };

    container.addEventListener('click', onClick);
    container.addEventListener('contextmenu', onContext);
    container.addEventListener('keydown', onKey);
    const tbody = container.querySelector('tbody');
    tbody?.addEventListener('scroll', onScroll, { passive: true });

    /*
     * 首帧的可见窗口:DOM 刚建好时 clientHeight 可能还是 0,下一次宏任务再报一次。
     * 选中也在这时补一遍 —— Grid 的行可能是异步渲染的,建表当下还没有行。
     */
    const first = setTimeout(() => {
      applySelection();
      callbacksRef.current.onVisibleRange(
        visibleInstrumentIds(itemsRef.current, rangeOf(container)),
      );
    }, 0);

    return () => {
      clearTimeout(first);
      scrollTopRef.current = container.querySelector('tbody')?.scrollTop ?? scrollTopRef.current;
      tbody?.removeEventListener('scroll', onScroll);
      container.removeEventListener('click', onClick);
      container.removeEventListener('contextmenu', onContext);
      container.removeEventListener('keydown', onKey);
      try {
        grid.destroy?.();
      } catch {
        /* 已销毁 */
      }
      gridRef.current = undefined;
    };
    // 列结构变化才重建;数据变化走下面的 update effect。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columnKey, props.density]);

  useEffect(() => {
    if (gridRef.current !== undefined) pushData(gridRef.current);
    // 只在这些输入真的换了时推数据;`payload.data` 每次渲染都是新对象,不能当依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.items, props.quotes, props.columns, props.t, columnKey]);

  useEffect(() => {
    applySelection();
    // `columnKey` 在依赖里:换档/改列会重建表,新行必须重放选中状态。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.selectedId, props.items, columnKey]);

  if (failed) {
    return createElement('div', { className: 'dsh-invest-watchlist-empty', role: 'alert' },
      props.t('error.unavailable'));
  }

  /*
   * 列宽之和就是表的最小宽度。给容器一个 min-width,窄面板上由外层 `overflow:
   * auto` 出横向滚动条(首列 sticky),而不是让 Grid 的 `overflow: hidden` 把最后
   * 一列裁成不可达。
   */
  const gridMinWidth = payload.columns.reduce((sum, column) => sum + (column.width ?? 0), 0);

  return createElement('div', {
    ref: containerRef,
    className: `dsh-invest-watchlist-grid${props.density === 'compact' ? ' is-compact' : ''}`,
    style: gridMinWidth > 0 ? { minWidth: `${gridMinWidth}px` } : undefined,
    'data-testid': 'watchlist-grid',
    role: 'table',
    'aria-label': props.t('tab.title'),
    tabIndex: 0,
  });
}
