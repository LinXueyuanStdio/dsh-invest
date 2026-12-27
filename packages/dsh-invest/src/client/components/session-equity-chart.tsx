/**
 * Executor Session 页的账户市值曲线卡。
 *
 * 数据由 host 采样(`GET /executor-sessions/:id/equity`),组件只负责把序列画成 SVG。
 * 不拿成交重算权益:入金/出金、资金费率与手续费都会让成交重放和真实权益对不上。
 *
 * 视口用绝对时间保存:轮询追加新点时只有贴着右缘才跟随;拖到最左缘时向宿主
 * 要一页更早的历史。缩放、拖动与悬停都由这里处理,绘图部分在 `session-equity-plot`。
 *
 * @module dsh-invest/client/components/session-equity-chart
 */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from 'react';
import { ChevronDown, Maximize2 } from 'lucide-react';
import { Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import type { EquityPoint, ExecutorSessionStatus } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import {
  clampEquityDomain,
  equityTimeDomain,
  nextEquityViewport,
  panEquityDomain,
  shouldLoadOlder,
  zoomEquityDomain,
  type EquityGuide,
  type EquityTimeDomain,
} from '../chart/equity-chart.ts';
import { comparableSlices, money } from 'dsh-invest-executor-session-ui';
import { formatPct, pnlTone } from '../trading-format.ts';
import { SessionEquityPlot } from './session-equity-plot.tsx';

/** 账户下拉的一行。 */
export interface EquityAccountOption {
  readonly accountId: string;
  readonly currency: string | null;
  readonly label: string;
  /** 会话出生时的起始资金；有它就在图上画「初始资金」并用它算收益率。 */
  readonly initialCash?: number;
  /** 这个账户已付的手续费；回本线 = 起始资金 + 手续费。 */
  readonly fees?: number;
}

/** 卡片入参。 */
export interface ExecutorSessionEquityChartProps {
  readonly t: Translate;
  readonly points: readonly EquityPoint[];
  /** 会话里的账户；多于一个时才画账户下拉。 */
  readonly accounts?: readonly EquityAccountOption[];
  /** 选中的账户；省略 = 全部。 */
  readonly account?: string;
  onAccountChange?(accountId: string): void;
  readonly loading?: boolean;
  /** 正在从历史文件回填更早的点;只影响标题行的状态,不挡已画出的曲线。 */
  readonly backfilling?: boolean;
  /** 更早的历史还没取完;图表拖到最左缘时求下一页。 */
  readonly hasOlder?: boolean;
  readonly onLoadOlder?: () => void;
  readonly error?: string;
  /** 读取失败时的重试入口;缺省不画按钮。 */
  readonly onRetry?: () => void;
  /**
   * 初始资金:图上画一条横线,回答「现在相对起点赚了还是亏了」。
   * 缺失时整条参考线不画,不拿 0 或 10_000 冒充。
   */
  readonly startingEquity?: number;
  /** 已付手续费;回本线 = 初始资金 + 手续费。缺省只画初始资金线。 */
  readonly fees?: number;
  /** 执行会话状态；用来区分「实时 / 待更新 / 已停止」。 */
  readonly status?: ExecutorSessionStatus;
}

const NO_POINTS: readonly EquityPoint[] = [];

/** 时间范围。 */
type EquityRange = 'all' | '1d' | '1w' | '1m';

const RANGES: readonly { readonly id: EquityRange; readonly label: string; readonly ms?: number }[] = [
  { id: '1d', label: 'trading.session.equity.range.1d', ms: 86_400_000 },
  { id: '1w', label: 'trading.session.equity.range.1w', ms: 7 * 86_400_000 },
  { id: '1m', label: 'trading.session.equity.range.1m', ms: 30 * 86_400_000 },
  { id: 'all', label: 'trading.session.equity.range.all' },
];

/** 对账/成交之后超过这么久没有新点，就不再标「实时」。 */
const STALE_AFTER_MS = 15 * 60_000;

/** 拖动开始时的视口；`moved` 超过一个像素阈才算拖动。 */
interface DragState {
  readonly startX: number;
  readonly startDomain: EquityTimeDomain;
  moved: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function rangeOf(points: readonly EquityPoint[], range: EquityRange): readonly EquityPoint[] {
  if (range === 'all' || points.length === 0) return points;
  const latest = points[points.length - 1]!.at;
  const span = RANGES.find((entry) => entry.id === range)?.ms ?? 0;
  return points.filter((point) => point.at >= latest - span);
}

function sumOf(values: readonly (number | undefined)[]): number | undefined {
  if (values.length === 0 || values.some((value) => value === undefined)) return undefined;
  return values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
}

/**
 * 账户市值。
 * @param props - 见 {@link ExecutorSessionEquityChartProps}。
 * @returns 一张卡片;数据不足/不可用时画可断言的说明。
 */
export function ExecutorSessionEquityChart({ t, points: sourcePoints, accounts, account, onAccountChange, loading, backfilling, hasOlder, onLoadOlder, error, onRetry, startingEquity, fees, status }: ExecutorSessionEquityChartProps): ReactElement {
  const [range, setRange] = useState<EquityRange>('all');
  const [rangeOpen, setRangeOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  /** 「实时 / 待更新」要有自己的节拍：没有新事件时订阅不会推帧，卡片就不重渲染。 */
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [viewport, setViewport] = useState<EquityTimeDomain | undefined>(undefined);
  const [hoverIndex, setHoverIndex] = useState<number | undefined>(undefined);
  const [size, setSize] = useState({ width: 600, height: 196 });
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | undefined>(undefined);
  const lastOlderAtRef = useRef(0);
  const wheelRef = useRef<(event: WheelEvent) => void>(() => undefined);
  const hasOlderRef = useRef(hasOlder);
  hasOlderRef.current = hasOlder;
  const onLoadOlderRef = useRef(onLoadOlder);
  onLoadOlderRef.current = onLoadOlder;

  /* 选定账户的出生事实；全部账户时取合计，缺任何一个就不猜。 */
  const selectedAccounts = useMemo(
    () => account === undefined || account === '' ? accounts ?? [] : (accounts ?? []).filter((entry) => entry.accountId === account),
    [accounts, account],
  );
  const incomparable = selectedAccounts.length > 1 && !comparableSlices(selectedAccounts);
  const currency = incomparable ? '' : selectedAccounts[0]?.currency ?? '';
  const points = incomparable ? NO_POINTS : sourcePoints;
  const formatAmount = (value: number | undefined) => money(t, value);

  const sortedPoints = useMemo(
    () => [...points]
      .filter((point) => Number.isFinite(point.at) && Number.isFinite(point.equity))
      .sort((left, right) => left.at - right.at),
    [points],
  );
  const visiblePoints = useMemo(() => rangeOf(sortedPoints, range), [sortedPoints, range]);
  const dataDomain = useMemo(() => equityTimeDomain(visiblePoints), [visiblePoints]);
  const domain = dataDomain === undefined
    ? undefined
    : viewport === undefined ? dataDomain : clampEquityDomain(viewport, dataDomain);

  const latest = points[points.length - 1];
  const first = visiblePoints[0];
  const delta = first === undefined || latest === undefined ? undefined : latest.equity - first.equity;
  const deltaPct = first === undefined || first.equity === 0 || delta === undefined ? undefined : (delta / first.equity) * 100;
  const drawable = visiblePoints.length >= 2;

  const accountInitialCash = sumOf(selectedAccounts.map((entry) => entry.initialCash));
  const accountFees = sumOf(selectedAccounts.map((entry) => entry.fees ?? 0));
  const baseEquity = accountInitialCash ?? startingEquity;
  const paidFees = accountFees ?? fees;
  /** 没有出生资金时用「区间起点」当基线：这是可读的事实，不拿 0 冒充。 */
  const baseline = baseEquity ?? first?.equity;

  const guides: EquityGuide[] = (() => {
    if (incomparable || baseline === undefined || !Number.isFinite(baseline)) return [];
    const items: EquityGuide[] = [{
      price: baseline,
      label: baseEquity === undefined
        ? t('trading.session.equity.rangeStart', { value: formatAmount(baseline) })
        : t('trading.session.equity.startingLine', { value: formatAmount(baseline) }),
      color: '#8b949e',
    }];
    if (paidFees !== undefined && Number.isFinite(paidFees) && paidFees > 0) {
      items.push({
        price: baseline + paidFees,
        label: t('trading.session.equity.breakEven', { value: formatAmount(baseline + paidFees) }),
        color: '#2da44e',
      });
    }
    return items;
  })();

  /*
   * 错误/不可用/首次加载时画布不在树里。canvas 的尺寸测量和滚轮监听要跟着它
   * 一起拆装，否则会挂在一个已经卸载的节点上。
   */
  const showPlot = drawable && error === undefined && !(loading === true && points.length === 0);

  /* 数据换了（轮询追加、回填更早、切时间范围）：视口按贴边规则决定是否跟随。 */
  const previousDataRef = useRef<EquityTimeDomain | undefined>(undefined);
  useEffect(() => {
    const previous = previousDataRef.current;
    previousDataRef.current = dataDomain;
    if (dataDomain === undefined) {
      setViewport(undefined);
      return;
    }
    if (previous === undefined) return;
    if (previous.from === dataDomain.from && previous.to === dataDomain.to) return;
    setHoverIndex(undefined);
    setViewport((current) => {
      if (current === undefined) return undefined;
      const next = nextEquityViewport(current, previous, dataDomain);
      return next === undefined ? undefined : clampEquityDomain(next, dataDomain);
    });
  }, [dataDomain]);

  /* 量画布尺寸；jsdom 里没有布局，保留默认值。 */
  useEffect(() => {
    const element = canvasRef.current;
    if (element === null) return undefined;
    let disposed = false;
    const applySize = (width: number, height: number): void => {
      if (disposed || !(width > 0) || !(height > 0)) return;
      setSize((previous) => Math.abs(previous.width - width) < 0.5 && Math.abs(previous.height - height) < 0.5
        ? previous
        : { width, height });
    };
    const measure = (): void => {
      const rect = element.getBoundingClientRect();
      applySize(rect.width, rect.height);
    };
    measure();
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (rect !== undefined) applySize(rect.width, rect.height);
      });
      observer.observe(element);
      return () => {
        disposed = true;
        observer.disconnect();
      };
    }
    window.addEventListener('resize', measure);
    return () => {
      disposed = true;
      window.removeEventListener('resize', measure);
    };
  }, [showPlot]);

  const requestOlder = (nextDomain: EquityTimeDomain): void => {
    if (hasOlderRef.current !== true || dataDomain === undefined) return;
    if (!shouldLoadOlder(nextDomain, dataDomain)) return;
    const now = Date.now();
    if (now - lastOlderAtRef.current < 400) return;
    lastOlderAtRef.current = now;
    onLoadOlderRef.current?.();
  };

  /* 滚轮缩放：用原生监听才能 preventDefault，避免整页滚动。 */
  wheelRef.current = (event: WheelEvent): void => {
    if (dataDomain === undefined || domain === undefined) return;
    event.preventDefault();
    const rect = canvasRef.current?.getBoundingClientRect();
    const x = clamp(event.clientX - (rect?.left ?? 0), 0, size.width);
    const ratio = size.width > 0 ? x / size.width : 0.5;
    const factor = Math.exp(clamp(event.deltaY, -240, 240) * 0.0015);
    const next = zoomEquityDomain(domain, ratio, factor, dataDomain);
    setViewport(next);
    setHoverIndex(undefined);
    requestOlder(next);
  };

  useEffect(() => {
    const element = canvasRef.current;
    if (element === null || !showPlot) return undefined;
    const listener = (event: WheelEvent): void => { wheelRef.current(event); };
    element.addEventListener('wheel', listener, { passive: false });
    return () => { element.removeEventListener('wheel', listener); };
  }, [showPlot]);

  useEffect(() => {
    if (status !== 'running') return undefined;
    const timer = setInterval(() => { setNowTick(Date.now()); }, 60_000);
    return () => { clearInterval(timer); };
  }, [status]);
  const stale = status === 'running' && latest !== undefined && nowTick - latest.at > STALE_AFTER_MS;
  const liveState = status === undefined
    ? undefined
    : status === 'failed' ? 'failed'
      : status === 'created' ? 'created'
        : status === 'stopped' ? 'stopped'
          : stale ? 'stale' : 'live';
  const statusKey = liveState === undefined ? undefined : `trading.session.equity.status.${liveState}`;

  const high = visiblePoints.length === 0 ? undefined : Math.max(...visiblePoints.map((point) => point.equity));
  const low = visiblePoints.length === 0 ? undefined : Math.min(...visiblePoints.map((point) => point.equity));
  const accountLabel = account === undefined || account === ''
    ? t('trading.session.equity.allAccounts')
    : (accounts ?? []).find((entry) => entry.accountId === account)?.label ?? account;
  const locale: 'zh' | 'en' = t.locale === 'zh' ? 'zh' : 'en';

  const pointerX = (clientX: number): number => {
    const rect = canvasRef.current?.getBoundingClientRect();
    return clamp(clientX - (rect?.left ?? 0), 0, size.width);
  };

  const nearestIndex = (x: number): number | undefined => {
    if (domain === undefined || visiblePoints.length === 0) return undefined;
    const ratio = size.width > 0 ? clamp(x / size.width, 0, 1) : 0.5;
    const time = domain.from + ratio * (domain.to - domain.from);
    let best: number | undefined;
    let distance = Number.POSITIVE_INFINITY;
    for (let index = 0; index < visiblePoints.length; index += 1) {
      const point = visiblePoints[index]!;
      if (point.at < domain.from || point.at > domain.to) continue;
      const gap = Math.abs(point.at - time);
      if (gap < distance) {
        best = index;
        distance = gap;
      }
    }
    return best;
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== undefined && event.button !== 0) return;
    if (domain === undefined) return;
    dragRef.current = { startX: event.clientX, startDomain: domain, moved: false };
    setViewport(domain);
    const pointed = nearestIndex(pointerX(event.clientX));
    if (pointed !== undefined) setHoverIndex(pointed);
    try { (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId); } catch { /* jsdom 没有指针捕获 */ }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (domain === undefined || dataDomain === undefined) return;
    const dragging = dragRef.current;
    if (dragging !== undefined) {
      const dx = event.clientX - dragging.startX;
      if (Math.abs(dx) > 2) dragging.moved = true;
      if (dragging.moved) {
        const span = dragging.startDomain.to - dragging.startDomain.from;
        const shift = -(dx / Math.max(1, size.width)) * span;
        setViewport(panEquityDomain(dragging.startDomain, shift, dataDomain));
        setHoverIndex(undefined);
        return;
      }
    }
    setHoverIndex(nearestIndex(pointerX(event.clientX)));
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const dragging = dragRef.current;
    dragRef.current = undefined;
    if (dragging === undefined) return;
    try { (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId); } catch { /* 已释放 */ }
    if (!dragging.moved || dataDomain === undefined) return;
    const dx = event.clientX - dragging.startX;
    const span = dragging.startDomain.to - dragging.startDomain.from;
    const shift = -(dx / Math.max(1, size.width)) * span;
    const next = panEquityDomain(dragging.startDomain, shift, dataDomain);
    setViewport(next);
    requestOlder(next);
  };

  const handlePointerLeave = (): void => {
    if (dragRef.current === undefined) setHoverIndex(undefined);
  };

  const fitToAll = (): void => {
    setViewport(undefined);
    setHoverIndex(undefined);
  };

  const selectRange = (next: EquityRange): void => {
    setRangeOpen(false);
    setRange(next);
    fitToAll();
  };
  const rangeLabel = t(RANGES.find(entry => entry.id === range)!.label);

  return (
    <section className="dsh-invest-session-card dsh-invest-session-equity" data-testid="session-equity">
      <header className="dsh-invest-session-equity-head" data-multiple={(accounts?.length ?? 0) > 1}>
        <div className="dsh-invest-session-equity-heading">
          <h3 aria-label={t('trading.session.equity.title')}>
            <span>{t('trading.session.equity.title')}</span>
            {locale === 'en' ? <span className="dsh-invest-session-equity-short">{t('trading.account.equity')}</span> : null}
          </h3>
          {statusKey === undefined ? null : (
            <span className="dsh-invest-session-equity-status" data-state={liveState} data-testid="session-equity-status" role="img" title={t(statusKey)} aria-label={t(statusKey)}>
              <i aria-hidden="true" />
              <span>{t(statusKey)}</span>
            </span>
          )}
          {backfilling === true ? (
            <span className="dsh-invest-session-equity-backfill" role="status">{t('trading.session.equity.backfilling')}</span>
          ) : null}
        </div>
        {accounts === undefined || accounts.length <= 1 ? null : (
          <Menu
            className="dsh-invest-session-equity-account-menu"
            open={accountOpen}
            portal
            align="end"
            selection="fill"
            selectedId={account === undefined || account === '' ? 'all' : account}
            items={[
              { id: 'all', label: t('trading.session.equity.allAccounts') },
              ...accounts.map((entry) => ({ id: entry.accountId, label: entry.currency ? `${entry.label} · ${entry.currency}` : entry.label })),
            ]}
            onSelect={(id) => {
              setAccountOpen(false);
              onAccountChange?.(id === 'all' ? '' : id);
            }}
            onClose={() => { setAccountOpen(false); }}
            anchor={(
              <button
                type="button"
                className="dsh-invest-session-equity-account"
                data-testid="session-equity-account"
                title={accountLabel}
                aria-haspopup="menu"
                aria-expanded={accountOpen}
                onClick={() => { setAccountOpen((value) => !value); }}
              >
                <span>{accountLabel}</span>
                <ChevronDown size={12} aria-hidden="true" />
              </button>
            )}
          />
        )}
        <div className="dsh-invest-session-equity-tools">
          <div className="dsh-invest-session-equity-range" role="group" aria-label={t('trading.session.equity.range.label')}>
            {RANGES.map((entry) => (
              <button
                key={entry.id}
                type="button"
                data-active={range === entry.id ? 'true' : undefined}
                data-testid={`session-equity-range-${entry.id}`}
                aria-pressed={range === entry.id}
                onClick={() => selectRange(entry.id)}
              >
                {t(entry.label)}
              </button>
            ))}
          </div>
          <div className="dsh-invest-session-equity-range-menu">
            <Menu
              open={rangeOpen}
              portal
              align="end"
              selection="fill"
              selectedId={range}
              items={RANGES.map(entry => ({ id: entry.id, label: t(entry.label) }))}
              onSelect={id => {
                const next = RANGES.find(entry => entry.id === id);
                if (next) selectRange(next.id);
              }}
              onClose={() => setRangeOpen(false)}
              anchor={(
                <button
                  type="button"
                  className="dsh-invest-session-equity-account"
                  data-testid="session-equity-range-menu"
                  aria-label={`${t('trading.session.equity.range.label')} · ${rangeLabel}`}
                  aria-haspopup="menu"
                  aria-expanded={rangeOpen}
                  onClick={() => setRangeOpen(value => !value)}
                >
                  <span>{rangeLabel}</span>
                  <ChevronDown size={12} aria-hidden="true" />
                </button>
              )}
            />
          </div>
          <button
            type="button"
            className="dsh-invest-session-equity-fit"
            data-testid="session-equity-fit"
            title={t('trading.session.equity.fit')}
            aria-label={t('trading.session.equity.fit')}
            onClick={fitToAll}
          >
            <Maximize2 size={14} aria-hidden="true" />
          </button>
        </div>
      </header>

      {incomparable ? null : (
        <div className="dsh-invest-session-equity-hero" data-testid="session-equity-hero">
          <strong className="dsh-invest-session-equity-latest">
            {formatAmount(latest?.equity)}
            {currency && latest !== undefined ? <small> {currency}</small> : null}
          </strong>
          {delta === undefined ? null : (
            <span className="dsh-invest-session-equity-delta" data-tone={pnlTone(delta)}>
              {delta > 0 ? '+' : ''}{formatAmount(delta)}
              <small>{formatPct(deltaPct)}</small>
            </span>
          )}
        </div>
      )}

      {error !== undefined ? (
        <div className="dsh-invest-session-files-error">
          <p className="dsh-invest-trade-muted" role="alert">{t('trading.session.equity.error', { message: error })}</p>
          {onRetry === undefined ? null : <button type="button" data-testid="session-equity-retry" onClick={onRetry}>{t('trading.files.retry')}</button>}
        </div>
      ) : incomparable ? (
        <div className="dsh-invest-session-equity-notice">{t('trading.session.equity.selectAccount')}</div>
      ) : loading === true && points.length === 0 ? (
        <p className="dsh-invest-trade-muted" role="status">{t('trading.session.equity.loading')}</p>
      ) : !drawable ? (
        <div className="dsh-invest-session-equity-notice">
          <span>{range === 'all' || points.length < 2 ? t('trading.session.equity.empty') : t('trading.session.equity.emptyRange')}</span>
          {range === 'all' || points.length < 2 ? null : (
            <button type="button" onClick={() => selectRange('all')}>{t('trading.session.equity.range.all')}</button>
          )}
        </div>
      ) : (
        <div className="dsh-invest-session-equity-plot">
          <div
            ref={canvasRef}
            className="dsh-invest-session-equity-canvas"
            data-testid="session-equity-canvas"
            data-domain-from={domain?.from}
            data-domain-to={domain?.to}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            onPointerLeave={handlePointerLeave}
            onDoubleClick={fitToAll}
          >
            {domain === undefined ? null : (
              <SessionEquityPlot
                points={visiblePoints}
                domain={domain}
                guides={guides}
                width={size.width}
                height={size.height}
                locale={locale}
                currency={currency}
                formatAmount={formatAmount}
                tone={pnlTone(delta ?? 0)}
                {...(first === undefined ? {} : { percentBase: first.equity })}
                {...(hoverIndex === undefined ? {} : { hoverIndex })}
                label={[t('trading.session.equity.title'), currency].filter(Boolean).join(' · ')}
              />
            )}
          </div>
        </div>
      )}

      {baseEquity === undefined || guides.length === 0 ? null : (
        <div className="dsh-invest-session-equity-legend" data-testid="session-equity-guides">
          {guides.map((guide) => (
            <span key={guide.label}>
              <i style={{ background: guide.color }} aria-hidden="true" />
              {guide.label}
            </span>
          ))}
        </div>
      )}

      {latest === undefined ? null : (
        <div className="dsh-invest-session-equity-stats" data-testid="session-equity-stats">
          <div className="dsh-invest-session-equity-stat">
            <span>{baseEquity === undefined ? t('trading.session.equity.rangeStartLabel') : t('trading.session.equity.startingLineLabel')}</span>
            <b>{formatAmount(baseline)}</b>
          </div>
          <div className="dsh-invest-session-equity-stat">
            <span>{t('trading.session.equity.cash')}</span>
            <b>{formatAmount(latest.cash)}</b>
          </div>
          <div className="dsh-invest-session-equity-stat">
            <span>{t('trading.session.equity.positions')}</span>
            <b>{formatAmount(latest.positionsValue)}</b>
          </div>
          <div className="dsh-invest-session-equity-stat">
            <span>{t('trading.session.equity.rangeExtremes')}</span>
            <b>{formatAmount(high)} / {formatAmount(low)}</b>
          </div>
        </div>
      )}
    </section>
  );
}
