/**
 * 在任意页面里打开核心的 `SymbolSearchPanel`，等用户选一行。
 *
 * 执行会话的票据只需要一个 venue 的 ticker；这里把目录读成面板的搜索行，
 * 选中后交回结构化选择（venue/ticker/market），不改当前图表标的。弹窗挂到
 * `document.body`，避免页面/侧栏的 `container-type` 成为 fixed 后代的包含块。
 *
 * @module dsh-invest/client/symbol-picker
 */

import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import {
  SymbolSearchPicker,
  type SymbolSearchPick,
  type SymbolSearchPickerRow,
} from './components/symbol-search-picker.tsx';
import { readCatalog } from './chart/symbol-search/catalog.ts';
import { reportToHost } from './diagnostics.ts';
import type { Translate } from './i18n.ts';

export type { SymbolSearchPick } from './components/symbol-search-picker.tsx';

/** 一次选择需要的上下文。 */
export interface SymbolPickerOptions {
  /** 只读这个市场（executor 的 pluginId / venue id）。 */
  readonly venue: string;
  /** 当前标的。 */
  readonly current?: string;
  /** 票据品种：用来把行分到 加密/期货/股票 页签。 */
  readonly kind?: string;
  /** 当前语言的翻译函数。 */
  readonly t: Translate;
  /** 可注入的 fetch（测试用）。 */
  readonly fetch?: typeof fetch;
}

/** 行类型：票据品种 → 面板页签类型。 */
function rowTypeOf(kind: string | undefined): string {
  if (kind === 'perp' || kind === 'swap') return 'crypto';
  if (kind === 'spot') return 'crypto';
  if (kind === 'hk' || kind === 'ashare' || kind === 'stock' || kind === 'us') return 'stock';
  if (kind === 'etf') return 'etf';
  if (kind === 'fx') return 'forex';
  if (kind === 'future' || kind === 'futures') return 'futures';
  if (kind === 'commodity') return 'commodity';
  if (kind === 'prediction') return 'prediction';
  return '';
}

interface CachedRows {
  readonly at: number;
  readonly rows: readonly SymbolSearchPickerRow[];
}

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, CachedRows>();

/** 目录 wire 行 → 弹窗行；结构化字段原样带过去，`market` 是多市场 venue 的关键。 */
export function pickerRowsOf(
  rows: readonly Record<string, unknown>[],
  venue: string,
  kind?: string,
): readonly SymbolSearchPickerRow[] {
  const kindType = rowTypeOf(kind);
  return rows.flatMap((row): SymbolSearchPickerRow[] => {
    const ticker = typeof row['ticker'] === 'string' ? row['ticker'] : '';
    if (ticker === '') return [];
    const name = typeof row['name'] === 'string'
      ? row['name']
      : typeof row['description'] === 'string' ? row['description'] : undefined;
    // 目录行自带的结构化类别优先于票据品种;两边都缺时让面板退回地区判定。
    const assetClass = typeof row['assetClass'] === 'string' && row['assetClass'] !== ''
      ? row['assetClass']
      : undefined;
    const market = typeof row['market'] === 'string' && row['market'] !== '' ? row['market'] : undefined;
    const type = typeof row['type'] === 'string' && row['type'] !== '' ? row['type'] : kindType;
    return [{
      venue,
      ticker,
      ...(name === undefined ? {} : { name }),
      ...(assetClass === undefined ? {} : { assetClass }),
      ...(market === undefined ? {} : { market }),
      ...(type === '' ? {} : { type }),
    }];
  });
}

async function rowsFor(options: SymbolPickerOptions): Promise<readonly SymbolSearchPickerRow[]> {
  const cached = cache.get(options.venue);
  if (cached !== undefined && Date.now() - cached.at < CACHE_TTL_MS) return cached.rows;
  const snapshot = await readCatalog({
    venue: options.venue,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
  });
  const rows = pickerRowsOf(snapshot.rows, options.venue, options.kind);
  cache.set(options.venue, { at: Date.now(), rows });
  return rows;
}

/**
 * 打开弹窗并等待选择。
 * @param options - 市场、当前标的、品种与翻译。
 * @returns 选中的结构化标的；取消/关闭为 undefined。
 */
export function openSymbolPicker(options: SymbolPickerOptions): Promise<SymbolSearchPick | undefined> {
  let settled = false;
  let resolvePick: ((value: SymbolSearchPick | undefined) => void) | undefined;
  const picked = new Promise<SymbolSearchPick | undefined>((resolve) => { resolvePick = resolve; });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const finish = (value: SymbolSearchPick | undefined): void => {
    if (settled) return;
    settled = true;
    resolvePick?.(value);
    root.unmount();
    setTimeout(() => { host.remove(); }, 0);
  };
  root.render(createElement(SymbolSearchPicker, {
    t: options.t,
    venues: [options.venue],
    selected: options.current === undefined ? [] : [options.current],
    multiple: false,
    search: async ({ q, limit, offset }) => {
      const all = await rowsFor(options);
      const needle = q.trim().toUpperCase();
      const matches = needle === ''
        ? all
        : all.filter((row) => row.ticker.toUpperCase().includes(needle)
          || (row.name ?? '').toUpperCase().includes(needle));
      return {
        rows: matches.slice(offset, offset + limit),
        total: matches.length,
      };
    },
    onCancel: () => { finish(undefined); },
    onConfirm: (picks) => { finish(picks[0]); },
  }));
  return picked;
}
