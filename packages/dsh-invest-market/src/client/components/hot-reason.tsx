import { useState } from 'react';
import type { ResearchRow } from '../../shared/research-scenes.ts';
import { formatAmount, formatPct, toneOf } from '../format.ts';
import type { Translate } from '../i18n.ts';

export type ReasonSelection = { theme?: string; band?: number; leaders?: boolean };
const bands = ['<0', '[0,5)', '[5,10)', '[10,15)', '≥15'];
const share = (part: number, total: number) => (100 * part / total).toFixed(1) + '%';

// Multi-label membership is intentional. Each stock contributes once per theme and once to the denominator.
export function reasonBreakdown(rows: ResearchRow[], selection: ReasonSelection) {
  const groups = new Map<string, ResearchRow[]>();
  for (const row of rows) {
    const tags = new Set(row.note?.split(/[+＋]/u).map(s => s.trim()).filter(Boolean));
    for (const tag of tags) {
      const group = groups.get(tag) ?? [];
      group.push(row);
      groups.set(tag, group);
    }
  }
  const theme = selection.theme && groups.has(selection.theme) ? selection.theme : '';
  const members = groups.get(theme) ?? rows;
  const bins = bands.map((): ResearchRow[] => []);
  const changes: number[] = [];
  for (const row of members) {
    const value = row.changePct;
    if (value == null) continue;
    changes.push(value);
    bins[value < 0 ? 0 : Math.min(4, 1 + Math.floor(value / 5))]!.push(row);
  }
  changes.sort((a, b) => a - b);
  const mid = Math.floor(changes.length / 2);
  const median = changes.length ? (changes[mid]! + changes[changes.length - 1 - mid]!) / 2 : undefined;
  const band = selection.band != null && bins[selection.band]?.length ? selection.band : undefined;
  const sample = band == null ? members : bins[band]!;
  // Only compare turnover when the full sample is reported. Missing values are not zero.
  const ranked = sample.length >= 3 && sample.every(row => row.amount != null && row.amount >= 0)
    ? [...sample].sort((a, b) => b.amount! - a.amount!) : [];
  const total = ranked.reduce((sum, row) => sum + row.amount!, 0);
  const leaders = total > 0 ? ranked.slice(0, Math.ceil(ranked.length / 5)) : [];
  return {
    theme, groups, bins, median, band, members, valid: changes.length, ranked, total, leaders,
    topOnly: !!selection.leaders && leaders.length > 0,
    filtered: selection.leaders && leaders.length ? leaders : sample,
  };
}

type Model = ReturnType<typeof reasonBreakdown>;
type Props = { model: Model; t: Translate; locale: string; choose: (selection: ReasonSelection) => void };

function Turnover({ model, t, locale, choose }: Props) {
  const { theme, band, ranked, total, leaders, topOnly } = model;
  if (!leaders.length) return null;
  let sum = 0;
  const cumulative = ranked.map(row => (sum += row.amount!) / total);
  const point = cumulative[leaders.length - 1]!;
  const points = cumulative.map((value, i) => [100 * (i + 1) / ranked.length, 100 * (1 - value)].join(','));
  return <div>
    <strong>{t('reason.concentration')}</strong>
    <button type="button" className="dsh-invest-market-turnover-curve" aria-pressed={topOnly}
      onClick={() => choose({ theme, band, leaders: !topOnly })}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <polygon points={'0,100 ' + points.join(' ') + ' 100,100'} fill="var(--market-accent-bg)" />
        <path d="M0 100 L100 0" stroke="var(--market-muted)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        <polyline points={'0,100 ' + points.join(' ')} fill="none" stroke="var(--market-accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        <path d={'M0 ' + 100 * (1 - point) + ' H' + 100 * leaders.length / ranked.length + ' V100'}
          stroke="currentColor" fill="none" vectorEffect="non-scaling-stroke" />
      </svg>
      <span>{t('reason.top', { count: leaders.length, total: ranked.length })}<b>{share(point, 1)}</b>
        {t('reason.traded', { amount: formatAmount(total, locale) })}</span>
    </button>
    <small>{t('reason.curve')}</small>
  </div>;
}

export function ReasonCharts(props: Props) {
  const { model, t, choose } = props;
  const { groups, theme, bins, members, median, valid, band, filtered, leaders, topOnly } = model;
  const [expanded, expand] = useState(false);
  const sorted = [...groups].sort((a, b) => b[1].length - a[1].length);
  const visible = expanded ? sorted : sorted.slice(0, 5);
  if (theme && !visible.some(([name]) => name === theme)) visible.push([theme, members]);
  const peak = Math.max(1, ...bins.map(bin => bin.length));
  if (!sorted.length && !valid && !leaders.length) return null;
  return <div className="dsh-invest-market-reasons">
    {sorted.length > 0 && <div>
      <strong>{t('reason.coverage', { count: sorted.length })}</strong>
      {visible.map(([name, group]) =>
        <button type="button" className="dsh-invest-market-theme-bar" key={name} data-theme-name={name}
          aria-pressed={name === theme} onClick={() => choose(name === theme ? {} : { theme: name })}>
          <span title={name}>{name}</span>
          <svg aria-hidden="true" width="100%" height="8">
            <rect width="100%" height="8" rx="4" fill="var(--market-border)" />
            <rect width={share(group.length, sorted[0]![1].length)} height="8" rx="4" fill="var(--market-accent)" />
          </svg>
          <b>{group.length}</b>
        </button>)}
      <small>{t('reason.overlap')} {sorted.length > 5 &&
        <button type="button" aria-expanded={expanded} onClick={() => expand(!expanded)}>
          {t(expanded ? 'reason.less' : 'reason.more')}</button>}</small>
    </div>}
    {median != null && <div>
      <strong>{t('reason.distribution', { theme: theme || t('insight.all') })}</strong>
      <div className="dsh-invest-market-reason-bins">
        {bins.map((bin, i) => <button key={i} type="button" aria-pressed={band === i} disabled={!bin.length}
          data-band={i} onClick={() => choose(band === i ? { theme } : { theme, band: i })}>
          <b>{bin.length}</b>
          <svg width="100%" height="54" aria-hidden="true">
            <rect x="10%" width="80%" y={54 - 54 * bin.length / peak} height={54 * bin.length / peak}
              rx="3" fill={i === 0 ? 'var(--market-down)' : 'var(--market-up)'} />
          </svg>
          {bands[i]}
        </button>)}
      </div>
      <small>{t('reason.median', { valid, total: members.length })} <b data-direction={toneOf(median)}>{formatPct(median)}</b></small>
    </div>}
    <Turnover {...props} />
    <div className="dsh-invest-market-reason-filter" role="status">
      <span>{[theme, band == null ? '' : bands[band] + '%', topOnly ? t('reason.leaders') : '',
        t('reason.stocks', { count: filtered.length })].filter(Boolean).join(' · ')}</span>
      {theme || band != null || topOnly
        ? <button type="button" onClick={() => choose({})}>{t('reason.clear')}</button>
        : <small>{t('reason.filter')}</small>}
    </div>
  </div>;
}
