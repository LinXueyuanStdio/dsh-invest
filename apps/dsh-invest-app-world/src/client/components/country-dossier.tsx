import { useMemo } from 'react';
import { ArrowLeft, ArrowUpRight, ArrowDownRight, Globe2, Plus, Check } from 'lucide-react';
import type { InvestDataApi, LocaleId } from 'dsh-invest/client/service';
import type {
  CountryInfo,
  IndicatorPayload,
  NaturalEarthCountry,
  SeriesPoint,
  SnapshotPayload,
} from '../../shared/contracts.ts';
import {
  PROFILE_GROUPS,
  curatedMetricOf,
  type CuratedMetric,
} from '../../shared/metrics.ts';
import type { Translate } from '../i18n.ts';
import type { DatasetView } from '../use-dataset.ts';
import { useDataset } from '../use-dataset.ts';
import {
  latestPointOf,
  previousPointOf,
  type CountryProfileView,
} from '../use-country-profiles.tsx';
import type { SnapshotModel } from '../snapshot-model.ts';
import {
  countryNameOf,
  localizedRef,
} from '../country-utils.ts';
import {
  directionOf,
  formatMetricValue,
  formatSignedPercent,
  formatSignedValue,
  yearLabel,
} from '../format.ts';
import { Sparkline } from './sparkline.tsx';
import { AiPrompts, type AiPrompt } from './ai-prompts.tsx';

export interface CountryDossierProps {
  readonly data: InvestDataApi;
  readonly info: CountryInfo;
  readonly shape: NaturalEarthCountry | undefined;
  readonly metric: CuratedMetric;
  readonly snapshot: SnapshotPayload | undefined;
  readonly model: SnapshotModel | null;
  readonly profile: CountryProfileView | undefined;
  readonly snapshotStatus: DatasetView<SnapshotPayload>['status'];
  readonly snapshotError?: { readonly code: string; readonly message: string };
  readonly snapshotRetry: () => void;
  readonly inCompare: boolean;
  readonly compareFull: boolean;
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly lastUpdated?: string | null;
  readonly aiPrompts: readonly AiPrompt[];
  readonly askAi?: (prompt: string) => boolean;
  readonly onBack: () => void;
  readonly onToggleCompare: () => void;
  readonly onSelectMetric: (id: string) => void;
}

/** 已选国家的 12 项画像、年度趋势、排名与 AI 入口。 */
export function CountryDossier({
  data,
  info,
  shape,
  metric,
  snapshot,
  model,
  profile,
  snapshotStatus,
  snapshotError,
  snapshotRetry,
  inCompare,
  compareFull,
  t,
  locale,
  lastUpdated,
  aiPrompts,
  askAi,
  onBack,
  onToggleCompare,
  onSelectMetric,
}: CountryDossierProps) {
  const params = useMemo(() => ({
    indicator: metric.id,
    country: info.id,
    source: '2',
    frequency: 'year',
    limit: 40,
  }), [metric.id, info.id]);
  const series = useDataset<IndicatorPayload>(data, 'worldbank:indicator', params, { timeoutMs: 25_000 });
  const points: readonly SeriesPoint[] = useMemo(() => {
    const reading = series.value?.readings.find((one) => one.indicator.id === metric.id);
    return reading?.points ?? [];
  }, [series.value, metric.id, info.id]);
  const row = snapshot?.rows.find((one) => one.id === info.id);
  const rank = model?.ranks.get(info.id);
  const total = model?.stats?.count;
  const name = countryNameOf(info, shape, locale);
  const seriesReady = series.status === 'ready' && points.length > 0;
  const profileLoading = profile === undefined || (profile.status === 'loading' && profile.readings.size === 0);
  const profileError = profile?.status === 'error' && profile.readings.size === 0;
  const profileEmpty = profile !== undefined && profile.status !== 'loading' && profile.readings.size === 0;
  const compareName = t('country.compareRemove', { name });
  const isError = snapshotStatus === 'error' && row === undefined;

  return (
    <section className="dsh-invest-world-dossier" data-testid="world-dossier" aria-labelledby="dsh-invest-world-dossier-title">
      <div className="dsh-invest-world-dossier-head">
        <button type="button" className="dsh-invest-world-icon-button" onClick={onBack} aria-label={t('country.back')} title={t('country.back')}>
          <ArrowLeft size={16} aria-hidden="true" />
        </button>
        <div className="dsh-invest-world-dossier-title-wrap">
          <span className="dsh-invest-world-overline">{t('country.title')}</span>
          <h2 id="dsh-invest-world-dossier-title" className="dsh-invest-world-dossier-title">
            {name} <span className="dsh-invest-world-iso">{info.id}</span>
          </h2>
          {locale === 'zh' && name !== info.name ? <p className="dsh-invest-world-dossier-alt">{info.name}</p> : null}
        </div>
      </div>

      <div className="dsh-invest-world-dossier-meta">
        <span className="dsh-invest-world-status-pill">{localizedRef('income', info.incomeLevel, locale, t)}</span>
        <span>{localizedRef('region', info.region, locale, t)}</span>
        {info.capitalCity === null ? null : (
          <span>{t('country.capital')}：{info.capitalCity}</span>
        )}
      </div>

      <div className="dsh-invest-world-measure">
        <div className="dsh-invest-world-measure-head">
          <span className="dsh-invest-world-overline">{t('country.metric')} · {t('country.year', { year: row === undefined ? '—' : yearLabel(row.date) })}</span>
          <button
            type="button"
            className={`dsh-invest-world-compare-toggle${inCompare ? ' is-on' : ''}`}
            data-testid="world-compare-toggle"
            aria-pressed={inCompare}
            disabled={!inCompare && compareFull}
            title={!inCompare && compareFull ? t('country.compareFull') : inCompare ? compareName : t('country.addCompare')}
            onClick={onToggleCompare}
          >
            {inCompare ? <Check size={13} aria-hidden="true" /> : <Plus size={13} aria-hidden="true" />}
            {inCompare ? t('country.inCompare') : t('country.addCompare')}
          </button>
        </div>
        <div className="dsh-invest-world-measure-main">
          <span className="dsh-invest-world-measure-name">{metric.name[locale]}</span>
          {row === undefined ? (
            isError ? (
              <div className="dsh-invest-world-inline-error" role="alert">
                <span>{t('globe.error')}</span>
                <button type="button" className="dsh-invest-world-text-button" onClick={snapshotRetry}>{t('common.retry')}</button>
              </div>
            ) : snapshotStatus === 'loading' ? (
              <div className="dsh-invest-world-measure-loading" role="status">{t('country.metricLoading')}</div>
            ) : (
              <p className="dsh-invest-world-empty-note">{t('country.noData')}</p>
            )
          ) : (
            <>
              <div className="dsh-invest-world-measure-value-row">
                <strong className="dsh-invest-world-measure-value">{formatMetricValue(row.value, metric.unit, locale)}</strong>
                {row.change !== null ? (
                  <span className={`dsh-invest-world-change is-${directionOf(row.change)}`}>
                    {directionOf(row.change) === 'up' ? <ArrowUpRight size={14} aria-hidden="true" /> : directionOf(row.change) === 'down' ? <ArrowDownRight size={14} aria-hidden="true" /> : null}
                    {formatSignedValue(row.change, metric.unit, locale)}
                    {row.changePct === null ? '' : ` (${formatSignedPercent(row.changePct, locale)})`}
                  </span>
                ) : null}
              </div>
              <div className="dsh-invest-world-measure-foot">
                {rank !== undefined && total !== undefined ? <span>{t('country.rank', { rank, total })}</span> : null}
                {row.previous !== null ? (
                  <span>{t('country.previous', { value: `${formatMetricValue(row.previous.value, metric.unit, locale)} · ${yearLabel(row.previous.date)}` })}</span>
                ) : null}
              </div>
            </>
          )}
        </div>
        {snapshotError !== undefined && snapshotStatus === 'error' && row !== undefined ? (
          <p className="dsh-invest-world-inline-error" role="alert">{t('globe.stale')}</p>
        ) : null}
        <div className="dsh-invest-world-trend" data-testid="world-selected-trend">
          <div className="dsh-invest-world-subhead">
            <h3 className="dsh-invest-world-panel-title">{t('country.trend')}</h3>
            {seriesReady ? (
              <span className="dsh-invest-world-trend-range">
                {yearLabel(points[0]?.date)}–{yearLabel(points[points.length - 1]?.date)}
              </span>
            ) : null}
          </div>
          {series.status === 'loading' && points.length === 0 ? (
            <p className="dsh-invest-world-panel-hint" role="status">{t('country.seriesLoading')}</p>
          ) : series.status === 'error' && points.length === 0 ? (
            <div className="dsh-invest-world-inline-error" role="alert">
              <span>{t('country.seriesError')}</span>
              <button type="button" className="dsh-invest-world-text-button" onClick={series.retry}>{t('common.retry')}</button>
            </div>
          ) : seriesReady ? (
            <Sparkline
              points={points}
              width={292}
              height={58}
              color="var(--world-accent)"
              className="dsh-invest-world-trend-spark"
            />
          ) : (
            <p className="dsh-invest-world-panel-hint">{t('country.noData')}</p>
          )}
        </div>
      </div>

      <div className="dsh-invest-world-profile" data-testid="world-profile">
        <div className="dsh-invest-world-subhead">
          <div>
            <h3 className="dsh-invest-world-panel-title">{t('country.profile')}</h3>
            <p className="dsh-invest-world-panel-hint">{t('country.profileHint')}</p>
          </div>
        </div>
        {profileLoading ? (
          <p className="dsh-invest-world-profile-status" role="status"><span className="dsh-invest-world-spinner" />{t('country.profileLoading')}</p>
        ) : profileError ? (
          <div className="dsh-invest-world-profile-status dsh-invest-world-inline-error" role="alert">
            <span>{t('country.profileError')}</span>
            {profile?.retry !== undefined ? (
              <button type="button" className="dsh-invest-world-text-button" onClick={profile.retry}>{t('country.profileRetry')}</button>
            ) : null}
          </div>
        ) : profileEmpty || profile === undefined ? (
          <p className="dsh-invest-world-panel-hint">{t('country.profileEmpty')}</p>
        ) : (
          PROFILE_GROUPS.map((group) => (
            <div key={group.id} className="dsh-invest-world-profile-group">
              <h4 className="dsh-invest-world-profile-group-title">{group.name[locale]}</h4>
              <div className="dsh-invest-world-profile-grid">
                {group.ids.map((id) => {
                  const item = curatedMetricOf(id);
                  if (item === undefined) return null;
                  const reading = profile.readings.get(id);
                  const latest = latestPointOf(reading);
                  const previous = previousPointOf(reading);
                  const delta = latest !== undefined && previous !== undefined ? latest.value - previous.value : undefined;
                  const active = item.id === metric.id;
                  const direction = directionOf(delta);
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`dsh-invest-world-profile-card${active ? ' is-active' : ''}`}
                      data-testid={`world-profile-metric-${id}`}
                      aria-pressed={active}
                      disabled={latest === undefined}
                      title={`${item.name[locale]} · ${item.id}`}
                      onClick={() => { onSelectMetric(id); }}
                    >
                      <span className="dsh-invest-world-profile-name">{item.name[locale]}</span>
                      {latest === undefined ? (
                        <span className="dsh-invest-world-profile-missing">{t('country.noData')}</span>
                      ) : (
                        <>
                          <span className="dsh-invest-world-profile-value">{formatMetricValue(latest.value, item.unit, locale)}</span>
                          <span className="dsh-invest-world-profile-foot">
                            <span className={`dsh-invest-world-change is-${direction}`}>
                              {delta === undefined ? '—' : formatSignedValue(delta, item.unit, locale)}
                            </span>
                            <span className="dsh-invest-world-profile-year">{yearLabel(latest.date)}</span>
                          </span>
                          <Sparkline
                            points={reading?.points.slice(-18) ?? []}
                            width={86}
                            height={24}
                            color={`var(--world-${direction === 'down' ? 'down' : 'up'})`}
                          />
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      <AiPrompts t={t} prompts={aiPrompts} askAi={askAi} />

      <footer className="dsh-invest-world-dossier-foot">
        <Globe2 size={13} aria-hidden="true" />
        <span>{lastUpdated === undefined || lastUpdated === null ? t('source.worldbank') : t('source.worldbankUpdated', { date: lastUpdated })}</span>
      </footer>
    </section>
  );
}
