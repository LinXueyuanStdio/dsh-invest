/**
 * 「标的详情」面板（Vela 侧栏 / 老宿主用）。
 *
 * 三段内容的渲染已经搬到 `detail-section-body.tsx`，纯模型在 `detail-model.ts`；
 * 这个文件只剩 tab/持久化/可见性/加载/轮询的壳。
 *
 * @module dsh-invest/client/components/stock-detail-panel
 */

import {
  createElement,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import type {
  DepthSnapshot,
  DetailResponse,
  DetailSection,
  DetailSource,
  NewsFeed,
  ProfileDocument,
} from '../../shared/detail.ts';
import type { DetailApi } from '../detail-api.ts';
import type { DetailStream } from '../detail-stream.ts';
import { isFeedSection } from '../../shared/detail.ts';
import { DetailClientError } from '../detail-api.ts';
import { formatDateTime } from '../detail-format.ts';
import { resolveDetailColors, subscribeDetailColors, type DetailColorChart } from '../detail-vela-colors.ts';
import {
  copy,
  depthOf,
  initialDetailState,
  newsOf,
  parseDetailSymbol,
  profileOf,
  type DetailSectionState,
} from '../detail-model.ts';
import { DetailSectionBody } from '../detail-section-body.tsx';

/** tab 持久化面。 */
export interface DetailTabStore {
  read(): Promise<DetailSection | undefined>;
  write(tab: DetailSection): Promise<void>;
}

/** 组件只依赖的图面（结构类型，不 import Vela）。 */
export interface StockDetailChart extends DetailColorChart {
  readonly symbol: string;
  on(event: 'market:changed' | 'theme:changed', handler: () => void): () => void;
}

/** 面板 props。 */
export interface StockDetailPanelProps {
  readonly chart: StockDetailChart | undefined;
  readonly locale: 'zh' | 'en';
  readonly api: DetailApi;
  readonly tabStore: DetailTabStore;
  /** 自动推送面；缺省时只保留首屏 HTTP 读（测试/降级）。 */
  readonly stream?: DetailStream;
  readonly headerSlot?: HTMLElement;
  /** 用于观察 Vela 面板的 `hidden`；测试可以不给。 */
  readonly visibilityRoot?: HTMLElement;
  /** 每次打开 +1，触发当前 tab 刷新。 */
  readonly openKey?: number;
  readonly now?: () => number;
}

const TABS: readonly DetailSection[] = ['news', 'announcements', 'profile', 'depth'];

const TAB_TEXT: Readonly<Record<DetailSection, { zh: string; en: string }>> = {
  news: { zh: '资讯', en: 'News' },
  announcements: { zh: '公告', en: 'Filings' },
  profile: { zh: '简况', en: 'Profile' },
  depth: { zh: '盘口', en: 'Depth' },
};

const TTL: Readonly<Record<DetailSection, number>> = {
  news: 60_000,
  announcements: 300_000,
  profile: 600_000,
  depth: 300_000,
};

function isTab(value: unknown): value is DetailSection {
  return value === 'news' || value === 'announcements' || value === 'profile' || value === 'depth';
}

/** tab 条。 */
function TabStrip(props: {
  readonly locale: 'zh' | 'en';
  readonly tab: DetailSection;
  readonly onSelect: (tab: DetailSection) => void;
}): ReactNode {
  const { locale, tab, onSelect } = props;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const index = TABS.indexOf(tab);
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const next = event.key === 'ArrowLeft'
        ? TABS[(index + TABS.length - 1) % TABS.length]!
        : TABS[(index + 1) % TABS.length]!;
      onSelect(next);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      onSelect(TABS[0]!);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      onSelect(TABS[TABS.length - 1]!);
    }
  };
  return createElement('div', {
    className: 'dsh-invest-detail-tabs',
    role: 'tablist',
    'aria-label': copy(locale, '标的详情', 'Instrument details'),
    onKeyDown,
  }, TABS.map((id) => createElement('button', {
    key: id,
    type: 'button',
    role: 'tab',
    id: `dsh-invest-detail-tab-${id}`,
    className: 'dsh-invest-detail-tab',
    'data-testid': `stock-detail-tab-${id}`,
    'aria-selected': id === tab ? 'true' : 'false',
    'aria-controls': `dsh-invest-detail-panel-${id}`,
    tabIndex: id === tab ? 0 : -1,
    onClick: () => { onSelect(id); },
  }, TAB_TEXT[id][locale])));
}

/**
 * 面板组件。
 * @param props - 见 {@link StockDetailPanelProps}。
 * @returns 面板 React 节点。
 */
export function StockDetailPanel(props: StockDetailPanelProps): ReactNode {
  const { chart, locale, api, tabStore, stream, headerSlot, visibilityRoot, openKey = 0, now = Date.now } = props;
  const [tab, setTab] = useState<DetailSection>('news');
  const [symbol, setSymbol] = useState(chart?.symbol ?? '');
  const [states, setStates] = useState<Record<DetailSection, DetailSectionState>>(initialDetailState);
  const [colors, setColors] = useState(() => resolveDetailColors(chart));
  const [source, setSource] = useState<DetailSource | undefined>(undefined);
  const [updated, setUpdated] = useState<number | undefined>(undefined);
  const [name, setName] = useState<string | undefined>(undefined);
  const [visible, setVisible] = useState(() => {
    const panel = visibilityRoot?.closest('.vela-panel') ?? null;
    return panel === null ? true : !(panel as HTMLElement).hidden;
  });
  const [moreLoading, setMoreLoading] = useState(false);
  const writeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const symbolRef = useRef(chart?.symbol ?? '');
  const loaded = useRef<Partial<Record<DetailSection, { key: string; at: number }>>>({});
  /** 首次 openKey 变化只是 mount 时的“打开”，不触发刷新；第二次才是用户重开。 */
  const hasOpened = useRef(visible);
  const tabRef = useRef(tab);
  const keyRef = useRef('');
  const loadRef = useRef<((section: DetailSection, quiet?: boolean) => Promise<boolean>) | undefined>(undefined);
  const flights = useRef<Partial<Record<DetailSection, AbortController | undefined>>>({});

  const parsed = parseDetailSymbol(symbol);
  const key = `${parsed.venue}:${parsed.ticker}`;

  // 持久化 tab：只读一次。
  useEffect(() => {
    let alive = true;
    void tabStore.read().then((saved) => {
      if (!alive || !isTab(saved)) return;
      setTab(saved);
    }).catch(() => { /* bridge 缺席/读失败：内存里工作 */ });
    return () => { alive = false; };
  }, [tabStore]);

  /** 当前 tab 的自动推送订阅；换标的时**显式**退掉，不依赖 effect cleanup 的时序。 */
  const unsubscribeRef = useRef<(() => void) | undefined>(undefined);
  // 跟随活动 cell 的标的；换标的清掉三个 tab 的缓存与数据。
  useEffect(() => {
    if (chart === undefined) return;
    const sync = (): void => {
      const next = chart.symbol;
      const changed = symbolRef.current !== next;
      symbolRef.current = next;
      setSymbol(next);
      if (!changed) return;
      setStates(initialDetailState());
      setSource(undefined);
      setUpdated(undefined);
      setName(undefined);
      loaded.current = {};
      for (const controller of Object.values(flights.current)) controller?.abort();
      flights.current = {};
      // 切标即退订旧标的：旧标的的 section 订阅不该在宽限里继续占着上游。
      unsubscribeRef.current?.();
      unsubscribeRef.current = undefined;
    };
    sync();
    return chart.on('market:changed', sync);
  }, [chart]);

  // 涨跌色跟随 Vela 设置/主题。
  useEffect(() => {
    setColors(resolveDetailColors(chart));
    return subscribeDetailColors(chart, () => { setColors(resolveDetailColors(chart)); });
  }, [chart]);

  // 可见性：Vela 关闭是 hidden，不是卸载。
  useEffect(() => {
    const panel = visibilityRoot?.closest('.vela-panel') ?? null;
    const sync = (): void => {
      if (typeof document !== 'undefined' && document.hidden) { setVisible(false); return; }
      setVisible(panel === null ? true : !(panel as HTMLElement).hidden);
    };
    const observer = panel === null ? undefined : new MutationObserver(sync);
    if (panel !== null) observer?.observe(panel, { attributes: true, attributeFilter: ['hidden'] });
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, [visibilityRoot]);

  useEffect(() => () => {
    if (writeTimer.current !== undefined) {
      clearTimeout(writeTimer.current);
      // 关面板/切页时把还没落盘的 tab 选择补一次；失败只 warn，不阻塞卸载。
      void tabStore.write(tabRef.current).catch(() => { /* 持久化失败不打断用户 */ });
    }
    for (const controller of Object.values(flights.current)) controller?.abort();
  }, [tabStore]);

  const applySuccess = useCallback((section: DetailSection, response: Extract<DetailResponse<unknown>, { ok: true }>): void => {
    setStates((current) => ({
      ...current,
      [section]: {
        status: 'ready',
        data: response.data,
        source: response.source,
        asOf: response.asOf,
        fetchedAt: response.fetchedAt,
        ...(response.stale === true ? { stale: true } : {}),
        ...(isFeedSection(section) && (response.data as NewsFeed).nextCursor !== undefined
          ? { nextCursor: (response.data as NewsFeed).nextCursor }
          : {}),
      },
    }));
    setSource(response.source);
    setUpdated(response.fetchedAt);
    if (section === 'depth') {
      const snapshot = response.data as DepthSnapshot;
      if (snapshot.name !== undefined) setName(snapshot.name);
    } else if (section === 'profile') {
      const doc = response.data as ProfileDocument;
      setName(doc.title);
    }
    loaded.current[section] = { key, at: now() };
  }, [key, now]);

  const applyFailure = useCallback((section: DetailSection, code: string, message: string, retryable: boolean): void => {
    const empty = code === 'not-covered';
    setStates((current) => ({
      ...current,
      [section]: empty
        ? { status: 'empty', message }
        : { status: 'error', code, message, retryable },
    }));
  }, []);

  const load = useCallback(async (section: DetailSection, quiet = false): Promise<boolean> => {
    if (parsed.venue === '' || parsed.ticker === '') {
      setStates((current) => ({
        ...current,
        [section]: { status: 'empty', message: copy(locale, '无法解析标的。', 'Cannot resolve the instrument.') },
      }));
      return false;
    }
    const controller = new AbortController();
    flights.current[section]?.abort();
    flights.current[section] = controller;
    if (!quiet) setStates((current) => ({ ...current, [section]: { status: 'loading' } }));
    try {
      const response = section === 'news'
        ? await api.news({ venue: parsed.venue, ticker: parsed.ticker, locale, limit: 20, signal: controller.signal })
        : section === 'profile'
          ? await api.profile({ venue: parsed.venue, ticker: parsed.ticker, locale, signal: controller.signal })
          : await api.depth({ venue: parsed.venue, ticker: parsed.ticker, locale, signal: controller.signal });
      if (controller.signal.aborted) return false;
      if (response.ok === true) {
        applySuccess(section, response);
        return true;
      }
      applyFailure(section, response.code, response.message, response.retryable);
      return false;
    } catch (error) {
      if (controller.signal.aborted) return false;
      const code = error instanceof DetailClientError ? error.code : 'upstream-error';
      const retryable = error instanceof DetailClientError ? error.retryable : true;
      const message = error instanceof Error ? error.message : String(error);
      applyFailure(section, code, message, retryable);
      return false;
    } finally {
      if (flights.current[section] === controller) flights.current[section] = undefined;
    }
  }, [api, applyFailure, applySuccess, locale, parsed.ticker, parsed.venue]);

  // 首屏：按 tab + 标的一次；换 tab/标的重取，TTL 内复用。深度也在这一枪里，
  // 后续更新全部由 WS 推送，不再有前端轮询。
  useEffect(() => {
    if (!visible || symbol === '') return;
    const cached = loaded.current[tab];
    const age = cached === undefined ? Number.POSITIVE_INFINITY : now() - cached.at;
    if (cached?.key === key && age < TTL[tab]) return;
    void load(tab);
  }, [key, load, now, symbol, tab, visible]);

  // 自动推送：只订阅当前 tab；连接断开/面板隐藏就退订，重连由 DetailStream 负责。
  useEffect(() => {
    if (stream === undefined || !visible || symbol === '' || parsed.venue === '' || parsed.ticker === '') return;
    const off = stream.subscribe(
      { venue: parsed.venue, ticker: parsed.ticker, section: tab, locale },
      (response) => {
        if (response.ok === true) applySuccess(tab, response);
        else applyFailure(tab, response.code, response.message, response.retryable);
      },
      (code, message) => { applyFailure(tab, code, message, true); },
    );
    unsubscribeRef.current = off;
    return () => {
      off();
      if (unsubscribeRef.current === off) unsubscribeRef.current = undefined;
    };
  }, [applyFailure, applySuccess, locale, parsed.ticker, parsed.venue, stream, symbol, tab, visible]);

  // 打开面板：第一次 openKey 只记“已开过”，不刷新；重开才刷新当前 tab。
  // 初始打开由 data/depth 的 effect 负责；这里不抢先发第二枪。
  useEffect(() => {
    tabRef.current = tab;
    keyRef.current = key;
    loadRef.current = load;
  }, [key, load, tab]);
  useEffect(() => {
    if (openKey === 0) return;
    if (!hasOpened.current) {
      hasOpened.current = true;
      return;
    }
    const currentTab = tabRef.current;
    if (loaded.current[currentTab]?.key !== keyRef.current) return;
    loaded.current[currentTab] = undefined;
    void loadRef.current?.(currentTab);
  }, [openKey]);

  const select = (next: DetailSection): void => {
    setTab(next);
    if (writeTimer.current !== undefined) clearTimeout(writeTimer.current);
    writeTimer.current = setTimeout(() => {
      void tabStore.write(next).catch(() => { /* 持久化失败不打断用户 */ });
    }, 250);
  };

  const retry = (): void => {
    loaded.current[tab] = undefined;
    if (tab === 'depth') void load('depth');
    else void load(tab);
  };

  const loadMore = async (): Promise<void> => {
    const state = states.news;
    const feed = newsOf(state);
    if (feed === undefined || state.nextCursor === undefined || moreLoading) return;
    setMoreLoading(true);
    try {
      const response = await api.news({
        venue: parsed.venue,
        ticker: parsed.ticker,
        locale,
        limit: 20,
        cursor: state.nextCursor,
      });
      if (response.ok !== true) {
        applyFailure('news', response.code, response.message, response.retryable);
        return;
      }
      setStates((current) => {
        const previous = newsOf(current.news);
        if (previous === undefined) return current;
        return {
          ...current,
          news: {
            ...current.news,
            data: {
              items: [...previous.items, ...response.data.items],
              ...(response.data.nextCursor === undefined ? {} : { nextCursor: response.data.nextCursor }),
            },
            nextCursor: response.data.nextCursor,
          },
        };
      });
    } catch (error) {
      const code = error instanceof DetailClientError ? error.code : 'upstream-error';
      const retryable = error instanceof DetailClientError ? error.retryable : true;
      const message = error instanceof Error ? error.message : String(error);
      applyFailure('news', code, message, retryable);
    } finally {
      setMoreLoading(false);
    }
  };

  const current = states[tab];

  return createElement('div', {
    className: 'dsh-invest-stock-detail',
    'data-testid': 'stock-detail-panel',
    'data-symbol': symbol,
    'data-venue': parsed.venue,
    'data-ticker': parsed.ticker,
    'data-tab': tab,
    'data-up-color': colors.up,
    'data-down-color': colors.down,
    style: {
      '--dsh-detail-up': colors.up,
      '--dsh-detail-down': colors.down,
    } as CSSProperties,
  },
  createElement('div', { className: 'dsh-invest-detail-meta' },
    createElement('span', { className: 'dsh-invest-detail-identity' },
      createElement('strong', { className: 'dsh-invest-detail-name' }, name ?? (parsed.ticker || '—')),
      createElement('span', { className: 'dsh-invest-detail-code' }, parsed.ticker)),
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-detail-info',
      'data-testid': 'stock-detail-info',
      'aria-label': copy(locale, '数据来源与更新时间', 'Source and update time'),
      title: `${copy(locale, '来源', 'Source')}: ${
        source === undefined ? '—' : source.label[locale]
      } · ${copy(locale, '更新', 'Updated')}: ${
        updated === undefined ? '—' : formatDateTime(updated)
      }`,
    }, '?')),
  createElement('div', {
    className: 'dsh-invest-detail-scroll',
    id: `dsh-invest-detail-panel-${tab}`,
    role: 'tabpanel',
    'aria-labelledby': `dsh-invest-detail-tab-${tab}`,
  }, DetailSectionBody({ tab, state: current, locale, onRetry: retry, onMore: () => { void loadMore(); } })),
  headerSlot === undefined ? null : createPortal(
    createElement(TabStrip, { locale, tab, onSelect: select }),
    headerSlot,
  ));
}
