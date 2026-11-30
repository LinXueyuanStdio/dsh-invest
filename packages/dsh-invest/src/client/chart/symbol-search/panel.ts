/**
 * 图表侧的标的搜索：把成熟的 `SymbolSearchPanel` 挂进 Vela 的弹窗入口。
 *
 * 数据全部走宿主的 `/sources` + `/catalog/search`，不再为每个 provider 建一份
 * Vela 全量索引。弹窗本身是 React 组件，这里只负责 mount/unmount 与 Vela 的
 * dialog keymap。
 *
 * @module dsh-invest/client/chart/symbol-search/panel
 */

import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SymbolSearchPanel } from '../../components/symbol-search-panel.tsx';
import { createSymbolCatalogApi, loadSymbolQuotes } from '../../symbol-catalog.ts';
import { sparkDataUri } from '../../spark.ts';
import type { Translate } from '../../i18n.ts';
import type { SymbolSearchContext } from '../../../shared/chart-contributions/types.ts';

export interface ChartSymbolSearchPanelOptions {
  readonly t: () => Translate;
  readonly locale?: string;
  readonly onPick: (instrument: string) => void;
  readonly onOpenChange?: (open: boolean) => void;
}

export interface ChartSymbolSearchPanelHandle {
  open(query?: string, context?: SymbolSearchContext): void;
  destroy(): void;
}

export function createChartSymbolSearchPanel(
  options: ChartSymbolSearchPanelOptions,
): ChartSymbolSearchPanelHandle {
  let root: Root | undefined;
  let host: HTMLDivElement | undefined;
  let context: SymbolSearchContext | undefined;

  const close = (): void => {
    const current = root;
    const element = host;
    root = undefined;
    host = undefined;
    if (current !== undefined) current.unmount();
    // React 的 unmount 会异步清理子树：先摘 root，再让宿主在下一拍移除，
    // 否则会把仍在 React 手里的节点直接摘掉。
    if (element !== undefined) setTimeout(() => { element.remove(); }, 0);
    options.onOpenChange?.(false);
  };

  const mount = (query?: string): void => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const watchlist = context?.watchlist;
    root.render(createElement(SymbolSearchPanel, {
      t: options.t(),
      api: createSymbolCatalogApi(),
      mode: 'dialog',
      selection: 'single',
      ...(query === undefined || query === '' ? {} : { initialQuery: query }),
      ...(options.locale === undefined ? {} : { locale: options.locale }),
      ...(watchlist === undefined ? {} : { watchlistIds: new Set(watchlist) }),
      loadQuotes: loadSymbolQuotes,
      sparkFor: (quote) => sparkDataUri(quote?.spark, (quote?.pct ?? 0) >= 0, { width: 96 }),
      onPick: (instrument: string) => {
        options.onPick(instrument);
        close();
      },
      onClose: close,
    }));
    options.onOpenChange?.(true);
  };

  return {
    open(query, next) {
      context = next;
      close();
      mount(query);
    },
    destroy() {
      close();
    },
  };
}
