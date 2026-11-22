import type { ClockView, ExecutorSessionView } from 'dsh-invest-executor-api';
import { useEffect, useId, useRef, useState, type ComponentType, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { dateLocale, LOCAL_TRANSLATE, money, type Translate } from './i18n.ts';
import type { TradeAccountStat } from './TradeView.tsx';

/** 圆环几何:与宿主 ContextMeter 同一口径(14px viewBox、2px 描边)。 */
const RING_RADIUS = 5.5;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** 图标从核心注入(lucide),展示包不绑定具体图标库。 */
export interface SessionFootIconProps {
  readonly size?: number;
}
export interface SessionFootIcons {
  readonly gauge: ComponentType<SessionFootIconProps>;
  readonly clock: ComponentType<SessionFootIconProps>;
  readonly trend: ComponentType<SessionFootIconProps>;
}

export interface SessionStatusLineProps {
  readonly t?: Translate;
  readonly view: ExecutorSessionView;
  readonly tradeStats?: Readonly<Record<string, TradeAccountStat>>;
  /** 倒计时的时钟源;缺省 Date.now。 */
  now?: () => number;
  readonly icons?: SessionFootIcons;
}

type FootDetail = 'counts' | 'clock' | 'pnl' | 'exposure';
type Tone = 'flat' | 'up' | 'down';

interface TurnStat {
  readonly turn: string;
  steps: number;
  start: number;
  end?: number;
}

interface AccountRow {
  readonly accountId: string;
  readonly label: string;
  readonly equity?: number;
  readonly pnl?: number;
  readonly rate?: number;
  readonly positions?: number;
  readonly ratio?: number;
}

function scalar(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function objectOf(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};
}

function number(value: string | number | null | undefined): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function sumOf(values: readonly (number | undefined)[]): number | undefined {
  const finite = values.filter((value): value is number => value !== undefined);
  return finite.length === 0 ? undefined : finite.reduce((sum, value) => sum + value, 0);
}

function turnsOf(view: ExecutorSessionView): readonly TurnStat[] {
  const turns = new Map<string, TurnStat>();
  const ensure = (key: string, time: number): TurnStat => {
    const existing = turns.get(key);
    if (existing !== undefined) {
      existing.start = Math.min(existing.start, time);
      return existing;
    }
    const created: TurnStat = { turn: key, steps: 0, start: time };
    turns.set(key, created);
    return created;
  };
  for (const event of view.activity ?? []) {
    const data = objectOf(event.data);
    const turn = scalar(data['turn']);
    if (event.type === 'turn/start') ensure(turn === '' ? String(turns.size + 1) : turn, event.time);
    else if (event.type === 'step/start') {
      const stat = ensure(turn === '' ? '0' : turn, event.time);
      stat.steps += 1;
    } else if (event.type === 'turn/end' && turn !== '') {
      const stat = turns.get(turn);
      if (stat !== undefined) stat.end = event.time;
    }
  }
  return [...turns.values()];
}

function totalsOf(view: ExecutorSessionView, tradeStats: SessionStatusLineProps['tradeStats']): {
  readonly equity?: number;
  readonly pnl?: number;
  readonly rate?: number;
  readonly starting?: number;
  readonly positions?: number;
  readonly exposurePercent?: number;
  readonly currency?: string;
} {
  const stats = Object.values(tradeStats ?? {});
  let equity: number | undefined;
  let pnl: number | undefined;
  let positions: number | undefined;
  let starting: number | undefined;
  if (stats.length > 0) {
    equity = sumOf(stats.map((stat) => stat.equity));
    pnl = sumOf(stats.map((stat) => stat.pnl));
    positions = sumOf(stats.map((stat) => stat.positionsValue));
    starting = sumOf(stats.map((stat) => stat.startingEquity ?? (stat.equity - stat.pnl)));
  } else {
    equity = number(view.portfolio.equity);
    pnl = number(view.portfolio.unrealizedPnl);
    positions = number(view.portfolio.exposure);
    starting = equity !== undefined && pnl !== undefined ? equity - pnl : undefined;
  }
  const rate = pnl !== undefined && starting !== undefined && starting > 0 ? (pnl / starting) * 100 : undefined;
  const exposurePercent = positions !== undefined && equity !== undefined && equity > 0
    ? Math.min(100, Math.max(0, (positions / equity) * 100))
    : undefined;
  const currency = view.portfolio.currency === '' || view.portfolio.currency === 'mixed' ? undefined : view.portfolio.currency;
  return {
    ...(equity === undefined ? {} : { equity }),
    ...(pnl === undefined ? {} : { pnl }),
    ...(rate === undefined ? {} : { rate }),
    ...(starting === undefined ? {} : { starting }),
    ...(positions === undefined ? {} : { positions }),
    ...(exposurePercent === undefined ? {} : { exposurePercent }),
    ...(currency === undefined ? {} : { currency }),
  };
}

function accountRowsOf(view: ExecutorSessionView, tradeStats: SessionStatusLineProps['tradeStats']): readonly AccountRow[] {
  return Object.entries(tradeStats ?? {}).map(([accountId, stat]) => {
    const account = view.accounts.find((entry) => entry.accountId === accountId);
    const starting = stat.startingEquity ?? (stat.equity - stat.pnl);
    return {
      accountId,
      label: account?.label ?? accountId,
      equity: stat.equity,
      pnl: stat.pnl,
      ...(starting > 0 ? { rate: (stat.pnl / starting) * 100 } : {}),
      positions: stat.positionsValue,
      ...(stat.equity > 0 ? { ratio: (stat.positionsValue / stat.equity) * 100 } : {}),
    };
  });
}

function countdownOf(clock: ClockView, now: number): number | undefined {
  if (clock.status !== 'running' || clock.nextAt === null) return undefined;
  return Math.max(0, clock.nextAt - now);
}

function clockText(ms: number | undefined): string {
  if (ms === undefined) return '—';
  const total = Math.ceil(ms / 1_000);
  const hours = Math.floor(total / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  const seconds = total % 60;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

function formatTime(t: Translate, ms: number | null): string {
  if (ms === null) return '—';
  return new Date(ms).toLocaleTimeString(dateLocale(t), { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatDuration(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return '—';
  const total = Math.round(ms / 1_000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function signedPercent(value: number | undefined): string {
  if (value === undefined) return '—';
  return `${value > 0 ? '+' : value < 0 ? '-' : ''}${Math.abs(value).toFixed(2)}%`;
}

function signedMoney(t: Translate, value: number | undefined, currency?: string): string {
  if (value === undefined) return '—';
  return `${value > 0 ? '+' : ''}${money(t, value)}${currency === undefined ? '' : ` ${currency}`}`;
}

function toneOf(value: number | undefined): Tone {
  if (value === undefined || value === 0) return 'flat';
  return value > 0 ? 'up' : 'down';
}

function useNow(now?: () => number): number {
  const [value, setValue] = useState(() => now?.() ?? Date.now());
  const source = useRef(now);
  useEffect(() => { source.current = now; }, [now]);
  useEffect(() => {
    const timer = setInterval(() => { setValue(source.current?.() ?? Date.now()); }, 1_000);
    return () => { clearInterval(timer); };
  }, []);
  return value;
}

function scheduleText(t: Translate, kind: ClockView['scheduleKind']): string {
  if (kind === 'every') return t('executor.foot.detail.clockEvery');
  if (kind === 'cron') return t('executor.foot.detail.clockCron');
  if (kind === 'rrule') return t('executor.foot.detail.clockRrule');
  return t('executor.foot.detail.clockNone');
}

function causeText(t: Translate, cause: ClockView['lastCause']): string {
  if (cause === 'schedule') return t('executor.foot.detail.causeSchedule');
  if (cause === 'bar') return t('executor.foot.detail.causeBar');
  if (cause === 'restart') return t('executor.foot.detail.causeRestart');
  if (cause === 'manual') return t('executor.foot.detail.causeManual');
  return '—';
}

function detailTitle(t: Translate, detail: FootDetail): string {
  if (detail === 'counts') return t('executor.foot.dialog.countsTitle');
  if (detail === 'clock') return t('executor.foot.dialog.clockTitle');
  if (detail === 'pnl') return t('executor.foot.dialog.pnlTitle');
  return t('executor.foot.dialog.exposureTitle');
}

interface FootStatProps {
  readonly t: Translate;
  readonly kind: FootDetail;
  readonly className: string;
  readonly label: string;
  readonly children: ReactNode;
  readonly panel: ReactNode;
}

/**
 * 一个统计位的锚点触发器 + 弹层。
 *
 * 弹层不用居中 Modal:它 portal 到 body,用 CSS anchor positioning 贴在按钮上方
 * (与宿主 StatsPills / ContextMeter 的做法一致),点到别处或按 Escape 关闭。
 */
function FootStat({ t, kind, className, label, children, panel }: FootStatProps): ReactElement {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const anchorName = `--dsh-invest-foot-${useId().replaceAll(':', '')}`;
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (target instanceof Node
        && triggerRef.current?.contains(target) !== true
        && panelRef.current?.contains(target) !== true) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open]);
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`dsh-invest-executor-session-foot-item${className === '' ? '' : ` ${className}`}`}
        style={{ anchorName } as CSSProperties}
        data-foot={kind}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen((value) => !value)}
      >
        {children}
      </button>
      {open ? createPortal(
        <div
          ref={panelRef}
          className="dsh-invest-executor-session-foot-panel dsh-invest-executor-session-foot-dialog"
          role="dialog"
          aria-label={label}
          style={{ positionAnchor: anchorName } as CSSProperties}
        >
          <div className="dsh-invest-executor-session-foot-panel-head">
            <b>{detailTitle(t, kind)}</b>
            <button
              type="button"
              className="dsh-invest-executor-session-foot-panel-close"
              aria-label={t('close')}
              onClick={() => setOpen(false)}
            >
              ×
            </button>
          </div>
          {panel}
        </div>,
        document.body,
      ) : null}
    </>
  );
}

export function SessionStatusLine({ t = LOCAL_TRANSLATE, view, tradeStats, now, icons }: SessionStatusLineProps): ReactElement {
  const clockNow = useNow(now);
  const turns = turnsOf(view);
  const steps = turns.reduce((sum, turn) => sum + turn.steps, 0);
  const totals = totalsOf(view, tradeStats);
  const rows = accountRowsOf(view, tradeStats);
  const remaining = countdownOf(view.clock, clockNow);
  const countdown = remaining === undefined ? '—' : clockText(remaining);
  const amount = signedMoney(t, totals.pnl, totals.currency);
  const rate = signedPercent(totals.rate);
  const percent = totals.exposurePercent === undefined ? '—' : `${totals.exposurePercent.toFixed(0)}%`;
  const tone = toneOf(totals.pnl);
  const cash = totals.equity !== undefined && totals.positions !== undefined ? totals.equity - totals.positions : undefined;
  const toneClass = tone === 'flat' ? '' : `dsh-invest-executor-session-foot-${tone}`;

  return (
    <div className="dsh-invest-executor-session-foot" data-session-foot role="group" aria-label={t('executor.foot.aria')}>
      <FootStat
        t={t}
        kind="counts"
        className=""
        label={t('executor.foot.counts', { turns: turns.length, steps })}
        panel={(
          <div className="dsh-invest-executor-session-foot-dialog-body">
            <div className="dsh-invest-executor-session-foot-dialog-summary">{t('executor.foot.counts', { turns: turns.length, steps })}</div>
            {turns.length === 0 ? (
              <p className="dsh-invest-executor-session-foot-dialog-muted">{t('executor.foot.detail.noTurns')}</p>
            ) : (
              <div className="dsh-invest-executor-session-foot-dialog-list">
                {turns.map((turn) => (
                  <div key={turn.turn} className="dsh-invest-executor-session-foot-dialog-turn">
                    <span className="dsh-invest-executor-session-foot-dialog-turn-name">{t('executor.foot.detail.turn', { turn: turn.turn })}</span>
                    <span className="dsh-invest-executor-session-foot-dialog-num">{t('executor.foot.detail.steps', { count: turn.steps })}</span>
                    <span className="dsh-invest-executor-session-foot-dialog-muted">
                      {turn.end === undefined ? t('executor.foot.detail.open') : t('executor.foot.detail.duration', { duration: formatDuration(turn.end - turn.start) })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      >
        {icons === undefined ? null : <icons.gauge size={13} />}
        <span>{t('executor.foot.counts', { turns: turns.length, steps })}</span>
      </FootStat>
      <FootStat
        t={t}
        kind="clock"
        className=""
        label={t('executor.foot.clockAria', { time: countdown })}
        panel={(
          <dl className="dsh-invest-executor-session-foot-dialog-grid">
            <dt>{t('executor.foot.detail.schedule')}</dt><dd>{scheduleText(t, view.clock.scheduleKind)}</dd>
            <dt>{t('executor.foot.detail.nextAt')}</dt><dd>{formatTime(t, view.clock.nextAt)}</dd>
            <dt>{t('executor.foot.detail.lastAt')}</dt><dd>{formatTime(t, view.clock.lastTickAt)}</dd>
            <dt>{t('executor.foot.detail.cause')}</dt><dd>{causeText(t, view.clock.lastCause)}</dd>
            <dt>{t('executor.foot.detail.bars')}</dt><dd>{view.clock.barCount}</dd>
            <dt>{t('executor.foot.detail.coalesced')}</dt><dd>{view.clock.coalescedCount}</dd>
          </dl>
        )}
      >
        {icons === undefined ? null : <icons.clock size={13} />}
        <span>{countdown}</span>
      </FootStat>
      <FootStat
        t={t}
        kind="pnl"
        className={toneClass}
        label={t('executor.foot.pnlAria', { amount, rate })}
        panel={(
          <div className="dsh-invest-executor-session-foot-dialog-body">
            <div className={`dsh-invest-executor-session-foot-dialog-summary${toneClass === '' ? '' : ` ${toneClass}`}`}>
              {amount}
              <span className="dsh-invest-executor-session-foot-dialog-sep" aria-hidden="true">·</span>
              {rate}
            </div>
            <dl className="dsh-invest-executor-session-foot-dialog-grid">
              <dt>{t('executor.foot.detail.equity')}</dt><dd>{money(t, totals.equity)}</dd>
              <dt>{t('executor.foot.detail.starting')}</dt><dd>{money(t, totals.starting)}</dd>
              <dt>{t('executor.foot.detail.positions')}</dt><dd>{money(t, totals.positions)}</dd>
            </dl>
            {rows.length === 0 ? (
              <p className="dsh-invest-executor-session-foot-dialog-muted">{t('executor.foot.detail.noAccounts')}</p>
            ) : (
              <div className="dsh-invest-executor-session-foot-dialog-list">
                {rows.map((row) => (
                  <div key={row.accountId} className="dsh-invest-executor-session-foot-dialog-account">
                    <span className="dsh-invest-executor-session-foot-dialog-account-name">{row.label}</span>
                    <span className="dsh-invest-executor-session-foot-dialog-num">{money(t, row.equity)}</span>
                    <span className={`dsh-invest-executor-session-foot-dialog-num${row.pnl === undefined || row.pnl === 0 ? '' : ` dsh-invest-executor-session-foot-${toneOf(row.pnl)}`}`}>{signedMoney(t, row.pnl)}</span>
                    <span className={`dsh-invest-executor-session-foot-dialog-num${row.rate === undefined || row.rate === 0 ? '' : ` dsh-invest-executor-session-foot-${toneOf(row.rate)}`}`}>{signedPercent(row.rate)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      >
        {icons === undefined ? null : <icons.trend size={13} />}
        <span>{amount}</span>
        <span className="dsh-invest-executor-session-foot-sep" aria-hidden="true">·</span>
        <span>{rate}</span>
      </FootStat>
      <FootStat
        t={t}
        kind="exposure"
        className=""
        label={t('executor.foot.exposureAria', { percent })}
        panel={(
          <div className="dsh-invest-executor-session-foot-dialog-body">
            <div className="dsh-invest-executor-session-foot-dialog-summary">{percent}</div>
            {totals.exposurePercent === undefined ? null : (
              <div className="dsh-invest-executor-session-foot-dialog-bar" aria-hidden="true">
                <i className="dsh-invest-executor-session-foot-dialog-bar-exposure" style={{ width: `${totals.exposurePercent}%` }} />
                <i className="dsh-invest-executor-session-foot-dialog-bar-cash" style={{ width: `${100 - totals.exposurePercent}%` }} />
              </div>
            )}
            <dl className="dsh-invest-executor-session-foot-dialog-grid">
              <dt>{t('executor.foot.detail.equity')}</dt><dd>{money(t, totals.equity)}</dd>
              <dt>{t('executor.foot.detail.positions')}</dt><dd>{money(t, totals.positions)}</dd>
              <dt>{t('executor.foot.detail.cash')}</dt><dd>{money(t, cash)}</dd>
            </dl>
            {rows.length === 0 ? (
              <p className="dsh-invest-executor-session-foot-dialog-muted">{t('executor.foot.detail.noAccounts')}</p>
            ) : (
              <div className="dsh-invest-executor-session-foot-dialog-list">
                {rows.map((row) => (
                  <div key={row.accountId} className="dsh-invest-executor-session-foot-dialog-account">
                    <span className="dsh-invest-executor-session-foot-dialog-account-name">{row.label}</span>
                    <span className="dsh-invest-executor-session-foot-dialog-num">{money(t, row.positions)}</span>
                    <span className="dsh-invest-executor-session-foot-dialog-num">{row.ratio === undefined ? '—' : `${row.ratio.toFixed(0)}%`}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      >
        <svg className="dsh-invest-executor-session-foot-ring" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
          <circle className="dsh-invest-executor-session-foot-ring-track" cx="7" cy="7" r={RING_RADIUS} />
          <circle
            className="dsh-invest-executor-session-foot-ring-fill"
            cx="7" cy="7" r={RING_RADIUS}
            strokeDasharray={`${RING_CIRCUMFERENCE * (totals.exposurePercent ?? 0) / 100} ${RING_CIRCUMFERENCE}`}
            transform="rotate(-90 7 7)"
          />
        </svg>
        <span>{percent}</span>
      </FootStat>
    </div>
  );
}
