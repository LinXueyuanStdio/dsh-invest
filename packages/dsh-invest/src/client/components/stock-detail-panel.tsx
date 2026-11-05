/**
 * 「标的详情」面板的 React 壳。
 *
 * 这一版只负责：三个 tab、标的解析、meta 行、四态骨架、tab 持久化与涨跌色变量。
 * 资讯/简况/盘口的具体渲染在后续任务里补，但状态机与 testid 从这里开始固定。
 *
 * @module dsh-invest/client/components/stock-detail-panel
 */

import { createElement, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { DetailSection } from '../../shared/detail.ts';
import type { DetailApi } from '../detail-api.ts';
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
  /** 每次打开 +1，给后续 section 一个刷新信号。 */
  readonly openKey?: number;
  readonly now?: () => number;
}

/** 一个 tab 的状态。 */
interface SectionState {
  readonly status: 'loading' | 'ready' | 'empty' | 'error';
  readonly message?: string;
}

const TABS: readonly DetailSection[] = ['news', 'profile', 'depth'];

const TAB_TEXT: Readonly<Record<DetailSection, { zh: string; en: string }>> = {
  news: { zh: '资讯', en: 'News' },
  profile: { zh: '简况', en: 'Profile' },
  depth: { zh: '盘口', en: 'Depth' },
};

function copy(locale: 'zh' | 'en', zh: string, en: string): string {
  return locale === 'en' ? en : zh;
}

/** 是否是合法 tab。 */
function isTab(value: unknown): value is DetailSection {
  return value === 'news' || value === 'profile' || value === 'depth';
}

/** 从 Vela 标的解析 venue/ticker。 */
function parseSymbol(symbol: string): { venue: string; ticker: string } {
  const at = symbol.indexOf(':');
  if (at < 0) return { venue: '', ticker: symbol.trim() };
  return {
    venue: symbol.slice(0, at).toLowerCase().replace(/\.host$/, ''),
    ticker: symbol.slice(at + 1).trim(),
  };
}

/** 初始状态：三个 tab 都还没读到东西。 */
function initialState(): Record<DetailSection, SectionState> {
  return {
    news: { status: 'loading' },
    profile: { status: 'loading' },
    depth: { status: 'loading' },
  };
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

/** 内容区四态骨架。 */
function SectionBody(props: {
  readonly tab: DetailSection;
  readonly state: SectionState;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
}): ReactNode {
  const { tab, state, locale, onRetry } = props;
  if (state.status === 'loading') {
    return createElement('div', {
      className: 'dsh-invest-detail-state',
      'data-testid': 'stock-detail-loading',
    }, copy(locale, '正在读取…', 'Loading…'));
  }
  if (state.status === 'empty') {
    return createElement('div', {
      className: 'dsh-invest-detail-state',
      'data-testid': 'stock-detail-empty',
    }, state.message ?? copy(locale, '暂无数据。', 'No data yet.'));
  }
  if (state.status === 'error') {
    return createElement('div', {
      className: 'dsh-invest-detail-state dsh-invest-detail-error',
      'data-testid': 'stock-detail-error',
      role: 'alert',
    },
    state.message ?? copy(locale, '读取失败。', 'Could not load.'),
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-detail-retry',
      'data-testid': 'stock-detail-retry',
      onClick: onRetry,
    }, copy(locale, '重试', 'Retry')));
  }
  return createElement('div', {
    className: 'dsh-invest-detail-state',
    'data-testid': `stock-detail-${tab}-ready`,
  }, copy(locale, '已读取。', 'Ready.'));
}

/**
 * 面板组件。
 * @param props - 见 {@link StockDetailPanelProps}。
 * @returns 面板 React 节点。
 */
export function StockDetailPanel(props: StockDetailPanelProps): ReactNode {
  const { chart, locale, api: _api, tabStore, headerSlot, openKey = 0 } = props;
  const [tab, setTab] = useState<DetailSection>('news');
  const [symbol, setSymbol] = useState(chart?.symbol ?? '');
  const [states, setStates] = useState<Record<DetailSection, SectionState>>(initialState);
  const [colors, setColors] = useState(() => resolveDetailColors(chart));
  const [source, setSource] = useState<{ id: string; label: { zh: string; en: string } } | undefined>(undefined);
  const [updated, setUpdated] = useState<number | undefined>(undefined);
  const writeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hydrated = useRef(false);

  // 持久化的 tab：只读一次；读失败/越界都回到资讯。
  useEffect(() => {
    let alive = true;
    void tabStore.read().then((saved) => {
      if (!alive || !isTab(saved)) return;
      hydrated.current = true;
      setTab(saved);
    }).catch(() => { /* bridge 缺席/读失败：内存里工作 */ });
    return () => { alive = false; };
  }, [tabStore]);

  // 跟随活动 cell 的标的变化。
  useEffect(() => {
    if (chart === undefined) return;
    const sync = (): void => {
      setSymbol(chart.symbol);
      setStates(initialState());
      setSource(undefined);
      setUpdated(undefined);
    };
    sync();
    return chart.on('market:changed', sync);
  }, [chart]);

  // 涨跌色跟随 Vela 设置/主题。
  useEffect(() => {
    setColors(resolveDetailColors(chart));
    return subscribeDetailColors(chart, () => { setColors(resolveDetailColors(chart)); });
  }, [chart]);

  // 打开面板时给后续 section 一个刷新信号；这里先只更新时间。
  useEffect(() => {
    if (openKey === 0) return;
    setUpdated(Date.now());
  }, [openKey]);

  useEffect(() => () => {
    if (writeTimer.current !== undefined) clearTimeout(writeTimer.current);
  }, []);

  const select = (next: DetailSection): void => {
    setTab(next);
    if (!hydrated.current) hydrated.current = true;
    if (writeTimer.current !== undefined) clearTimeout(writeTimer.current);
    writeTimer.current = setTimeout(() => {
      void tabStore.write(next).catch(() => { /* 持久化失败不打断用户 */ });
    }, 250);
  };

  const parsed = parseSymbol(symbol);
  const name = undefined as string | undefined;
  const retry = (): void => {
    setStates(initialState());
    setUpdated(Date.now());
  };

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
      createElement('span', {
        className: 'dsh-invest-detail-source',
        'data-testid': 'stock-detail-source',
      }, source === undefined
        ? '—'
        : `${copy(locale, '来源', 'Source')} ${source.label[locale]}`)),
    createElement('span', { className: 'dsh-invest-detail-updated', 'data-testid': 'stock-detail-updated' },
      updated === undefined
        ? copy(locale, '—', '—')
        : new Date(updated).toLocaleTimeString(locale === 'en' ? 'en-US' : 'zh-CN', { hour12: false })),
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
  }, SectionBody({ tab, state: states[tab], locale, onRetry: retry })),
  headerSlot === undefined ? null : createPortal(
    createElement(TabStrip, { locale, tab, onSelect: select }),
    headerSlot,
  ));
}
