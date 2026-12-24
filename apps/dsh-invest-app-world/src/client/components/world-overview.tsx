import { RefreshCw } from 'lucide-react';
import type { LocaleId } from 'dsh-invest/client/service';
import type {
  CountryInfo,
  NaturalEarthCountry,
  SnapshotPayload,
  SnapshotRow,
} from '../../shared/contracts.ts';
import type { CuratedMetric } from '../../shared/metrics.ts';
import type { Translate } from '../i18n.ts';
import type { SnapshotModel } from '../snapshot-model.ts';
import type { UpDownColors } from '../color.ts';
import { levelColor } from '../color.ts';
import { countryNameOf, incomeGroupOf, INCOME_GROUPS } from '../country-utils.ts';
import {
  directionOf,
  formatMetricValue,
  formatSignedPercent,
} from '../format.ts';

export interface WorldOverviewProps {
  readonly snapshot: SnapshotPayload | undefined;
  readonly model: SnapshotModel | null;
  readonly metric: CuratedMetric;
  readonly mode: 'level' | 'change';
  readonly colors: UpDownColors;
  readonly status: 'loading' | 'ready' | 'empty' | 'error';
  readonly stale: boolean;
  readonly errorMessage?: string;
  readonly countries: readonly CountryInfo[];
  readonly countryById: ReadonlyMap<string, CountryInfo>;
  readonly shapeById: ReadonlyMap<string, NaturalEarthCountry>;
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly onSelectCountry: (id: string) => void;
  readonly onRetry: () => void;
}

interface RankBlockProps {
  readonly title: string;
  readonly scope: 'top' | 'bottom';
  readonly rows: readonly SnapshotRow[];
  readonly mode: 'level' | 'change';
  readonly metric: CuratedMetric;
  readonly locale: LocaleId;
  readonly t: Translate;
  readonly countryById: ReadonlyMap<string, CountryInfo>;
  readonly shapeById: ReadonlyMap<string, NaturalEarthCountry>;
  readonly onSelectCountry: (id: string) => void;
}

function rankValue(row: SnapshotRow, mode: 'level' | 'change', metric: CuratedMetric, locale: LocaleId): string {
  if (mode === 'change') return formatSignedPercent(row.changePct ?? 0, locale);
  return formatMetricValue(row.value, metric.unit, locale);
}

function RankBlock({
  title,
  scope,
  rows,
  mode,
  metric,
  locale,
  t,
  countryById,
  shapeById,
  onSelectCountry,
}: RankBlockProps) {
  return (
    <div className="dsh-invest-world-rank-block">
      <h4 className="dsh-invest-world-rank-title">{title}</h4>
      {rows.length === 0 ? <p className="dsh-invest-world-panel-hint">{t('overview.noMovers')}</p> : (
        <ol className="dsh-invest-world-rank-list">
          {rows.map((row, index) => {
            const info = countryById.get(row.id);
            const shape = shapeById.get(row.id);
            const name = countryNameOf(info, shape, locale) || row.name;
            const change = row.changePct;
            return (
              <li key={row.id}>
                <button
                  type="button"
                  className="dsh-invest-world-rank-row"
                  data-testid={`world-rank-${scope}-${row.id}`}
                  onClick={() => { onSelectCountry(row.id); }}
                >
                  <span className="dsh-invest-world-rank-index">{String(index + 1).padStart(2, '0')}</span>
                  <span className="dsh-invest-world-rank-name">{name}</span>
                  <span className="dsh-invest-world-rank-value">
                    {rankValue(row, mode, metric, locale)}
                    {mode === 'level' && change !== null ? (
                      <small className={`dsh-invest-world-change is-${directionOf(change)}`}>{formatSignedPercent(change, locale)}</small>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/**
 * 未选国家时的右栏：中位数 / 均值、分布条、领先与落后、收入组构成。
 */
export function WorldOverview({
  snapshot,
  model,
  metric,
  mode,
  colors,
  status,
  stale,
  errorMessage,
  countries,
  countryById,
  shapeById,
  t,
  locale,
  onSelectCountry,
  onRetry,
}: WorldOverviewProps) {
  const head = (
    <div className="dsh-invest-world-side-head">
      <div>
        <h2 className="dsh-invest-world-panel-heading">{t('overview.title')}</h2>
        <p className="dsh-invest-world-panel-sub">{t('overview.subtitle')}</p>
      </div>
      {stale ? <span className="dsh-invest-world-tag">{t('globe.stale')}</span> : null}
    </div>
  );
  if (status === 'error' && snapshot === undefined) {
    return (
      <section className="dsh-invest-world-overview" data-testid="world-overview">
        {head}
        <div className="dsh-invest-world-side-status dsh-invest-world-inline-error" role="alert">
          <span>{t('overview.error')}</span>
          <button type="button" className="dsh-invest-world-text-button" onClick={onRetry}>
            <RefreshCw size={12} aria-hidden="true" />{t('overview.retry')}
          </button>
        </div>
        {errorMessage === undefined ? null : <p className="dsh-invest-world-panel-hint">{errorMessage}</p>}
      </section>
    );
  }
  if (snapshot === undefined) {
    if (status === 'empty') {
      return (
        <section className="dsh-invest-world-overview" data-testid="world-overview">
          {head}
          <p className="dsh-invest-world-side-status" role="status">{t('overview.empty')}</p>
          <p className="dsh-invest-world-panel-hint">{t('overview.dataGap')}</p>
        </section>
      );
    }
    return (
      <section className="dsh-invest-world-overview" data-testid="world-overview">
        {head}
        <div className="dsh-invest-world-side-status" role="status">
          <span className="dsh-invest-world-spinner" />{t('overview.loading')}
        </div>
      </section>
    );
  }
  if (model === null || model.rows.length === 0 || model.stats === null) {
    return (
      <section className="dsh-invest-world-overview" data-testid="world-overview">
        {head}
        <p className="dsh-invest-world-side-status" role="status">{t('overview.empty')}</p>
        <p className="dsh-invest-world-panel-hint">{t('overview.dataGap')}</p>
      </section>
    );
  }

  const maxBin = Math.max(1, ...model.histogram);
  const incomeCounts = new Map<string, number>();
  for (const info of countries) {
    const group = incomeGroupOf(info);
    incomeCounts.set(group, (incomeCounts.get(group) ?? 0) + 1);
  }
  const maxIncome = Math.max(1, ...incomeCounts.values());
  const highMode = mode === 'change';
  const topTitle = highMode ? t('overview.gainers') : t('overview.top');
  const bottomTitle = highMode ? t('overview.decliners') : t('overview.bottom');
  const topRows = highMode ? model.gainers : model.top;
  const bottomRows = highMode ? model.decliners : model.bottom;

  return (
    <section className="dsh-invest-world-overview" data-testid="world-overview">
      {head}
      <div className="dsh-invest-world-stats" data-testid="world-overview-stats">
        <div>
          <span className="dsh-invest-world-stat-label">{t('overview.median')}</span>
          <strong>{formatMetricValue(model.stats.median, metric.unit, locale)}</strong>
        </div>
        <div>
          <span className="dsh-invest-world-stat-label">{t('overview.mean')}</span>
          <strong>{formatMetricValue(model.stats.mean, metric.unit, locale)}</strong>
        </div>
        <div>
          <span className="dsh-invest-world-stat-label">{t('overview.count')}</span>
          <strong>{model.stats.count}</strong>
        </div>
      </div>

      <div className="dsh-invest-world-hist" aria-label={`${t('overview.distribution')} · ${metric.name[locale]}`}>
        <div className="dsh-invest-world-subhead">
          <h3 className="dsh-invest-world-panel-title">{t('overview.distribution')}</h3>
          <span className="dsh-invest-world-hist-hint">{t('overview.rankNote')}</span>
        </div>
        <div className="dsh-invest-world-hist-bars" role="img" aria-label={`${t('overview.distribution')} · ${metric.name[locale]}`}>
          {model.histogram.map((count, index) => {
            const position = model.histogram.length <= 1 ? 0.5 : index / (model.histogram.length - 1);
            const goodness = metric.better === 'low' ? 1 - position : position;
            return (
              <span
                key={index}
                className="dsh-invest-world-hist-bar"
                style={{
                  height: `${Math.max(4, (count / maxBin) * 100)}%`,
                  background: levelColor(goodness, colors),
                }}
                title={`${count}`}
              />
            );
          })}
        </div>
        <div className="dsh-invest-world-hist-axis">
          <span>{t('globe.legend.low')}</span>
          <span>{t('globe.legend.high')}</span>
        </div>
      </div>

      <div className="dsh-invest-world-ranks">
        <RankBlock
          title={topTitle}
          scope="top"
          rows={topRows}
          mode={mode}
          metric={metric}
          locale={locale}
          t={t}
          countryById={countryById}
          shapeById={shapeById}
          onSelectCountry={onSelectCountry}
        />
        <RankBlock
          title={bottomTitle}
          scope="bottom"
          rows={bottomRows}
          mode={mode}
          metric={metric}
          locale={locale}
          t={t}
          countryById={countryById}
          shapeById={shapeById}
          onSelectCountry={onSelectCountry}
        />
      </div>

      <div className="dsh-invest-world-income">
        <div className="dsh-invest-world-subhead">
          <h3 className="dsh-invest-world-panel-title">{t('overview.income')}</h3>
        </div>
        <div className="dsh-invest-world-income-grid">
          {INCOME_GROUPS.map((group) => {
            const count = incomeCounts.get(group) ?? 0;
            const nameKey = `income.${group}`;
            return (
              <div key={group} className="dsh-invest-world-income-row">
                <span className="dsh-invest-world-income-name">{t(nameKey)}</span>
                <span className="dsh-invest-world-income-track" aria-hidden="true">
                  <span style={{ width: `${(count / maxIncome) * 100}%` }} />
                </span>
                <span className="dsh-invest-world-income-count">{t('overview.incomeCount', { count })}</span>
              </div>
            );
          })}
        </div>
      </div>
      <p className="dsh-invest-world-panel-hint dsh-invest-world-overview-hint">{t('overview.noSelection')}</p>
    </section>
  );
}
