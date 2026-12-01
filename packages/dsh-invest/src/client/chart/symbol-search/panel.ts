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
import { SymbolSearchPanel, type SymbolSearchEntry, type SymbolSearchGroup } from '../../components/symbol-search-panel.tsx';
import { createSymbolCatalogApi, loadSymbolQuotes } from '../../symbol-catalog.ts';
import { sparkDataUri } from '../../spark.ts';
import type { Translate } from '../../i18n.ts';
import type { SymbolSearchContext } from '../../../shared/chart-contributions/types.ts';
import { withSessionHeader } from '../../session.ts';

/** 一次打开可以覆盖的候选过滤与选中回调（叠加面板用）。 */
export interface ChartSymbolSearchPick {
  readonly acceptEntry?: (entry: SymbolSearchEntry) => boolean;
  readonly onPick?: (entry: SymbolSearchEntry) => void;
}


/** 自选分组的短缓存；同一次页面里连续打开搜索不重复读。 */
let groupsCache: { at: number; groups: readonly SymbolSearchGroup[] } | undefined;

async function readGroups(): Promise<readonly SymbolSearchGroup[]> {
  if (groupsCache !== undefined && Date.now() - groupsCache.at < 30_000) return groupsCache.groups;
  try {
    const response = await fetch('/dsh-invest/watchlist', { headers: withSessionHeader() });
    if (!response.ok) return [];
    const payload = await response.json() as {
      document?: { groups?: Array<{ id?: unknown; name?: unknown }> };
    };
    const rows = payload.document?.groups;
    if (!Array.isArray(rows)) return [];
    const groups = rows.flatMap((row) => {
      if (typeof row.id !== 'string' || row.id === '') return [];
      return [{ id: row.id, label: typeof row.name === 'string' && row.name !== '' ? row.name : row.id }];
    });
    groupsCache = { at: Date.now(), groups };
    return groups;
  } catch {
    return [];
  }
}

type WatchlistPick = {
  readonly instrumentId: string;
  readonly provider: string;
  readonly ticker: string;
  readonly market?: string;
};

async function addToWatchlist(
  instrumentIds: readonly string[],
  groupId: string,
  entries: readonly WatchlistPick[] = [],
): Promise<boolean> {
  try {
    const headers = withSessionHeader();
    const read = await fetch('/dsh-invest/watchlist', { headers });
    if (!read.ok) return false;
    const payload = await read.json() as { revision?: unknown; document?: { revision?: unknown } };
    const revision = typeof payload.revision === 'number'
      ? payload.revision
      : typeof payload.document?.revision === 'number' ? payload.document.revision : undefined;
    if (typeof revision !== 'number') return false;
    // 候选给了结构化字段就用它；只有拿不到候选的旧调用才拆 id（外部 API 边界）。
    const byId = new Map(entries.map((entry) => [entry.instrumentId, entry]));
    const items = instrumentIds.flatMap((instrumentId) => {
      const entry = byId.get(instrumentId);
      if (entry !== undefined) {
        return [{
          instrumentId,
          provider: entry.provider,
          ticker: entry.ticker,
          ...(entry.market === undefined ? {} : { market: entry.market }),
          groupId,
        }];
      }
      const colon = instrumentId.indexOf(':');
      if (colon <= 0 || colon === instrumentId.length - 1) return [];
      return [{
        instrumentId,
        provider: instrumentId.slice(0, colon),
        ticker: instrumentId.slice(colon + 1),
        groupId,
      }];
    });
    if (items.length === 0) return false;
    const write = await fetch('/dsh-invest/watchlist', {
      method: 'PUT',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ baseRevision: revision, ops: [{ kind: 'add', items }] }),
    });
    if (write.ok) groupsCache = undefined;
    return write.ok;
  } catch {
    return false;
  }
}

export interface ChartSymbolSearchPanelOptions {
  readonly t: () => Translate;
  readonly locale?: string;
  readonly onPick: (entry: SymbolSearchEntry) => void;
  readonly onOpenChange?: (open: boolean) => void;
}

export interface ChartSymbolSearchPanelHandle {
  open(query?: string, context?: SymbolSearchContext, pick?: ChartSymbolSearchPick): void;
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

  const mount = (query?: string, pick?: ChartSymbolSearchPick): void => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const api = createSymbolCatalogApi();
    const watchlist = context?.watchlist;
    let groups = context?.groups;
    const writeGroup = context?.onAddToGroup ?? addToWatchlist;
    root.render(createElement(SymbolSearchPanel, {
      t: options.t(),
      api,
      mode: 'dialog',
      selection: 'single',
      ...(query === undefined || query === '' ? {} : { initialQuery: query }),
      ...(options.locale === undefined ? {} : { locale: options.locale }),
      ...(watchlist === undefined ? {} : { watchlistIds: new Set(watchlist) }),
      ...(groups === undefined ? {} : { groups }),
      loadQuotes: loadSymbolQuotes,
      sparkFor: (quote) => sparkDataUri(quote?.spark, (quote?.pct ?? 0) >= 0, { width: 96 }),
      onAddToGroup: writeGroup,
      ...(pick?.acceptEntry === undefined ? {} : { acceptEntry: pick.acceptEntry }),
      onPick: (_instrument: string, entry: SymbolSearchEntry) => {
        (pick?.onPick ?? options.onPick)(entry);
        close();
      },
      onClose: close,
    }));
    options.onOpenChange?.(true);
    if (groups === undefined) {
      void readGroups().then((loaded) => {
        if (loaded.length === 0 || root === undefined) return;
        groups = loaded;
        root.render(createElement(SymbolSearchPanel, {
          t: options.t(),
          api,
          mode: 'dialog',
          selection: 'single',
          ...(query === undefined || query === '' ? {} : { initialQuery: query }),
          ...(options.locale === undefined ? {} : { locale: options.locale }),
          groups: loaded,
          loadQuotes: loadSymbolQuotes,
          sparkFor: (quote) => sparkDataUri(quote?.spark, (quote?.pct ?? 0) >= 0, { width: 96 }),
          onAddToGroup: writeGroup,
          ...(pick?.acceptEntry === undefined ? {} : { acceptEntry: pick.acceptEntry }),
          onPick: (_instrument: string, entry: SymbolSearchEntry) => {
            (pick?.onPick ?? options.onPick)(entry);
            close();
          },
          onClose: close,
        }));
      });
    }
  };

  return {
    open(query, next, pick) {
      context = next;
      close();
      mount(query, pick);
    },
    destroy() {
      close();
    },
  };
}
