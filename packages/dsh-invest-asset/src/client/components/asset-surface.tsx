/**
 * 资产页的展示面:页头、切片、hero、告警与组合账目。
 *
 * 数据态约定沿用仓库约定:这是**展示面** —— 还没读到数据也把 hero 画出来,数字位画
 * `—`,并给一句可断言的状态文本;读失败给可重试的横幅,重试点跟着失败点走。
 *
 * 这里不重算组合:账户/策略两种切片由核心派生,本组件只挑选、汇总与格式化。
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
import { RefreshCw } from 'lucide-react';
import {
  createAssetApi,
  type AssetFailure,
  type AssetPortfolio,
  type AssetReadResult,
  type FetchLike,
} from '../api.ts';
import { formatClock } from '../format.ts';
import {
  compositionOf,
  concentrationOf,
  preferredSliceOf,
  reconciliationRowsOf,
  sliceViews,
  totalsOf,
  type AssetSlice,
  type PositionSide,
  type PositionSort,
} from '../model.ts';
import { useAssetKit, type LocaleSource } from '../viewkit.ts';
import { useAssetSettings, type AssetSettingsStore } from '../settings.ts';
import { AssetBook } from './book.tsx';
import { AssetHero } from './hero.tsx';
import { EmptyBlock } from './shared.tsx';
import { ErrorBanner, FailureList, Reconciliation, RECON_TTL_MS } from './warnings.tsx';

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
  /** 点持仓标的名打开核心详情;旧核心没有详情面时不传。 */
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

/** 没有数据时的稳定空数组:effect 依赖它,不能每次渲染都给新身份。 */
const NO_VIEWS: readonly AssetPortfolio[] = [];

/** 同上,给 failures 用。 */
const NO_FAILURES: readonly AssetFailure[] = [];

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

  const baseId = useId().replace(/:/g, '');
  const [slice, setSlice] = useState<AssetSlice>('account');
  const [autoSlice, setAutoSlice] = useState<AssetSlice | undefined>(undefined);
  const [expanded, setExpanded] = useState<Record<AssetSlice, string | undefined>>({
    account: undefined,
    strategy: undefined,
  });
  // 排序/筛选是**整页**的镜头:切组合、切切片都保持,用户不用重选一次。
  const [positionSort, setPositionSort] = useState<PositionSort>('exposure');
  const [sideFilter, setSideFilter] = useState<PositionSide>('all');
  // 对账是警告:用户关掉或倒计时到点就不再画,同一次挂载里不因为轮询再冒出来。
  const [reconHidden, setReconHidden] = useState(false);
  const reconExpiresAt = useRef<number | undefined>(undefined);
  const sliceTouched = useRef(false);
  const sliceSettled = useRef(false);

  const views = state.data?.portfolios ?? NO_VIEWS;
  const loaded = state.data !== undefined;
  const current = sliceViews(views, slice);
  const totals = totalsOf(views, slice);
  const composition = compositionOf(current);
  const concentration = concentrationOf(current, slice === 'account' ? totals.equity : totals.gross);
  const reconRows = prefs.showReconciliation ? reconciliationRowsOf(views) : [];
  const hasRecon = reconRows.length > 0;
  const failures = state.data?.failures ?? NO_FAILURES;
  const expandedId = current.find((view) => view.id === expanded[slice])?.id ?? current[0]?.id;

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
   * 轮询每 5 秒一次:刷新中不换文案,否则状态行每隔几秒消失一次、下面的内容跟着跳。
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
          onExpand={(id) => { setExpanded((old) => ({ ...old, [slice]: id })); }}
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
      className="dsh-invest-asset-root"
      data-density={prefs.density}
      data-locale={locale}
    >
      <header className="dsh-invest-asset-header">
        <h2 className="dsh-invest-asset-title">{t('nav.title')}</h2>
        <div className="dsh-invest-asset-actions">
          <span
            className="dsh-invest-asset-updated"
            title={t('asset.autoHint', { sec: prefs.refreshSec })}
          >
            {state.updatedAt > 0
              ? t('asset.updated', { time: formatClock(state.updatedAt, locale) })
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
