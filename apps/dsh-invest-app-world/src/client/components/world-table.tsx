import { SegmentedControl } from '@deepseek-ai/dsh-client-ui-primitives';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, RefreshCw } from 'lucide-react';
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

const columns = ['rank', 'country', 'value', 'change'] as const;
type Column = typeof columns[number];
type Filter = 'all' | 'rising' | 'falling';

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
  const tabs = useId();
  const previewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scroll = useRef<HTMLDivElement>(null);
  const pointerRow = useRef<string | null>(null);
  const cancelPreview = () => {
    clearTimeout(previewTimer.current);
    previewTimer.current = undefined;
    pointerRow.current = null;
  };
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<{ key: Column; ascending: boolean }>({ key: 'value', ascending: false });
  const entries = useMemo(() => model?.rows.map(row => ({
    ...row,
    name: countryNameOf(countryById.get(row.id), shapeById.get(row.id), locale) || row.name,
    rank: model.ranks.get(row.id) ?? 0,
    valueText: formatMetricValue(row.value, metric.unit, locale),
    changeText: row.changePct === null ? '—' : formatSignedPercent(row.changePct, locale),
  })) ?? [], [model, metric.unit, countryById, shapeById, locale]);
  const rows = useMemo(() => {
    const collator = new Intl.Collator(locale);
    return entries.filter(row => filter === 'all' || (row.changePct !== null &&
      (filter === 'rising' ? row.changePct > 0 : row.changePct < 0))).sort((a, b) => {
      let delta: number;
      switch (sort.key) {
        case 'rank': delta = a.rank - b.rank; break;
        case 'country': delta = collator.compare(a.name, b.name); break;
        case 'value': delta = a.value - b.value; break;
        case 'change':
          // 缺少可比较的上期时，升降序均排在末尾。
          if (a.changePct === null || b.changePct === null) {
            return Number(a.changePct === null) - Number(b.changePct === null) || a.rank - b.rank;
          }
          delta = a.changePct - b.changePct;
      }
      return (sort.ascending ? delta : -delta) || a.rank - b.rank;
    });
  }, [entries, locale, filter, sort]);

  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
    onPreviewCountry(null);
    return cancelPreview;
  }, [sort, filter, metric.id, snapshot?.year, onPreviewCountry]);

  const head = (
    <div className="dsh-invest-world-side-head">
      <h2 className="dsh-invest-world-panel-heading" title={metric.name[locale]}>
        <span className="dsh-invest-world-sr-only">{t('table.title')} · </span>
        {metric.name[locale]} · {snapshot?.year == null ? t('globe.latest') : yearLabel(snapshot.year)}
      </h2>
      <div className="dsh-invest-world-table-meta">
        {stale ? <span className="dsh-invest-world-tag">{t('globe.stale')}</span> : null}
        {entries.length > 0 ? (
          <span aria-live="polite">{t(filter === 'all' ? 'table.count' : 'table.filtered', {
            count: rows.length, total: entries.length,
          })}</span>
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
      <SegmentedControl<Filter>
        id={tabs}
        label={t('table.filter')}
        className="dsh-invest-world-table-filter"
        value={filter}
        options={(['all', 'rising', 'falling'] as const).map(value => ({ value, label: t(`table.${value}`) }))}
        onChange={setFilter}
      />
      <div
        ref={scroll}
        role="tabpanel"
        id={`${tabs}-${filter}-panel`}
        aria-labelledby={`${tabs}-${filter}`}
        className="dsh-invest-world-table-scroll"
        onScroll={() => {
          // 程序定位和滚轮滚动都可能晚于 pointerenter，统一在停稳后读取最终行。
          clearTimeout(previewTimer.current);
          if (activeId !== null && !scroll.current?.querySelector('tr:focus-visible')) onPreviewCountry(null);
          previewTimer.current = setTimeout(() => {
            previewTimer.current = undefined;
            if (pointerRow.current !== null) onPreviewCountry(pointerRow.current);
          }, 130);
        }}
        onPointerLeave={() => { cancelPreview(); onPreviewCountry(null); }}
      >
        <table className="dsh-invest-world-country-table">
          <caption className="dsh-invest-world-sr-only">{t('table.title')}</caption>
          <thead>
            <tr>
              {columns.map(key => {
                const sorted = sort.key === key;
                const Icon = sorted ? (sort.ascending ? ArrowUp : ArrowDown) : ArrowUpDown;
                const label = t(`table.${key}`);
                return (
                  <th key={key} scope="col" aria-sort={sorted ? (sort.ascending ? 'ascending' : 'descending') : undefined}>
                    <button
                      type="button"
                      data-testid={`world-sort-${key}`}
                      aria-label={label}
                      title={label}
                      onClick={() => setSort({ key, ascending: sorted ? !sort.ascending : key === 'rank' || key === 'country' })}
                    >
                      {key === 'rank' ? '#' : label}
                      <Icon size={11} aria-hidden="true" />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const { name, rank, valueText } = row;
              const active = activeId === row.id;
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
                    pointerRow.current = row.id;
                    if (previewTimer.current === undefined) onPreviewCountry(row.id);
                  }}
                  onPointerLeave={() => { pointerRow.current = null; }}
                  onFocus={() => { cancelPreview(); onPreviewCountry(row.id); }}
                  onBlur={(event) => {
                    const next = event.relatedTarget as Node | null;
                    if (next === null || !event.currentTarget.parentElement?.contains(next)) {
                      onPreviewCountry(null);
                    }
                  }}
                >
                  <td className="dsh-invest-world-country-rank">{rank}</td>
                  <td className="dsh-invest-world-country-name" title={name}>
                    {name}<small>{row.id}</small>
                  </td>
                  <td className="dsh-invest-world-country-value" title={valueText}>
                    {valueText}<small>{yearLabel(row.date)}</small>
                  </td>
                  <td className="dsh-invest-world-country-change">
                    <span className={`dsh-invest-world-change is-${directionOf(row.changePct)}`}>
                      {row.changeText}
                    </span>
                    {row.previous && row.changePct !== null
                      ? <small>{t('table.since', { year: yearLabel(row.previous.date) })}</small>
                      : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="dsh-invest-world-side-status" role="status">{t('table.noMatches')}</p> : null}
      </div>
    </section>
  );
}
