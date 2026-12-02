/**
 * 资产页的展示面:页头、切片、hero、告警与组合账目。
 *
 * 数据态约定沿用仓库约定:这是**展示面** —— 还没读到数据也把 hero 画出来,数字位画
 * `—`,并给一句可断言的状态文本;读失败给可重试的横幅,重试点跟着失败点走。
 *
 * 组合来自 `ctx.invest.portfolios`（首帧 + 成交/账户写入），现价来自
 * `ctx.invest.quotes`；本组件只把标记价合进核心给的切片，再挑选、汇总与格式化。
 *
 * @module dsh-invest-asset/client/components/asset-surface
 */

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Play, RefreshCw } from 'lucide-react';
import type { LiveSessionApi } from '../live-session-api.ts';
import type {
  AssetError,
  AssetFailure,
  AssetPortfolio,
  InvestPortfoliosApi,
  InvestQuotesApi,
} from '../types.ts';
import { formatClock, formatDateTime, sameLocalDay } from '../format.ts';
import {
  compositionOf,
  concentrationOf,
  preferredSliceOf,
  quoteRowsOf,
  reconciliationRowsOf,
  sliceViews,
  totalsOf,
  viewsWithMarks,
  type AssetSlice,
  type PositionSide,
  type PositionSort,
} from '../model.ts';
import { useAssetKit, type LocaleSource } from '../viewkit.ts';
import { readPortfolioCache, writePortfolioCache } from '../portfolio-cache.ts';
import { useAssetSettings, type AssetSettingsStore } from '../settings.ts';
import { observePanelVisibility } from '../visibility.ts';
import { AssetBook } from './book.tsx';
import { AssetHero } from './hero.tsx';
import { EmptyBlock } from './shared.tsx';
import { ErrorBanner, FailureList, Reconciliation, RECON_TTL_MS } from './warnings.tsx';

/** 展示面 props。 */
export interface AssetSurfaceProps {
  readonly localeSource: LocaleSource;
  readonly settings: AssetSettingsStore;
  /** 窗口声明的最小化状态；页面还会自己观察根元素是否可见。 */
  readonly visible: boolean;
  /** 组合订阅面；缺席时显示订阅不可用。 */
  readonly portfolios?: InvestPortfoliosApi;
  /** 现价订阅面；缺席时用宿主快照里的标记价。 */
  readonly quotes?: InvestQuotesApi;
  /** 页面所在工作区的绝对路径；缺省按当前会话解析。 */
  readonly workspace?: string;
  readonly onNotify?: (message: string) => void;
  /** 点持仓标的名打开核心详情;旧核心没有详情面时不传。 */
  readonly onOpenInstrument?: (instrumentId: string) => void;
  /** 空态里的「让引导跑一个 paper 账户」。 */
  readonly onRestartGuide?: () => void;
  /** 实盘会话面；缺席时不画实盘按钮。 */
  readonly liveSession?: LiveSessionApi;
  /** 当前 agent session；打开实盘时写进 header.agents。 */
  readonly sessionId?: string;
  /** 打开实盘执行会话整页。 */
  readonly onOpenExecutorSession?: () => void;
}

/** 一次成功读取的数据。 */
interface SurfaceData {
  readonly portfolios: readonly AssetPortfolio[];
  readonly failures: readonly AssetFailure[];
}

/** 读取失败。 */
type SurfaceError = AssetError;

/** 展示面的读取状态。 */
interface SurfaceState {
  readonly status: 'loading' | 'ready' | 'unavailable';
  readonly data?: SurfaceData;
  readonly error?: SurfaceError;
  /** 手动刷新已发出、还没等到下一帧。 */
  readonly refreshing: boolean;
  readonly updatedAt: number;
}

/** 没有数据时的稳定空数组:effect 依赖它,不能每次渲染都给新身份。 */
const NO_VIEWS: readonly AssetPortfolio[] = [];

/** 同上,给 failures 用。 */
const NO_FAILURES: readonly AssetFailure[] = [];

/** 一次读取的初始状态。 */
function initialState(): SurfaceState {
  return { status: 'loading', refreshing: true, updatedAt: 0 };
}

/**
 * 挂载时的起点:有上次成功的一帧就先画它,读还在路上。
 *
 * 交易所慢的时候,空页比旧数据更糟 —— 旧数据的时刻会如实画在页头。
 * @param workspace - 当前工作区。
 * @returns 展示状态。
 */
function initialStateFor(workspace: string | undefined): SurfaceState {
  const cached = readPortfolioCache(workspace);
  if (cached === undefined) return initialState();
  return {
    status: 'ready',
    data: { portfolios: cached.portfolios, failures: cached.failures },
    refreshing: true,
    updatedAt: cached.updatedAt,
  };
}

/** 没有报价时的稳定空表。 */
const NO_MARKS: ReadonlyMap<string, number> = new Map();

/** 报价帧的节流下限（秒）。 */
const MARKS_REFRESH_SEC = 1;

/** 两份标记价是否一致。 */
function sameMarks(left: ReadonlyMap<string, number>, right: ReadonlyMap<string, number>): boolean {
  if (left.size !== right.size) return false;
  for (const [key, value] of left) {
    if (right.get(key) !== value) return false;
  }
  return true;
}

/** 一条报价帧里的标记价。 */
interface MarksState {
  readonly marks: ReadonlyMap<string, number>;
  readonly asOf: number;
}

/**
 * 订阅持仓标的的现价。
 *
 * 行集合只在组合结构变化时变；报价由 `quotes` 推送，不走定时器。页面不可见时
 * 退订，恢复时重新订阅。
 * @param api - 报价订阅面。
 * @param views - 当前全部组合切片。
 * @param visible - 页面是否可见。
 * @returns 标记价与最近一帧的时刻。
 */
function usePortfolioMarks(
  api: InvestQuotesApi | undefined,
  views: readonly AssetPortfolio[],
  visible: boolean,
): MarksState {
  const rows = useMemo(() => quoteRowsOf(views), [views]);
  const signature = useMemo(() => rows.map((row) => row.id).sort().join('\u0000'), [rows]);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const [state, setState] = useState<MarksState>({ marks: NO_MARKS, asOf: 0 });

  useEffect(() => {
    if (!visible || api === undefined || signature === '') return undefined;
    const take = (quotes: readonly { readonly instrumentId: string; readonly price: number }[]): void => {
      const next = new Map<string, number>();
      for (const quote of quotes) {
        if (quote.price > 0) next.set(quote.instrumentId, quote.price);
      }
      setState((prev) => (sameMarks(prev.marks, next) ? prev : { marks: next, asOf: Date.now() }));
    };
    const subscribeRows = api.subscribeRows;
    const stop = subscribeRows === undefined
      ? api.subscribe(rowsRef.current.map((row) => row.id), { refreshSec: MARKS_REFRESH_SEC }, take)
      : subscribeRows.call(api, {
        rows: rowsRef.current,
        fields: ['price'],
        refreshSec: MARKS_REFRESH_SEC,
      }, { onQuotes: take });
    return () => { stop?.(); };
  }, [api, signature, visible]);

  return state;
}

/**
 * 订阅组合视图。
 *
 * 一条订阅覆盖整个挂载期：首帧由宿主立刻给（一次 `portfolioViews()`），之后按
 * 成交/账户写入推送。页面不可见时退订，恢复时重新订阅拿最新一帧。
 */
function usePortfolios(
  api: InvestPortfoliosApi | undefined,
  workspace: string | undefined,
  visible: boolean,
  unavailableText: { readonly current: string },
  notify: () => void,
): { state: SurfaceState; refresh: () => void } {
  const [state, setState] = useState<SurfaceState>(() => initialStateFor(workspace));
  const [attempt, setAttempt] = useState(0);
  const subRef = useRef<{ stop(): void; refresh(): void } | undefined>(undefined);
  const downRef = useRef(false);
  const scopeRef = useRef(workspace);
  const notifyNext = useRef(false);
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  useEffect(() => {
    if (!visible) return;
    const fail = (code: string, message: string, retryable: boolean): void => {
      setState((prev) => ({
        status: prev.data === undefined ? 'unavailable' : 'ready',
        ...(prev.data === undefined ? {} : { data: prev.data }),
        error: { ok: false, code, message, retryable },
        refreshing: false,
        updatedAt: prev.updatedAt,
      }));
    };
    // 工作区变了就是另一份数据:先清空,避免把上一个工作区的资产画成当前的。
    const scopeChanged = scopeRef.current !== workspace;
    scopeRef.current = workspace;
    setState((prev) => (scopeChanged
      ? initialStateFor(workspace)
      : { ...prev, status: prev.data === undefined ? 'loading' : prev.status, refreshing: true, error: undefined }));
    const sub = api?.subscribe({
      ...(workspace === undefined ? {} : { workspace }),
    }, {
      onPortfolios(frame, meta) {
        downRef.current = false;
        const updatedAt = meta.asOf ?? Date.now();
        setState({
          status: 'ready',
          data: { portfolios: frame.portfolios, failures: frame.failures },
          refreshing: false,
          updatedAt,
        });
        writePortfolioCache(workspace, {
          portfolios: frame.portfolios,
          failures: frame.failures,
          updatedAt,
        });
        if (notifyNext.current) {
          notifyNext.current = false;
          notifyRef.current();
        }
      },
      onStatus(status) {
        if (status !== 'down') return;
        downRef.current = true;
        setState((prev) => ({
          status: prev.data === undefined ? 'unavailable' : 'ready',
          ...(prev.data === undefined ? {} : { data: prev.data }),
          error: prev.error ?? { ok: false, code: 'down', message: unavailableText.current, retryable: true },
          refreshing: false,
          updatedAt: prev.updatedAt,
        }));
      },
      onError(code, message) {
        fail(code, message, true);
      },
    });
    if (sub === undefined) {
      fail('unavailable', unavailableText.current, false);
      return;
    }
    subRef.current = sub;
    return () => {
      sub.stop();
      if (subRef.current === sub) subRef.current = undefined;
    };
  }, [api, workspace, visible, attempt, unavailableText]);

  const refresh = (): void => {
    const sub = subRef.current;
    if (sub === undefined || downRef.current) {
      // 没订上或订阅已终结：重试是重新订阅，不是重发 refresh。
      downRef.current = false;
      setAttempt((value) => value + 1);
      return;
    }
    notifyNext.current = true;
    setState((prev) => ({ ...prev, refreshing: true }));
    sub.refresh();
  };
  return { state, refresh };
}

/**
 * 资产页。
 * @param props - 见 {@link AssetSurfaceProps}。
 * @returns 页面。
 */
export function AssetSurface(props: AssetSurfaceProps): ReactElement {
  const { localeSource, settings, visible, onNotify, onOpenInstrument } = props;
  const { t, locale } = useAssetKit(localeSource);
  const prefs = useAssetSettings(settings);
  const rootRef = useRef<HTMLDivElement | null>(null);
  /*
   * `visible` 只说明窗口有没有最小化；tab 切走、面板收起时两个挂载点都传 true。
   * 根元素在不在视口里才是可靠信号 —— 不可见就退订，宿主那边也跟着停轮询。
   */
  const [panelVisible, setPanelVisible] = useState(true);
  useEffect(() => {
    const visibility = observePanelVisibility(() => rootRef.current);
    setPanelVisible(visibility.isVisible());
    const off = visibility.subscribe(setPanelVisible);
    return () => {
      off();
      visibility.dispose();
    };
  }, []);
  const pageVisible = visible && panelVisible;

  const tRef = useRef(t);
  tRef.current = t;
  const notify = (): void => {
    try {
      onNotify?.(tRef.current('asset.notify.refreshed'));
    } catch {
      /* 通知是可选面 */
    }
  };
  const unavailableText = useRef(t('asset.subscriptionUnavailable'));
  unavailableText.current = t('asset.subscriptionUnavailable');
  const { state, refresh } = usePortfolios(
    props.portfolios,
    props.workspace,
    pageVisible,
    unavailableText,
    notify,
  );

  const baseId = useId().replace(/:/g, '');
  const [live, setLive] = useState<{ running: boolean; busy: boolean; error?: string }>({
    running: false,
    busy: false,
  });
  const [liveAttempt, setLiveAttempt] = useState(0);
  const [slice, setSlice] = useState<AssetSlice>('account');
  const [autoSlice, setAutoSlice] = useState<AssetSlice | undefined>(undefined);
  /*
   * `undefined` = 还没选过，落到第一个组合；`null` = 用户把这一侧全收起了。
   * 两者不能合并：同一次挂载里，收起到 0 个之后不该被下一帧数据重新撑开。
   */
  const [expanded, setExpanded] = useState<Record<AssetSlice, string | null | undefined>>({
    account: undefined,
    strategy: undefined,
  });
  // 排序/筛选是**整页**的镜头:切组合、切切片都保持,用户不用重选一次。
  const [positionSort, setPositionSort] = useState<PositionSort>('exposure');
  const [sideFilter, setSideFilter] = useState<PositionSide>('all');
  // 对账是警告:用户关掉或倒计时到点就不再画,同一次挂载里不因为推送再冒出来。
  const [reconHidden, setReconHidden] = useState(false);
  const reconExpiresAt = useRef<number | undefined>(undefined);
  const sliceTouched = useRef(false);
  const sliceSettled = useRef(false);

  const rawViews = state.data?.portfolios ?? NO_VIEWS;
  const marks = usePortfolioMarks(props.quotes, rawViews, pageVisible);
  const views = useMemo(
    () => viewsWithMarks(rawViews, marks.marks, marks.asOf),
    [rawViews, marks],
  );
  const updatedAt = Math.max(state.updatedAt, marks.asOf);
  const loaded = state.data !== undefined;
  const current = sliceViews(views, slice);
  const totals = totalsOf(views, slice);
  const composition = compositionOf(current);
  const concentration = concentrationOf(current, slice === 'account' ? totals.equity : totals.gross);
  const reconRows = prefs.showReconciliation ? reconciliationRowsOf(views) : [];
  const hasRecon = reconRows.length > 0;
  const failures = state.data?.failures ?? NO_FAILURES;
  const chosen = expanded[slice];
  const expandedId = chosen === undefined
    ? current[0]?.id
    : chosen === null
      ? undefined
      : current.find((view) => view.id === chosen)?.id ?? current[0]?.id;

  /*
   * 倒计时是**后台**的:窗口最小化、页面不可见都不暂停,到点就消失;
   * 主动关闭与到点走同一条路。
   */
  if (!hasRecon || reconHidden) {
    reconExpiresAt.current = undefined;
  } else if (reconExpiresAt.current === undefined) {
    reconExpiresAt.current = Date.now() + RECON_TTL_MS;
  }
  const reconDeadline = reconExpiresAt.current;

  /*
   * 打开时落在有数据的切片:账户切片只收非 paper 账户,而多数用户的数据在策略侧。
   * 只决定**一次**——之后哪怕另一侧长出数据,也不在用户看的时候把页面挪走。
   */
  useEffect(() => {
    if (!loaded) {
      sliceSettled.current = false;
      return;
    }
    if (sliceSettled.current) return;
    sliceSettled.current = true;
    if (sliceTouched.current) return;
    const preferred = preferredSliceOf(views, prefs.defaultSlice);
    setSlice(preferred);
    setAutoSlice(preferred === prefs.defaultSlice ? undefined : preferred);
  }, [loaded, views, prefs.defaultSlice]);

  useEffect(() => {
    const api = props.liveSession;
    if (!pageVisible || api === undefined) return;
    let cancelled = false;
    void api.read().then((state) => {
      if (cancelled) return;
      if ('error' in state) {
        setLive((prev) => ({ ...prev, error: tRef.current('asset.live.failed') }));
        return;
      }
      setLive((prev) => ({ ...prev, running: state.running, error: undefined }));
    });
    return () => { cancelled = true; };
  }, [props.liveSession, pageVisible, liveAttempt]);

  const openLive = (): void => {
    const api = props.liveSession;
    if (api === undefined) return;
    setLive((prev) => ({ ...prev, busy: true, error: undefined }));
    void api.open(props.sessionId).then((result) => {
      if (result.ok) {
        setLive({ running: true, busy: false });
        props.onOpenExecutorSession?.();
        return;
      }
      const key = result.code === 'no-live-accounts'
        ? 'asset.live.noAccounts'
        : result.code === 'live-account-busy'
          ? 'asset.live.busy'
          : 'asset.live.failed';
      setLive({ running: false, busy: false, error: tRef.current(key) });
      if (result.retryable) setLiveAttempt((value) => value + 1);
    });
  };

  const chooseSlice = (next: AssetSlice): void => {
    sliceTouched.current = true;
    setAutoSlice(undefined);
    setSlice(next);
  };

  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, id: AssetSlice): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const next: AssetSlice = event.key === 'Home'
      ? 'account'
      : event.key === 'End'
        ? 'strategy'
        : id === 'account' ? 'strategy' : 'account';
    chooseSlice(next);
    document.getElementById(`${baseId}-tab-${next}`)?.focus();
  };

  const tab = (id: AssetSlice): ReactElement => {
    const selected = slice === id;
    const count = loaded ? sliceViews(views, id).length : undefined;
    return (
      <button
        type="button"
        role="tab"
        id={`${baseId}-tab-${id}`}
        aria-selected={selected}
        aria-controls={`${baseId}-panel`}
        tabIndex={selected ? 0 : -1}
        className="dsh-invest-asset-tab"
        onClick={() => { chooseSlice(id); }}
        onKeyDown={(event) => { onTabKeyDown(event, id); }}
      >
        {t(id === 'account' ? 'asset.slice.account' : 'asset.slice.strategy')}
        {count === undefined ? null : <span className="dsh-invest-asset-tab-count">{count}</span>}
      </button>
    );
  };

  /*
   * 刷新中不换文案,否则状态行每隔几秒消失一次、下面的内容跟着跳。
   * 刷新中的反馈是旋转的图标与禁用态。失败时也不再挂着「正在读取」——横幅已经说了。
   */
  const error = state.error;
  const status = loaded || error !== undefined ? undefined : t('asset.loading');

  const emptyAction = (label: string, run: () => void): ReactElement => (
    <button type="button" className="dsh-invest-asset-empty-action" onClick={run}>{label}</button>
  );

  let body: ReactNode;
  if (!loaded) {
    body = (
      <AssetHero
        slice={slice}
        loaded={false}
        totals={totals}
        composition={composition}
        t={t}
      />
    );
  } else if (views.length === 0) {
    body = (
      <EmptyBlock
        title={t('asset.empty')}
        hint={t('asset.emptyHint')}
        action={props.onRestartGuide === undefined
          ? undefined
          : emptyAction(t('asset.emptyAction'), props.onRestartGuide)}
      />
    );
  } else if (current.length === 0) {
    const target: AssetSlice = slice === 'account' ? 'strategy' : 'account';
    body = (
      <EmptyBlock
        title={t(slice === 'account' ? 'asset.empty.accounts.title' : 'asset.empty.strategies.title')}
        hint={t(slice === 'account' ? 'asset.empty.accounts.hint' : 'asset.empty.strategies.hint')}
        action={emptyAction(
          t(target === 'strategy' ? 'asset.empty.showStrategies' : 'asset.empty.showAccounts'),
          () => { chooseSlice(target); },
        )}
      />
    );
  } else {
    body = (
      <>
        <AssetHero
          slice={slice}
          loaded
          totals={totals}
          composition={composition}
          {...(concentration === undefined ? {} : { concentration })}
          t={t}
        />
        {reconDeadline !== undefined ? (
          <Reconciliation
            rows={reconRows}
            showPortfolio={new Set(reconRows.map((row) => row.portfolioId)).size > 1}
            expiresAt={reconDeadline}
            onExpire={() => { setReconHidden(true); }}
            onDismiss={() => { setReconHidden(true); }}
            t={t}
          />
        ) : null}
        <AssetBook
          views={current}
          {...(expandedId === undefined ? {} : { expandedId })}
          onExpand={(id) => {
            setExpanded((old) => ({ ...old, [slice]: expandedId === id ? null : id }));
          }}
          t={t}
          locale={locale}
          sort={positionSort}
          side={sideFilter}
          onSort={setPositionSort}
          onSide={setSideFilter}
          baseId={`${baseId}-${slice}`}
          {...(onOpenInstrument === undefined ? {} : { onOpenInstrument })}
        />
      </>
    );
  }

  return (
    <div
      ref={rootRef}
      className="dsh-invest-asset-root"
      data-density={prefs.density}
      data-locale={locale}
    >
      <header className="dsh-invest-asset-header">
        <h2 className="dsh-invest-asset-title">{t('nav.title')}</h2>
        <div className="dsh-invest-asset-actions">
          {props.liveSession === undefined ? null : (
            <button
              type="button"
              className={`dsh-invest-asset-live-button${live.running ? ' is-running' : ''}`}
              data-testid="asset-live-button"
              data-state={live.running ? 'running' : 'idle'}
              disabled={live.busy}
              onClick={openLive}
            >
              <Play size={12} aria-hidden="true" />
              {live.busy
                ? t('asset.live.opening')
                : live.running ? t('asset.live.running') : t('asset.live.open')}
            </button>
          )}
          <span className="dsh-invest-asset-updated">
            {updatedAt > 0
              ? t('asset.updated', {
                time: sameLocalDay(updatedAt, Date.now())
                  ? formatClock(updatedAt, locale)
                  : formatDateTime(updatedAt, locale),
              })
              : t('asset.neverUpdated')}
          </span>
          <button
            type="button"
            className={`dsh-invest-asset-icon-button${state.refreshing ? ' is-refreshing' : ''}`}
            aria-label={t('asset.refresh')}
            title={t('asset.refresh')}
            disabled={state.refreshing}
            onClick={refresh}
          >
            <RefreshCw size={14} className="dsh-invest-asset-refresh-icon" aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="dsh-invest-asset-tabs" role="tablist" aria-label={t('asset.slices.label')}>
        {tab('account')}
        {tab('strategy')}
      </div>

      {live.error === undefined ? null : (
        <div className="dsh-invest-asset-note" role="status" data-testid="asset-live-error">{live.error}</div>
      )}

      {autoSlice === undefined ? null : (
        <div className="dsh-invest-asset-note" role="status">
          {t(autoSlice === 'strategy' ? 'asset.empty.switchedToStrategy' : 'asset.empty.switchedToAccount')}
        </div>
      )}

      {error === undefined ? null : (
        <ErrorBanner
          error={error}
          stale={loaded}
          t={t}
          onRetry={refresh}
        />
      )}

      <FailureList failures={failures} t={t} />

      <div
        className="dsh-invest-asset-panel"
        id={`${baseId}-panel`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${slice}`}
      >
        {status === undefined ? null : (
          <div className="dsh-invest-asset-status" role="status">{status}</div>
        )}
        {body}
      </div>
    </div>
  );
}
