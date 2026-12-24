import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { InvestDataApi, LocaleId } from 'dsh-invest/client/service';
import type { CuratedMetric, WorldLensId } from '../../shared/metrics.ts';
import type { Translate } from '../i18n.ts';
import type { WorldMode } from '../prefs.ts';
import { IndicatorSearch } from './indicator-search.tsx';

export interface WorldToolbarProps {
  readonly data: InvestDataApi;
  readonly metric: CuratedMetric;
  readonly indicatorId: string;
  readonly isCustom: boolean;
  readonly lensId: WorldLensId;
  readonly lensMetrics: readonly CuratedMetric[];
  readonly year: string | null;
  readonly latestYear: number;
  readonly mode: WorldMode;
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly onModeChange: (mode: WorldMode) => void;
  readonly onYearChange: (year: string | null) => void;
  readonly onSelectMetric: (id: string, officialName?: string) => void;
  readonly onInteract?: () => void;
}

/** 当前指标、水平 / 变化切换、年份步进、当前议题的指标条与全量 WDI 搜索。 */
export function WorldToolbar({
  data,
  metric,
  indicatorId,
  isCustom,
  lensId,
  lensMetrics,
  year,
  latestYear,
  mode,
  t,
  locale,
  onModeChange,
  onYearChange,
  onSelectMetric,
  onInteract,
}: WorldToolbarProps) {
  const numericYear = year === null ? undefined : Number(year);
  const canPrev = numericYear === undefined ? latestYear > 1960 : numericYear > 1960;
  const canNext = numericYear !== undefined && numericYear < latestYear;
  return (
    <div className="dsh-invest-world-toolbar" data-testid="world-toolbar" data-lens={lensId}>
      <div className="dsh-invest-world-toolbar-main">
        <div className="dsh-invest-world-metric-summary">
          <span className="dsh-invest-world-overline">{t('globe.current')}</span>
          <span className="dsh-invest-world-metric-title">{metric.name[locale]}</span>
          <span className="dsh-invest-world-metric-code" title={metric.id}>{metric.id}</span>
          {isCustom ? <span className="dsh-invest-world-tag">{t('lens.custom')}</span> : null}
        </div>
        <div className="dsh-invest-world-toolbar-controls">
          <div className="dsh-invest-world-segmented" role="group" aria-label={t('globe.modeAria')}>
            <button
              type="button"
              className={`dsh-invest-world-segment${mode === 'level' ? ' is-active' : ''}`}
              data-testid="world-mode-level"
              aria-pressed={mode === 'level'}
              onClick={() => { onModeChange('level'); }}
            >{t('globe.level')}</button>
            <button
              type="button"
              className={`dsh-invest-world-segment${mode === 'change' ? ' is-active' : ''}`}
              data-testid="world-mode-change"
              aria-pressed={mode === 'change'}
              onClick={() => { onModeChange('change'); }}
            >{t('globe.change')}</button>
          </div>
          <div className="dsh-invest-world-year" role="group" aria-label={t('globe.year')}>
            <button
              type="button"
              className="dsh-invest-world-icon-button"
              data-testid="world-year-prev"
              aria-label={t('globe.prevYear')}
              title={t('globe.prevYear')}
              disabled={!canPrev}
              onClick={() => {
                onYearChange(String(numericYear === undefined ? latestYear - 1 : numericYear - 1));
              }}
            >
              <ChevronLeft size={15} aria-hidden="true" />
            </button>
            <span className="dsh-invest-world-year-label" data-testid="world-year-label">
              {year === null ? t('globe.latest') : year}
            </span>
            <button
              type="button"
              className="dsh-invest-world-icon-button"
              data-testid="world-year-next"
              aria-label={t('globe.nextYear')}
              title={t('globe.nextYear')}
              disabled={!canNext}
              onClick={() => {
                if (numericYear !== undefined) onYearChange(String(numericYear + 1));
              }}
            >
              <ChevronRight size={15} aria-hidden="true" />
            </button>
            {year !== null ? (
              <button
                type="button"
                className="dsh-invest-world-text-button dsh-invest-world-year-reset"
                data-testid="world-year-latest"
                onClick={() => { onYearChange(null); }}
              >{t('globe.latest')}</button>
            ) : null}
          </div>
        </div>
      </div>
      <div className="dsh-invest-world-toolbar-filter">
        <div className="dsh-invest-world-metric-chips" role="group" aria-label={t('lens.title')}>
          {lensMetrics.map((one) => (
            <button
              key={one.id}
              type="button"
              className={`dsh-invest-world-chip${one.id === indicatorId ? ' is-active' : ''}`}
              data-testid={`world-metric-${one.id}`}
              aria-pressed={one.id === indicatorId}
              onClick={() => { onSelectMetric(one.id); }}
              title={one.id}
            >{one.name[locale]}</button>
          ))}
        </div>
        <IndicatorSearch data={data} t={t} locale={locale} onSelect={onSelectMetric} onInteract={onInteract} />
      </div>
    </div>
  );
}
