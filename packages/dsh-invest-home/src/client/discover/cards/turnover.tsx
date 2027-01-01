/** @module dsh-invest-home/client/discover/cards/turnover */

import type { ReactElement } from 'react';
import { useTurnoverSeries, type TurnoverPoint } from 'dsh-invest-ui-primitives';
import type { HomeCardProps } from '../../../shared/cards.ts';
import { TURNOVER_DATASET } from '../../../shared/catalog.ts';
import type { HomeCardDetailProps } from '../detail-props.ts';
import { CardBody, DASH, formatAmount, formatPct, formatSignedAmount, stateBlock, toneClass, translator } from './common.tsx';

export type { TurnoverPoint };

/** 相对前一交易日的变化（百分数）；缺前一日或前值为 0 时为 null。 */
function changeOf(current: TurnoverPoint, previous: TurnoverPoint | undefined): number | null {
  if (previous === undefined || previous.amount <= 0) return null;
  return (current.amount - previous.amount) / previous.amount * 100;
}

/**
 * 把 `ready.value` 收窄成逐日点；形状不对时 undefined（按空态画，不编造数据）。
 * @param value - dataset 载荷。
 * @returns 可用点；形状不对时 undefined。
 */
export function pointsOf(value: unknown): readonly TurnoverPoint[] | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const points = (value as { points?: unknown }).points;
  if (!Array.isArray(points)) return undefined;
  const parsed: TurnoverPoint[] = [];
  for (const point of points) {
    if (typeof point !== 'object' || point === null || Array.isArray(point)) continue;
    const record = point as Record<string, unknown>;
    const date = record['date'];
    const amount = record['amount'];
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) continue;
    parsed.push({ date, amount });
  }
  return parsed;
}

function TurnoverView({ points, locale, detail }: {
  points: readonly TurnoverPoint[];
  locale?: string;
  detail: boolean;
}): ReactElement {
  const t = translator(locale);
  const series = useTurnoverSeries(points, TURNOVER_DATASET.params.limit);
  if (!series) return stateBlock(t, 'card.empty');
  const { visible, latest, current, previous, average, delta, pct, ranges, slider, reset } = series;
  const money = (amount: number) => formatAmount(amount, locale);
  const change = delta == null ? '' : formatSignedAmount(delta, locale) + (pct == null ? '' : ' ' + formatPct(pct));
  const count = visible.length;
  const max = Math.max(...visible.map(point => point.amount));
  const mean = visible.reduce((sum, point) => sum + point.amount, 0) / count;
  const y = (v: number) => max ? 100 - 96 * v / max : 100;
  const step = 100 / count;
  const width = Math.min(10, step * 0.76);

  return (
    <div className="dsh-invest-home-tencent-turnover">
      <div className="dsh-invest-home-tencent-turnover-summary">
        <span>{detail ? t('card.detail.turnover', { count }) : t('card.turnover.scope')}</span>
        {ranges.length > 1 && <div className="dsh-invest-home-tencent-periods">
          {ranges.map(range => <button key={range.days} type="button" aria-pressed={range.active}
            onClick={range.choose}>{t('card.turnover.days', { count: range.count })}</button>)}
        </div>}
      </div>
      <div className="dsh-invest-home-tencent-turnover-hero">
        <span className="dsh-invest-home-tencent-amount">{money(current.amount)}</span>
        {delta != null && <span className={`dsh-invest-home-cards-pct ${toneClass(delta)}`}
          data-turnover-delta title={t('card.turnover.change')}>{change}</span>}
      </div>
      <div className="dsh-invest-home-tencent-turnover-date">
        <time dateTime={current.date}>{current.date}</time>
        <button type="button" {...reset} aria-label={t('card.turnover.reset')} data-latest={current === latest}>
          {t('card.turnover.latest')}
        </button>
      </div>
      <div className="dsh-invest-home-tencent-turnover-meta">
        <span>{t('card.turnover.prior')} <strong>{previous ? money(previous.amount) : DASH}</strong></span>
        <span>{t('card.turnover.average')} <strong>{average == null ? DASH : money(average)}</strong></span>
      </div>
      <svg className="dsh-invest-home-tencent-chart" viewBox="0 0 100 100" preserveAspectRatio="none"
        data-card-interactive="true" data-turnover-chart={detail ? 'detail' : 'card'} {...slider}
        aria-label={t('card.turnover.chartAria', { count })}
        aria-valuetext={[current.date, money(current.amount), change && t('card.turnover.change'), change].join(' ').trim()}>
        {visible.map((point, i) => (
          <rect key={point.date} data-turnover-bar={i} className="dsh-invest-home-tencent-bar"
            data-active={point === current} data-latest={point === latest}
            x={(i + 0.5) * step - width / 2} width={width} y={y(point.amount)} height={100 - y(point.amount)}
            rx={Math.min(0.5, width / 2)} />
        ))}
        <line className="dsh-invest-home-tencent-chart-average" data-turnover-average
          x1={0} x2={100} y1={y(mean)} y2={y(mean)} />
      </svg>
      <div className="dsh-invest-home-tencent-turnover-axis">
        <span>{visible[0]!.date.slice(5)}</span>
        <span>{t('card.turnover.mean')} {money(mean)}</span>
        {count > 1 && <span>{latest.date.slice(5)}</span>}
      </div>
      <p className="dsh-invest-home-tencent-caveat">{t('card.turnover.caveat')}</p>
      {detail && <div className="dsh-invest-home-tencent-table">
        <div className="dsh-invest-home-tencent-row dsh-invest-home-tencent-row-head">
          <span>{t('card.turnover.date')}</span>
          <span className="dsh-invest-home-tencent-num">{t('card.turnover.amount')}</span>
          <span className="dsh-invest-home-tencent-num">{t('card.turnover.dayChange')}</span>
        </div>
        {visible.slice().reverse().map((point, i) => {
          const dayChange = changeOf(point, points[points.length - i - 2]);
          return <div className="dsh-invest-home-tencent-row" key={point.date} data-turnover-index={i}
            data-active={point === current}>
            <span>{point.date}</span>
            <span className="dsh-invest-home-tencent-num">{money(point.amount)}</span>
            <span className={`dsh-invest-home-tencent-num ${toneClass(dayChange ?? 0)}`}>
              {dayChange == null ? DASH : formatPct(dayChange)}
            </span>
          </div>;
        })}
      </div>}
    </div>
  );
}

export function TurnoverCard(props: HomeCardProps): ReactElement {
  return (
    <div className="dsh-invest-home-tencent-card" data-home-card="turnover">
      <CardBody locale={props.locale} data={props.data} ready={value =>
        <TurnoverView points={pointsOf(value) ?? []} locale={props.locale} detail={false} />} />
    </div>
  );
}

export function TurnoverDetail(props: HomeCardDetailProps): ReactElement {
  return (
    <div className="dsh-invest-home-tencent-detail" data-home-card-detail="turnover">
      <CardBody locale={props.locale} data={props.data} ready={value =>
        <TurnoverView points={pointsOf(value) ?? []} locale={props.locale} detail />} />
    </div>
  );
}
