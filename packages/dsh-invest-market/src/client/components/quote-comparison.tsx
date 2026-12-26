import { useState } from 'react';
import type { Translate } from '../i18n.ts';
import { formatPct, toneOf } from '../format.ts';
import type { OverseasQuote } from '../market-data.ts';
import type { QuoteBoardGroup } from './modules/quote-board.tsx';

type Quote = Pick<OverseasQuote, 'id' | 'price' | 'low' | 'high' | 'changePct'>;
type Point = { id: string; value: number; label: string };

export function rangePosition(q: Quote) {
  if (!Number.isFinite(q.price) || q.high == null || q.low == null || !(q.high > q.low) || q.price > q.high || q.price < q.low) return undefined;
  return 100 * (q.price - q.low) / (q.high - q.low);
}

export function median(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)]! + sorted[Math.floor(sorted.length / 2)]!) / 2;
}

/** Shared scale across groups. Stack near-coincident samples instead of hiding them. */
function Strip({ points, extent, range }: { points: Point[]; extent: number; range: boolean }) {
  const x = (n: number) => range ? 6 + 188 * n / 100 : 100 + 94 * n / extent;
  const sorted = [...points].sort((a, b) => a.value - b.value);
  const m = x(median(sorted.map(p => p.value)));
  const lanes: number[] = [];
  const dots = sorted.map(p => {
    const center = x(p.value);
    let n = lanes.findIndex(last => center - last >= 9);
    if (n === -1) n = lanes.length;
    lanes[n] = center;
    return { ...p, center, lane: n };
  });
  const pos = (pixel: number) => pixel / 2 + '%';
  return <svg className="dsh-invest-market-strip" aria-hidden="true">
    <line x1="3%" x2="97%" y1="50%" y2="50%" stroke="var(--market-divider)" strokeWidth="1.5" />
    <line x1="50%" x2="50%" y1="0" y2="100%" stroke="var(--market-muted)" strokeDasharray="2 3" />
    <line x1={pos(dots[0]!.center)} x2={pos(dots[dots.length - 1]!.center)} y1="50%" y2="50%"
      stroke="var(--market-accent)" strokeWidth={5} opacity=".2" strokeLinecap="round" />
    {dots.map(({ id, value, center, lane, label }) => <circle key={id} cx={pos(center)}
      cy={23 + (lane - (lanes.length - 1) / 2) * Math.min(9, 32 / Math.max(1, lanes.length - 1))}
      r="3.4" fill={range ? 'var(--market-accent)' : 'currentColor'} data-tone={range ? undefined : toneOf(value)}><title>{label}</title></circle>)}
    <svg x={pos(m)} y="1" width="1" height="1" overflow="visible"><path d="M-4 0H4L0 5Z" fill="var(--market-text)" /></svg>
  </svg>;
}

export function QuoteComparison({ groups, byId, t, active, choose, index }: {
  groups: readonly QuoteBoardGroup[]; byId: ReadonlyMap<string, Quote>; t: Translate;
  active: string; choose: (id: string) => void; index?: boolean;
}) {
  const [mode, setMode] = useState(false);
  const quotes = groups.flatMap(g => g.ids.flatMap(id => byId.get(id) ?? []));
  const canRange = quotes.filter(q => rangePosition(q) !== undefined).length > 1;
  const range = mode && canRange;
  const fmt = (x: number) => range ? x.toFixed(1) + '%' : formatPct(x);
  const name = (id: string) => t((index ? 'index.' : 'quote.') + id);
  const rows = groups.map(g => ({
    ...g,
    points: g.ids.flatMap(id => {
      const q = byId.get(id);
      if (!q) return [];
      const value = range ? rangePosition(q) : q.changePct;
      return value != null && Number.isFinite(value) ? [{ id, value, label: name(id) + ' · ' + fmt(value) }] : [];
    }),
  }));
  const all = rows.flatMap(g => g.points);
  if (!all.length || (all.length < 2 && !active)) return null;
  const scope = rows.find(g => g.id === active)?.points;
  const sorted = [...(scope?.length ? scope : all)].sort((a, b) => b.value - a.value);
  const max = sorted[0]!;
  const min = sorted[sorted.length - 1]!;
  const extent = Math.max(.01, ...all.map(p => Math.abs(p.value)));
  return <div className="dsh-invest-market-lens dsh-invest-market-comparison">
    <div className="dsh-invest-market-lens-caption">
      <span>{t(range ? 'lens.rangeKey' : 'lens.groupKey')}</span>
      {groups.length > 1 && (active ? <button type="button" className="dsh-invest-market-lens-toggle"
        onClick={() => choose('')}>{t('lens.reset')}</button> : <span>{t('lens.focus')}</span>)}
      {canRange && <button type="button" className="dsh-invest-market-lens-toggle"
        onClick={() => { setMode(!range); choose(''); }}>{t(range ? 'lens.change' : 'lens.range')}</button>}
    </div>
    <div className="dsh-invest-market-lens-body">
      <div className="dsh-invest-market-extremes" aria-live="polite">
        <span>{t('lens.span', { count: sorted.length })}</span>
        <b>{t('lens.pp', { value: (max.value - min.value).toFixed(2) })}</b>
        {(sorted.length === 1 ? [max] : [max, min]).map((p, i) => <div key={i}><span>{name(p.id)}</span>
          <span data-tone={range ? undefined : toneOf(p.value)}>{fmt(p.value)}</span></div>)}
      </div>
      <div className="dsh-invest-market-lanes">
        {rows.map(row => {
          if (!row.points.length) return row.id !== active ? null : <button type="button" key={row.id}
            className="dsh-invest-market-lane" aria-pressed onClick={() => choose('')}>{t(row.titleKey ?? 'lens.sample')} ×</button>;
          const mid = median(row.points.map(p => p.value));
          const body = <>
            <span>{row.titleKey ? t(row.titleKey) : t('lens.sample')} · {row.points.length}</span>
            <Strip points={row.points} extent={extent} range={range} />
            <b data-tone={range ? undefined : toneOf(mid)}>{fmt(mid)}</b>
          </>;
          return groups.length > 1 ? <button type="button" className="dsh-invest-market-lane"
            aria-pressed={active === row.id} key={row.id} onClick={() => choose(active === row.id ? '' : row.id)}>{body}</button>
            : <div key={row.id} className="dsh-invest-market-lane">{body}</div>;
        })}
        <div className="dsh-invest-market-lens-axis">
          <span>{range ? '0%' : fmt(-extent)}</span><span>{range ? '50%' : '0%'}</span><span>{range ? '100%' : fmt(extent)}</span>
        </div>
      </div>
    </div>
  </div>;
}
