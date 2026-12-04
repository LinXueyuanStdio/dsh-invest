/**
 * 分时视图：模式条 + 事实条 + 昨收中轴/午休压缩的双轴图 + 量柱 + 十字线/数据窗。
 *
 * 数据来自 `useIntradaySeries`：1m 历史一次读、服务端 bars 展示、ticker 只更新
 * 头部最新价。视图本身不聚合 tick、不写任何存储。
 *
 * @module dsh-invest/client/components/intraday-view
 */

import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import {
  localDateOf,
  intradayFactsOf,
  intradayScaleOf,
  sessionTimelineOf,
  type IntradayPoint,
  type IntradaySubject,
} from '../../shared/invest/intraday.ts';
import type { StreamChannel } from '../../shared/invest/stream.ts';
import type { VenueClock } from '../../shared/venue-clock.ts';
import type { Translate } from '../i18n.ts';
import { useIntradaySeries } from '../chart/intraday-series.ts';

/** 入参。 */
export interface IntradayViewProps {
  readonly subject: IntradaySubject;
  readonly venueLabel: string;
  readonly clock?: VenueClock;
  readonly channels?: readonly StreamChannel[];
  readonly locale: 'zh' | 'en';
  readonly t: Translate;
  onClose(): void;
}

const W = 640;
const PRICE_H = 190;
const VOLUME_H = 40;
const GAP = 6;
const H = PRICE_H + GAP + VOLUME_H;
const PAD_X = 2;
const PAD_Y = 8;

function clockOf(time: number, timezone: string | undefined): string {
  if (timezone === undefined) return new Date(time).toISOString().slice(11, 16);
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return formatter.format(time);
}

function priceOf(value: number | undefined): string {
  return value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(2);
}

function pctOf(value: number | undefined, base: number | undefined): string {
  if (value === undefined || base === undefined || base === 0) return '—';
  const pct = ((value - base) / base) * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
}

function volumeOf(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  if (value >= 1e8) return `${(value / 1e8).toFixed(2)}亿`;
  if (value >= 1e4) return `${(value / 1e4).toFixed(2)}万`;
  return String(Math.round(value));
}

/** 图。 */
function Chart(props: {
  readonly points: readonly IntradayPoint[];
  readonly clock: VenueClock | undefined;
  readonly previousClose: number | undefined;
  readonly session: { start: number; end: number; date: string };
  readonly t: Translate;
}): ReactElement {
  const { points, clock, previousClose, session, t } = props;
  const [cursor, setCursor] = useState<number | undefined>(undefined);
  const plot = useRef<HTMLDivElement | null>(null);
  const timeline = useMemo(() => sessionTimelineOf(clock, { points, previousClose, session }), [clock, points, previousClose, session]);
  const scale = useMemo(() => intradayScaleOf(points, previousClose), [points, previousClose]);
  const span = scale.max - scale.min || 1;
  const xOf = (ratio: number): number => PAD_X + ratio * (W - PAD_X * 2);
  const yOf = (value: number): number => PAD_Y + (1 - (value - scale.min) / span) * (PRICE_H - PAD_Y * 2);
  const maxVolume = Math.max(0, ...points.map((point) => point.volume ?? 0));
  const pricePath = points
    .map((point, index) => `${xOf(timeline.x[index] ?? 0).toFixed(1)},${yOf(point.price).toFixed(1)}`)
    .join(' ');
  const areaPath = (() => {
    if (points.length === 0) return '';
    const first = points[0]!;
    const last = points[points.length - 1]!;
    const head = xOf(timeline.x[0] ?? 0);
    const tail = xOf(timeline.x[timeline.x.length - 1] ?? 0);
    const middle = points.map((point, index) => `L ${xOf(timeline.x[index] ?? 0).toFixed(1)},${yOf(point.price).toFixed(1)}`).join(' ');
    return `M ${head.toFixed(1)},${PRICE_H} ${middle} L ${tail.toFixed(1)},${PRICE_H} Z`;
  })();
  const averagePath = points
    .map((point, index) => (point.average === undefined ? undefined : `${xOf(timeline.x[index] ?? 0).toFixed(1)},${yOf(point.average).toFixed(1)}`))
    .filter((value): value is string => value !== undefined)
    .join(' ');
  const ticks = [scale.max, (scale.max + scale.min) / 2, scale.min];
  const cursorPoint = cursor === undefined ? undefined : points[cursor];
  const cursorX = cursor === undefined ? undefined : xOf(timeline.x[cursor] ?? 0);
  /* 线的颜色跟**整场**最新价，不跟着十字线走；十字线只改数据窗。 */
  const lastPoint = points.at(-1);
  const lastX = lastPoint === undefined ? 0 : xOf(timeline.x[timeline.x.length - 1] ?? 0);
  const lastY = lastPoint === undefined ? 0 : yOf(lastPoint.price);
  const tone = previousClose === undefined || lastPoint === undefined
    ? 'flat'
    : lastPoint.price >= previousClose ? 'up' : 'down';

  const nearestOf = (clientX: number): number | undefined => {
    const element = plot.current;
    if (element === null || points.length === 0) return undefined;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0) return undefined;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    let best = 0;
    let distance = Number.POSITIVE_INFINITY;
    for (let index = 0; index < timeline.x.length; index += 1) {
      const next = Math.abs((timeline.x[index] ?? 0) - ratio);
      if (next < distance) {
        best = index;
        distance = next;
      }
    }
    return best;
  };
  const onPointer = (event: PointerEvent<HTMLDivElement>): void => {
    const index = nearestOf(event.clientX);
    if (index !== undefined) setCursor(index);
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (points.length === 0) return;
    if (event.key === 'Escape') { setCursor(undefined); return; }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const current = cursor ?? points.length - 1;
    if (event.key === 'Home') setCursor(0);
    else if (event.key === 'End') setCursor(points.length - 1);
    else setCursor(Math.max(0, Math.min(points.length - 1, current + (event.key === 'ArrowRight' ? 1 : -1))));
  };

  return (
    <div className="dsh-invest-intraday-chart">
      <div className="dsh-invest-intraday-plot-axis" aria-hidden="true">
        {ticks.map((value) => <span key={`p-${value}`}>{priceOf(value)}</span>)}
      </div>
      <div
        ref={plot}
        className="dsh-invest-intraday-plot"
        role="img"
        aria-label={points.length === 0 ? '' : `${points.length} 点分时`}
        tabIndex={0}
        onPointerMove={onPointer}
        onPointerDown={onPointer}
        onPointerLeave={() => { setCursor(undefined); }}
        onKeyDown={onKey}
        style={{ touchAction: 'pan-y' }}
      >
        <svg className={`dsh-invest-intraday-svg is-${tone}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => (
            <line
              key={`grid-${ratio}`}
              className={`dsh-invest-intraday-grid${ratio === 0.5 ? ' is-mid' : ''}`}
              x1={0}
              x2={W}
              y1={PAD_Y + ratio * (PRICE_H - PAD_Y * 2)}
              y2={PAD_Y + ratio * (PRICE_H - PAD_Y * 2)}
            />
          ))}
          <path className="dsh-invest-intraday-area" d={areaPath} />
          {previousClose === undefined ? null : (
            <line
              className="dsh-invest-intraday-baseline"
              x1={0}
              x2={W}
              y1={yOf(previousClose)}
              y2={yOf(previousClose)}
            />
          )}
          {maxVolume > 0 ? points.map((point, index) => {
            const volume = point.volume ?? 0;
            if (volume <= 0) return null;
            const height = (volume / maxVolume) * (VOLUME_H - 3);
            const previous = points[index - 1];
            const up = previous === undefined ? (previousClose === undefined || point.price >= previousClose) : point.price >= previous.price;
            const width = Math.max(0.6, (W - PAD_X * 2) / Math.max(1, timeline.x.length) * 0.7);
            return (
              <rect
                key={`vol-${point.time}`}
                className={`dsh-invest-intraday-volume is-${up ? 'up' : 'down'}`}
                x={xOf(timeline.x[index] ?? 0) - width / 2}
                y={H - height}
                width={width}
                height={height}
              />
            );
          }) : null}
          {averagePath === '' ? null : <polyline className="dsh-invest-intraday-average" points={averagePath} />}
          <polyline className="dsh-invest-intraday-price" points={pricePath} />
          {lastPoint === undefined ? null : (
            <>
              <circle className="dsh-invest-intraday-last-dot" cx={lastX} cy={lastY} r={2.6} />
              <text
                className="dsh-invest-intraday-last-tag"
                x={W - 3}
                y={Math.max(11, Math.min(PRICE_H - 1, lastY))}
                textAnchor="end"
              >
                {priceOf(lastPoint.price)}
              </text>
            </>
          )}
          {cursorX === undefined || cursorPoint === undefined ? null : (
            <>
              <line className="dsh-invest-intraday-crosshair" x1={cursorX} x2={cursorX} y1={0} y2={H} />
              <line className="dsh-invest-intraday-crosshair" x1={0} x2={W} y1={yOf(cursorPoint.price)} y2={yOf(cursorPoint.price)} />
              <text className="dsh-invest-intraday-cursor-tag" x={2} y={Math.max(10, Math.min(PRICE_H - 2, yOf(cursorPoint.price) - 3))}>
                {priceOf(cursorPoint.price)}
              </text>
              {previousClose === undefined ? null : (
                <text
                  className="dsh-invest-intraday-cursor-tag is-percent"
                  x={W - 2}
                  y={Math.max(10, Math.min(PRICE_H - 2, yOf(cursorPoint.price) - 3))}
                  textAnchor="end"
                >
                  {pctOf(cursorPoint.price, previousClose)}
                </text>
              )}
            </>
          )}
        </svg>
        {cursorPoint === undefined ? null : (
          <div
            className="dsh-invest-intraday-tip"
            style={{ left: `${((cursorX ?? 0) / W) * 100}%` }}
            role="status"
          >
            <span>{clockOf(cursorPoint.time, clock?.timezone)}</span>
            <span>{t('chart.intraday.price')} {priceOf(cursorPoint.price)}</span>
            <span>{t('chart.intraday.pct')} {pctOf(cursorPoint.price, previousClose)}</span>
            <span>{t('chart.intraday.average')} {priceOf(cursorPoint.average)}</span>
            <span>{t('chart.intraday.volume')} {volumeOf(cursorPoint.volume)}</span>
          </div>
        )}
      </div>
      {previousClose === undefined ? null : (
        <div className="dsh-invest-intraday-plot-axis is-percent" aria-hidden="true">
          {ticks.map((value) => (
            <span key={`pct-${value}`}>{pctOf(value, previousClose)}</span>
          ))}
        </div>
      )}
      <div className="dsh-invest-intraday-time" aria-hidden="true">
        {timeline.labels.map((label, index) => (
          <span
            key={`${label.ratio}-${label.text}`}
            data-minor={index % 2 === 1 ? '1' : undefined}
            style={{
              left: `${(xOf(label.ratio) / W) * 100}%`,
              transform: label.ratio > 0.98 ? 'translateX(-100%)' : label.ratio < 0.02 ? 'none' : 'translateX(-50%)',
            }}
          >
            {label.text}
          </span>
        ))}
        {cursorX === undefined || cursorPoint === undefined ? null : (
          <span className="dsh-invest-intraday-time-cursor" style={{ left: `${(cursorX / W) * 100}%` }}>
            {clockOf(cursorPoint.time, clock?.timezone)}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * 分时视图。
 * @param props - 标的、时钟、通道与退出。
 * @returns 模式条 + 状态/图。
 */
export function IntradayView(props: IntradayViewProps): ReactElement {
  const { subject, venueLabel, clock, channels, locale, t, onClose } = props;
  const state = useIntradaySeries(subject, clock, channels);
  const series = state.series;
  const facts = series === undefined ? undefined : intradayFactsOf(series);
  const price = state.lastPrice ?? facts?.price;
  const date = series?.session.date ?? '';
  const today = clock === undefined ? '' : localDateOf(Date.now(), clock.timezone);
  const dateLabel = date === '' || date === today
    ? t('chart.intraday.title')
    : `${t('chart.intraday.title')} · ${date.slice(5)}`;
  const tone = facts?.change === undefined ? 'flat' : facts.change > 0 ? 'up' : facts.change < 0 ? 'down' : 'flat';
  return (
    <div className="dsh-invest-intraday" data-testid="intraday-view" data-status={state.status}>
      <div className="dsh-invest-intraday-mode">
        <span className="dsh-invest-intraday-symbol">{subject.ticker}</span>
        <span className="dsh-invest-intraday-venue">{venueLabel}</span>
        <span className="dsh-invest-intraday-chip is-active">{dateLabel}</span>
        <button type="button" className="dsh-invest-intraday-chip" onClick={onClose}>{t('chart.intraday.kline')}</button>
        <span className="dsh-invest-intraday-spacer" />
        {state.stale ? (
          <span className="dsh-invest-intraday-stale">
            {t('chart.intraday.stale')}
            {series?.points.at(-1) === undefined ? '' : ` · ${clockOf(series.points.at(-1)!.time, clock?.timezone)}`}
          </span>
        ) : null}
        <button type="button" className="dsh-invest-intraday-action" onClick={state.refresh}>{t('chart.intraday.refresh')}</button>
      </div>
      {state.status === 'loading' ? <div className="dsh-invest-intraday-state" role="status">{t('chart.intraday.loading')}</div> : null}
      {state.status === 'unsupported' ? (
        <div className="dsh-invest-intraday-state" role="status">
          <span>{t('chart.intraday.unsupported')}</span>
          <button type="button" className="dsh-invest-intraday-action" onClick={onClose}>{t('chart.intraday.kline')}</button>
        </div>
      ) : null}
      {state.status === 'error' ? (
        <div className="dsh-invest-intraday-state" role="alert">
          <span>{t('chart.intraday.unavailable')}</span>
          {state.message === undefined ? null : <span className="dsh-invest-intraday-message">{state.message}</span>}
          <button type="button" className="dsh-invest-intraday-action" onClick={state.retry}>{t('chart.intraday.retry')}</button>
        </div>
      ) : null}
      {state.status === 'empty' ? (
        <div className="dsh-invest-intraday-state" role="status">
          <span>{t('chart.intraday.empty')}</span>
          <button type="button" className="dsh-invest-intraday-action" onClick={state.refresh}>{t('chart.intraday.refresh')}</button>
        </div>
      ) : null}
      {state.status === 'ready' && series !== undefined ? (
        <>
          <div className="dsh-invest-intraday-facts">
            <span className={`dsh-invest-intraday-price-value is-${tone}`}>{priceOf(price)}</span>
            <span className={`dsh-invest-intraday-change is-${tone}`}>
              {facts?.change === undefined ? '—' : `${facts.change >= 0 ? '+' : ''}${facts.change.toFixed(2)} ${pctOf(price, facts.previousClose)}`}
            </span>
            <span>{t('chart.intraday.average')} {priceOf(facts?.average)}</span>
            <span>{t('chart.intraday.prevClose')} {priceOf(facts?.previousClose)}</span>
            <span>{t('chart.intraday.open')} {priceOf(facts?.open)}</span>
            <span>{t('chart.intraday.high')} {priceOf(facts?.high)}</span>
            <span>{t('chart.intraday.low')} {priceOf(facts?.low)}</span>
            <span>{t('chart.intraday.volume')} {volumeOf(facts?.volume)}</span>
          </div>
          <Chart
            points={series.points}
            clock={clock}
            previousClose={series.previousClose}
            session={series.session}
            t={t}
          />
          <div className="dsh-invest-intraday-footer">
            <span>{venueLabel}</span>
            <span>{locale === 'zh' ? '数据' : 'Data'} {series.points.at(-1) === undefined ? '—' : clockOf(series.points.at(-1)!.time, clock?.timezone)}</span>
          </div>
        </>
      ) : null}
    </div>
  );
}
