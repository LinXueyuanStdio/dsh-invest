/**
 * 资产页的展示面:汇总、账户/策略切片、组合列表、持仓与对账残差。
 *
 * 数据态约定沿用仓库约定:这是**展示面** —— 还没读到数据也把完整界面画出来,
 * 数字位画 `—`,并给一句可断言的状态文本;读失败给可重试的横幅,重试点跟着失败点走。
 *
 * 这里不重算组合:账户/策略切片由核心派生,本组件只挑选、汇总与格式化。
 *
 * @module dsh-invest-asset/client/components/asset-surface
 */

import { createElement, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  createAssetApi,
  type AssetFailure,
  type AssetPortfolio,
  type AssetReadResult,
  type FetchLike,
} from '../api.ts';
import {
  MISSING,
  formatClock,
  formatMoney,
  formatPct,
  formatPrice,
  formatQty,
  formatSignedMoney,
  formatWeight,
  pnlTone,
} from '../format.ts';
import {
  positionRowsOf,
  reconciliationIssuesOf,
  sliceViews,
  totalsOf,
  type AssetPositionRow,
  type AssetSlice,
} from '../model.ts';
import { useAssetKit, type LocaleSource } from '../viewkit.ts';
import { useAssetSettings, type AssetSettingsStore } from '../settings.ts';

/** 展示面 props。 */
export interface AssetSurfaceProps {
  readonly localeSource: LocaleSource;
  readonly settings: AssetSettingsStore;
  /** 窗口最小化时停表。 */
  readonly visible: boolean;
  readonly sessionId?: string;
  readonly workspace?: string;
  /** 测试注入;缺省用全局 fetch。 */
  readonly fetcher?: FetchLike;
  readonly basePath?: string;
  readonly onNotify?: (message: string) => void;
  /** 点持仓标的名打开核心详情；旧核心没有详情面时不传。 */
  readonly onOpenInstrument?: (instrumentId: string) => void;
  /** 空态里的「让引导跑一个 paper 账户」。 */
  readonly onRestartGuide?: () => void;
}

/** 一次成功读取的数据。 */
interface SurfaceData {
  readonly portfolios: readonly AssetPortfolio[];
  readonly failures: readonly AssetFailure[];
}

/** 读取失败。 */
type SurfaceError = Extract<AssetReadResult, { ok: false }>;

/** 展示面的读取状态。 */
interface SurfaceState {
  readonly status: 'loading' | 'ready' | 'unavailable';
  readonly data?: SurfaceData;
  readonly error?: SurfaceError;
  readonly refreshing: boolean;
  /** 每次请求落定 +1;轮询依赖它重新排下一次。 */
  readonly settled: number;
  readonly updatedAt: number;
}

/** 一次读取的初始状态。 */
function initialState(): SurfaceState {
  return { status: 'loading', refreshing: true, settled: 0, updatedAt: 0 };
}

/**
 * 读组合并按间隔轮询。
 *
 * 定时器是**上一次请求落定之后**才排下一次(慢网络下不叠加请求);窗口不可见时
 * 完全不排。`settled` 是这条链的节拍:失败时 `updatedAt` 不变,只有它能让下一轮
 * 照常开始。
 */
function usePortfolios(
  api: ReturnType<typeof createAssetApi>,
  refreshSec: number,
  visible: boolean,
  notify: () => void,
): { state: SurfaceState; refresh: () => void } {
  const [state, setState] = useState<SurfaceState>(initialState);
  const [tick, setTick] = useState(0);
  const requestId = useRef(0);
  const apiRef = useRef(api);
  const notifyNext = useRef(false);
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  useEffect(() => {
    let cancelled = false;
    const id = requestId.current + 1;
    requestId.current = id;
    // 会话/工作区变了就是另一份数据:先清空,避免把上一个工作区的资产画成当前的。
    const apiChanged = apiRef.current !== api;
    apiRef.current = api;
    setState((prev) => (apiChanged
      ? initialState()
      : { ...prev, status: prev.data === undefined ? 'loading' : prev.status, refreshing: true, error: undefined }));
    void api.read().then((result) => {
      if (cancelled || requestId.current !== id) return;
      if (result.ok) {
        setState({
          status: 'ready',
          data: { portfolios: result.portfolios, failures: result.failures },
          refreshing: false,
          settled: id,
          updatedAt: Date.now(),
        });
        if (notifyNext.current) {
          notifyNext.current = false;
          notifyRef.current();
        }
        return;
      }
      setState((prev) => ({
        status: prev.data === undefined ? 'unavailable' : 'ready',
        ...(prev.data === undefined ? {} : { data: prev.data }),
        error: result,
        refreshing: false,
        settled: id,
        updatedAt: prev.updatedAt,
      }));
    });
    return () => { cancelled = true; };
  }, [api, tick]);

  useEffect(() => {
    if (!visible || state.refreshing) return;
    const ms = Math.max(1, Math.round(refreshSec)) * 1000;
    const timer = setTimeout(() => { setTick((value) => value + 1); }, ms);
    return () => { clearTimeout(timer); };
  }, [visible, refreshSec, state.refreshing, state.settled]);

  const refresh = (): void => {
    notifyNext.current = true;
    setTick((value) => value + 1);
  };
  return { state, refresh };
}

/** 盈亏的配色类。 */
function toneClass(value: number): string {
  const tone = pnlTone(value);
  if (tone === 'up') return 'dsh-invest-asset-up';
  if (tone === 'down') return 'dsh-invest-asset-down';
  return 'dsh-invest-asset-flat';
}

/** 一张汇总卡。 */
function Kpi(props: {
  readonly label: string;
  readonly value: string;
  readonly sub?: string;
  readonly tone?: string;
}): ReactElement {
  return createElement('div', { className: 'dsh-invest-asset-kpi' },
    createElement('div', { className: 'dsh-invest-asset-kpi-label' }, props.label),
    createElement('div', {
      className: `dsh-invest-asset-kpi-value${props.tone === undefined ? '' : ` ${props.tone}`}`,
    }, props.value),
    props.sub === undefined ? null : createElement('div', { className: 'dsh-invest-asset-kpi-sub' }, props.sub));
}

/** 一段横幅(错误或提示)。 */
function Banner(props: {
  readonly tone: 'error' | 'warn';
  readonly title: string;
  readonly hint?: string;
  readonly action?: ReactElement;
}): ReactElement {
  return createElement('div', {
    className: `dsh-invest-asset-banner is-${props.tone}`,
    role: props.tone === 'error' ? 'alert' : 'status',
  },
  createElement('div', { className: 'dsh-invest-asset-banner-main' },
    createElement('div', { className: 'dsh-invest-asset-banner-title' }, props.title),
    props.hint === undefined ? null : createElement('div', { className: 'dsh-invest-asset-banner-hint' }, props.hint)),
  props.action ?? null);
}

/** 方向标签。 */
function sideOf(row: AssetPositionRow, t: (key: string, params?: Record<string, string | number>) => string): string {
  if (row.side === 'long') return t('asset.side.long');
  if (row.side === 'short') return t('asset.side.short');
  return t('asset.side.flat');
}

/** 持仓表。 */
function PositionsTable(props: {
  readonly view: AssetPortfolio;
  readonly t: (key: string, params?: Record<string, string | number>) => string;
  readonly onOpenInstrument?: (instrumentId: string) => void;
}): ReactElement {
  const { view, t, onOpenInstrument } = props;
  const rows = positionRowsOf(view);
  return createElement('div', { className: 'dsh-invest-asset-table-wrap' },
    createElement('table', { className: 'dsh-invest-asset-table' },
      createElement('thead', null,
        createElement('tr', null,
          createElement('th', null, t('asset.col.instrument')),
          createElement('th', { className: 'dsh-invest-asset-num' }, t('asset.col.qty')),
          createElement('th', { className: 'dsh-invest-asset-num is-avg' }, t('asset.col.avgPrice')),
          createElement('th', { className: 'dsh-invest-asset-num is-mark' }, t('asset.col.markPrice')),
          createElement('th', { className: 'dsh-invest-asset-num' }, t('asset.col.notional')),
          createElement('th', { className: 'dsh-invest-asset-num is-weight' }, t('asset.col.weight')),
          createElement('th', { className: 'dsh-invest-asset-num' }, t('asset.col.unrealized')))),
      createElement('tbody', null,
        rows.length === 0
          ? createElement('tr', null,
            createElement('td', {
              className: 'dsh-invest-asset-empty-row',
              colSpan: 7,
            }, t('asset.detail.noPositions')))
          : rows.map((row) => createElement('tr', {
            key: row.instrumentId,
            className: 'dsh-invest-asset-position',
          },
          createElement('td', null,
            onOpenInstrument === undefined
              ? createElement('span', { className: 'dsh-invest-asset-symbol' }, row.instrumentId)
              : createElement('button', {
                type: 'button',
                className: 'dsh-invest-asset-symbol dsh-invest-asset-symbol-button',
                title: t('asset.col.instrument'),
                onClick: () => { onOpenInstrument(row.instrumentId); },
              }, row.instrumentId),
            createElement('span', { className: `dsh-invest-asset-side is-${row.side}` }, sideOf(row, t))),
          createElement('td', { className: 'dsh-invest-asset-num', 'data-label': t('asset.col.qty') }, formatQty(row.qty)),
          createElement('td', { className: 'dsh-invest-asset-num is-avg', 'data-label': t('asset.col.avgPrice') }, formatPrice(row.avgPrice)),
          createElement('td', { className: 'dsh-invest-asset-num is-mark', 'data-label': t('asset.col.markPrice') }, formatPrice(row.markPrice)),
          createElement('td', { className: 'dsh-invest-asset-num', 'data-label': t('asset.col.notional') }, formatMoney(row.notional)),
          createElement('td', { className: 'dsh-invest-asset-num is-weight', 'data-label': t('asset.col.weight') }, formatWeight(row.weight)),
          createElement('td', { className: `dsh-invest-asset-num ${toneClass(row.unrealizedPnl)}`, 'data-label': t('asset.col.unrealized') },
            formatSignedMoney(row.unrealizedPnl),
            row.pnlPct === undefined ? null : createElement('span', { className: 'dsh-invest-asset-section-meta' }, ` ${formatPct(row.pnlPct)}`)))))));
}

/** 对账残差。 */
function Reconciliation(props: {
  readonly view: AssetPortfolio;
  readonly t: (key: string, params?: Record<string, string | number>) => string;
}): ReactElement | null {
  const { view, t } = props;
  const issues = reconciliationIssuesOf(view);
  if (issues.length === 0) return null;
  return createElement('div', { className: 'dsh-invest-asset-recon' },
    createElement('div', { className: 'dsh-invest-asset-recon-title' },
      t('asset.recon.title', { n: issues.length })),
    createElement('div', { className: 'dsh-invest-asset-recon-hint' }, t('asset.recon.hint')),
    createElement('table', { className: 'dsh-invest-asset-recon-table' },
      createElement('thead', null,
        createElement('tr', null,
          createElement('th', null, t('asset.recon.instrument')),
          createElement('th', { className: 'dsh-invest-asset-num' }, t('asset.recon.ours')),
          createElement('th', { className: 'dsh-invest-asset-num' }, t('asset.recon.venue')),
          createElement('th', { className: 'dsh-invest-asset-num' }, t('asset.recon.diff')))),
      createElement('tbody', null, issues.map((row) => createElement('tr', { key: row.instrumentId },
        createElement('td', { className: 'dsh-invest-asset-symbol' }, row.instrumentId),
        createElement('td', { className: 'dsh-invest-asset-num' }, formatQty(row.oursQty)),
        createElement('td', { className: 'dsh-invest-asset-num' }, formatQty(row.venueQty)),
        createElement('td', {
          className: `dsh-invest-asset-num ${toneClass(row.diffQty)}`,
        }, formatQty(row.diffQty)))))));
}

/** 组合卡。 */
function PortfolioCard(props: {
  readonly view: AssetPortfolio;
  readonly selected: boolean;
  readonly t: (key: string, params?: Record<string, string | number>) => string;
  readonly onSelect: () => void;
}): ReactElement {
  const { view, selected, t, onSelect } = props;
  const metrics: ReactElement[] = [];
  if (view.equity !== undefined) {
    metrics.push(createElement('span', { key: 'equity', className: 'dsh-invest-asset-card-metric' },
      `${t('asset.card.equity')} `, createElement('strong', null, formatMoney(view.equity))));
  }
  if (view.cash !== undefined) {
    metrics.push(createElement('span', { key: 'cash', className: 'dsh-invest-asset-card-metric' },
      `${t('asset.card.cash')} `, createElement('strong', null, formatMoney(view.cash))));
  }
  metrics.push(createElement('span', { key: 'gross', className: 'dsh-invest-asset-card-metric' },
    `${t('asset.card.gross')} `, createElement('strong', null, formatMoney(view.exposure.gross))));
  metrics.push(createElement('span', { key: 'positions', className: 'dsh-invest-asset-card-metric' },
    t('asset.card.positions', { n: view.positions.length })));
  return createElement('button', {
    type: 'button',
    className: 'dsh-invest-asset-card',
    role: 'option',
    'aria-selected': selected,
    onClick: onSelect,
  },
  createElement('div', { className: 'dsh-invest-asset-card-head' },
    createElement('span', { className: 'dsh-invest-asset-card-label' }, view.label),
    createElement('span', { className: 'dsh-invest-asset-card-scope' },
      t(view.scope.kind === 'account' ? 'asset.detail.scope.account' : 'asset.detail.scope.strategy'))),
  createElement('div', { className: 'dsh-invest-asset-card-metrics' }, ...metrics),
  createElement('div', { className: 'dsh-invest-asset-card-scope-line' },
    t('asset.card.asOf', { time: formatClock(view.asOf) })));
}

/** 汇总卡组。 */
function Summary(props: {
  readonly views: readonly AssetPortfolio[];
  readonly slice: AssetSlice;
  readonly loaded: boolean;
  readonly t: (key: string, params?: Record<string, string | number>) => string;
}): ReactElement {
  const { views, slice, loaded, t } = props;
  const totals = totalsOf(views, slice);
  // 还没读到数据时画 —,不把「空集合的 0」画成当前值。
  const money = (value: number | undefined): string => (loaded ? formatMoney(value) : MISSING);
  const signed = (value: number): string => (loaded ? formatSignedMoney(value) : MISSING);
  if (slice === 'strategy') {
    return createElement('section', { className: 'dsh-invest-asset-summary', 'aria-label': t('nav.title') },
      createElement(Kpi, {
        label: t('asset.kpi.gross'),
        value: money(totals.gross),
        sub: loaded ? t('asset.kpi.sub.positions', { n: totals.positions }) : undefined,
      }),
      createElement(Kpi, {
        label: t('asset.kpi.net'),
        value: signed(totals.net),
        sub: loaded ? t('asset.kpi.sub.strategies', { n: totals.count }) : undefined,
      }),
      createElement(Kpi, {
        label: t('asset.kpi.unrealized'),
        value: signed(totals.unrealizedPnl),
        tone: loaded ? toneClass(totals.unrealizedPnl) : undefined,
      }),
      createElement(Kpi, {
        label: t('asset.kpi.realized'),
        value: signed(totals.realizedPnl),
        tone: loaded ? toneClass(totals.realizedPnl) : undefined,
      }));
  }
  return createElement('section', { className: 'dsh-invest-asset-summary', 'aria-label': t('nav.title') },
    createElement(Kpi, {
      label: t('asset.kpi.equity'),
      value: money(totals.equity),
      sub: loaded ? t('asset.kpi.sub.accounts', { n: totals.count }) : undefined,
    }),
    createElement(Kpi, {
      label: t('asset.kpi.cash'),
      value: money(totals.cash),
    }),
    createElement(Kpi, {
      label: t('asset.kpi.gross'),
      value: money(totals.gross),
      sub: loaded ? t('asset.kpi.sub.net', { value: signed(totals.net) }) : undefined,
    }),
    createElement(Kpi, {
      label: t('asset.kpi.unrealized'),
      value: signed(totals.unrealizedPnl),
      tone: loaded ? toneClass(totals.unrealizedPnl) : undefined,
    }),
    createElement(Kpi, {
      label: t('asset.kpi.realized'),
      value: signed(totals.realizedPnl),
      tone: loaded ? toneClass(totals.realizedPnl) : undefined,
    }));
}

/** 详情面板。 */
function Detail(props: {
  readonly view: AssetPortfolio;
  readonly showReconciliation: boolean;
  readonly t: (key: string, params?: Record<string, string | number>) => string;
  readonly onOpenInstrument?: (instrumentId: string) => void;
}): ReactElement {
  const { view, showReconciliation, t, onOpenInstrument } = props;
  const totals: ReactElement[] = [];
  if (view.equity !== undefined) {
    totals.push(createElement('span', { key: 'equity', className: 'dsh-invest-asset-detail-total' },
      `${t('asset.card.equity')} `, createElement('strong', null, formatMoney(view.equity))));
  }
  if (view.cash !== undefined) {
    totals.push(createElement('span', { key: 'cash', className: 'dsh-invest-asset-detail-total' },
      `${t('asset.card.cash')} `, createElement('strong', null, formatMoney(view.cash))));
  }
  totals.push(createElement('span', { key: 'gross', className: 'dsh-invest-asset-detail-total' },
    `${t('asset.detail.gross')} `, createElement('strong', null, formatMoney(view.exposure.gross))));
  totals.push(createElement('span', { key: 'net', className: 'dsh-invest-asset-detail-total' },
    `${t('asset.detail.net')} `, createElement('strong', null, formatSignedMoney(view.exposure.net))));
  totals.push(createElement('span', { key: 'realized', className: 'dsh-invest-asset-detail-total' },
    `${t('asset.detail.realized')} `,
    createElement('strong', { className: toneClass(view.realizedPnl) }, formatSignedMoney(view.realizedPnl))));
  totals.push(createElement('span', { key: 'unrealized', className: 'dsh-invest-asset-detail-total' },
    `${t('asset.detail.unrealized')} `,
    createElement('strong', { className: toneClass(view.unrealizedPnl) }, formatSignedMoney(view.unrealizedPnl))));
  return createElement('div', { className: 'dsh-invest-asset-detail' },
    createElement('div', { className: 'dsh-invest-asset-detail-head' },
      createElement('div', { className: 'dsh-invest-asset-detail-title' },
        createElement('div', { className: 'dsh-invest-asset-detail-label' }, view.label),
        createElement('div', { className: 'dsh-invest-asset-detail-id' }, t('asset.detail.id', { id: view.id }))),
      createElement('div', { className: 'dsh-invest-asset-detail-totals' }, ...totals)),
    createElement('section', { className: 'dsh-invest-asset-section' },
      createElement('div', { className: 'dsh-invest-asset-section-head' },
        createElement('span', { className: 'dsh-invest-asset-section-title' }, t('asset.detail.positions')),
        createElement('span', { className: 'dsh-invest-asset-section-meta' },
          t('asset.detail.positionsCount', { n: view.positions.length }))),
      createElement(PositionsTable, { view, t, ...(onOpenInstrument === undefined ? {} : { onOpenInstrument }) })),
    showReconciliation ? createElement(Reconciliation, { view, t }) : null);
}

/**
 * 资产页。
 * @param props - 见 {@link AssetSurfaceProps}。
 * @returns 页面。
 */
export function AssetSurface(props: AssetSurfaceProps): ReactElement {
  const { localeSource, settings, visible, sessionId, workspace, fetcher, basePath, onNotify, onOpenInstrument } = props;
  const { t, locale } = useAssetKit(localeSource);
  const prefs = useAssetSettings(settings);

  const api = useMemo(() => createAssetApi({
    ...(fetcher === undefined ? {} : { fetcher }),
    sessionId: () => sessionId,
    workspace: () => workspace,
    ...(basePath === undefined ? {} : { basePath }),
  }), [fetcher, sessionId, workspace, basePath]);

  const tRef = useRef(t);
  tRef.current = t;
  const notify = (): void => {
    try {
      onNotify?.(tRef.current('asset.notify.refreshed'));
    } catch {
      /* 通知是可选面 */
    }
  };
  const { state, refresh } = usePortfolios(api, prefs.refreshSec, visible, notify);

  const [slice, setSlice] = useState<AssetSlice>('account');
  const sliceTouched = useRef(false);
  useEffect(() => {
    if (!sliceTouched.current) setSlice(prefs.defaultSlice);
  }, [prefs.defaultSlice]);

  const [selection, setSelection] = useState<Record<AssetSlice, string | undefined>>({
    account: undefined,
    strategy: undefined,
  });
  const views = state.data?.portfolios ?? [];
  const visibleViews = sliceViews(views, slice);
  const selected = visibleViews.find((view) => view.id === selection[slice]) ?? visibleViews[0];

  const chooseSlice = (next: AssetSlice): void => {
    sliceTouched.current = true;
    setSlice(next);
  };

  const switchTab = (next: AssetSlice, label: string, count: number | undefined): ReactElement => createElement('button', {
    type: 'button',
    role: 'tab',
    className: 'dsh-invest-asset-tab',
    'aria-selected': slice === next,
    onClick: () => chooseSlice(next),
  },
  label,
  count === undefined
    ? null
    : createElement('span', { className: 'dsh-invest-asset-tab-count' }, t('asset.slice.count', { n: count })));

  const error = state.error;
  const failures = state.data?.failures ?? [];

  return createElement('div', {
    className: 'dsh-invest-asset-root',
    'data-density': prefs.density,
    'data-locale': locale,
  },
  createElement('header', { className: 'dsh-invest-asset-header' },
    createElement('div', { className: 'dsh-invest-asset-heading' },
      createElement('h2', { className: 'dsh-invest-asset-title' }, t('nav.title')),
      createElement('p', { className: 'dsh-invest-asset-subtitle' }, t('nav.description'))),
    createElement('div', { className: 'dsh-invest-asset-actions' },
      createElement('span', {
        className: 'dsh-invest-asset-updated',
        title: t('asset.autoHint', { sec: prefs.refreshSec }),
      }, state.updatedAt > 0
        ? t('asset.updated', { time: formatClock(state.updatedAt, locale) })
        : t('asset.neverUpdated')),
      createElement('button', {
        type: 'button',
        className: 'dsh-invest-asset-icon-button',
        'aria-label': t('asset.refresh'),
        title: t('asset.refresh'),
        disabled: state.refreshing,
        onClick: refresh,
      }, state.refreshing ? '…' : '↻'))),

  error === undefined ? null : createElement(Banner, {
    tone: 'error',
    title: t('asset.error.title'),
    hint: state.data === undefined
      ? `${error.message} · ${t('asset.error.code', { code: error.code })}`
      : `${error.message} ${t('asset.error.stale')}`,
    action: error.retryable
      ? createElement('button', {
        type: 'button',
        className: 'dsh-invest-asset-inline-button',
        onClick: refresh,
      }, t('asset.retry'))
      : undefined,
  }),

  failures.length === 0 ? null : createElement('div', { className: 'dsh-invest-asset-failures' },
    createElement('div', { className: 'dsh-invest-asset-banner-title' },
      t('asset.failures.title', { n: failures.length })),
    createElement('ul', { className: 'dsh-invest-asset-failure-list' },
      failures.map((failure) => createElement('li', {
        key: failure.id,
        className: 'dsh-invest-asset-failure-item',
      },
      createElement('span', { className: 'dsh-invest-asset-failure-id' }, failure.id),
      createElement('span', null, failure.message))))),

  createElement(Summary, { views, slice, loaded: state.data !== undefined, t }),

  createElement('div', { className: 'dsh-invest-asset-switch', role: 'tablist' },
    switchTab('account', t('asset.slice.account'), state.data === undefined ? undefined : sliceViews(views, 'account').length),
    switchTab('strategy', t('asset.slice.strategy'), state.data === undefined ? undefined : sliceViews(views, 'strategy').length)),

  state.status === 'loading'
    ? createElement('div', { className: 'dsh-invest-asset-status', role: 'status' }, t('asset.loading'))
    : state.refreshing
      ? createElement('div', { className: 'dsh-invest-asset-status', role: 'status' }, t('asset.refreshing'))
      : null,

  state.data === undefined
    ? null
    : views.length === 0
      ? createElement('div', { className: 'dsh-invest-asset-empty' },
        createElement('div', { className: 'dsh-invest-asset-empty-title' }, t('asset.empty')),
        createElement('div', { className: 'dsh-invest-asset-empty-hint' }, t('asset.emptyHint')),
        props.onRestartGuide === undefined
          ? null
          : createElement('button', {
            type: 'button',
            className: 'dsh-invest-asset-empty-action',
            onClick: props.onRestartGuide,
          }, t('asset.emptyAction')))
      : createElement('div', { className: 'dsh-invest-asset-layout' },
      createElement('ul', { className: 'dsh-invest-asset-list', role: 'listbox', 'aria-label': t('asset.list.label') },
        visibleViews.length === 0
          ? createElement('li', { className: 'dsh-invest-asset-empty-hint' }, t('asset.emptySlice'))
          : visibleViews.map((view) => createElement('li', { key: view.id },
            createElement(PortfolioCard, {
              view,
              selected: selected?.id === view.id,
              t,
              onSelect: () => {
                setSelection((current) => ({ ...current, [slice]: view.id }));
              },
            })))),
      selected === undefined
        ? createElement('div', { className: 'dsh-invest-asset-detail' },
          createElement('div', { className: 'dsh-invest-asset-section' },
            createElement('div', { className: 'dsh-invest-asset-empty-hint' }, t('asset.detail.noSelection'))))
        : createElement(Detail, { view: selected, showReconciliation: prefs.showReconciliation, t, ...(onOpenInstrument === undefined ? {} : { onOpenInstrument }) })));
}
