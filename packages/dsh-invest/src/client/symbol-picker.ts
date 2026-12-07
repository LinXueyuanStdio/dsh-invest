/**
 * 在任意页面里打开核心的 `SymbolSearchPanel`，限定一个 venue 并把查询交给
 * `/catalog/search`。选中后交回结构化身份，不改当前图表标的。弹窗挂到
 * `document.body`，避免页面/侧栏的 `container-type` 成为 fixed 后代的包含块。
 *
 * @module dsh-invest/client/symbol-picker
 */

import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { SymbolSearchPanel, type SymbolSearchEntry } from './components/symbol-search-panel.tsx';
import { createSymbolCatalogApi } from './symbol-catalog.ts';
import type { Translate } from './i18n.ts';

/** 一次选择需要的上下文。 */
export interface SymbolPickerOptions {
  /** 只读这个市场（executor 的 pluginId / venue id）。 */
  readonly venue: string;
  /** 当前标的。 */
  readonly current?: string;
  /** 当前语言的翻译函数。 */
  readonly t: Translate;
  /** 可注入的 fetch（测试用）。 */
  readonly fetch?: typeof fetch;
}

/** 选中项的结构化身份：venue 与源侧 ticker 分开，市场/品种可选。 */
export interface SymbolSearchPick {
  readonly venue: string;
  readonly ticker: string;
  readonly market?: string;
  readonly assetClass?: string;
}

function pickOf(entry: SymbolSearchEntry): SymbolSearchPick {
  return {
    venue: entry.venue,
    ticker: entry.ticker,
    ...(entry.market === undefined ? {} : { market: entry.market }),
    ...(entry.sourceAssetClass === undefined || entry.sourceAssetClass === '' ? {} : { assetClass: entry.sourceAssetClass }),
  };
}

/**
 * 打开弹窗并等待选择。
 * @param options - 市场、当前标的、fetch 与翻译。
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
  const api = createSymbolCatalogApi(options.fetch === undefined ? {} : { fetch: options.fetch });
  root.render(createElement(SymbolSearchPanel, {
    t: options.t,
    mode: 'dialog',
    selection: 'single',
    venues: [options.venue],
    ...(options.current === undefined ? {} : { initialSelected: [options.current] }),
    search: async ({ q, limit, offset }) => {
      const result = await api.catalogSearch(q, limit, offset, [options.venue]);
      if (!result.ok) throw new Error(result.message);
      return { rows: result.rows, total: result.total };
    },
    onPick: (entry) => { finish(pickOf(entry)); },
    onClose: () => { finish(undefined); },
  }));
  return picked;
}
