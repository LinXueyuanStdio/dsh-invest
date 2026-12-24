import { RefreshCw } from 'lucide-react';
import type { LocaleId } from 'dsh-invest/client/service';
import type { IndicatorPayload, IndicatorReading, SeriesPoint } from '../../shared/contracts.ts';
import { WORLD_PULSE_IDS, curatedMetricOf } from '../../shared/metrics.ts';
import type { DatasetView } from '../use-dataset.ts';
import type { Translate } from '../i18n.ts';
import { directionOf, formatMetricValue, formatSignedValue, yearLabel } from '../format.ts';
import { Sparkline } from './sparkline.tsx';

export interface WorldPulseProps {
  readonly state: DatasetView<IndicatorPayload>;
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly onSelectMetric: (id: string) => void;
}

function latestOf(points: readonly SeriesPoint[] | undefined): SeriesPoint | undefined {
  return points?.[points.length - 1];
}

function previousOf(points: readonly SeriesPoint[] | undefined): SeriesPoint | undefined {
  return points?.[points.length - 2];
}

/** 全球 WLD 聚合的五张年度卡；点击把地球指标切到这一项。 */
export function WorldPulse({ state, t, locale, onSelectMetric }: WorldPulseProps) {
  const readings = new Map<string, IndicatorReading>();
  for (const reading of state.value?.readings ?? []) readings.set(reading.indicator.id, reading);
  const cards = WORLD_PULSE_IDS.map((id) => {
    const reading = readings.get(id);
    const points = reading?.points ?? [];
    const latest = latestOf(points);
    const previous = previousOf(points);
    const delta = latest !== undefined && previous !== undefined ? latest.value - previous.value : undefined;
    return { id, metric: curatedMetricOf(id), points, latest, delta };
  });
  const hasAny = cards.some((card) => card.latest !== undefined);
  const showError = state.status === 'error' && state.value === undefined;
  const showLoading = state.status === 'loading' && !hasAny;

  return (
    <section className="dsh-invest-world-pulse" aria-labelledby="dsh-invest-world-pulse-title" data-testid="world-pulse">
      <div className="dsh-invest-world-pulse-head">
        <div>
          <h2 id="dsh-invest-world-pulse-title" className="dsh-invest-world-section-title">{t('pulse.title')}</h2>
          <p className="dsh-invest-world-section-sub">{t('pulse.subtitle')}</p>
        </div>
        {state.stale && hasAny ? <span className="dsh-invest-world-tag">{t('pulse.stale')}</span> : null}
        {(state.stale || state.error !== undefined) && hasAny ? (
          <button type="button" className="dsh-invest-world-text-button" onClick={state.retry}>
            <RefreshCw size={13} aria-hidden="true" />{t('common.retry')}
          </button>
        ) : null}
      </div>
      {showLoading ? (
        <div className="dsh-invest-world-pulse-status" role="status"><span className="dsh-invest-world-spinner" />{t('pulse.loading')}</div>
      ) : showError ? (
        <div className="dsh-invest-world-pulse-status dsh-invest-world-pulse-error" role="alert">
          <span>{t('pulse.error')}</span>
          <button type="button" className="dsh-invest-world-text-button" onClick={state.retry}>{t('common.retry')}</button>
        </div>
      ) : !hasAny ? (
        <div className="dsh-invest-world-pulse-status" role="status">{t('pulse.empty')}</div>
      ) : (
        <div className="dsh-invest-world-pulse-track">
          {cards.map((card) => {
            const name = card.metric?.name[locale] ?? card.id;
            const unit = card.metric?.unit ?? 'decimal';
            const direction = directionOf(card.delta);
            return (
              <button
                key={card.id}
                type="button"
                className="dsh-invest-world-pulse-card"
                data-testid={`world-pulse-${card.id}`}
                onClick={() => { onSelectMetric(card.id); }}
                aria-label={`${name} — ${t('pulse.clickHint')}`}
                title={t('pulse.clickHint')}
              >
                <span className="dsh-invest-world-pulse-card-head">
                  <span className="dsh-invest-world-pulse-name">{name}</span>
                  {card.latest !== undefined ? (
                    <span className="dsh-invest-world-pulse-year">{yearLabel(card.latest.date)}</span>
                  ) : null}
                </span>
                {card.latest === undefined ? (
                  <span className="dsh-invest-world-pulse-missing">{t('pulse.valueMissing')}</span>
                ) : (
                  <>
                    <span className="dsh-invest-world-pulse-value">{formatMetricValue(card.latest.value, unit, locale)}</span>
                    <span className="dsh-invest-world-pulse-foot">
                      <span className={`dsh-invest-world-change is-${direction}`}>
                        {card.delta === undefined ? t('pulse.valueMissing') : formatSignedValue(card.delta, unit, locale)}
                      </span>
                      <Sparkline
                        points={card.points.slice(-24)}
                        width={58}
                        height={20}
                        color={`var(--world-${direction === 'down' ? 'down' : 'up'})`}
                      />
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
