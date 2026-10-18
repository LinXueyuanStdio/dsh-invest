/**
 * 自选主表:右侧栏 tab 与 `watchlist:table` 窗口共用的同一份表面。
 *
 * 这一层只做组合:store(数据/刷新)、core 的扩展注册表(列/行动作/详情页)、
 * 纯查询函数(过滤/排序/统计)与 Grid 适配器。所有写都经 store → 核心
 * `/dsh-invest/watchlist`,没有第二条数据通路。
 *
 * ## 0 / 1 / 1,234 / 10,000 行
 *
 * 行数只出现在 `items.length` 与可见窗口计算里,没有常量上限。表格只把当前视图
 * 交给 Grid 的虚拟化;行情只取可见窗口(store 的 `setQuotesVisible`)。
 *
 * ## 窗口隐藏
 *
 * `visible === false` 时 store 停表(无请求、无定时器);恢复时立即刷新一次。
 * 这里不画任何"频率"控件 —— 刷新间隔是宿主设置卡片里的 `refreshSec`。
 *
 * @module dsh-invest-watchlist/client/components/watchlist-surface
 */

import {
  createElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from 'react';
import type {
  InvestScope,
  InvestWorkbenchServiceLike,
} from 'dsh-invest/client/service';
import { WATCHLIST_WINDOW_ID } from '../constants.ts';
import { createWatchlistApi, type FetchLike } from '../api.ts';
import { createWatchlistStore } from '../store.ts';
import {
  builtInColumns,
  columnKind,
  moveColumn,
  resolveColumns,
  withColumnVisibility,
  withColumnWidth,
  withSort,
  type ResolvedColumn,
} from '../columns.ts';
import {
  GROUP_ALL,
  displayNameOf,
  filterItems,
  groupStats,
  sortItems,
} from '../query.ts';
import { useWatchlistKit, type LocaleSource } from '../viewkit.ts';
import { fitColumnsToPriority, maxPriorityForWidth } from '../grid.ts';
import {
  useWatchlistSettings,
  type WatchlistSettingsStore,
} from '../settings.ts';
import { GridTable } from './grid-table.tsx';
import { GroupTree } from './group-tree.tsx';
import { DetailPanel } from './detail-panel.tsx';
import { ContextMenu } from './context-menu.tsx';
import {
  createRowActions,
  downloadJson,
  emptyDocument,
  parseImportedDocument,
  pickJsonFile,
  serializeDocument,
  type RowAction,
} from '../actions.ts';
import type { ClientCtx } from '../types.ts';

/** props。 */
export interface WatchlistSurfaceProps {
  readonly ctx: ClientCtx;
  readonly scope: InvestScope;
  readonly visible: boolean;
  readonly sessionId?: string;
  readonly invest?: InvestWorkbenchServiceLike;
  readonly localeSource: LocaleSource;
  readonly settings: WatchlistSettingsStore;
  /** 成功动作的通知出口(缺省静默)。 */
  readonly onNotify?: (message: string) => void;
}

/** 一个打开着的右键菜单。 */
interface MenuState {
  readonly x: number;
  readonly y: number;
  readonly itemId: string;
}

/** 默认 fetch(测试注入的替身在 globalThis 上)。 */
const browserFetch: FetchLike = (input, init) => (globalThis.fetch as unknown as FetchLike)(input, init);

/**
 * 量表格视口(不是整个面板)的宽度。
 *
 * 用回调 ref 而不是 `useEffect` + 固定节点:面板先画「正在读取」,表格要等数据
 * 到达才挂载 —— effect 的依赖没变,只观测一次就会永远错过那张表。
 *
 * 量不到时返回 0:调用方据此**不隐藏任何列**(横向滚动好过静默吞列)。
 * @returns `[挂到表格视口上的 ref, 宽度]`。
 */
function useTableWidth(): [(node: HTMLDivElement | null) => void, number] {
  const [width, setWidth] = useState(0);
  const observerRef = useRef<ResizeObserver | null>(null);
  const ref = useCallback((node: HTMLDivElement | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (node === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width;
      if (typeof next !== 'number') return;
      setWidth((current) => (current === next ? current : next));
    });
    observer.observe(node);
    observerRef.current = observer;
  }, []);
  useEffect(() => () => {
    observerRef.current?.disconnect();
    observerRef.current = null;
  }, []);
  return [ref, width];
}

/**
 * 自选表面。
 * @param props - 作用域、可见性、核心服务与偏好。
 * @returns 界面节点。
 */
export function WatchlistSurface(props: WatchlistSurfaceProps): ReactElement {
  const { t, locale } = useWatchlistKit(props.localeSource);
  const prefs = useWatchlistSettings(props.settings);
  const [q, setQ] = useState('');
  const [groupId, setGroupId] = useState<string>(GROUP_ALL);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [toast, setToast] = useState<string | undefined>(undefined);
  /** 裸代码补 venue:与服务面/图表同一份 `activeProvider`。 */
  const [activeVenue, setActiveVenue] = useState('binance');
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [tableRef, tableWidth] = useTableWidth();

  const api = useMemo(() => createWatchlistApi({
    fetcher: browserFetch,
    sessionId: () => props.sessionId,
  }), [props.sessionId]);
  const store = useMemo(() => createWatchlistStore({ api, refreshSec: prefs.refreshSec }), [api]);
  useEffect(() => {
    let cancelled = false;
    void api.settings().then((settings) => {
      if (cancelled || settings?.activeProvider === undefined) return;
      const venue = settings.activeProvider
        .toLowerCase()
        .replace(/^direct:/, '')
        .replace(/\.host$/, '');
      if (venue !== '') setActiveVenue(venue);
    });
    return () => { cancelled = true; };
  }, [api]);
  useEffect(() => () => store.dispose(), [store]);
  /*
   * 可见性 = 窗口可见 **且** 在线。离线时与最小化同一条路径:停表、无动画;
   * 恢复在线只立即刷新一次,不补发离线期间错过的轮询。
   */
  useEffect(() => {
    const online = (): boolean => globalThis.navigator?.onLine !== false;
    const update = (): void => { store.setVisible(props.visible && online()); };
    update();
    if (typeof window === 'undefined') return undefined;
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, [store, props.visible]);
  useEffect(() => {
    store.setRefreshSec(prefs.refreshSec);
  }, [store, prefs.refreshSec]);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  // 核心的扩展注册表:有就订阅(插件只改自己的包就能加列/动作/详情页)。
  const registry = props.invest?.watchlist;
  const [registryVersion, setRegistryVersion] = useState(0);
  useEffect(() => {
    if (registry === undefined) return undefined;
    return registry.subscribe(() => setRegistryVersion((value) => value + 1));
  }, [registry]);

  const document = state.document;
  const groups = document?.groups ?? [];
  const activeGroup = groupId === GROUP_ALL || groups.some((group) => group.id === groupId)
    ? groupId
    : GROUP_ALL;
  const view = document?.view;
  const sort = view?.sort ?? { key: 'order', dir: 'asc' as const };
  const sortKind = columnKind(sort.key);

  const contributions = useMemo(() => {
    const builtIns = builtInColumns(() => t);
    const byId = new Map(builtIns.map((column) => [column.id, column]));
    for (const column of registry?.snapshot().columns ?? []) byId.set(column.id, column);
    return [...byId.values()];
  }, [registry, registryVersion, t]);
  const columns = useMemo(() => resolveColumns(contributions, view), [contributions, view]);
  /*
   * 宽度裁列只影响**交给 Grid 的**列;列菜单与排序下拉仍用完整 `columns`。
   * 自动隐藏不写回 `view`,所以拉宽面板后它们会自动回来。
   */
  const fitPriority = maxPriorityForWidth(tableWidth);
  const fittedColumns = useMemo(
    () => fitColumnsToPriority(columns, fitPriority),
    [columns, fitPriority],
  );

  const items = useMemo(() => {
    if (document === undefined) return [];
    const filtered = filterItems(document, { q, groupId: activeGroup }, state.quotes);
    return sortItems(filtered, state.quotes, document.labels, sortKind, sort.dir);
  }, [document, q, activeGroup, state.quotes, sortKind, sort.dir]);

  const stats = useMemo(
    () => groupStats(document ?? { items: [], groups: [] }, state.quotes),
    [document, state.quotes],
  );

  const selectedItem = state.selected === null
    ? undefined
    : document?.items.find((item) => item.id === state.selected);
  const selectedQuote = selectedItem === undefined
    ? undefined
    : state.quotes.get(String(selectedItem.instrumentId));

  // 文档刷新后选中项可能已经不在了:清掉,避免详情面板指着一个不存在的 membership。
  useEffect(() => {
    if (state.selected !== null && document !== undefined
      && !document.items.some((item) => item.id === state.selected)) {
      store.select(null);
    }
  }, [document, state.selected, store]);

  /*
   * 通知有两层:外面有 `notifications` 服务就交给它;没有(这个部署里不存在该
   * 服务)就在面板内落一条 `role=status` 的提示。两者都不做的话,「已添加」这类
   * 结果只存在于网络面板里。
   */
  /**
   * 把用户输入折成 `venue:ticker`。
   *
   * 支持 `BTCUSDT`(用当前 activeProvider 补 venue)、`binance:BTCUSDT`、
   * 图表里的 `BINANCE.HOST:BTCUSDT`。股票式 `cn:600519` 原样保留 —— 这个部署
   * 没有对应 venue,行情会明确失败,而不是伪造一个价格。
   */
  const normalizeInstrumentInput = (raw: string, venue: string): string => {
    const text = raw.trim();
    const colon = text.indexOf(':');
    if (colon < 0) return `${venue}:${text.toUpperCase()}`;
    const normalizedVenue = text.slice(0, colon).trim().toLowerCase()
      .replace(/^direct:/, '')
      .replace(/\.host$/, '');
    const ticker = text.slice(colon + 1).trim();
    return `${normalizedVenue}:${ticker.toUpperCase()}`;
  };

  const notify = (message: string): void => {
    setToast(message);
    props.onNotify?.(message);
  };
  useEffect(() => {
    if (toast === undefined) return undefined;
    const timer = setTimeout(() => setToast(undefined), 3000);
    return () => clearTimeout(timer);
  }, [toast]);
  const notifyFailure = (message: string): void => notify(t('notice.failed', { message }));

  const addDraft = async (): Promise<void> => {
    const raw = draft.trim();
    if (raw === '') {
      notify(t('notice.addInvalid'));
      return;
    }
    const targetGroup = activeGroup === GROUP_ALL
      ? (prefs.defaultGroup !== '' && groups.some((group) => group.id === prefs.defaultGroup)
        ? prefs.defaultGroup
        : groups[0]?.id)
      : activeGroup;
    if (targetGroup === undefined) {
      notifyFailure('no group');
      return;
    }
    const instrumentId = normalizeInstrumentInput(raw, activeVenue);
    // 已经在同组里就别发请求:这不是错误,也不该在 devtools 里留下一条 400。
    if (document?.items.some((item) => String(item.instrumentId) === instrumentId && item.groupId === targetGroup)) {
      notify(t('notice.alreadyExists'));
      return;
    }
    const ok = await store.add([{ instrumentId, groupId: targetGroup }]);
    if (ok) {
      setDraft('');
      notify(t('notice.added', { name: raw }));
    }
  };

  const exportDocument = (): void => {
    if (document === undefined) return;
    downloadJson('watchlist.json', serializeDocument(document));
  };

  const importDocument = async (): Promise<void> => {
    const text = await pickJsonFile();
    if (text === null) return;
    const parsed = parseImportedDocument(text, Date.now());
    if (!parsed.ok) {
      notify(t('notice.importInvalid'));
      return;
    }
    const ok = await store.replace(parsed.document);
    if (ok) notify(t('notice.imported', { n: parsed.document.items.length }));
  };

  const reset = async (): Promise<void> => {
    if (typeof globalThis.confirm === 'function' && !globalThis.confirm(t('action.reset'))) return;
    const ok = await store.replace(emptyDocument(Date.now(), t('tab.title')));
    if (ok) notify(t('notice.reset'));
  };

  const openWorkbench = (): void => {
    try {
      /*
       * 用**全局**作用域:核心的窗口层挂在 `shell.overlay` 上画全局窗口;会话窗口
       * 的承载面是核心自己的 tab 正文,本插件的 tab 不渲染窗口层。全局窗口在最小化
       * 以下的所有用例里都可见,也与 `instrumentAware: false` 的窗口语义一致。
       */
      props.invest?.openWindow(
        { typeId: WATCHLIST_WINDOW_ID },
        { kind: 'global', workspaceId: null, sessionId: null },
      );
    } catch {
      /* 核心没有这个窗口类型:按钮只在 features 声明时显示,这里只兜异常 */
    }
  };

  const selectItem = (itemId: string): void => {
    store.select(itemId);
    const item = document?.items.find((one) => one.id === itemId);
    if (item !== undefined) {
      try {
        props.invest?.setActiveInstrument(item.instrumentId, props.scope);
      } catch {
        /* 联动是可选面 */
      }
    }
  };

  const menuActions = (itemId: string): RowAction[] => {
    const item = document?.items.find((one) => one.id === itemId);
    if (item === undefined) return [];
    const base = createRowActions({ store, item, groups, t });
    const injected: RowAction[] = (registry?.snapshot().rowActions ?? [])
      .filter((action) => action.when?.(item) ?? true)
      .map((action) => ({
        id: action.id,
        label: typeof action.label === 'function' ? action.label() : action.label,
        run: () => action.run(item, {
          add: async (additions) => { await store.add(additions.map((one) => ({
            instrumentId: String(one.instrumentId),
            groupId: one.groupId,
          }))); },
          remove: async (ids) => { await store.remove(ids); },
          move: async (ids, to) => { await store.move(ids, to); },
          removeInstrument: async (instrumentId) => { await store.removeInstrument(String(instrumentId)); },
        }),
      }));
    const decorate = (action: RowAction): RowAction => ({
      ...action,
      run: async () => { await runAction(action); },
      ...(action.children === undefined ? {} : { children: action.children.map(decorate) }),
    });
    return [...base, ...injected].map(decorate);
  };

  const runAction = async (action: RowAction): Promise<void> => {
    try {
      await action.run();
      if (action.id === 'watchlist:remove') notify(t('notice.removed'));
      if (action.id === 'watchlist:copy') notify(t('notice.copied'));
    } catch (error) {
      notifyFailure(String(error));
    }
  };

  const selectNeighbour = (delta: -1 | 1): void => {
    if (items.length === 0) return;
    const current = items.findIndex((item) => item.id === state.selected);
    const next = current < 0
      ? (delta > 0 ? 0 : items.length - 1)
      : (current + delta + items.length) % items.length;
    const item = items[next];
    if (item !== undefined) selectItem(item.id);
  };

  const onKeyDown = (event: KeyboardEvent, item: undefined | { id: string }): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      selectNeighbour(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      selectNeighbour(-1);
      return;
    }
    if (event.key === 'Delete' && state.selected !== null) {
      event.preventDefault();
      void store.remove([state.selected]).then((ok) => { if (ok) notify(t('notice.removed')); });
      return;
    }
    if (event.key === '/') {
      event.preventDefault();
      searchRef.current?.focus();
      return;
    }
    if ((event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))
      && (state.selected !== null || item !== undefined)) {
      event.preventDefault();
      const itemId = state.selected ?? item?.id;
      if (itemId !== undefined && itemId !== null) setMenu({ x: 24, y: 96, itemId });
    }
  };

  const sourceBanner = state.source === 'backup'
    ? t('surface.sourceBackup')
    : state.source === 'default'
      ? t('surface.sourceDefault')
      : undefined;
  const simulated = [...state.quotes.values()].some((quote) => quote.providerId.endsWith(':simulated'));
  const updated = state.lastUpdated === 0
    ? t('surface.neverUpdated')
    : t('surface.lastUpdated', {
      time: new Date(state.lastUpdated).toLocaleTimeString(locale === 'zh' ? 'zh-CN' : 'en-US'),
    });

  if (state.status === 'loading' && document === undefined) {
    return createElement('div', { className: 'dsh-invest-watchlist-root', 'data-testid': 'watchlist-surface' },
      createElement('div', { className: 'dsh-invest-watchlist-status' }, t('surface.loading')));
  }

  if (state.status === 'unavailable' && document === undefined) {
    return createElement('div', { className: 'dsh-invest-watchlist-root', 'data-testid': 'watchlist-surface' },
      createElement('div', { className: 'dsh-invest-watchlist-error' },
        createElement('div', { className: 'dsh-invest-watchlist-error-title' }, t('surface.error')),
        createElement('div', null, state.error?.message ?? t('error.unavailable')),
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-watchlist-button',
          onClick: () => { void store.refresh(); },
        }, t('surface.retry'))));
  }

  const showEmpty = items.length === 0;
  const emptyText = q.trim() !== ''
    ? t('surface.emptySearch', { q: q.trim() })
    : activeGroup !== GROUP_ALL
      ? t('surface.emptyGroup', { group: groups.find((group) => group.id === activeGroup)?.name ?? activeGroup })
      : t('surface.empty');

  return createElement('div', {
    className: `dsh-invest-watchlist-root${prefs.density === 'compact' ? ' is-compact' : ''}${prefs.colorScheme === 'intl' ? ' is-intl' : ''}`,
    'data-testid': 'watchlist-surface',
  },
  toast === undefined
    ? null
    : createElement('div', { className: 'dsh-invest-watchlist-toast', role: 'status' }, toast),
  createElement('div', { className: 'dsh-invest-watchlist-header' },
    createElement('span', { className: 'dsh-invest-watchlist-title' }, t('tab.title')),
    createElement('input', {
      ref: searchRef,
      className: 'dsh-invest-watchlist-search',
      type: 'search',
      value: q,
      placeholder: t('surface.search'),
      'aria-label': t('surface.search'),
      onChange: (event: { target: { value: string } }) => setQ(event.target.value),
    }),
    createElement('select', {
      className: 'dsh-invest-watchlist-search',
      value: sortKind,
      'aria-label': t('surface.columns'),
      onChange: (event: { target: { value: string } }) => {
        if (document === undefined) return;
        const next = withSort(view, event.target.value, sort.dir);
        void store.setView(next);
      },
    }, ...columns.filter((column) => column.visible).map((column) => createElement('option', {
      key: column.contribution.id,
      value: columnKind(column.contribution.id),
    }, typeof column.contribution.title === 'function'
      ? column.contribution.title()
      : column.contribution.title))),
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-watchlist-button',
      'aria-pressed': sort.dir === 'desc',
      onClick: () => {
        if (document === undefined) return;
        const next = withSort(view, sortKind, sort.dir === 'asc' ? 'desc' : 'asc');
        void store.setView(next);
      },
    }, sort.dir === 'asc' ? '↑' : '↓'),
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-watchlist-button',
      onClick: () => setColumnsOpen((open) => !open),
    }, t('surface.columns')),
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-watchlist-button',
      disabled: state.refreshing,
      onClick: () => { void store.refresh(); },
    }, state.refreshing ? t('surface.refreshing') : t('surface.refresh')),
    props.invest?.features.includes('windowType') === true
      ? createElement('button', {
        type: 'button',
        className: 'dsh-invest-watchlist-button',
        onClick: openWorkbench,
      }, t('surface.openWindow'))
      : null,
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-watchlist-button',
      onClick: () => { void importDocument(); },
    }, t('action.import')),
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-watchlist-button',
      onClick: exportDocument,
    }, t('action.export')),
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-watchlist-button',
      onClick: () => { void reset(); },
    }, t('action.reset'))),
  sourceBanner === undefined ? null : createElement('div', {
    className: 'dsh-invest-watchlist-banner is-warning',
  }, sourceBanner),
  state.error === undefined ? null : createElement('div', {
    className: 'dsh-invest-watchlist-banner is-warning',
  }, `${t('error.title')}: ${state.error.message}`,
  state.error.retryable
    ? createElement('button', {
      type: 'button',
      className: 'dsh-invest-watchlist-button',
      onClick: () => { void store.refresh(); },
    }, t('surface.retry'))
    : null),
  createElement('div', { className: 'dsh-invest-watchlist-status' },
    state.stale ? createElement('span', null, t('surface.stale')) : null,
    createElement('span', null, updated),
    createElement('span', null, t('surface.count', { n: items.length })),
    simulated ? createElement('span', null, t('surface.simulated')) : null),
  createElement('div', { className: 'dsh-invest-watchlist-content' },
    createElement(GroupTree, {
      groups,
      stats,
      activeGroup,
      t,
      onSelect: (id: string) => setGroupId(id),
    }),
    createElement('div', { className: 'dsh-invest-watchlist-main' },
      createElement('div', { className: 'dsh-invest-watchlist-table', ref: tableRef },
        showEmpty
          ? createElement('div', { className: 'dsh-invest-watchlist-empty' }, emptyText)
          : createElement(GridTable, {
            items,
            quotes: state.quotes,
            ...(document?.labels === undefined ? {} : { labels: document.labels }),
            columns: fittedColumns,
            selectedId: state.selected,
            density: prefs.density,
            t,
            locale,
            onSelect: (item: { id: string }) => selectItem(item.id),
            onVisibleRange: (ids: readonly string[]) => store.setQuotesVisible(ids),
            onContextMenu: (item: { id: string }, x: number, y: number) => setMenu({ x, y, itemId: item.id }),
            onKeyDown,
          })),
      createElement(DetailPanel, {
        ...(selectedItem === undefined ? {} : { item: selectedItem }),
        ...(selectedQuote === undefined ? {} : { quote: selectedQuote }),
        ...(document?.labels === undefined ? {} : { labels: document.labels }),
        tabs: registry?.snapshot().detailTabs ?? [],
        t,
        locale,
        colorScheme: prefs.colorScheme,
      }))),
  createElement('div', { className: 'dsh-invest-watchlist-add' },
    createElement('input', {
      className: 'dsh-invest-watchlist-search',
      value: draft,
      placeholder: t('surface.addPlaceholder'),
      'aria-label': t('surface.addPlaceholder'),
      onChange: (event: { target: { value: string } }) => setDraft(event.target.value),
      onKeyDown: (event: { key: string }) => { if (event.key === 'Enter') void addDraft(); },
    }),
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-watchlist-button is-primary',
      onClick: () => { void addDraft(); },
    }, t('surface.add'))),
  columnsOpen
    ? createElement('div', { className: 'dsh-invest-watchlist-columns' },
      ...columns.map((column: ResolvedColumn) => createElement('div', {
        key: column.contribution.id,
        className: 'dsh-invest-watchlist-check',
      },
      createElement('input', {
        type: 'checkbox',
        checked: column.visible,
        onChange: (event: { target: { checked: boolean } }) => {
          if (document === undefined) return;
          void store.setView(withColumnVisibility(view, columns, column.contribution.id, event.target.checked));
        },
      }),
      createElement('span', null, typeof column.contribution.title === 'function'
        ? column.contribution.title()
        : column.contribution.title),
      createElement('input', {
        type: 'number',
        min: 40,
        max: 600,
        value: column.width,
        style: { width: '52px' },
        'aria-label': `${column.contribution.id} width`,
        onChange: (event: { target: { value: string } }) => {
          if (document === undefined) return;
          void store.setView(withColumnWidth(view, columns, column.contribution.id, Number(event.target.value)));
        },
      }),
      createElement('button', {
        type: 'button',
        className: 'dsh-invest-watchlist-button',
        'aria-label': `${column.contribution.id} up`,
        onClick: () => {
          if (document === undefined) return;
          void store.setView(moveColumn(view, columns, column.contribution.id, -1));
        },
      }, '↑'),
      createElement('button', {
        type: 'button',
        className: 'dsh-invest-watchlist-button',
        'aria-label': `${column.contribution.id} down`,
        onClick: () => {
          if (document === undefined) return;
          void store.setView(moveColumn(view, columns, column.contribution.id, 1));
        },
      }, '↓'))))
    : null,
  createElement('div', { className: 'dsh-invest-watchlist-footer' },
    createElement('span', null, t('surface.count', { n: items.length })),
    createElement('span', null, 'Powered by Highcharts Grid Lite')),
  menu === null
    ? null
    : createElement(ContextMenu, {
      x: menu.x,
      y: menu.y,
      label: t('tab.title'),
      items: menuActions(menu.itemId),
      onClose: () => setMenu(null),
    }));
}
