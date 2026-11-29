/**
 * 在任意页面里打开核心自己的标的搜索弹窗，并等用户选一行。
 *
 * 与图表的 `openSymbolSearch` 复用同一个 `createSymbolSearch` 弹窗，区别只在
 * 数据源和结果去向：这里按调用方给的 venue 读 `/catalog/search`，选中后把 ticker
 * 交回 Promise，不改当前图表标的。弹窗仍然挂到 `document.body`（页面/侧栏都可能
 * 带 `container-type`，会变成 fixed 后代的包含块）。
 *
 * @module dsh-invest/client/symbol-picker
 */

import type { SymbolRow } from './chart/symbol-search/model.ts';
import { createSymbolSearch } from './chart/symbol-search/dialog.ts';
import { reportToHost } from './diagnostics.ts';
import type { Translate } from './i18n.ts';
import { withSessionHeader } from './session.ts';

/** 一次选择需要的上下文。 */
export interface SymbolPickerOptions {
  /** 只读这个市场（executor 的 pluginId / venue id）。 */
  readonly venue: string;
  /** 当前标的；弹窗会标出这一行。 */
  readonly current?: string;
  /** 票据品种：用来把行分到 加密/期货/股票 页签。 */
  readonly kind?: string;
  /** 当前语言的翻译函数。 */
  readonly t: Translate;
  /** 可注入的 fetch（测试用）。 */
  readonly fetch?: typeof fetch;
}

/** catalog 行：只取展示需要的字段。 */
function rowsOf(value: unknown): readonly Record<string, unknown>[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [];
  const rows = (value as { rows?: unknown }).rows;
  if (Array.isArray(rows)) return rows.filter((row): row is Record<string, unknown> => row !== null && typeof row === 'object' && !Array.isArray(row));
  const symbols = (value as { symbols?: unknown }).symbols;
  return Array.isArray(symbols)
    ? symbols.filter((row): row is Record<string, unknown> => row !== null && typeof row === 'object' && !Array.isArray(row))
    : [];
}

/** 行类型：票据品种 → 弹窗页签类型。 */
function rowTypeOf(kind: string | undefined): string {
  if (kind === 'perp') return 'futures';
  if (kind === 'spot') return 'crypto';
  if (kind === 'hk' || kind === 'ashare') return 'stock';
  if (kind === 'prediction') return 'prediction';
  return '';
}

/**
 * 读一个市场的目录。先走聚合搜索（带描述），空/失败再看该 venue 的 symbols。
 * 失败折成空数组：弹窗自己会显示空态，不把异常丢给票据。
 * @param options - 市场、翻译与 fetch。
 * @returns 去重后的行。
 */
async function catalogOf(options: SymbolPickerOptions): Promise<readonly SymbolRow[]> {
  const doFetch = options.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const headers = withSessionHeader();
  const url = new URLSearchParams({ venues: options.venue, limit: '2000' });
  try {
    const response = await doFetch(`/dsh-invest/catalog/search?${url.toString()}`, { headers });
    if (response.ok) {
      const rows = rowsOf(await response.json());
      const mapped = rows.flatMap((row) => {
        const ticker = typeof row['ticker'] === 'string' ? row['ticker'] : '';
        if (ticker === '') return [];
        const description = typeof row['description'] === 'string'
          ? row['description']
          : typeof row['name'] === 'string' ? row['name'] : undefined;
        const kindType = rowTypeOf(options.kind);
        const type = kindType !== ''
          ? kindType
          : typeof row['market'] === 'string' ? row['market'] : '';
        return [{ ticker, ...(description === undefined ? {} : { description }), ...(type === '' ? {} : { type }) }];
      });
      if (mapped.length > 0) return dedupe(mapped);
    }
  } catch {
    /* 落到 symbols 兜底 */
  }
  try {
    const response = await doFetch(`/dsh-invest/data/${encodeURIComponent(options.venue)}/symbols`, { headers });
    if (!response.ok) return [];
    return dedupe(rowsOf(await response.json()).flatMap((row) => {
      const ticker = typeof row['ticker'] === 'string' ? row['ticker'] : '';
      if (ticker === '') return [];
      const description = typeof row['description'] === 'string' ? row['description'] : undefined;
      return [{ ticker, ...(description === undefined ? {} : { description }), ...(rowTypeOf(options.kind) === '' ? {} : { type: rowTypeOf(options.kind) }) }];
    }));
  } catch {
    return [];
  }
}

/** 按 ticker 去重；保留第一次出现的描述。 */
function dedupe(rows: readonly SymbolRow[]): readonly SymbolRow[] {
  const seen = new Set<string>();
  const out: SymbolRow[] = [];
  for (const row of rows) {
    const key = row.ticker.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

/**
 * 打开弹窗并等待选择。
 * @param options - 市场、当前标的、品种与翻译。
 * @returns 选中的 ticker；取消/关闭为 undefined。
 */
export function openSymbolPicker(options: SymbolPickerOptions): Promise<string | undefined> {
  let rows: readonly SymbolRow[] = [];
  let settled = false;
  let resolvePick: ((value: string | undefined) => void) | undefined;
  const picked = new Promise<string | undefined>((resolve) => { resolvePick = resolve; });
  const finish = (value: string | undefined): void => {
    if (settled) return;
    settled = true;
    resolvePick?.(value);
  };
  const ready = (async () => {
    try {
      rows = await catalogOf(options);
    } catch (error) {
      reportToHost('ui.symbol_picker', { message: error instanceof Error ? error.message : String(error) });
      rows = [];
    }
  })();
  const search = createSymbolSearch({
    t: () => options.t,
    source: () => rows,
    ready: () => ready,
    current: () => options.current ?? '',
    compact: () => typeof window !== 'undefined' && window.innerWidth <= 560,
    onSelect: (symbol) => { finish(symbol); },
    onOpenChange: (open) => { if (!open) finish(undefined); },
    warn: (message) => { reportToHost('ui.symbol_picker', { message }); },
  });
  search.open();
  return picked;
}
