/** @module dsh-invest-market/client/components/modules/turnover */

import type { ReactNode } from 'react';
import { useTurnoverSeries } from 'dsh-invest-ui-primitives';
import { TURNOVER_PARAMS } from '../../dataset-params.ts';
import { formatAmount, formatDay, formatPct, toneOf } from '../../format.ts';
import type { Translate } from '../../i18n.ts';
import type { TurnoverPayload } from '../../market-data.ts';
import { EmptyState, listOf, toneClass } from './shared.tsx';

export function TurnoverBody(props: {
  value: TurnoverPayload;
  t: Translate;
  locale: string;
  closed: boolean;
}): ReactNode {
  const { value, t, locale, closed } = props;
  const points = listOf(value.points).filter(p => p && Number.isFinite(p.amount) && p.amount >= 0);
  const series = useTurnoverSeries(points, TURNOVER_PARAMS.limit);
  if (!series) return <EmptyState t={t} closed={closed} />;
  const { visible, current, latest, previous, average, delta, pct, ranges, slider, reset } = series;
  const max = Math.max(...visible.map(p => p.amount));
  const change = delta == null ? '' : (delta > 0 ? '+' : '') + formatAmount(delta, locale)
    + (pct == null ? '' : ' ' + formatPct(pct));
  const amount = formatAmount(current.amount, locale);
  const date = t(current === latest ? 'turnover.latestDay' : 'turnover.selectedDay', { date: current.date });

  return (
    <div className="dsh-invest-market-turnover">
      <div className="dsh-invest-market-turnover-head">
        <span>{date}</span>
        {ranges.length > 1 && <div className="dsh-invest-market-signal-options">
          {ranges.map(range => <button type="button" key={range.days} aria-pressed={range.active}
            onClick={range.choose}>{t('returns.days', { n: range.count })}</button>)}
        </div>}
      </div>
      <div className="dsh-invest-market-turnover-main">
        <span className="dsh-invest-market-turnover-amount">{amount}</span>
        {change && <span className={`dsh-invest-market-turnover-change ${toneClass(toneOf(delta))}`}
          title={t('turnover.change')}>{change}</span>}
        <button type="button" className="dsh-invest-market-text-button" {...reset}>{t('activity.back')}</button>
      </div>
      <div className="dsh-invest-market-turnover-meta">
        <span>{t('turnover.previousDay')} <strong>{previous ? formatAmount(previous.amount, locale) : '—'}</strong></span>
        <span>{t('turnover.average')} <strong>{average == null ? '—' : formatAmount(average, locale)}</strong></span>
      </div>
      <div className="dsh-invest-market-turnover-series" {...slider}
        aria-label={t('turnover.label')} aria-valuetext={[date, amount, change && t('turnover.change'), change].join(' ').trim()}>
        {visible.map(one => (
          <span key={one.date} className="dsh-invest-market-turnover-bar-wrap" data-active={one === current}>
            <span className={`dsh-invest-market-turnover-bar${one === latest ? ' is-latest' : ''}`}
              style={{ height: max ? `${one.amount / max * 100}%` : '0%' }} />
            {visible.length <= 5 && <span className="dsh-invest-market-turnover-bar-label">{formatDay(one.date)}</span>}
          </span>
        ))}
      </div>
      {visible.length > 5 && <div className="dsh-invest-market-turnover-meta" aria-hidden="true">
        {[0, Math.floor(visible.length / 2), visible.length - 1].map(i => <span key={i}>{formatDay(visible[i]!.date)}</span>)}
      </div>}
      <p className="dsh-invest-market-hint">{t('turnover.caveat')}</p>
    </div>
  );
}
