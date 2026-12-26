import { useState } from 'react';
import type { DictKey } from '../i18nZh.ts';
import { formatRankingValue, localizedText, numberOf } from './format.ts';
import type { RankingColumn, RankingRow } from './types.ts';

export function distributionOf(rows: readonly RankingRow[], column: RankingColumn) {
  const points = rows.flatMap(row => {
    const value = numberOf(row.values[column.key]);
    return value == null ? [] : [{ name: row.name, value }];
  }).sort((a, b) => a.value - b.value);
  const n = points.length;
  if (n < 5) return;
  const min = points[0]!.value;
  const max = points[n - 1]!.value;
  if (max === min) return;
  const median = (points[Math.floor(n / 2)]!.value + points[Math.floor((n - 1) / 2)]!.value) / 2;
  // Keep both tails open. A single IPO can otherwise flatten the whole gainers list.
  const tail = Math.floor(n / 10);
  const lo = points[tail]!.value;
  const hi = points[n - 1 - tail]!.value;
  const step = (max - min) / 5;
  if (!Number.isFinite(step) || !step) return;
  let edges = [1, 2, 3, 4].map(i => min + i * step);
  if (column.kind === 'percent' && min <= -5 && max >= 5) {
    edges = [-5, -1, 1, 5];
  } else if (hi > lo && hi - lo < step * 2) {
    edges = [lo, lo + (hi - lo) / 3, hi - (hi - lo) / 3, hi];
  }
  const bins = Array.from({ length: 5 }, () => [] as typeof points);
  for (const p of points) {
    const i = edges.findIndex(bound => p.value < bound);
    bins[i < 0 ? 4 : i]!.push(p);
  }
  return { bins, edges, min, max, median, n };
}

/** Slice the loaded list, never infer market breadth from a ranking. */
export function RankingDistribution({ rows, columns, locale, t }: {
  rows: readonly RankingRow[]; columns: readonly RankingColumn[]; locale: string | undefined;
  t: (id: DictKey, params?: Record<string, number | string>) => string;
}) {
  const [key, setKey] = useState('');
  const [bin, setBin] = useState(-1);
  const metrics = columns.flatMap(column => {
    if (column.kind === 'text') return [];
    const sample = distributionOf(rows, column);
    return sample ? [{ column, ...sample }] : [];
  });
  const metric = metrics.find(m => m.column.key === key)
    ?? metrics.find(m => m.column.kind === 'percent') ?? metrics[0];
  if (!metric) return null;
  const { column, bins, edges, n, min, max, median } = metric;
  const format = (value: number) => formatRankingValue(value, column, locale);
  const scale = new Intl.NumberFormat(locale?.startsWith('en') ? 'en' : 'zh', {
    notation: 'compact', maximumSignificantDigits: 3,
  });
  const peak = Math.max(...bins.map(b => b.length));
  const focused = bins[bin];
  const range = (values: typeof bins[number]) => {
    if (!values.length) return '';
    const lo = values[0]!.value;
    const hi = values[values.length - 1]!.value;
    return lo === hi ? format(lo) : format(lo) + ' – ' + format(hi);
  };
  return <div className="dsh-invest-home-distribution">
    <div>
      <div className="dsh-invest-home-metric-tabs">
        {metrics.map(m => <button type="button" key={m.column.key} aria-pressed={m.column.key === column.key}
          onClick={() => { setKey(m.column.key); setBin(-1); }}>{localizedText(locale, m.column.label)}</button>)}
      </div>
      <div aria-live="polite">
        {focused?.length ? <>
          <b>{range(focused)} · {focused.length}</b>
          <span>{focused.slice(0, 3).map(p => p.name).join(' · ')}{focused.length > 3 ? ' …' : ''}</span>
        </> : <>
          <b>{t('ranking.median', { count: n })} {format(median)}</b>
          <span>{t('ranking.range')} {format(min)} – {format(max)}</span>
        </>}
      </div>
    </div>
    <div className="dsh-invest-home-histogram">
      {bins.map((values, i) => {
        const h = 36 * values.length / peak;
        const tone = column.kind === 'percent' || column.kind === 'delta' || column.tone === 'change';
        return <button type="button" key={i} disabled={!values.length} aria-pressed={bin === i}
          title={range(values)} aria-label={range(values) + ' · ' + values.length}
          onClick={() => setBin(i === bin ? -1 : i)}>
          {values.length}
          <svg viewBox="0 0 48 40" preserveAspectRatio="none" aria-hidden="true">
            <rect y="2" width="48" height="36" rx="3" fill="currentColor" opacity=".08" />
            <rect y={38 - h} width="48" height={h} rx="3" opacity={!focused?.length || bin === i ? .88 : .28}
              fill={tone && values.length > 0 && values[0]!.value > 0 ? 'var(--home-up)' : tone && values.length > 0 && values[values.length - 1]!.value < 0 ? 'var(--home-down)' : 'currentColor'} />
          </svg>
        </button>;
      })}
      <div className="dsh-invest-home-histogram-axis">
        {edges.map((value, i) => <span key={i}>{scale.format(value)}{column.kind === 'percent' ? '%' : ''}</span>)}
      </div>
    </div>
  </div>;
}
