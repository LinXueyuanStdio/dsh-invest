/**
 * 交易区的权益行与 hover：权益、未实现盈亏、总收益率收成一行，
 * 左侧 hover 卡沿用标的详情的版式，曲线是会话自己的权益历史。
 * @module dsh-invest/client/components/session-equity-hover
 */

import {
  useCallback,
  useEffect,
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
import { equitySeriesOf, equityStartOf, readExecutorSessionEquity, type ExecutorEquityPointView, type ExecutorPositionMarkSeriesView } from '../executor-session-api.ts';
import type { PositionView } from 'dsh-invest-executor-api';
import { instrumentRefKey } from '../../shared/invest/identity.ts';
import { currentColorScheme, subscribeColorScheme, upDownColorsOf } from '../color-scheme.ts';
import { formatMoney, formatPct } from '../trading-format.ts';
import { sparkDataUri, type SparkPalette } from '../spark.ts';
import { QuoteHoverCard } from './quote-hover-card.tsx';
import { ValueHoverChart } from './value-hover-chart.tsx';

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
  readonly marks: readonly ExecutorPositionMarkSeriesView[];
}

const SPARK_WIDTH = 96;
const SPARK_HEIGHT = 24;

export interface SessionEquityHoverProps {
  readonly sessionId: string | undefined;
  readonly equity: number | undefined;
  readonly pnl: number | undefined;
  readonly totalReturn: number | undefined;
  readonly currency: string;
  readonly sessionLabel: string;
  readonly positions: readonly PositionView[];
  readonly t: Translate;
  readonly locale: LocaleId;
}

function readPoints(rows: readonly ExecutorEquityPointView[]): readonly EquityPoint[] {
  const start = equityStartOf(rows);
  return equitySeriesOf(rows)
    .filter((point) => start === undefined || point.at >= start)
    .map((point) => ({ at: point.at, equity: point.equity }));
}

function totalReturnsOf(
  points: readonly EquityPoint[],
  marks: readonly ExecutorPositionMarkSeriesView[],
  positions: readonly PositionView[],
  fallback: number | undefined,
): readonly number[] {
  const series = positions.map((position) => {
    const mark = marks.find((one) => one.accountId === position.accountId
      && instrumentRefKey(one.instrument) === instrumentRefKey(position.instrument));
    return mark === undefined ? undefined : mark.points;
  });
  if (series.every((one) => one === undefined)) {
    return points.map(() => fallback ?? 0);
  }
  return points.map((point) => {
    let pnl = 0;
    let cost = 0;
    for (const pointsOfPosition of series) {
      if (pointsOfPosition === undefined) continue;
      const current = pointsOfPosition.filter((one) => one.at <= point.at).at(-1);
      if (current === undefined) continue;
      pnl += (current.mark - current.avg) * current.qty;
      cost += Math.abs(current.qty) * current.avg;
    }
    return cost > 0 ? (pnl / cost) * 100 : fallback ?? 0;
  });
}

function moneyLabel(value: number | undefined, currency: string): string {
  if (value === undefined) return '—';
  const amount = formatMoney(value, '');
  const unit = currency.trim();
  return unit === '' ? amount : `${amount} ${unit}`;
}

function signedMoneyOf(value: number | undefined, currency: string): string {
  if (value === undefined) return '—';
  const amount = moneyLabel(value, currency);
  return value > 0 ? `+${amount}` : amount;
}

function dirOf(value: number | undefined): 'up' | 'down' | 'flat' {
  if (value === undefined || !Number.isFinite(value) || value === 0) return 'flat';
  return value > 0 ? 'up' : 'down';
}

function toneOf(value: number | undefined): 'up' | 'down' | 'flat' {
  return dirOf(value);
}

function EquitySummaryRow({ equity, pnl, totalReturn, currency, spark, t }: {
  readonly equity: number | undefined;
  readonly pnl: number | undefined;
  readonly totalReturn: number | undefined;
  readonly currency: string;
  readonly spark: string | undefined;
  readonly t: Translate;
}): ReactElement {
  const dir = dirOf(totalReturn);
  return (
    <div className="dsh-invest-session-trading-position" data-testid="session-trading-metrics">
      <span className="dsh-invest-session-trading-position-icon" aria-hidden="true">
        <span className="dsh-invest-session-trading-position-dot" data-dir={dir} />
      </span>
      <div className="dsh-invest-session-trading-position-main">
        <span className="dsh-invest-session-trading-position-name">{t('trading.metric.equity')}</span>
        <span className="dsh-invest-session-trading-position-detail" data-tone={toneOf(pnl)}>
          {signedMoneyOf(pnl, currency)}
        </span>
      </div>
      {spark === undefined ? null : (
        <span
          className="dsh-invest-session-trading-position-spark"
          data-testid="session-trading-equity-spark"
          aria-hidden="true"
          style={{ backgroundImage: spark }}
        />
      )}
      <div className="dsh-invest-session-trading-position-quote">
        <span className="dsh-invest-session-trading-position-pct" data-dir={dir}>
          {formatPct(totalReturn)}
        </span>
        <span className="dsh-invest-session-trading-position-price">{moneyLabel(equity, '')}</span>
      </div>
    </div>
  );
}

function EquityCard({ state, equity, pnl, totalReturn, totalReturns, currency, sessionLabel, t, locale, colorScheme }: {
  readonly state: EquityState;
  readonly equity: number | undefined;
  readonly pnl: number | undefined;
  readonly totalReturn: number | undefined;
  readonly totalReturns: readonly number[];
  readonly currency: string;
  readonly sessionLabel: string;
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly colorScheme: 'cn' | 'intl';
}): ReactElement {
  return (
    <QuoteHoverCard
      display={{ name: t('trading.metric.equity'), code: currency }}
      venue={sessionLabel}
      price={moneyLabel(equity, '')}
      pct={formatPct(totalReturn)}
      direction={dirOf(totalReturn)}
      colorScheme={colorScheme}
      facts={[
        { key: 'upnl', label: t('trading.upnl'), value: signedMoneyOf(pnl, currency) },
        { key: 'return', label: t('sessionPanel.trading.totalReturn'), value: formatPct(totalReturn) },
      ]}
      testId="session-trading-equity-hover"
      priceTestId="session-trading-equity-hover-price"
    >
      <ValueHoverChart
        points={state.points.map((point) => ({ at: point.at, value: point.equity }))}
        locale={locale === 'zh' ? 'zh' : 'en'}
        labels={{
          loading: t('sessionPanel.trading.equityLoading'),
          empty: t('sessionPanel.trading.equityEmpty'),
          error: t('quoteHover.chart.error'),
        }}
        formatValue={(value) => (value === undefined ? '—' : formatMoney(value, ''))}
        rightValues={totalReturns}
        rightFormat={(value) => formatPct(Math.abs(value) < 0.005 ? 0 : value)}
        status={state.status === 'loading' ? 'loading' : state.status === 'error' ? 'error' : state.points.length === 0 ? 'empty' : 'ready'}
      />
    </QuoteHoverCard>
  );
}

/**
 * 权益行：左键/悬停打开左侧权益详情；迷你折线与 hover 卡共用同一条权益历史。
 * @param props - 会话、权益数值与显示文案。
 * @returns 权益行及其 hover 卡。
 */
export function SessionEquityHover(props: SessionEquityHoverProps): ReactElement {
  const scheme = useSyncExternalStore(subscribeColorScheme, currentColorScheme, currentColorScheme);
  const palette: SparkPalette = useMemo(() => upDownColorsOf(scheme), [scheme]);
  const [state, setState] = useState<EquityState>({
    sessionId: props.sessionId ?? '',
    status: 'idle',
    points: [],
    marks: [],
  });
  const requestRef = useRef(0);
  const load = useCallback((): void => {
    const sessionId = props.sessionId;
    requestRef.current += 1;
    const request = requestRef.current;
    if (sessionId === undefined) {
      setState({ sessionId: '', status: 'idle', points: [], marks: [] });
      return;
    }
    setState({ sessionId, status: 'loading', points: [], marks: [] });
    void readExecutorSessionEquity(sessionId, { limit: 240 }).then(
      (page) => {
        if (requestRef.current !== request) return;
        setState({ sessionId, status: 'ready', points: readPoints(page.points), marks: page.marks });
      },
      () => {
        if (requestRef.current !== request) return;
        setState((current) => current.sessionId === sessionId ? { ...current, status: 'error' } : current);
      },
    );
  }, [props.sessionId]);
  useEffect(() => {
    load();
  }, [load]);
  const values = state.points.map((point) => point.equity);
  const totalReturns = totalReturnsOf(state.points, state.marks, props.positions, props.totalReturn);
  const spark = values.length >= 2
    ? sparkDataUri(values, (props.totalReturn ?? 0) >= 0, {
      width: SPARK_WIDTH,
      height: SPARK_HEIGHT,
      palette,
    })
    : undefined;
  const row = (
    <EquitySummaryRow
      equity={props.equity}
      pnl={props.pnl}
      totalReturn={props.totalReturn}
      currency={props.currency}
      spark={spark}
      t={props.t}
    />
  );
  if (props.sessionId === undefined) return row;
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
          pnl={props.pnl}
          totalReturn={props.totalReturn}
          totalReturns={totalReturns}
          currency={props.currency}
          sessionLabel={props.sessionLabel}
          t={props.t}
          locale={props.locale}
          colorScheme={scheme}
        />
      )}
      anchor={row}
    />
  );
}
