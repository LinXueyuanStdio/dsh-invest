/**
 * 「标的详情」面板。
 *
 * 三件事分得很开：tab/持久化与可见性在壳里；三类数据的加载/轮询在 `load()` 里；
 * 每类的渲染是一个纯函数。数据面只认 `DetailApi`，不 import Vela。
 *
 * @module dsh-invest/client/components/stock-detail-panel
 */

import { createElement, useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type {
  DepthSnapshot,
  DetailSection,
  DetailSource,
  NewsFeed,
  ProfileDocument,
  ProfileSection,
} from '../../shared/detail.ts';
import type { DetailApi } from '../detail-api.ts';
import { DetailClientError } from '../detail-api.ts';
import { formatAmount, formatDateTime, formatPercent, formatPrice, formatRelativeTime, formatVolume } from '../detail-format.ts';
import { resolveDetailColors, subscribeDetailColors, type DetailColorChart } from '../detail-vela-colors.ts';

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
  readonly headerSlot?: HTMLElement;
  /** 用于观察 Vela 面板的 `hidden`；测试可以不给。 */
  readonly visibilityRoot?: HTMLElement;
  /** 每次打开 +1，触发当前 tab 刷新。 */
  readonly openKey?: number;
  readonly now?: () => number;
}

/** 一个 tab 的状态。 */
interface SectionState {
  readonly status: 'loading' | 'ready' | 'empty' | 'error';
  readonly data?: unknown;
  readonly source?: DetailSource;
  readonly asOf?: number;
  readonly fetchedAt?: number;
  readonly stale?: boolean;
  readonly message?: string;
  readonly code?: string;
  readonly retryable?: boolean;
  readonly nextCursor?: string;
}

const TABS: readonly DetailSection[] = ['news', 'profile', 'depth'];

const TAB_TEXT: Readonly<Record<DetailSection, { zh: string; en: string }>> = {
  news: { zh: '资讯', en: 'News' },
  profile: { zh: '简况', en: 'Profile' },
  depth: { zh: '盘口', en: 'Depth' },
};

const TTL: Readonly<Record<'news' | 'profile', number>> = {
  news: 60_000,
  profile: 600_000,
};

function copy(locale: 'zh' | 'en', zh: string, en: string): string {
  return locale === 'en' ? en : zh;
}

function isTab(value: unknown): value is DetailSection {
  return value === 'news' || value === 'profile' || value === 'depth';
}

/** 从 Vela 标的解析 venue/ticker。 */
function parseSymbol(symbol: string | undefined): { venue: string; ticker: string } {
  const text = typeof symbol === 'string' ? symbol : '';
  const at = text.indexOf(':');
  if (at < 0) return { venue: '', ticker: text.trim() };
  return {
    venue: text.slice(0, at).toLowerCase().replace(/\.host$/, ''),
    ticker: text.slice(at + 1).trim(),
  };
}

function initialState(): Record<DetailSection, SectionState> {
  return {
    news: { status: 'loading' },
    profile: { status: 'loading' },
    depth: { status: 'loading' },
  };
}

function newsOf(state: SectionState): NewsFeed | undefined {
  return state.data as NewsFeed | undefined;
}

function profileOf(state: SectionState): ProfileDocument | undefined {
  return state.data as ProfileDocument | undefined;
}

function depthOf(state: SectionState): DepthSnapshot | undefined {
  return state.data as DepthSnapshot | undefined;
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

/** 失败卡。 */
function ErrorBody(props: {
  readonly state: SectionState;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
}): ReactNode {
  return createElement('div', {
    className: 'dsh-invest-detail-state dsh-invest-detail-error',
    'data-testid': 'stock-detail-error',
    role: 'alert',
  },
  createElement('span', null, props.state.message ?? copy(props.locale, '读取失败。', 'Could not load.')),
  props.state.code === undefined ? null : createElement('span', { className: 'dsh-invest-detail-code' }, props.state.code),
  createElement('button', {
    type: 'button',
    className: 'dsh-invest-detail-retry',
    'data-testid': 'stock-detail-retry',
    onClick: props.onRetry,
  }, copy(props.locale, '重试', 'Retry')));
}

/** 新闻列表。 */
function NewsBody(props: {
  readonly state: SectionState;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
  readonly onMore: () => void;
}): ReactNode {
  const { state, locale, onRetry, onMore } = props;
  if (state.status === 'loading') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-loading' },
      copy(locale, '正在读取资讯…', 'Loading news…'));
  }
  if (state.status === 'empty') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-empty' },
      state.message ?? copy(locale, '暂无相关资讯。', 'No news yet.'));
  }
  if (state.status === 'error') return ErrorBody({ state, locale, onRetry });
  const feed = newsOf(state);
  if (feed === undefined) return null;
  return createElement('div', { className: 'dsh-invest-detail-news' },
    createElement('div', { className: 'dsh-invest-detail-news-list', 'data-testid': 'stock-detail-news-list' },
      ...feed.items.map((item) => {
        const content = [
          createElement('span', { className: 'dsh-invest-detail-news-title', key: 't' }, item.title),
          createElement('span', { className: 'dsh-invest-detail-news-meta', key: 'm' },
            item.source, ' · ', formatRelativeTime(item.publishedAt)),
          item.summary === undefined ? null : createElement('span', { className: 'dsh-invest-detail-news-summary', key: 's' }, item.summary),
        ];
        const external = item.url !== undefined && /^https?:\/\//i.test(item.url);
        return external
          ? createElement('a', {
            key: item.id,
            className: 'dsh-invest-detail-news-item',
            'data-testid': 'stock-detail-news-item',
            href: item.url,
            target: '_blank',
            rel: 'noopener noreferrer',
          }, ...content)
          : createElement('div', {
            key: item.id,
            className: 'dsh-invest-detail-news-item',
            'data-testid': 'stock-detail-news-item',
          }, ...content);
      })),
    state.nextCursor === undefined ? null : createElement('button', {
      type: 'button',
      className: 'dsh-invest-detail-more',
      'data-testid': 'stock-detail-news-more',
      onClick: onMore,
    }, copy(locale, '加载更多', 'Load more')));
}

/** 一段简况。 */
function ProfileSectionView(props: {
  readonly section: ProfileSection;
  readonly open: boolean;
  readonly onToggle: () => void;
}): ReactNode {
  const { section, open, onToggle } = props;
  const body = section.kind === 'facts'
    ? createElement('dl', { className: 'dsh-invest-detail-facts' },
      ...section.facts.map((fact) => createElement('div', { className: 'dsh-invest-detail-fact', key: fact.label },
        createElement('dt', null, fact.label),
        createElement('dd', null, fact.value))))
    : section.kind === 'table'
      ? createElement('div', { className: 'dsh-invest-detail-table-wrap' },
        createElement('table', { className: 'dsh-invest-detail-table' },
          createElement('thead', null, createElement('tr', null, ...section.columns.map((col) => createElement('th', { key: col }, col)))),
          createElement('tbody', null, ...section.rows.map((row, index) => createElement('tr', { key: `${section.id}-${index}` },
            ...row.map((cell, at) => createElement('td', { key: `${index}-${at}` }, cell)))))))
      : createElement('p', { className: 'dsh-invest-detail-text' }, section.text);
  return createElement('section', {
    className: 'dsh-invest-detail-section',
    'data-testid': `stock-detail-section-${section.id}`,
    'data-open': open ? '1' : '0',
  },
  createElement('button', {
    type: 'button',
    className: 'dsh-invest-detail-section-toggle',
    'data-testid': 'stock-detail-section-toggle',
    'aria-expanded': open ? 'true' : 'false',
    onClick: onToggle,
  }, section.title),
  open ? body : null);
}

/** 简况。 */
function ProfileBody(props: {
  readonly state: SectionState;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
}): ReactNode {
  const { state, locale, onRetry } = props;
  if (state.status === 'loading') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-loading' },
      copy(locale, '正在读取简况…', 'Loading profile…'));
  }
  if (state.status === 'empty') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-empty' },
      state.message ?? copy(locale, '该标的暂无可展示的简况。', 'No profile for this instrument.'));
  }
  if (state.status === 'error') return ErrorBody({ state, locale, onRetry });
  const doc = profileOf(state);
  if (doc === undefined) return null;
  return createElement(ProfileDocumentView, { doc, locale, onRetry });
}

/** 简况文档（拆出来是因为折叠状态要跟着文档变）。 */
function ProfileDocumentView(props: {
  readonly doc: ProfileDocument;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
}): ReactNode {
  const { doc, locale, onRetry } = props;
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(doc.sections.slice(0, 3).map((one) => one.id)));
  const [allOpen, setAllOpen] = useState(false);
  useEffect(() => {
    setOpen(new Set(doc.sections.slice(0, 3).map((one) => one.id)));
    setAllOpen(false);
  }, [doc]);
  const toggle = (id: string): void => {
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleAll = (): void => {
    if (allOpen) setOpen(new Set());
    else setOpen(new Set(doc.sections.map((one) => one.id)));
    setAllOpen((value) => !value);
  };
  return createElement('div', { className: 'dsh-invest-detail-profile', 'data-testid': 'stock-detail-profile' },
    doc.subtitle === undefined ? null : createElement('p', { className: 'dsh-invest-detail-subtitle' }, doc.subtitle),
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-detail-expand',
      'data-testid': 'stock-detail-expand-all',
      onClick: toggleAll,
    }, allOpen ? copy(locale, '全部收起', 'Collapse all') : copy(locale, '全部展开', 'Expand all')),
    ...doc.sections.map((section) => createElement(ProfileSectionView, {
      key: section.id,
      section,
      open: open.has(section.id),
      onToggle: () => { toggle(section.id); },
    })),
    ...(doc.warnings ?? []).map((warning, index) => createElement('div', {
      key: `warning-${index}`,
      className: 'dsh-invest-detail-warning',
      'data-testid': 'stock-detail-warning',
      role: 'status',
    },
    warning,
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-detail-retry',
      'data-testid': 'stock-detail-retry',
      onClick: onRetry,
    }, copy(locale, '重试', 'Retry')))));
}

/** 一档。 */
function DepthRow(props: {
  readonly side: 'ask' | 'bid';
  readonly level: number;
  readonly price?: number;
  readonly volume?: number;
  readonly maxVolume: number;
  readonly tone: string;
}): ReactNode {
  const { side, level, price, volume, maxVolume, tone } = props;
  const width = volume !== undefined && maxVolume > 0 ? Math.min(100, (volume / maxVolume) * 100) : 0;
  return createElement('div', {
    className: 'dsh-invest-detail-depth-row',
    'data-testid': `stock-detail-${side}-${level}`,
    'data-side': side,
  },
  createElement('span', { className: 'dsh-invest-detail-depth-label' }, `${side === 'ask' ? '卖' : '买'}${level}`),
  createElement('span', { className: 'dsh-invest-detail-depth-price', style: { color: tone } }, price === undefined ? '—' : formatPrice(price)),
  createElement('span', { className: 'dsh-invest-detail-depth-volume' }, volume === undefined ? '—' : formatVolume(volume)),
  createElement('span', { className: 'dsh-invest-detail-depth-bar', style: { width: `${width}%` } }));
}

/** 盘口。 */
function DepthBody(props: {
  readonly state: SectionState;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
}): ReactNode {
  const { state, locale, onRetry } = props;
  if (state.status === 'loading') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-loading' },
      copy(locale, '正在读取盘口…', 'Loading depth…'));
  }
  if (state.status === 'empty') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-empty' },
      state.message ?? copy(locale, '暂无盘口数据。', 'No depth yet.'));
  }
  if (state.status === 'error') return ErrorBody({ state, locale, onRetry });
  const snapshot = depthOf(state);
  if (snapshot === undefined) return null;
  const maxVolume = Math.max(0, ...snapshot.bids.map((one) => one.volume), ...snapshot.asks.map((one) => one.volume));
  const up = snapshot.last !== undefined && snapshot.prevClose !== undefined && snapshot.last >= snapshot.prevClose;
  const tone = up ? 'var(--dsh-detail-up)' : 'var(--dsh-detail-down)';
  const asks = Array.from({ length: Math.max(5, snapshot.asks.length) }, (_, index) => snapshot.asks[index]);
  const bids = Array.from({ length: Math.max(5, snapshot.bids.length) }, (_, index) => snapshot.bids[index]);
  return createElement('div', { className: 'dsh-invest-detail-depth', 'data-testid': 'stock-detail-depth' },
    createElement('div', { className: 'dsh-invest-detail-stats' },
      ...[
        ['最新', formatPrice(snapshot.last), tone],
        ['涨跌', formatPercent(snapshot.changePct), tone],
        ['今开', formatPrice(snapshot.open), undefined],
        ['昨收', formatPrice(snapshot.prevClose), undefined],
        ['最高', formatPrice(snapshot.high), undefined],
        ['最低', formatPrice(snapshot.low), undefined],
        ['成交量', formatVolume(snapshot.volume), undefined],
        ['成交额', formatAmount(snapshot.turnover), undefined],
        ['换手率', formatPercent(snapshot.turnoverRate), undefined],
      ].map(([label, value, color]) => createElement('div', { className: 'dsh-invest-detail-stat', key: label },
        createElement('span', { className: 'dsh-invest-detail-stat-label' }, label),
        createElement('span', {
          className: 'dsh-invest-detail-stat-value',
          ...(label === '最新' ? { 'data-testid': 'stock-detail-last', style: { color } } : {}),
          ...(label === '涨跌' ? { 'data-testid': 'stock-detail-change', style: { color } } : {}),
        }, value)))),
    createElement('div', { className: 'dsh-invest-detail-ladder' },
      ...asks.slice().reverse().map((level, index) => DepthRow({
        side: 'ask',
        level: asks.length - index,
        price: level?.price,
        volume: level?.volume,
        maxVolume,
        tone,
      })),
      createElement('div', { className: 'dsh-invest-detail-depth-mid', 'data-testid': 'stock-detail-depth-mid' },
        createElement('span', null, snapshot.last === undefined ? '—' : formatPrice(snapshot.last)),
        createElement('span', { 'data-testid': 'stock-detail-depth-time' },
          formatDateTime(state.asOf, snapshot.timezone))),
      ...bids.map((level, index) => DepthRow({
        side: 'bid',
        level: index + 1,
        price: level?.price,
        volume: level?.volume,
        maxVolume,
        tone,
      }))),
    snapshot.stale === true
      ? createElement('div', { className: 'dsh-invest-detail-stale', 'data-testid': 'stock-detail-stale' },
        snapshot.note ?? copy(locale, '非实时行情。', 'Not a live quote.'))
      : null);
}

/** 内容区。 */
function SectionBody(props: {
  readonly tab: DetailSection;
  readonly state: SectionState;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
  readonly onMore: () => void;
}): ReactNode {
  if (props.tab === 'news') return NewsBody(props);
  if (props.tab === 'profile') return ProfileBody(props);
  return DepthBody(props);
}

/**
 * 面板组件。
 * @param props - 见 {@link StockDetailPanelProps}。
 * @returns 面板 React 节点。
 */
export function StockDetailPanel(props: StockDetailPanelProps): ReactNode {
  const { chart, locale, api, tabStore, headerSlot, visibilityRoot, openKey = 0, now = Date.now } = props;
  const [tab, setTab] = useState<DetailSection>('news');
  const [symbol, setSymbol] = useState(chart?.symbol ?? '');
  const [states, setStates] = useState<Record<DetailSection, SectionState>>(initialState);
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

  const parsed = parseSymbol(symbol);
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

  // 跟随活动 cell 的标的；换标的清掉三个 tab 的缓存与数据。
  useEffect(() => {
    if (chart === undefined) return;
    const sync = (): void => {
      const next = chart.symbol;
      const changed = symbolRef.current !== next;
      symbolRef.current = next;
      setSymbol(next);
      if (!changed) return;
      setStates(initialState());
      setSource(undefined);
      setUpdated(undefined);
      setName(undefined);
      loaded.current = {};
      for (const controller of Object.values(flights.current)) controller?.abort();
      flights.current = {};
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

  const applySuccess = useCallback((section: DetailSection, response: Extract<Awaited<ReturnType<DetailApi['news']>>, { ok: true }> | Extract<Awaited<ReturnType<DetailApi['profile']>>, { ok: true }> | Extract<Awaited<ReturnType<DetailApi['depth']>>, { ok: true }>): void => {
    setStates((current) => ({
      ...current,
      [section]: {
        status: 'ready',
        data: response.data,
        source: response.source,
        asOf: response.asOf,
        fetchedAt: response.fetchedAt,
        ...(response.stale === true ? { stale: true } : {}),
        ...(section === 'news' && (response.data as NewsFeed).nextCursor !== undefined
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

  // 资讯/简况：按 tab + 标的一次；换 tab/标的重取，TTL 内复用。
  useEffect(() => {
    if (!visible || tab === 'depth' || symbol === '') return;
    const cached = loaded.current[tab];
    const age = cached === undefined ? Number.POSITIVE_INFINITY : now() - cached.at;
    if (cached?.key === key && age < TTL[tab]) return;
    void load(tab);
  }, [key, load, now, symbol, tab, visible]);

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

  // 盘口轮询：只在当前 tab + 可见时跑；失败退避 3→6→12→30s。
  useEffect(() => {
    if (tab !== 'depth' || !visible || symbol === '') return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 0;
    const tick = async (): Promise<void> => {
      const ok = await load('depth', true);
      if (cancelled) return;
      delay = ok ? 3_000 : Math.min(30_000, Math.max(3_000, delay * 2));
      timer = setTimeout(() => { void tick(); }, delay);
    };
    void tick();
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
      flights.current.depth?.abort();
    };
  }, [load, symbol, tab, visible]);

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
      createElement('span', { className: 'dsh-invest-detail-code' }, parsed.ticker),
      createElement('span', { className: 'dsh-invest-detail-source', 'data-testid': 'stock-detail-source' },
        source === undefined ? '—' : `${copy(locale, '来源', 'Source')} ${source.label[locale]}`)),
    createElement('span', { className: 'dsh-invest-detail-updated', 'data-testid': 'stock-detail-updated' },
      updated === undefined ? '—' : formatDateTime(updated)),
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-detail-refresh',
      'data-testid': 'stock-detail-refresh',
      'aria-label': copy(locale, '刷新', 'Refresh'),
      onClick: retry,
    }, '↻')),
  createElement('div', {
    className: 'dsh-invest-detail-scroll',
    id: `dsh-invest-detail-panel-${tab}`,
    role: 'tabpanel',
    'aria-labelledby': `dsh-invest-detail-tab-${tab}`,
  }, SectionBody({ tab, state: current, locale, onRetry: retry, onMore: () => { void loadMore(); } })),
  headerSlot === undefined ? null : createPortal(
    createElement(TabStrip, { locale, tab, onSelect: select }),
    headerSlot,
  ));
}
