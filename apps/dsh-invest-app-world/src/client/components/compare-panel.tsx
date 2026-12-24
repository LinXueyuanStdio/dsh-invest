import { X } from 'lucide-react';
import type { LocaleId } from 'dsh-invest/client/service';
import type { CountryInfo, NaturalEarthCountry, SnapshotPayload } from '../../shared/contracts.ts';
import { COMPARE_METRIC_IDS, curatedMetricOf, type CuratedMetric } from '../../shared/metrics.ts';
import type { Translate } from '../i18n.ts';
import { formatMetricValue } from '../format.ts';
import { countryNameOf } from '../country-utils.ts';
import { latestPointOf, type CountryProfileView } from '../use-country-profiles.tsx';

export interface ComparePanelProps {
  readonly ids: readonly string[];
  readonly countryById: ReadonlyMap<string, CountryInfo>;
  readonly shapeById: ReadonlyMap<string, NaturalEarthCountry>;
  readonly metric: CuratedMetric;
  readonly snapshot: SnapshotPayload | undefined;
  readonly profileOf: (id: string) => CountryProfileView | undefined;
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly onRemove: (id: string) => void;
  readonly onClear: () => void;
  readonly onSelectCountry: (id: string) => void;
}

interface CompareRow {
  readonly id: string;
  readonly metric: CuratedMetric;
  readonly source: 'snapshot' | 'profile';
}

/**
 * 选中的国家与最多三个对比国家：当前指标 + 六项发展维度放在同一张表里。
 */
export function ComparePanel({
  ids,
  countryById,
  shapeById,
  metric,
  snapshot,
  profileOf,
  t,
  locale,
  onRemove,
  onClear,
  onSelectCountry,
}: ComparePanelProps) {
  if (ids.length === 0) return null;
  const rows: CompareRow[] = [{ id: metric.id, metric, source: 'snapshot' }];
  for (const id of COMPARE_METRIC_IDS) {
    if (id === metric.id) continue;
    const curated = curatedMetricOf(id);
    if (curated !== undefined) rows.push({ id, metric: curated, source: 'profile' });
  }
  const snapshotRows = new Map((snapshot?.rows ?? []).map((row) => [row.id, row]));
  const nameOf = (id: string): string => {
    const info = countryById.get(id);
    const shape = shapeById.get(id);
    return countryNameOf(info, shape, locale) || id;
  };
  const anyLoading = ids.some((id) => {
    const profile = profileOf(id);
    return profile === undefined || (profile.status === 'loading' && profile.readings.size === 0);
  });
  return (
    <section className="dsh-invest-world-compare" data-testid="world-compare" aria-label={t('country.compareTitle')}>
      <div className="dsh-invest-world-subhead">
        <h3 className="dsh-invest-world-panel-title">{t('country.compareTitle')}</h3>
        <button type="button" className="dsh-invest-world-text-button" onClick={onClear}>{t('country.compareClear')}</button>
      </div>
      <div className="dsh-invest-world-compare-chips">
        {ids.map((id) => (
          <span key={id} className="dsh-invest-world-compare-chip">
            <button
              type="button"
              className="dsh-invest-world-compare-chip-name"
              onClick={() => { onSelectCountry(id); }}
            >{nameOf(id)}</button>
            <button
              type="button"
              className="dsh-invest-world-compare-chip-remove"
              data-testid={`world-compare-remove-${id}`}
              aria-label={t('country.compareRemove', { name: nameOf(id) })}
              title={t('country.compareRemove', { name: nameOf(id) })}
              onClick={() => { onRemove(id); }}
            >
              <X size={12} aria-hidden="true" />
            </button>
          </span>
        ))}
      </div>
      {ids.length < 2 ? (
        <p className="dsh-invest-world-panel-hint">{t('country.compareHint')}</p>
      ) : (
        <>
          {anyLoading ? <p className="dsh-invest-world-panel-hint" role="status">{t('country.compareLoading')}</p> : null}
          <div className="dsh-invest-world-compare-scroll">
            <table className="dsh-invest-world-compare-table">
              <thead>
                <tr>
                  <th scope="col" />
                  {ids.map((id) => (
                    <th key={id} scope="col">
                      <button
                        type="button"
                        className="dsh-invest-world-compare-head-button"
                        onClick={() => { onSelectCountry(id); }}
                      >{nameOf(id)}</button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} data-testid={`world-compare-row-${row.id}`}>
                    <th scope="row" title={row.metric.id}>{row.metric.name[locale]}</th>
                    {ids.map((id) => {
                      let value: number | undefined;
                      let date: string | undefined;
                      if (row.source === 'snapshot') {
                        const snapshotRow = snapshotRows.get(id);
                        value = snapshotRow?.value;
                        date = snapshotRow?.date;
                      } else {
                        const reading = profileOf(id)?.readings.get(row.id);
                        const point = latestPointOf(reading);
                        value = point?.value;
                        date = point?.date;
                      }
                      const cell = value === undefined
                        ? '—'
                        : formatMetricValue(value, row.metric.unit, locale);
                      return (
                        <td key={id} title={date === undefined ? undefined : date}>
                          {cell}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
