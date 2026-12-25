import { useMemo } from 'react';
import { RefreshCw } from 'lucide-react';
import type { LocaleId } from 'dsh-invest/client/service';
import type {
  CountryInfo,
  NaturalEarthCountry,
  SnapshotPayload,
} from '../../shared/contracts.ts';
import type { CuratedMetric } from '../../shared/metrics.ts';
import type { Translate } from '../i18n.ts';
import type { DatasetView } from '../use-dataset.ts';
import type { SnapshotModel } from '../snapshot-model.ts';
import { countryNameOf } from '../country-utils.ts';
import {
  directionOf,
  formatMetricValue,
  formatSignedPercent,
  yearLabel,
} from '../format.ts';

export interface WorldTableProps {
  readonly snapshot: SnapshotPayload | undefined;
  readonly model: SnapshotModel | null;
  readonly metric: CuratedMetric;
  readonly status: DatasetView<SnapshotPayload>['status'];
  readonly stale: boolean;
  readonly errorMessage?: string;
  readonly countryById: ReadonlyMap<string, CountryInfo>;
  readonly shapeById: ReadonlyMap<string, NaturalEarthCountry>;
  readonly activeId: string | null;
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly onPreviewCountry: (id: string | null) => void;
  readonly onSelectCountry: (id: string) => void;
  readonly onRetry: () => void;
}

/** 国家数据表：行悬停交给地球做定位与悬停卡，点击进入完整国家档案。 */
export function WorldTable({
  snapshot,
  model,
  metric,
  status,
  stale,
  errorMessage,
  countryById,
  shapeById,
  activeId,
  t,
  locale,
  onPreviewCountry,
  onSelectCountry,
  onRetry,
}: WorldTableProps) {
  const rows = useMemo(() => {
    if (model === null) return [];
    return [...model.rows].sort((left, right) => {
      const leftRank = model.ranks.get(left.id) ?? Number.MAX_SAFE_INTEGER;
      const rightRank = model.ranks.get(right.id) ?? Number.MAX_SAFE_INTEGER;
      return leftRank - rightRank || left.id.localeCompare(right.id);
    });
  }, [model]);

  const head = (
    <div className="dsh-invest-world-side-head">
      <div>
        <h2 className="dsh-invest-world-panel-heading">{t('table.title')}</h2>
        <p className="dsh-invest-world-panel-sub">
          {metric.name[locale]} · {snapshot === undefined || snapshot.year === null
            ? t('globe.latest')
            : yearLabel(snapshot.year)}
        </p>
      </div>
      <div className="dsh-invest-world-table-meta">
        {stale ? <span className="dsh-invest-world-tag">{t('globe.stale')}</span> : null}
        {rows.length > 0 ? (
          <span className="dsh-invest-world-tag">{t('table.count', { count: rows.length })}</span>
        ) : null}
      </div>
    </div>
  );

  if (status === 'error' && snapshot === undefined) {
    return (
      <section
        className="dsh-invest-world-table-panel"
        data-testid="world-table-panel"
        aria-label={t('table.title')}
      >
        {head}
        <div className="dsh-invest-world-side-status dsh-invest-world-inline-error" role="alert">
          <span>{t('overview.error')}</span>
          <button type="button" className="dsh-invest-world-text-button" onClick={onRetry}>
            <RefreshCw size={12} aria-hidden="true" />{t('overview.retry')}
          </button>
        </div>
        {errorMessage === undefined ? null : (
          <p className="dsh-invest-world-panel-hint">{errorMessage}</p>
        )}
      </section>
    );
  }
  if (snapshot === undefined) {
    return (
      <section
        className="dsh-invest-world-table-panel"
        data-testid="world-table-panel"
        aria-label={t('table.title')}
      >
        {head}
        {status === 'empty' ? (
          <>
            <p className="dsh-invest-world-side-status" role="status">{t('overview.empty')}</p>
            <p className="dsh-invest-world-panel-hint">{t('overview.dataGap')}</p>
          </>
        ) : (
          <div className="dsh-invest-world-side-status" role="status">
            <span className="dsh-invest-world-spinner" />{t('overview.loading')}
          </div>
        )}
      </section>
    );
  }
  if (model === null || model.rows.length === 0) {
    return (
      <section
        className="dsh-invest-world-table-panel"
        data-testid="world-table-panel"
        aria-label={t('table.title')}
      >
        {head}
        <p className="dsh-invest-world-side-status" role="status">{t('overview.empty')}</p>
        <p className="dsh-invest-world-panel-hint">{t('overview.dataGap')}</p>
      </section>
    );
  }

  return (
    <section
      className="dsh-invest-world-table-panel"
      data-testid="world-table-panel"
      aria-label={t('table.title')}
    >
      {head}
      <div
        className="dsh-invest-world-table-scroll"
        onPointerLeave={() => { onPreviewCountry(null); }}
      >
        <table className="dsh-invest-world-country-table">
          <caption className="dsh-invest-world-sr-only">{t('table.title')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('table.rank')}</th>
              <th scope="col">{t('table.country')}</th>
              <th scope="col">{t('table.value')}</th>
              <th scope="col">{t('table.change')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const info = countryById.get(row.id);
              const shape = shapeById.get(row.id);
              const name = countryNameOf(info, shape, locale) || row.name;
              const rank = model.ranks.get(row.id);
              const active = activeId === row.id;
              const valueText = formatMetricValue(row.value, metric.unit, locale);
              return (
                <tr
                  key={row.id}
                  className={`dsh-invest-world-country-row${active ? ' is-active' : ''}`}
                  data-testid={`world-table-row-${row.id}`}
                  data-country-id={row.id}
                  tabIndex={0}
                  onClick={() => { onSelectCountry(row.id); }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    onSelectCountry(row.id);
                  }}
                  onPointerEnter={(event) => {
                    if (event.pointerType === 'touch') return;
                    onPreviewCountry(row.id);
                  }}
                  onFocus={() => { onPreviewCountry(row.id); }}
                  onBlur={(event) => {
                    const next = event.relatedTarget as Node | null;
                    if (next === null || !event.currentTarget.parentElement?.contains(next)) {
                      onPreviewCountry(null);
                    }
                  }}
                >
                  <td className="dsh-invest-world-country-rank">{rank ?? '—'}</td>
                  <td className="dsh-invest-world-country-name" title={name}>{name}</td>
                  <td className="dsh-invest-world-country-value" title={valueText}>{valueText}</td>
                  <td className="dsh-invest-world-country-change">
                    <span className={`dsh-invest-world-change is-${directionOf(row.changePct)}`}>
                      {row.changePct === null ? '—' : formatSignedPercent(row.changePct, locale)}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
