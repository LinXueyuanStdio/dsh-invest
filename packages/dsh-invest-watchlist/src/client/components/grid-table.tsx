/**
 * Glide Data Grid 主表的 React 接线。
 *
 * 为什么换到 canvas:自选每 5 秒整表刷一次行情。Highcharts Grid 的
 * `viewport.updateRows()` 在行数不变时逐行 `await row.update()`,里面每个 cell
 * 都要 `await getCellValue()` 回表取数 —— 一次刷新被拆成几百个微任务,每个微任务
 * 之后浏览器都做一次样式更新;页面上 130+ 条 :has 规则让每次重算约 46ms,整轮
 * 于是被拉成 1.5 秒。Glide 把表画在 canvas 上:数据变了只重绘可见区域,不产生
 * 表格 DOM、不触发样式重算。
 *
 * 组件只做接线:列/行、可见范围、点击/右键/表头/键盘、选中底色。单元格长什么样
 * 在 `grid-render.ts` 里(纯函数,不依赖 canvas 也能测)。
 *
 * @module dsh-invest-watchlist/client/components/grid-table
 */

import { createElement, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  DataEditor,
  GridCellKind,
  getDefaultTheme,
  withAlpha,
  type DataEditorRef,
  type GridCell,
  type GridColumn,
  type Item,
  type Rectangle,
  type Theme,
} from '@glideapps/glide-data-grid';
import type { WatchlistItem, WatchlistQuote, WatchlistLabel } from 'dsh-invest/client/service';
import { columnKind, isBuiltInColumnId, isSortableKind, type ResolvedColumn } from '../columns.ts';
import {
  buildGridPayload,
  columnMinWidth,
  DEFAULT_GRID_PRESENTATION,
  DEFAULT_ROW_HEIGHT,
  isSectionRow,
  presentationClass,
  visibleInstrumentIds,
  type GridPresentation,
  type GridRow,
} from '../grid.ts';
import type { Translate } from '../i18n.ts';
import { cellOf, paletteFrom, samePalette, watchlistRenderers, type WatchlistPalette } from '../grid-render.ts';
import { observeThemeChange } from '../theme-observer.ts';

/** 表格的内边距(名字列左对齐用)。 */
const CELL_PADDING = 8;

/** GridTable 的 props。 */
export interface GridTableProps {
  /**
   * 要画的行。
   *
   * 可以夹**分组标题行**(`{ section, count }`):标题只画在第一列,其余列留空。
   * 行号因此是**数据行号**,不是 membership 下标 —— 点击/右键/选中都必须先经过这里。
   */
  readonly rows: readonly GridRow[];
  /** 聚合行代表的交易场所数(键是代表行 membership id)。 */
  readonly venueCounts?: ReadonlyMap<string, number>;
  readonly quotes: ReadonlyMap<string, WatchlistQuote>;
  readonly labels?: Readonly<Record<string, WatchlistLabel>>;
  readonly columns: readonly ResolvedColumn[];
  readonly selectedId: string | null;
  readonly density: 'compact' | 'comfortable';
  readonly t: Translate;
  /** 插件语言(决定数字区域,例如 `1.5亿` vs `150M`);缺省按英文区域。 */
  readonly locale?: string;
  /** 呈现选项(命名/配色/烛台配色);变化后重新解析调色板并重绘。 */
  readonly presentation?: GridPresentation;
  /** 是否允许拖动表头边界改列宽(Glide 原生 resizer)。 */
  readonly resizable?: boolean;
  /** 表格为空时的文案；首屏 loading 用它而不是「没有数据」。 */
  readonly emptyText?: string;
  /**
   * 行情帧时刻。状态列（实时/延迟/过期）按它重算；空增量也推进它。
   * 缺省用当前时间。
   */
  readonly frameAt?: number;
  /**
   * 当前的视图排序。
   *
   * Glide **不排序**:排序是 surface 的 `view.sort`,表头只负责把点击转成 `onSort`。
   * 这里拿到它只是为了把 ▲/▼ 画对。
   */
  readonly sort?: { readonly key: string; readonly dir: 'asc' | 'desc' };
  onSelect(item: WatchlistItem): void;
  onVisibleRange(instrumentIds: readonly string[]): void;
  onContextMenu(item: WatchlistItem, x: number, y: number): void;
  onKeyDown?(event: KeyboardEvent, item: WatchlistItem | undefined): void;
  /** 表头点击排序(参数是列的短名,例如 `pct`)。 */
  onSort?(kind: string): void;
}

/**
 * 列 id → 可排序的短名;注入列一律返回空串。
 *
 * 注入列可以叫 `acme:price`,短名与内建列撞上,但它没有内建列的比较语义:让它
 * 可排序会把内建的 price 排掉,而表头上看起来是另一个列在起作用。表头/排序指示器
 * 只认内建列。
 * @param id - 贡献 id(可能是短名或完整 id)。
 * @returns 内建列的短名,或空串。
 */
function sortableKindOf(id: string | undefined): string {
  if (id === undefined) return '';
  const short = isBuiltInColumnId(id) ? columnKind(id) : '';
  return isSortableKind(short) ? short : '';
}

/**
 * 窄面板下按优先级保留列,并把宽度收到面板内。
 *
 * 与列显隐偏好分开:偏好说「用户要哪些列」,这里回答「这么窄放得下哪些、各自多宽」。
 * @param columns - 显式可见的列(已含用户勾选)。
 * @param availableWidth - 容器宽度(px);0 表示还没测到。
 * @returns 要画的列(同一批对象,顺序不变)。
 */
export function fitColumnsToWidth(
  columns: readonly ResolvedColumn[],
  availableWidth: number,
): readonly ResolvedColumn[] {
  if (availableWidth <= 0 || columns.length === 0 || availableWidth >= 560) return columns;
  const originalTotal = columns.reduce((sum, column) => sum + (column.width ?? 0), 0);
  if (originalTotal <= availableWidth) return columns;
  const byKind = new Map<string, ResolvedColumn>();
  for (const column of columns) {
    const kind = isBuiltInColumnId(column.contribution.id) ? columnKind(column.contribution.id) : '';
    if (kind !== '' && !byKind.has(kind)) byKind.set(kind, column);
  }
  const keep = new Set<string>();
  let used = 0;
  const add = (column: ResolvedColumn): void => {
    const width = columnMinWidth(column.contribution.id) || (column.width ?? 0);
    keep.add(column.contribution.id);
    used += width;
  };
  // 必选列按顺序放;连它们都放不下时只留名称。
  for (const kind of ['name', 'price', 'pct']) {
    const column = byKind.get(kind);
    if (column === undefined) continue;
    if (keep.size === 0) { add(column); continue; }
    const width = columnMinWidth(column.contribution.id) || (column.width ?? 0);
    if (used + width <= availableWidth) add(column);
  }
  // 时间序列/状态优先;成交额、涨跌额等在更宽时再出现。
  for (const kind of ['spark', 'status', 'amount', 'chg', 'turnover', 'vr', 'funding']) {
    const column = byKind.get(kind);
    if (column === undefined) continue;
    const width = columnMinWidth(column.contribution.id) || (column.width ?? 0);
    if (used + width <= availableWidth) add(column);
  }
  // 注入列没有优先级:放得下就保留,放不下不在窄面板硬塞。
  for (const column of columns) {
    const kind = isBuiltInColumnId(column.contribution.id) ? columnKind(column.contribution.id) : '';
    if (kind !== '') continue;
    const width = column.width ?? 0;
    if (used + width <= availableWidth) { keep.add(column.contribution.id); used += width; }
  }
  return columns.filter((column) => keep.has(column.contribution.id));
}

/**
 * 把列宽之和补到可用宽度。
 *
 * 列宽之和小于容器时右侧会留一条空白;这里让名称列吸收差额(没有名称列时给第一列)。
 * 窄面板上列宽之和更大,保持原样由 Glide 横向滚动。只影响渲染宽度,不写回偏好。
 * @param columns - 当前可见列。
 * @param availableWidth - 表格外层实测宽度(px)。
 * @returns 用于渲染的列(可能是原数组)。
 */
export function stretchColumnsToWidth(
  columns: readonly ResolvedColumn[],
  availableWidth: number,
): readonly ResolvedColumn[] {
  if (availableWidth <= 0 || columns.length === 0) return columns;
  const total = columns.reduce((sum, column) => sum + (column.width ?? 0), 0);
  if (total >= availableWidth) return columns;
  const extra = availableWidth - total;
  const nameIndex = columns.findIndex((column) => columnKind(column.contribution.id) === 'name');
  const stretchedIndex = nameIndex >= 0 ? nameIndex : 0;
  return columns.map((column, index) => (index === stretchedIndex
    ? { ...column, width: (column.width ?? 0) + extra }
    : column));
}

/** 空的 text cell(列不在视图里时的兜底)。 */
const EMPTY_CELL: GridCell = { kind: GridCellKind.Text, allowOverlay: false, data: '', displayData: '' };

/** 表格。 */
export function GridTable(props: GridTableProps): ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<DataEditorRef>(null);
  const [palette, setPalette] = useState<WatchlistPalette>(() => paletteFrom(null));
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [availableWidth, setAvailableWidth] = useState(0);
  const [visibleRange, setVisibleRange] = useState<Rectangle>({ x: 0, y: 0, width: 0, height: 0 });

  // 容器宽度:决定窄面板下保留哪些列。
  useEffect(() => {
    const el = containerRef.current;
    if (el === null) return undefined;
    const measure = (): void => setAvailableWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /**
   * 重读容器上的 --wl-*。
   *
   * 宿主涨跌方向(`cn`/`intl`)是 root 的 `.is-intl` 覆盖变量后继承下来的,所以只
   * 看信号、不看 dark/light;值没变就保持原对象,避免主题观察者的重复通知引发
   * 整表重绘。
   */
  const refreshPalette = useCallback(() => {
    setPalette((previous) => {
      const next = paletteFrom(containerRef.current);
      return samePalette(previous, next) ? previous : next;
    });
  }, []);

  // 挂载后容器才有 class,这时候读 --wl-* 才是对的。
  useEffect(() => {
    refreshPalette();
    return observeThemeChange(refreshPalette);
  }, [refreshPalette]);

  // 烛台配色与宿主方向变化会改容器/root 上的变量,不依赖信号也得重读一次。
  useEffect(() => {
    refreshPalette();
  }, [props.presentation?.candleColors, props.presentation?.colorScheme, refreshPalette]);

  const presentation = props.presentation ?? DEFAULT_GRID_PRESENTATION;

  const visible = useMemo(
    () => stretchColumnsToWidth(
      fitColumnsToWidth(props.columns.filter((column) => column.visible), availableWidth),
      availableWidth,
    ),
    [props.columns, availableWidth],
  );

  const payload = useMemo(() => buildGridPayload(
    props.rows,
    props.quotes,
    visible,
    props.t,
    props.labels,
    props.locale,
    props.frameAt ?? Date.now(),
    props.venueCounts,
    presentation,
  ), [props.rows, props.quotes, visible, props.t, props.labels, props.locale, props.frameAt, props.venueCounts, presentation]);

  const sortKind = sortableKindOf(props.sort?.key);

  const gridColumns: GridColumn[] = useMemo(() => visible.map((column) => {
    const id = column.contribution.id;
    const title = typeof column.contribution.title === 'function' ? column.contribution.title() : column.contribution.title;
    const kind = isBuiltInColumnId(id) ? columnKind(id) : '';
    const active = sortKind !== '' && isSortableKind(kind) && kind === sortKind;
    const arrow = active ? (props.sort?.dir === 'asc' ? ' ▲' : ' ▼') : '';
    return {
      id,
      title: `${title}${arrow}`,
      width: widths[id] ?? Math.max(columnMinWidth(id), column.width ?? 0),
    };
  }), [visible, sortKind, props.sort?.dir, widths]);

  const getCellContent = useCallback((cell: Item): GridCell => {
    const [colIndex, rowIndex] = cell;
    const column = visible[colIndex];
    if (column === undefined) return EMPTY_CELL;
    const row = props.rows[rowIndex];
    const section = row !== undefined && isSectionRow(row);
    const value = payload.data[column.contribution.id]?.[rowIndex];
    const formatter = payload.columns[colIndex]?.cells?.formatter;
    return cellOf(column, value, rowIndex, section, palette, formatter as never);
  }, [visible, props.rows, payload, palette]);

  // 数据变了只重绘可见区域:canvas 不产生 DOM,这一步不会触发样式重算。
  // Glide 的 damage 列表只收 cell,所以把当前视口枚举成 cell 列表。
  useEffect(() => {
    const { x, y, width, height } = visibleRange;
    if (width <= 0 || height <= 0) return;
    const damage: { cell: Item }[] = [];
    for (let row = y; row < y + height; row += 1) {
      for (let col = x; col < x + width; col += 1) damage.push({ cell: [col, row] });
    }
    editorRef.current?.updateCells(damage);
  }, [payload, visibleRange, palette]);

  const onVisible = useCallback((range: Rectangle) => {
    setVisibleRange(range);
    props.onVisibleRange(visibleInstrumentIds(props.rows, { start: range.y, end: range.y + range.height - 1 }));
  }, [props.rows, props.onVisibleRange]);

  const selectedRow = useMemo(() => {
    if (props.selectedId === null) return -1;
    return props.rows.findIndex((row) => !isSectionRow(row) && row.id === props.selectedId);
  }, [props.rows, props.selectedId]);

  const theme: Partial<Theme> = useMemo(() => ({
    accentColor: palette.accent,
    accentLight: withAlpha(palette.accent, 0.18),
    textDark: palette.text,
    textMedium: palette.text,
    textLight: palette.textSoft,
    textHeader: palette.textSoft,
    bgCell: palette.surface,
    bgCellMedium: palette.emphasisBg,
    bgHeader: palette.headerBg,
    bgHeaderHovered: palette.emphasisBg,
    bgHeaderHasFocus: palette.emphasisBg,
    borderColor: palette.border,
    bgBubble: palette.emphasisBg,
    textBubble: palette.text,
    baseFontStyle: '12px',
    headerFontStyle: '600 11px',
    cellHorizontalPadding: CELL_PADDING,
  }), [palette]);

  /*
   * `getRowThemeOverride` 要求**完整** Theme:只传 Partial 时缺失的字段会被 Glide
   * 用默认(浅色)主题补齐,分组标题行会变成一条白底。
   */
  const fullTheme = useMemo(() => ({ ...getDefaultTheme(), ...theme }), [theme]);

  if (props.rows.length === 0) {
    return createElement('div', {
      className: 'dsh-invest-watchlist-grid dsh-invest-watchlist-grid-empty',
      role: 'alert',
      'data-testid': 'watchlist-grid',
    }, props.emptyText ?? props.t('surface.empty'));
  }

  return createElement('div', {
    ref: containerRef,
    className: `dsh-invest-watchlist-grid${presentationClass(presentation)}${props.density === 'compact' ? ' is-compact' : ''}`,
    'data-testid': 'watchlist-grid',
  }, createElement(DataEditor, {
    ref: editorRef,
    width: '100%',
    height: '100%',
    columns: gridColumns,
    rows: props.rows.length,
    getCellContent,
    customRenderers: watchlistRenderers,
    onVisibleRegionChanged: onVisible,
    onCellClicked: (cell: Item) => {
      const item = props.rows[cell[1]];
      if (item !== undefined && !isSectionRow(item)) props.onSelect(item);
    },
    onCellActivated: (cell: Item) => {
      const item = props.rows[cell[1]];
      if (item !== undefined && !isSectionRow(item)) props.onSelect(item);
    },
    onCellContextMenu: (cell: Item, event) => {
      const item = props.rows[cell[1]];
      if (item !== undefined && !isSectionRow(item)) {
        props.onContextMenu(item, event.bounds.x, event.bounds.y + event.bounds.height);
      }
    },
    onHeaderClicked: (colIndex: number) => {
      const column = visible[colIndex];
      if (column === undefined) return;
      const kind = columnKind(column.contribution.id);
      if (isSortableKind(kind)) props.onSort?.(kind);
    },
    onColumnResize: (column, newSize) => {
      const id = String((column as GridColumn | null | undefined)?.id ?? '');
      if (id === '') return;
      setWidths((previous) => ({ ...previous, [id]: newSize }));
    },
    onKeyDown: (event) => {
      const item = selectedRow >= 0 ? props.rows[selectedRow] : undefined;
      props.onKeyDown?.(event as unknown as KeyboardEvent, item as WatchlistItem | undefined);
    },
    getRowThemeOverride: (row: number) => {
      if (row === selectedRow) return { ...fullTheme, bgCell: withAlpha(palette.accent, 0.2) } as Theme;
      const entry = props.rows[row];
      if (entry !== undefined && isSectionRow(entry)) return { ...fullTheme, bgCell: palette.emphasisBg } as Theme;
      return undefined;
    },
    rowHeight: props.density === 'compact' ? 28 : DEFAULT_ROW_HEIGHT,
    headerHeight: 32,
    rowMarkers: 'none',
    rangeSelect: 'none',
    columnSelect: 'none',
    rowSelect: 'none',
    theme: fullTheme,
  }));
}
