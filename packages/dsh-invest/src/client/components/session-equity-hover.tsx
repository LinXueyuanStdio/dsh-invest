/**
 * 交易区的权益曲线：hover 权益、未实现盈亏时在左侧只读展示。
 *
 * 曲线与执行会话页的权益历史同一条数据链；实盘与会话都按当前选择的那条读。
 * @module dsh-invest/client/components/session-equity-hover
 */

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import { HoverCard } from '@deepseek-ai/dsh-client-ui-primitives';
import type { LocaleId } from '../../shared/locale.ts';
import type { Translate } from '../i18n.ts';
import {
  equitySeriesOf,
  equityStartOf,
  readExecutorSessionEquity,
  type ExecutorEquityPointView,
} from '../executor-session-api.ts';
import { currentColorScheme, subscribeColorScheme, upDownColorsOf } from '../color-scheme.ts';
import { formatMoney } from '../trading-format.ts';
import type { SparkPalette } from '../spark.ts';

type SessionHoverCardProps = {
  readonly anchor: ReactNode;
  readonly content: ReactNode;
  readonly side?: 'start' | 'end';
  readonly gap?: number;
  readonly surface?: 'dark' | 'theme';
  readonly openDelayMs?: number;
  readonly disabled?: boolean;
  readonly grouped?: boolean;
};
const SessionHoverCard = HoverCard as unknown as (props: SessionHoverCardProps) => ReactElement;

interface EquityPoint {
  readonly at: number;
  readonly equity: number;
}

type EquityStatus = 'idle' | 'loading' | 'ready' | 'error';

interface EquityState {
  readonly sessionId: string;
  readonly status: EquityStatus;
  readonly points: readonly EquityPoint[];
}

const CHART_WIDTH = 212;
const CHART_HEIGHT = 132;
const CHART_LEFT = 44;
const CHART_RIGHT = 4;
const CHART_TOP = 8;
const CHART_BOTTOM = 22;

export interface SessionEquityHoverProps {
  readonly sessionId: string;
  readonly equity: number | undefined;
  readonly currency: string;
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly anchor: ReactNode;
}

function readPoints(rows: readonly ExecutorEquityPointView[]): readonly EquityPoint[] {
  const start = equityStartOf(rows);
  return equitySeriesOf(rows)
    .filter((point) => start === undefined || point.at >= start)
    .map((point) => ({ at: point.at, equity: point.equity }));
}

function timeLabel(at: number, locale: LocaleId): string {
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(at);
}

function moneyLabel(value: number | undefined, currency: string): string {
  if (value === undefined) return '—';
  const amount = formatMoney(value, '');
  const unit = currency.trim();
  return unit === '' ? amount : `${amount} ${unit}`;
}

function EquityChart({ points, palette, t, locale }: {
  readonly points: readonly EquityPoint[];
  readonly palette: SparkPalette;
  readonly t: Translate;
  readonly locale: LocaleId;
}): ReactElement {
  const gradientId = `dsh-invest-equity-${useId().replace(/[^\w-]/g, '')}`;
  const plotWidth = CHART_WIDTH - CHART_LEFT - CHART_RIGHT;
  const plotHeight = CHART_HEIGHT - CHART_TOP - CHART_BOTTOM;
  const values = points.map((point) => point.equity);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const pad = Math.max(
    (rawMax - rawMin) * 0.12,
    Math.abs(rawMax) * 0.002,
    0.0001,
  );
  const min = rawMin - pad;
  const max = rawMax + pad;
  const span = max - min;
  const firstAt = points[0]!.at;
  const lastAt = points[points.length - 1]!.at;
  const timeSpan = lastAt - firstAt;
  const xOf = (at: number): number => timeSpan <= 0
    ? CHART_LEFT + plotWidth / 2
    : CHART_LEFT + ((at - firstAt) / timeSpan) * plotWidth;
  const yOf = (value: number): number => CHART_TOP + (1 - (value - min) / span) * plotHeight;
  const coords = points.map((point) => ({ x: xOf(point.at), y: yOf(point.equity) }));
  const line = coords.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(' ');
  const area = `${line} L ${coords[coords.length - 1]!.x.toFixed(2)} ${(CHART_TOP + plotHeight).toFixed(2)} L ${coords[0]!.x.toFixed(2)} ${(CHART_TOP + plotHeight).toFixed(2)} Z`;
  const color = points[points.length - 1]!.equity >= points[0]!.equity ? palette.up : palette.down;
  const yTicks = [max, (max + min) / 2, min];
  const last = coords[coords.length - 1]!;
  return (
    <svg
      className="dsh-invest-session-equity-chart"
      data-testid="session-trading-equity-chart"
      viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
      role="img"
      aria-label={t('sessionPanel.trading.equityCurve')}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.2" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {yTicks.map((value) => (
        <g key={value}>
          <line
            className="dsh-invest-session-equity-grid"
            x1={CHART_LEFT}
            x2={CHART_WIDTH - CHART_RIGHT}
            y1={yOf(value)}
            y2={yOf(value)}
          />
          <text
            className="dsh-invest-session-equity-axis"
            x={0}
            y={yOf(value) + 3}
          >
            {formatMoney(value, '')}
          </text>
        </g>
      ))}
      <path className="dsh-invest-session-equity-area" d={area} fill={`url(#${gradientId})`} />
      <path className="dsh-invest-session-equity-line" d={line} stroke={color} />
      <circle className="dsh-invest-session-equity-dot" cx={last.x} cy={last.y} r="2.2" fill={color} />
      <text className="dsh-invest-session-equity-axis" x={CHART_LEFT} y={CHART_HEIGHT - 4}>
        {timeLabel(firstAt, locale)}
      </text>
      <text
        className="dsh-invest-session-equity-axis"
        x={CHART_WIDTH - CHART_RIGHT}
        y={CHART_HEIGHT - 4}
        textAnchor="end"
      >
        {timeLabel(lastAt, locale)}
      </text>
    </svg>
  );
}

function EquityCard({ state, equity, currency, t, locale, palette }: {
  readonly state: EquityState;
  readonly equity: number | undefined;
  readonly currency: string;
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly palette: SparkPalette;
}): ReactElement {
  return (
    <div className="dsh-invest-session-equity-hover" data-testid="session-trading-equity-hover">
      <div className="dsh-invest-session-equity-hover-head">
        <span className="dsh-invest-session-equity-hover-title">{t('sessionPanel.trading.equityCurve')}</span>
        <strong className="dsh-invest-session-equity-hover-value">{moneyLabel(equity, currency)}</strong>
      </div>
      <div className="dsh-invest-session-equity-hover-chart">
        {state.points.length > 0
          ? <EquityChart points={state.points} palette={palette} t={t} locale={locale} />
          : (
            <div className="dsh-invest-session-equity-hover-message" role="status">
              {state.status === 'error' || state.status === 'ready'
                ? t('sessionPanel.trading.equityEmpty')
                : t('sessionPanel.trading.equityLoading')}
            </div>
          )}
      </div>
    </div>
  );
}

/**
 * 用权益历史做一张 hover 卡：锚点是交易区的权益与未实现盈亏，卡在左侧。
 * @param props - 会话 id、当前权益与锚点。
 * @returns 带 hover 卡的锚点。
 */
export function SessionEquityHover(props: SessionEquityHoverProps): ReactElement {
  const scheme = useSyncExternalStore(subscribeColorScheme, currentColorScheme, currentColorScheme);
  const palette = useMemo(() => upDownColorsOf(scheme), [scheme]);
  const [state, setState] = useState<EquityState>({ sessionId: props.sessionId, status: 'idle', points: [] });
  const stateRef = useRef(state);
  stateRef.current = state;
  const requestRef = useRef(0);
  const load = useCallback((): void => {
    if (stateRef.current.sessionId === props.sessionId && stateRef.current.status === 'loading') return;
    const request = requestRef.current + 1;
    requestRef.current = request;
    setState((current) => ({
      sessionId: props.sessionId,
      status: 'loading',
      points: current.sessionId === props.sessionId ? current.points : [],
    }));
    void readExecutorSessionEquity(props.sessionId, { limit: 240 }).then(
      (page) => {
        if (requestRef.current !== request) return;
        setState({ sessionId: props.sessionId, status: 'ready', points: readPoints(page.points) });
      },
      () => {
        if (requestRef.current !== request) return;
        setState((current) => current.sessionId === props.sessionId ? { ...current, status: 'error' } : current);
      },
    );
  }, [props.sessionId]);
  useEffect(() => {
    requestRef.current += 1;
    setState({ sessionId: props.sessionId, status: 'idle', points: [] });
  }, [props.sessionId]);
  return (
    <SessionHoverCard
      side="start"
      gap={16}
      surface="theme"
      openDelayMs={300}
      content={(
        <EquityCard
          state={state}
          equity={props.equity}
          currency={props.currency}
          t={props.t}
          locale={props.locale}
          palette={palette}
        />
      )}
      anchor={(
        <span
          className="dsh-invest-session-trading-equity-anchor"
          onPointerEnter={load}
        >
          {props.anchor}
        </span>
      )}
    />
  );
}
