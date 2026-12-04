/**
 * Grid Lite 主表的 React 接线。
 *
 * 组件只做五件事:建/拆表、把新数据推给数据表、把可见范围与交互回调出去、
 * 给选中行加类、把排序指示器与读屏摘要写回 Grid 自己的 DOM。**不渲染任何行** ——
 * 10,000 行时 DOM 由 Grid 的虚拟化决定,我们唯一能保证的是「不把行映射成 JSX」。
 * 分组标题也是数据行(`grid.ts` 的 `GridSectionRow`):类名与选中态一样按行号补。
 *
 * 排序不由 Grid 做(见 `gridColumnOf`):表头点击只回调 `onSort`,行序永远是
 * surface 的 `view.sort` 结果,行号才等于视图下标。
 *
 * Grid 的加载点在 `grid-vendor.ts`(测试可整体替换);jsdom 里没有真实尺寸,
 * 所以这一层的用例用替身验证接线,真实虚拟化由 DSH 里的验收覆盖。
 *
 * @module dsh-invest-watchlist/client/components/grid-table
 */

import { createElement, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { WatchlistItem, WatchlistQuote, WatchlistLabel } from 'dsh-invest/client/service';
import { columnKind, isBuiltInColumnId, isSortableKind, type ResolvedColumn } from '../columns.ts';
import { columnMinWidth } from '../grid.ts';
import type { Translate } from '../i18n.ts';
import {
  buildGridPayload,
  DEFAULT_GRID_PRESENTATION,
  DEFAULT_ROW_HEIGHT,
  isSectionRow,
  presentationClass,
  visibleInstrumentIds,
  visibleRange,
  type GridPayload,
  type GridPresentation,
  type GridRow,
} from '../grid.ts';
import { createGrid, type GridDataTable, type GridInstance } from '../grid-vendor.ts';
import { settlePaint } from '../perf.ts';

/**
 * 触屏长按开行菜单的判定。
 *
 * 600ms 与 8px 是系统长按的常用值:短了会在滑动列表时误开菜单,长了像没反应。
 * iPadOS 的 Safari 根本不派发 `contextmenu`,Android 派发的时间也由系统决定,
 * 所以不能只靠右键事件。
 */
const LONG_PRESS_MS = 600;
const LONG_PRESS_SLOP_PX = 8;
/** 同一次长按之后,浏览器补发的 click / contextmenu 都落在这个窗口里。 */
const LONG_PRESS_TAIL_MS = 800;
/** 长按与原生 contextmenu 可能前后脚到达;落点这么近就算同一次。 */
const OPEN_DEDUPE_SLOP_PX = 16;

/** GridTable 的 props。 */
export interface GridTableProps {
  /**
   * 要画的行。
   *
   * 可以夹**分组标题行**(`{ section, count }`):Grid 没有跨列标题的能力,标题
   * 作为一行数据写进第一列,样式表把该行其余单元格隐藏。行号因此是**数据行号**,
   * 不是 membership 下标 —— 点击/右键/选中都必须先经过这里。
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
  /**
   * 呈现选项(命名/配色/烛台配色)。
   *
   * 这些值被 `buildGridPayload` 在**建表时**烘进列的 formatter/style,所以它们变了
   * 必须重建 Grid(见 `columnKey`),只推数据会让颜色停在上一次。
   */
  readonly presentation?: GridPresentation;
  /** 是否允许拖动表头边界改列宽(Grid 原生 resizer)。 */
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
   * Grid **不排序**(每列 `sorting.enabled:false`):排序是 surface 的 `view.sort`,
   * 表头只负责把点击转成 `onSort`。这里拿到它只是为了把 `aria-sort` 与箭头画对。
   */
  readonly sort?: { readonly key: string; readonly dir: 'asc' | 'desc' };
  onSelect(item: WatchlistItem): void;
  onVisibleRange(instrumentIds: readonly string[]): void;
  onContextMenu(item: WatchlistItem, x: number, y: number): void;
  onKeyDown?(event: KeyboardEvent, item: WatchlistItem | undefined): void;
  /** 表头点击排序(参数是列的短名,例如 `pct`)。 */
  onSort?(kind: string): void;
}

/** 行索引 → membership(分组标题与超出范围都返回 undefined)。 */
function itemAt(rows: readonly GridRow[], index: number): WatchlistItem | undefined {
  if (!Number.isInteger(index) || index < 0 || index >= rows.length) return undefined;
  const row = rows[index];
  return row === undefined || isSectionRow(row) ? undefined : row;
}

/** 选中项所在的行号(含分组标题占的行;不在视图里返回 -1)。 */
function rowIndexOf(rows: readonly GridRow[], itemId: string): number {
  return rows.findIndex((row) => !isSectionRow(row) && row.id === itemId);
}

/** 数据行数(分组标题不算)。 */
function dataRowCount(rows: readonly GridRow[]): number {
  let count = 0;
  for (const row of rows) if (!isSectionRow(row)) count += 1;
  return count;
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
function sortableKindOf(id: string): string {
  return isBuiltInColumnId(id) ? columnKind(id) : '';
}

/**
 * 窄面板的列自适应:先保证名称/价格/涨跌,再按优先级补时序、状态、成交额等,
 * 放不下的列直接不建。宽面板原样返回。
 *
 * 只在表格层做,不改 `view.columns` —— 用户勾选的列仍然在列菜单里,拉宽面板就回来。
 * 非名称列在窄面板上压到各自的最小宽度,差额留给名称列(见 stretchColumnsToWidth)。
 * @param columns - 当前用户可见列。
 * @param availableWidth - 表格外层实测宽度(px);0 = 还没量到,不裁。
 * @returns 实际建表的列。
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
    const kind = isBuiltInColumnId(column.contribution.id) ? columnKind(column.contribution.id) : '';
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
  return columns
    .filter((column) => keep.has(column.contribution.id))
    .map((column) => {
      const kind = isBuiltInColumnId(column.contribution.id) ? columnKind(column.contribution.id) : '';
      return kind === '' ? column : { ...column, width: columnMinWidth(column.contribution.id) };
    });
}

/**
 * 把列宽之和补到可用宽度。
 *
 * Grid 是 `table-layout: fixed`,列宽之和小于容器时右侧会留一条空白;这里让名称列
 * 吸收差额(没有名称列时给第一列)。窄面板上列宽之和更大,保持原样由外层横向滚动。
 * 只影响渲染宽度,不写回用户的列宽偏好。
 * @param columns - 当前可见列。
 * @param availableWidth - 表格外层实测宽度(px)。
 * @returns 用于建表的列(可能是原数组)。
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

/**
 * 表格外层的当前宽度。
 *
 * 不能只信 `availableWidth` 这个 state:它在挂载后的 effect 里才第一次被写入,
 * 首帧还是 0 —— 拿 0 建出来的表是一张列宽之和小于容器的窄表,要等测量回来重建
 * 才撑满,中间那一帧就是「表格宽度没占满」。建表时直接读一次 DOM。
 * @param container - 表格容器(其父元素是滚动视口)。
 * @returns 宽度(px);量不到时为 0。
 */
function parentWidthOf(container: HTMLElement | null): number {
  const parent = container?.parentElement;
  return parent === null || parent === undefined ? 0 : Math.max(0, Math.floor(parent.clientWidth));
}

/**
 * 主表。
 * @param props - 行、行情、列与回调。
 * @returns 表格容器。
 */
export function GridTable(props: GridTableProps): ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<GridInstance | undefined>(undefined);
  const rowsRef = useRef(props.rows);
  const callbacksRef = useRef(props);
  /** 上一帧真正推给 Grid 的载荷与行键；增量 diff 用。 */
  const lastPayloadRef = useRef<GridPayload | undefined>(undefined);
  const lastRowsRef = useRef<readonly GridRow[]>([]);
  /** 重建会清空 DOM;滚动位置先记下来,新表建好后放回去。 */
  const scrollTopRef = useRef(0);
  /** 下一帧重写一次表头/摘要的状态(见 {@link scheduleChrome})。 */
  const chromeTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  /** 表格外层可用宽度:列宽之和不足时由名称列吸收剩余空间,避免右侧留白。 */
  const [availableWidth, setAvailableWidth] = useState(0);
  rowsRef.current = props.rows;
  callbacksRef.current = props;

  useEffect(() => {
    const parent = containerRef.current?.parentElement;
    if (parent === null || parent === undefined) return;
    const measure = (): void => {
      const width = Math.max(0, Math.floor(parent.clientWidth));
      setAvailableWidth((previous) => (previous === width ? previous : width));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  const presentation = props.presentation ?? DEFAULT_GRID_PRESENTATION;
  /*
   * 呈现选项折成字符串参与载荷的 memo 依赖。
   *
   * 调用方每次渲染都会重新构造那个对象,按引用比较等于没有 memo —— 选中一行、
   * 开一个菜单、拖分隔条都会把整张表的数据重算一遍(10,000 行约 20ms),而 Grid
   * 那边一行都没变。这里只认真正被烘进列样式的那几位。
   */
  const presentationKey = [
    presentation.fullNames ? 'names' : '',
    presentation.colorBySign ? 'sign' : '',
    presentation.colorStrength ? 'strength' : '',
    presentation.redNegativeFunding ? 'funding-red' : '',
    presentation.candleColors ? 'candles' : '',
    presentation.colorScheme,
  ].join('|');
  /** 按给定宽度摊好列之后的一帧数据。 */
  const payloadFor = (width: number) => buildGridPayload(
    props.rows,
    props.quotes,
    stretchColumnsToWidth(fitColumnsToWidth(props.columns, width), width),
    props.t,
    props.labels,
    props.locale,
    props.frameAt ?? Date.now(),
    props.venueCounts,
    presentation,
  );
  /*
   * 载荷只在**输入**变化时重建,不跟渲染次数走:选中行、开关弹层、拖动分割条都
   * 会重渲染这一层,而它们改不到任何一格。`Date.now()` 是行情新鲜度的判定时刻,
   * 跟着这一次重建一起定下来;行情换了引用就会重算。
   */
  const payload = useMemo(
    () => payloadFor(availableWidth),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- presentation 按字段快照比,见 presentationKey
    [props.rows, props.quotes, props.columns, props.t, props.labels, props.locale,
      props.venueCounts, availableWidth, presentationKey, props.frameAt],
  );
  const payloadRef = useRef(payload);
  payloadRef.current = payload;
  /*
   * 列 id/宽度变了就重建表(Grid 没有稳定的"就地改列"公开面)。
   *
   * 语言也必须进这个键:表头是 `gridColumnOf` 在**建表时**把 title thunk 解析成
   * 纯文本的,React 之后只换 `t` 不会让 Grid 重画表头 —— 面板会一半英文一半中文。
   * 数字区域同样随语言变,所以语言是「列结构」的一部分。
   */
  const columnKey = [
    props.emptyText ?? '',
    props.locale ?? '',
    props.resizable === false ? 'fixed' : 'resizable',
    // 配色/命名也是「列结构」的一部分:它们被烘进 cells.style/formatter,见 GridTableProps.presentation。
    presentation.fullNames ? 'names' : '',
    presentation.colorBySign ? 'sign' : '',
    /*
     * 强度配色的分母是**桶化**的最大 pct 幅度(见 `strengthBucketOf`):把它写进键,
     * 报价跨过整百分点时才重建表。空行情建表时分母是 1;只推数据不重建会让
     * 分母停在 1,而颜色按 1 算(不再是「全都不上色」,但满格会错)。
     */
    presentation.colorStrength ? `strength:${payload.strengthBucket}` : '',
    presentation.redNegativeFunding ? 'funding-red' : '',
    presentation.candleColors ? 'candles' : '',
    // spark 的色对是烘进 data URI 的字面量,方向换了必须重建(Grid 不会重跑 style)。
    presentation.colorScheme === 'intl' ? 'intl' : '',
    ...payload.columns.map((column) => `${column.id}:${column.width}`),
  ].join('|');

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
    const target = selectedId === null ? -1 : rowIndexOf(rowsRef.current, selectedId);
    container.querySelectorAll('tr[data-row-index]').forEach((row) => {
      const selected = Number(row.getAttribute('data-row-index')) === target;
      // 只写真的变了的那几行:每轮重置一遍全部行等于让整张表的样式失效,
      // 而选中态在行情刷新时通常一动不动。
      const aria = String(selected);
      if (row.getAttribute('aria-selected') !== aria) row.setAttribute('aria-selected', aria);
      if (row.classList.contains('is-selected') !== selected) row.classList.toggle('is-selected', selected);
    });
  };

  /**
   * 把分组标题行标出来。
   *
   * Grid 没有「行类型」的公开面:标题是数据行里带标记的单元格,类名只能由这里
   * 按行号补。虚拟化会复用 `<tr>`,所以每次滚动/更新后都要重放一遍(与选中态
   * 同一个时机,见 {@link scheduleChrome})。
   */
  const applySections = (): void => {
    const container = containerRef.current;
    if (container === null) return;
    const rows = rowsRef.current;
    container.querySelectorAll('tr[data-row-index]').forEach((row) => {
      const entry = rows[Number(row.getAttribute('data-row-index'))];
      const section = entry !== undefined && isSectionRow(entry);
      if (row.classList.contains('is-section') !== section) row.classList.toggle('is-section', section);
    });
  };

  /**
   * 把排序状态写回表头:可排序的 th 有 `aria-sort`,当前列还有一枚可见的 ▲/▼。
   *
   * Grid 自己的排序指示器只在 `sorting.enabled` 打开时画,而那一开就会重新排行 ——
   * 行号与 membership 随即错位。所以指示器归这里画,排序权威只有 surface 的
   * `view.sort`。
   */
  const applySortHeaders = (): void => {
    const container = containerRef.current;
    if (container === null) return;
    const sort = callbacksRef.current.sort;
    const activeKind = sort === undefined ? '' : sortableKindOf(sort.key);
    const direction = sort?.dir === 'asc' ? 'ascending' : 'descending';
    const caretText = sort?.dir === 'asc' ? '▲' : '▼';
    container.querySelectorAll('th[data-column-id]').forEach((node) => {
      if (!(node instanceof HTMLElement)) return;
      const kind = sortableKindOf(node.getAttribute('data-column-id') ?? '');
      const sortable = isSortableKind(kind);
      node.classList.toggle('is-sortable', sortable);
      /*
       * 可排序的表头要能被 Tab 到:鼠标点击不是唯一入口。`tabIndex=-1` 让不可排序
       * 的 th 退出 Tab 序列(它没有动作,聚焦它只会多一次空按)。
       */
      node.tabIndex = sortable ? 0 : -1;
      if (sortable) node.setAttribute('title', callbacksRef.current.t('chrome.sort'));
      else node.removeAttribute('title');
      const active = sortable && sort !== undefined && kind === activeKind;
      if (!sortable) node.removeAttribute('aria-sort');
      else node.setAttribute('aria-sort', active ? direction : 'none');
      const existing = node.querySelector<HTMLElement>('.dsh-invest-watchlist-sort-caret');
      if (!active) {
        existing?.remove();
        return;
      }
      const caret = existing ?? document.createElement('span');
      caret.className = 'dsh-invest-watchlist-sort-caret';
      caret.setAttribute('aria-hidden', 'true');
      caret.textContent = caretText;
      if (existing === null) (node.querySelector('.hcg-header-cell-content') ?? node).appendChild(caret);
    });
  };

  /**
   * 把行数写回 Grid 的读屏摘要。
   *
   * Grid 的 `beforeGridFormat` 只在建表时渲染一次,内容里的 `{rowCount}` 于是永久
   * 停在那一帧 —— 搜索到 1 行时读屏仍念 3 行。行是我们推的,摘要也只能由我们改。
   */
  const applyCaption = (): void => {
    const container = containerRef.current;
    if (container === null) return;
    const caption = container.querySelector('[id^="grid-screen-reader-region-before-"] > div');
    if (caption === null) return;
    const next = callbacksRef.current.t('surface.count', { n: dataRowCount(rowsRef.current) });
    // 文本没变就别碰 DOM:改 textContent 会让部分读屏把同一句再念一遍。
    if (caption.textContent !== next) caption.textContent = next;
  };

  /** 把最新的行数/排序/选中一起写回 DOM。 */
  const applyChrome = (): void => {
    applySections();
    applySelection();
    applySortHeaders();
    applyCaption();
  };

  /**
   * 再写一次。
   *
   * Grid 的 `updateRows()` 是异步的:它会重排/重建行与表头,于是紧接着写上去的
   * `is-selected`/`aria-sort`/摘要都可能被它覆盖。下一帧补写一遍,成本是一次查询。
   */
  const scheduleChrome = (): void => {
    if (chromeTimerRef.current !== undefined) clearTimeout(chromeTimerRef.current);
    chromeTimerRef.current = setTimeout(() => {
      chromeTimerRef.current = undefined;
      applyChrome();
    }, 0);
  };

  /** 行键：数据行用 membership id，分组标题用文案 + 数量。 */
  const rowKeyOf = (row: GridRow): string =>
    (isSectionRow(row) ? `section:${row.section}:${row.count}` : String(row.id));

  const sameKeys = (a: readonly string[], b: readonly string[]): boolean =>
    a.length === b.length && a.every((key, index) => key === b[index]);

  const rowObjectOf = (payload: GridPayload, index: number): Record<string, unknown> => {
    const row: Record<string, unknown> = {};
    for (const [id, values] of Object.entries(payload.data)) row[id] = values[index];
    return row;
  };

  /** 把变化的行内单元格写进数据表；返回是否有变化。 */
  const applyCells = (table: GridDataTable, payload: GridPayload, previous: GridPayload, rows: number): boolean => {
    let changed = false;
    for (const id of Object.keys(payload.data)) {
      const next = payload.data[id];
      const prev = previous.data[id];
      if (next === undefined || prev === undefined) continue;
      for (let index = 0; index < rows; index += 1) {
        if (Object.is(prev[index], next[index])) continue;
        table.setCell(id, index, next[index]);
        changed = true;
      }
    }
    return changed;
  };

  const reportRange = (): void => {
    callbacksRef.current.onVisibleRange(
      visibleInstrumentIds(rowsRef.current, rangeOf(containerRef.current)),
    );
  };

  /**
   * 把最新载荷推给数据表。
   *
   * 行序不变时逐格 setCell；末尾追加/删除行走 setRow/deleteRows；列结构或行序
   * 变化才走原来的 deleteRows + setColumns 全量路径。
   */
  const applyPayload = (grid: GridInstance): void => {
    try {
      const paintAt = performance.now();
      const finishPaint = (branch: 'cells' | 'append' | 'delete' | 'rebuild', count: number): void =>
        settlePaint({ branch, rows: count }, paintAt, performance.now() - paintAt);
      const payload = payloadRef.current;
      const rows = rowsRef.current;
      const previous = lastPayloadRef.current;
      const previousRows = lastRowsRef.current;
      const table = grid.dataProvider.getDataTable();
      const sameColumns = previous !== undefined
        && sameKeys(Object.keys(previous.data), Object.keys(payload.data));
      const sameRows = previous !== undefined
        && previousRows.length === rows.length
        && previousRows.every((row, index) => rowKeyOf(row) === rowKeyOf(rows[index]!));
      if (sameColumns && sameRows && previous !== undefined) {
        const changed = applyCells(table, payload, previous, rows.length);
        if (changed) {
          grid.querying.shouldBeUpdated = true;
          if (grid.viewport?.updateRows !== undefined) grid.viewport.updateRows();
          else grid.redraw?.();
        }
        applyChrome();
        scheduleChrome();
        reportRange();
        finishPaint('cells', rows.length);
        lastPayloadRef.current = payload;
        lastRowsRef.current = rows;
        return;
      }
      if (sameColumns && previous !== undefined) {
        const prefix = (left: readonly GridRow[], right: readonly GridRow[]): boolean =>
          left.length <= right.length && left.every((row, index) => rowKeyOf(row) === rowKeyOf(right[index]!));
        if (previousRows.length < rows.length && prefix(previousRows, rows)) {
          applyCells(table, payload, previous, previousRows.length);
          for (let index = previousRows.length; index < rows.length; index += 1) {
            table.setRow(rowObjectOf(payload, index), index);
          }
          grid.querying.shouldBeUpdated = true;
          if (grid.viewport?.updateRows !== undefined) grid.viewport.updateRows();
          else grid.redraw?.();
          applyChrome();
          scheduleChrome();
          reportRange();
          finishPaint('append', rows.length);
          lastPayloadRef.current = payload;
          lastRowsRef.current = rows;
          return;
        }
        if (rows.length < previousRows.length && prefix(rows, previousRows)) {
          table.deleteRows(rows.length, previousRows.length - rows.length);
          applyCells(table, payload, previous, rows.length);
          grid.querying.shouldBeUpdated = true;
          if (grid.viewport?.updateRows !== undefined) grid.viewport.updateRows();
          else grid.redraw?.();
          applyChrome();
          scheduleChrome();
          reportRange();
          finishPaint('delete', rows.length);
          lastPayloadRef.current = payload;
          lastRowsRef.current = rows;
          return;
        }
      }
      if (table.rowCount > 0) table.deleteRows(0, table.rowCount);
      table.setColumns(payload.data, 0);
      grid.querying.shouldBeUpdated = true;
      if (grid.viewport?.updateRows !== undefined) grid.viewport.updateRows();
      else grid.redraw?.();
      applyChrome();
      scheduleChrome();
      reportRange();
      finishPaint('rebuild', rows.length);
      lastPayloadRef.current = payload;
      lastRowsRef.current = rows;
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
      rowsRef.current.length,
    );
  };

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return undefined;
    container.innerHTML = '';
    /*
     * 首帧 `availableWidth` 还是 0(测量在 effect 里),这里改读 DOM:否则会先用
     * 自然列宽建一张不满宽的窄表,等 state 回来再重建 —— 那一帧就是用户看到的
     * 「表格宽度没占满」。读到之后 payloadRef 也换成同一份,推数据时才不会和
     * 建表用的列对不上。
     */
    const liveWidth = availableWidth > 0 ? availableWidth : parentWidthOf(container);
    if (liveWidth !== availableWidth) payloadRef.current = payloadFor(liveWidth);
    let grid: GridInstance;
    try {
      grid = createGrid(container, {
        data: { columns: payloadRef.current.data },
        columns: payloadRef.current.columns,
        rendering: {
          rows: { virtualization: true, bufferSize: 8, strictHeights: true },
          columns: { resizing: { enabled: props.resizable !== false } },
        },
        credits: { enabled: false },
        /*
         * 列级也写了 `sorting.enabled:false`;这里再关一次是因为 Grid 的排序列选项
         * 还受列默认值影响 —— 只要有一个入口开着,Grid 就会重排行,行号随即不再
         * 等于视图下标,点第 3 行会选中另一只票。
         */
        columnDefaults: { sorting: { enabled: false } },
        lang: { noData: props.emptyText ?? props.t('surface.empty') },
      });
    } catch {
      setFailed(true);
      return undefined;
    }
    gridRef.current = grid;
    setFailed(false);
    lastPayloadRef.current = payloadRef.current;
    lastRowsRef.current = rowsRef.current;
    const freshBody = container.querySelector('tbody');
    if (freshBody !== null && scrollTopRef.current > 0) freshBody.scrollTop = scrollTopRef.current;
    /*
     * 富表面先挂在隐藏的 Vela 侧栏里再最大化:Grid 建表时容器高度可能还是 0,
     * 它的虚拟化会把可见窗口停在第二行。等布局稳定后显式让它重算一次。
     */
    const relayouts = [0, 120].map((delay) => setTimeout(() => {
      grid.viewport?.updateRows?.();
      const body = container.querySelector('tbody');
      if (body !== null && scrollTopRef.current === 0) body.scrollTop = 0;
      scheduleChrome();
    }, delay));

    /*
     * 行菜单的两种来源:右键与长按。
     *
     * 手指按住时 Android 也会派发自己的 contextmenu,和定时器前后脚到达 —— 打开
     * 动作因此要按「时间 + 落点」去重一次。长按之后浏览器还会补一次 click,不吞掉
     * 的话菜单刚开、详情页就从背后压了进去。
     */
    let pressTimer: ReturnType<typeof setTimeout> | undefined;
    let pressOrigin: { x: number; y: number } | undefined;
    let pressedAt = 0;
    let lastOpen = { at: 0, x: 0, y: 0 };

    const clearPress = (): void => {
      if (pressTimer !== undefined) clearTimeout(pressTimer);
      pressTimer = undefined;
      pressOrigin = undefined;
    };

    const openRowMenu = (item: WatchlistItem, x: number, y: number): void => {
      const now = Date.now();
      const duplicate = now - lastOpen.at <= LONG_PRESS_TAIL_MS
        && Math.abs(x - lastOpen.x) <= OPEN_DEDUPE_SLOP_PX
        && Math.abs(y - lastOpen.y) <= OPEN_DEDUPE_SLOP_PX;
      if (duplicate) return;
      lastOpen = { at: now, x, y };
      callbacksRef.current.onContextMenu(item, x, y);
    };

    const onPointerDown = (event: PointerEvent): void => {
      clearPress();
      if (event.pointerType === 'mouse') return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      // 单元格里的输入控件有它们自己的长按(选字/粘贴)。
      if (target.closest('input, textarea, select, [contenteditable="true"]') !== null) return;
      const row = target.closest('tr[data-row-index]');
      if (!(row instanceof HTMLElement)) return;
      const item = itemAt(rowsRef.current, Number(row.getAttribute('data-row-index')));
      if (item === undefined) return;
      const x = event.clientX;
      const y = event.clientY;
      pressOrigin = { x, y };
      pressTimer = setTimeout(() => {
        pressTimer = undefined;
        pressOrigin = undefined;
        pressedAt = Date.now();
        openRowMenu(item, x, y);
      }, LONG_PRESS_MS);
    };

    const onPointerMove = (event: PointerEvent): void => {
      if (pressOrigin === undefined) return;
      if (Math.abs(event.clientX - pressOrigin.x) > LONG_PRESS_SLOP_PX
        || Math.abs(event.clientY - pressOrigin.y) > LONG_PRESS_SLOP_PX) clearPress();
    };
    const onClick = (event: Event): void => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      /*
       * 表头整格可点,但排除右侧那 9px 的列宽拖拽手柄:拖完宽度松手也会冒泡成一次
       * click,把它当成排序会「拖完宽度顺手换了排序」。
       */
      const header = target.closest('th[data-column-id]');
      if (header instanceof HTMLElement) {
        if (target.closest('.hcg-column-resizer') !== null) return;
        const kind = sortableKindOf(header.getAttribute('data-column-id') ?? '');
        if (isSortableKind(kind)) callbacksRef.current.onSort?.(kind);
        return;
      }
      // 长按开过菜单之后紧跟着的这次 click 不是「看详情」。
      if (Date.now() - pressedAt <= LONG_PRESS_TAIL_MS) return;
      const row = target.closest('tr[data-row-index]');
      if (!(row instanceof HTMLElement)) return;
      const item = itemAt(rowsRef.current, Number(row.getAttribute('data-row-index')));
      if (item !== undefined) callbacksRef.current.onSelect(item);
    };
    const onContext = (event: MouseEvent): void => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const row = target.closest('tr[data-row-index]');
      if (!(row instanceof HTMLElement)) return;
      const item = itemAt(rowsRef.current, Number(row.getAttribute('data-row-index')));
      if (item === undefined) return;
      /*
       * 捕获阶段拦下来:Grid Lite 自己也会在 tbody 上开一个单元格右键菜单(复制
       * 单元格/导出)。我们的行菜单是唯一给这只票的动作面,不允许第二个菜单抢焦点。
       */
      event.preventDefault();
      event.stopPropagation();
      openRowMenu(item, event.clientX, event.clientY);
    };
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target;
      /*
       * 表头是按钮语义:Enter / Space 与点击走同一条 `onSort`。放在方向键之前 ——
       * 表头没有「选中行」,不该落到 Grid 的单元格导航上。
       */
      if (target instanceof Element
        && (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar')) {
        const header = target.closest('th[data-column-id]');
        if (header instanceof HTMLElement) {
          event.preventDefault();
          event.stopPropagation();
          const kind = sortableKindOf(header.getAttribute('data-column-id') ?? '');
          if (isSortableKind(kind)) callbacksRef.current.onSort?.(kind);
          return;
        }
      }
      const row = container.querySelector('tr[data-row-index][aria-selected="true"]');
      const index = row === null ? -1 : Number(row.getAttribute('data-row-index'));
      /*
       * 表头/单元格里的输入控件自己处理按键;方向键在输入框里是移光标,
       * 不是移选中行。
       */
      if (target instanceof Element
        && target.closest('input, textarea, select, [contenteditable="true"]') !== null) return;
      /*
       * Grid 的单元格 keydown 处理器会消费方向键/Home/End(移动单元格焦点)并
       * stopPropagation。这条监听器是**捕获**阶段:先拿到事件、阻止默认行为并截断
       * 冒泡,选中移动才不会被 Grid 吃掉。ContextMenu/Shift+F10 同理 —— 否则
       * Grid 自己的单元格菜单会和我们的行菜单一起开。
       */
      const ours = event.key === 'ArrowDown' || event.key === 'ArrowUp'
        || event.key === 'Home' || event.key === 'End'
        || event.key === 'Delete' || event.key === 'ContextMenu'
        || (event.shiftKey && event.key === 'F10');
      if (ours) {
        event.preventDefault();
        event.stopPropagation();
        /*
         * 选中是**行**的事,焦点不必留在某个单元格上。Home/End 一跳几百行,被聚焦
         * 的旧单元格会被虚拟化回收,焦点随即掉到 body —— 下一次方向键就没人接了。
         * 把焦点固定在网格容器上:它不会随行回收,捕获监听器也一直挂在它身上。
         */
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp'
          || event.key === 'Home' || event.key === 'End') {
          container.focus({ preventScroll: true });
        }
      }
      callbacksRef.current.onKeyDown?.(event, itemAt(rowsRef.current, index));
    };
    /*
     * Grid 的横向滚动在 tbody 上,表头靠 thead 的 `translateX(-scrollLeft)` 跟随。
     * 平移之后 thead 里的 first-child 不再是滚动口里的 sticky —— 名称列的表头会
     * 跟着滑走,而名称列的数据格还粘在左边。把同一个偏移写到变量上,让表头第一格
     * 反向抵消,两边一起粘住。
     *
     * 监听挂在容器上并用捕获:滚动事件不冒泡,但捕获能收到;而直接挂在 tbody 上
     * 会跟着 Grid 重建行/表体时换掉的节点失联(表现为变量一直是 0,表头不抵消)。
     */
    const syncStickyHeader = (event?: Event): void => {
      const target = event?.target;
      const body = target instanceof HTMLElement && target.tagName === 'TBODY'
        ? target
        : container.querySelector('tbody');
      container.style.setProperty('--wl-sticky-x', `${body?.scrollLeft ?? 0}px`);
    };
    const onScroll = (event?: Event): void => {
      syncStickyHeader(event);
      // 滚动会让新的行渲染进来:选中/排序指示器要跟着补上(下一帧合并成一次)。
      scheduleChrome();
      callbacksRef.current.onVisibleRange(
        visibleInstrumentIds(rowsRef.current, rangeOf(container)),
      );
    };
    syncStickyHeader();

    container.addEventListener('click', onClick);
    // 捕获:见 onContext 的注释 —— tbody 上的同类监听器必须先被我们挡下。
    container.addEventListener('contextmenu', onContext, true);
    // 捕获:Grid 的 tbody 处理器会消费方向键,见 onKey 的注释。
    container.addEventListener('keydown', onKey, true);
    container.addEventListener('scroll', onScroll, { capture: true, passive: true });
    // 长按的指针序列:按下计时,位移/抬起/系统开始滚动(pointercancel)都取消。
    container.addEventListener('pointerdown', onPointerDown, true);
    container.addEventListener('pointermove', onPointerMove, true);
    container.addEventListener('pointerup', clearPress, true);
    container.addEventListener('pointercancel', clearPress, true);

    /*
     * 首帧的可见窗口:DOM 刚建好时 clientHeight 可能还是 0,下一次宏任务再报一次。
     * 选中/排序/摘要也在这时补一遍 —— Grid 的行与表头可能是异步渲染的。
     */
    const first = setTimeout(() => {
      applyChrome();
      callbacksRef.current.onVisibleRange(
        visibleInstrumentIds(rowsRef.current, rangeOf(container)),
      );
    }, 0);

    return () => {
      clearTimeout(first);
      for (const timer of relayouts) clearTimeout(timer);
      if (chromeTimerRef.current !== undefined) clearTimeout(chromeTimerRef.current);
      chromeTimerRef.current = undefined;
      clearPress();
      scrollTopRef.current = container.querySelector('tbody')?.scrollTop ?? scrollTopRef.current;
      container.removeEventListener('scroll', onScroll, true);
      container.removeEventListener('click', onClick);
      container.removeEventListener('contextmenu', onContext, true);
      container.removeEventListener('keydown', onKey, true);
      container.removeEventListener('pointerdown', onPointerDown, true);
      container.removeEventListener('pointermove', onPointerMove, true);
      container.removeEventListener('pointerup', clearPress, true);
      container.removeEventListener('pointercancel', clearPress, true);
      try {
        grid.destroy?.();
      } catch {
        /* 已销毁 */
      }
      gridRef.current = undefined;
    };
    // 列结构/语言变化才重建;数据变化走下面的 update effect。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columnKey, props.density, props.locale]);

  useEffect(() => {
    if (gridRef.current !== undefined) applyPayload(gridRef.current);
    // 只在新载荷真的造出来时推数据:`payload.data` 每次渲染都是新对象,不能当依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload]);

  useEffect(() => {
    applySelection();
    // `columnKey` 在依赖里:换档/改列会重建表,新行必须重放选中状态。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.selectedId, props.rows, columnKey]);

  /*
   * 把选中行带进视口。
   *
   * 虚拟化下只有可见窗口里的行在 DOM 里:方向键走到窗口外、Home/End 跳到首/尾时,
   * `tr[data-row-index]` 根本不存在,scrollIntoView 无从谈起。这时走 Grid 的
   * `scrollToRow`(按行号设 tbody.scrollTop),下一次渲染窗口就会包含它;再由
   * scheduleChrome 把选中态补到新行上。
   */
  useEffect(() => {
    const container = containerRef.current;
    const selectedId = props.selectedId;
    if (container === null || selectedId === null) return;
    const index = rowIndexOf(rowsRef.current, selectedId);
    if (index < 0) return;
    const row = container.querySelector(`tr[data-row-index="${index}"]`);
    if (row instanceof HTMLElement) {
      if (typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
      return;
    }
    const grid = gridRef.current;
    if (grid?.viewport?.scrollToRow !== undefined) {
      grid.viewport.scrollToRow(index);
      scheduleChrome();
      return;
    }
    // 没有 scrollToRow 的替换实现:按行高估算一个位置,至少不要停在原地。
    const tbody = container.querySelector('tbody');
    if (tbody === null) return;
    const measured = tbody.querySelector('tr')?.getBoundingClientRect().height
      || (props.density === 'compact' ? 28 : DEFAULT_ROW_HEIGHT);
    tbody.scrollTop = Math.max(0, index * measured - tbody.clientHeight / 2);
    scheduleChrome();
    // 只在选中项变化时揭示;行渲染是 Grid 的事。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.selectedId]);

  useEffect(() => {
    applySortHeaders();
    // 排序只有一个权威(surface 的 view.sort);这里只把指示器同步过去。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.sort?.key, props.sort?.dir]);

  if (failed) {
    return createElement('div', { className: 'dsh-invest-watchlist-empty', role: 'alert' },
      props.t('error.unavailable'));
  }

  /*
   * 不给容器写 min-width:横向溢出由 Grid 自己的 tbody 承担。它的滚动处理器会把
   * 表头一起平移(`header.scrollHorizontally(tbody.scrollLeft)`),首列 sticky 也
   * 是相对这同一个滚动口算的;改成外层 `.table` 滚动会绕过这两件事 —— 表头掉队、
   * 名称列跟着滑走。
   */
  return createElement('div', {
    ref: containerRef,
    className: `dsh-invest-watchlist-grid${props.density === 'compact' ? ' is-compact' : ''}`
      + presentationClass(presentation),
    'data-testid': 'watchlist-grid',
    role: 'table',
    'aria-label': props.t('tab.title'),
    tabIndex: 0,
  });
}
