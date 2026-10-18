/**
 * 把「文档 + 行情 + 列贡献」变成 Grid Lite 的列/数据,以及长列表的可见窗口。
 *
 * ## 为什么 sparkline 走 `cells.style`
 *
 * Grid Lite 的 `formatter` 返回 HTML 字符串,`style` 返回内联样式。用
 * `background-image: url("data:image/svg+xml,...")` 画分时:
 *  · 不需要为每个可见行挂 React 子树(10,000 行时那是致命的);
 *  · 不触发网络请求(数据 URI);
 *  · 滚动出视口时随行一起被回收,没有需要手动清理的动画。
 *
 * ## 只渲染可见行
 *
 * Grid Lite 的 `rendering.rows.virtualization` 负责 DOM;这里负责把**可见窗口**
 * 算出来交给 store,让它只取这一屏的行情。行高用实测值(首行),拿不到时用默认值。
 *
 * @module dsh-invest-watchlist/client/grid
 */

import type { WatchlistItem, WatchlistQuote } from 'dsh-invest/client/service';
import type { GridColumnOptions } from './grid-vendor.ts';
import { columnKind, type ResolvedColumn } from './columns.ts';
import type { Translate } from './i18n.ts';
import { displayNameOf } from './query.ts';

/** 可见窗口的默认行高(Grid Lite 舒适密度约 34px)。 */
export const DEFAULT_ROW_HEIGHT = 34;

/** 可见窗口前后多取的缓冲行。 */
export const VISIBLE_BUFFER = 8;

/** 一张表要交给 Grid 的数据与列。 */
export interface GridPayload {
  readonly data: Record<string, unknown[]>;
  readonly columns: GridColumnOptions[];
}

/** hex/rgba 转义,避免注入。 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * ReactNode → 纯文本(注入列的单元格)。
 *
 * 主表用 Grid Lite 的 HTML formatter,不能把 React 树挂进单元格。约定:注入列的
 * `cell()` 返回字符串/数字/简单元素;复杂交互请用行动作或详情页(它们的宿主是
 * React)。这里对元素递归取 children,取不到就显示 `—`。
 * @param node - `cell()` 的返回值。
 * @returns 单元格文本。
 */
export function nodeToText(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '—';
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeToText).join('');
  if (typeof node === 'object') {
    const props = (node as { props?: { children?: unknown } }).props;
    if (props !== undefined) {
      const text = nodeToText(props.children);
      return text === '' ? '—' : text;
    }
  }
  return '—';
}

/**
 * 造 sparkline 的 SVG data URI。
 * @param values - 分时序列。
 * @param up - 是否上涨(决定颜色)。
 * @param width - 宽。
 * @param height - 高。
 * @returns data URI;序列不足两点时返回 undefined。
 */
export function sparkDataUri(
  values: readonly number[] | undefined,
  up: boolean,
  width = 120,
  height = 26,
): string | undefined {
  if (values === undefined || values.length < 2) return undefined;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (!Number.isFinite(value)) return undefined;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const span = max - min || 1;
  const points = values.map((value, index) => {
    const x = (index / (values.length - 1)) * width;
    const y = height - ((value - min) / span) * height;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
  const color = up ? '#f6465d' : '#0ecb81';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height
    + '" viewBox="0 0 ' + width + ' ' + height + '"><polyline points="' + points
    + '" fill="none" stroke="' + color + '" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '")';
}

/** 涨跌方向(用于配色)。 */
function directionOf(value: number | undefined): 'up' | 'down' | 'flat' {
  if (value === undefined || !Number.isFinite(value) || value === 0) return 'flat';
  return value > 0 ? 'up' : 'down';
}

/** 数值格式。 */
function formatNumber(value: number | undefined, digits = 2, suffix = ''): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  return `${value.toFixed(digits)}${suffix}`;
}

/** 成交额缩写。 */
function formatAmount(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  if (value >= 1e8) return `${(value / 1e8).toFixed(2)}亿`;
  if (value >= 1e4) return `${(value / 1e4).toFixed(2)}万`;
  return value.toFixed(0);
}

/**
 * 造一列的单元格配置。
 * @param column - 解析后的列。
 * @param t - 翻译。
 * @returns Grid 列选项。
 */
function gridColumnOf(column: ResolvedColumn, t: Translate): GridColumnOptions {
  const { contribution } = column;
  const id = contribution.id;
  const kind = columnKind(id);
  const title = typeof contribution.title === 'function' ? contribution.title() : contribution.title;
  const base: GridColumnOptions = {
    id,
    width: column.width,
    header: { format: title },
    sorting: { enabled: true },
    cells: {},
  };
  if (kind === 'spark') {
    return {
      ...base,
      cells: {
        formatter() { return ''; },
        style(this: { value: unknown }): Record<string, string> {
          const raw = typeof this.value === 'string' ? this.value : '';
          const values = raw.split(',').filter((one) => one !== '').map(Number);
          const up = values.length > 1 && (values[values.length - 1] ?? 0) >= (values[0] ?? 0);
          const image = sparkDataUri(values, up);
          return image === undefined
            ? { backgroundImage: 'none' }
            : {
              backgroundImage: image,
              backgroundRepeat: 'no-repeat',
              backgroundPosition: 'center',
              backgroundSize: '100% 100%',
            };
        },
      },
    };
  }
  if (kind === 'name') {
    return {
      ...base,
      cells: {
        formatter(this: { value: unknown }) {
          // 名称/代码用 NUL 拼在一个单元格里:Grid 会为**每个**数据列自动生成列,
          // 额外的 `__code` 列会变成第 10 列(表格样式与无障碍树都会多一列)。
          const raw = String(this.value ?? '');
          const split = raw.indexOf('\u0000');
          const name = split < 0 ? raw : raw.slice(0, split);
          const code = split < 0 ? '' : raw.slice(split + 1);
          return `<div class="dsh-invest-watchlist-name">${escapeHtml(name)}</div>`
            + `<div class="dsh-invest-watchlist-code">${escapeHtml(code)}</div>`;
        },
        className: 'dsh-invest-watchlist-name-cell',
      },
    };
  }
  if (kind === 'status') {
    return {
      ...base,
      cells: {
        formatter(this: { value: unknown }) { return escapeHtml(String(this.value ?? '—')); },
        style() { return { color: 'var(--wl-text-mute, #8a8f98)' }; },
      },
    };
  }
  if (kind === 'price' || kind === 'pct' || kind === 'chg' || kind === 'amount' || kind === 'turnover' || kind === 'vr') {
    return {
      ...base,
      cells: {
        formatter(this: { value: unknown }) {
          const numeric = typeof this.value === 'number' ? this.value : Number(this.value);
          if (!Number.isFinite(numeric)) return '—';
          const text = numeric.toFixed(2);
          return escapeHtml(kind === 'pct' ? `${text}%` : text);
        },
        style(this: { value: unknown; row: { data: Record<string, unknown> } }) {
          const numeric = typeof this.value === 'number'
            ? this.value
            : Number.NaN;
          // 涨跌配色优先用可见的 pct 列;pct 被隐藏时退回当前值(至少不是错的)。
          const pctCell = this.row.data['pct'];
          const direction = kind === 'price' && typeof pctCell === 'number'
            ? directionOf(pctCell)
            : directionOf(numeric);
          return {
            textAlign: 'right',
            fontVariantNumeric: 'tabular-nums',
            ...(kind === 'price' || kind === 'pct' || kind === 'chg'
              ? { color: `var(--wl-${direction === 'flat' ? 'flat' : direction})` }
              : { color: 'var(--wl-text-soft)' }),
          };
        },
      },
    };
  }
  // 注入列:没有 Grid 级格式化约定,按文本渲染(复杂 UI 用行动作/详情页)。
  return {
    ...base,
    cells: {
      formatter(this: { value: unknown }) { return escapeHtml(String(this.value ?? '—')); },
      style() { return { color: 'var(--wl-text-soft)' }; },
    },
  };
}

/**
 * 造一张表的数据与列。
 * @param items - 已过滤/排序的 membership。
 * @param quotes - 行情。
 * @param columns - 解析后的列(含显隐)。
 * @param t - 翻译。
 * @param labels - 显示缓存。
 * @returns 数据与 Grid 列。
 */
export function buildGridPayload(
  items: readonly WatchlistItem[],
  quotes: ReadonlyMap<string, WatchlistQuote>,
  columns: readonly ResolvedColumn[],
  t: Translate,
  labels?: Parameters<typeof displayNameOf>[2],
): GridPayload {
  const visible = columns.filter((column) => column.visible);
  const data: Record<string, unknown[]> = {};
  for (const column of visible) data[column.contribution.id] = [];

  for (const item of items) {
    const quote = quotes.get(String(item.instrumentId));
    const display = displayNameOf(item, quote, labels);
    for (const column of visible) {
      const id = column.contribution.id;
      const list = data[id];
      if (list === undefined) continue;
      const kind = columnKind(id);
      if (kind === 'name') {
        list.push(`${display.name}\u0000${display.code}`);
      } else if (kind === 'price') {
        list.push(quote === undefined ? '—' : quote.price);
      } else if (kind === 'pct') {
        list.push(quote === undefined ? '—' : quote.pct);
      } else if (kind === 'chg') {
        list.push(quote === undefined ? '—' : quote.chg);
      } else if (kind === 'amount') {
        list.push(formatAmount(quote?.amount));
      } else if (kind === 'turnover') {
        list.push(formatNumber(quote?.turnover, 2, '%'));
      } else if (kind === 'vr') {
        list.push(formatNumber(quote?.vr, 2));
      } else if (kind === 'spark') {
        list.push(quote?.spark === undefined ? '' : quote.spark.join(','));
      } else if (kind === 'status') {
        list.push(quote === undefined ? '—' : t(quote.stale ? 'status.stale' : 'status.normal'));
      } else {
        list.push(nodeToText(column.contribution.cell({ item, quote, t })));
      }
    }
  }
  return {
    data,
    columns: visible.map((column) => gridColumnOf(column, t)),
  };
}

/** 可见窗口(闭区间)。 */
export interface VisibleRange {
  readonly start: number;
  readonly end: number;
}

/**
 * 由滚动位置算可见窗口。
 * @param scrollTop - 滚动偏移。
 * @param rowHeight - 行高。
 * @param viewportHeight - 视口高。
 * @param total - 总行数。
 * @param buffer - 前后缓冲行。
 * @returns 闭区间 `[start, end]`(total 为 0 时两者都是 0)。
 */
export function visibleRange(
  scrollTop: number,
  rowHeight: number,
  viewportHeight: number,
  total: number,
  buffer = VISIBLE_BUFFER,
): VisibleRange {
  if (total <= 0) return { start: 0, end: 0 };
  const row = rowHeight > 0 ? rowHeight : DEFAULT_ROW_HEIGHT;
  const first = Math.floor(Math.max(0, scrollTop) / row);
  const count = Math.ceil(Math.max(0, viewportHeight) / row) + 1;
  return {
    start: Math.max(0, first - buffer),
    end: Math.min(total - 1, first + count + buffer - 1),
  };
}

/**
 * 取可见窗口里的 instrumentId(去重)。
 * @param items - 当前视图的行。
 * @param range - 可见窗口。
 * @returns instrumentId 列表。
 */
export function visibleInstrumentIds(
  items: readonly WatchlistItem[],
  range: VisibleRange,
): readonly string[] {
  const ids = new Set<string>();
  for (let index = range.start; index <= range.end && index < items.length; index += 1) {
    const item = items[index];
    if (item !== undefined) ids.add(String(item.instrumentId));
  }
  return [...ids];
}
