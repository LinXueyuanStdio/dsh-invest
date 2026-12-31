import { useState } from 'react';
import type { Translate } from '../i18n.ts';
import { formatPct, toneOf } from '../format.ts';
import type { OverseasQuote } from '../market-data.ts';
import { MarketArt } from './market-art.tsx';
import type { QuoteBoardGroup } from './modules/quote-board.tsx';

type Quote = Pick<OverseasQuote, 'id' | 'price' | 'low' | 'high' | 'changePct'>;
type Point = { id: string; value: number; name: string };
type Market = 'world' | 'hk' | 'us' | 'cn' | 'futures';

export function rangePosition(q: Quote) {
  if (!Number.isFinite(q.price) || q.high == null || q.low == null || !Number.isFinite(q.high - q.low)
    || !(q.high > q.low) || q.price > q.high || q.price < q.low) return undefined;
  return 100 * (q.price - q.low) / (q.high - q.low);
}

export function median(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)]! + sorted[Math.floor(sorted.length / 2)]!) / 2;
}

function Bar({ value, extent }: { value: number; extent: number }) {
  const width = Math.abs(value) / extent * 50;
  return <span className="dsh-invest-market-balance" aria-hidden="true">
    <span data-tone={toneOf(value)} style={{ left: (value < 0 ? 50 - width : 50) + '%', width: width + '%' }}/>
  </span>;
}

function RangeTrack({ points }: { points: Point[] }) {
  return <svg className="dsh-invest-market-strip" aria-hidden="true">
    <line x1="3%" x2="97%" y1="12" y2="12" stroke="var(--market-divider)" strokeWidth="3"/>
    <line x1="50%" x2="50%" y1="6" y2="18" stroke="var(--market-muted)"/>
    {points.map(({ id, value, name }, i) => <circle key={id} cx={3 + .94 * value + '%'} cy={i % 2 ? 15 : 9}
      r="3.4" fill="var(--market-accent)" stroke="var(--market-sheet)">
      <title>{name} · {value.toFixed(1)}%</title>
    </circle>)}
  </svg>;
}

export function QuoteComparison({ groups, byId, t, active, choose, market }: {
  groups: readonly QuoteBoardGroup[]; byId: ReadonlyMap<string, Quote>; t: Translate;
  active: string; choose: (id: string) => void; market: Market;
}) {
  const [mode, setMode] = useState(false);
  const quotes = groups.flatMap(g => g.ids.flatMap(id => byId.get(id) ?? []));
  const canRange = quotes.filter(q => rangePosition(q) !== undefined).length > 1;
  const range = mode && canRange;
  const fmt = (x: number) => range ? x.toFixed(1) + '%' : formatPct(x);
  const tone = (x: number) => range ? undefined : toneOf(x);
  const rows = groups.flatMap(g => {
    const points = g.ids.flatMap(id => {
      const q = byId.get(id);
      if (!q) return [];
      const value = range ? rangePosition(q) : q.changePct;
      const name = t((market === 'cn' ? 'index.' : 'quote.') + id);
      return value != null && Number.isFinite(value) ? [{ id, value, name }] : [];
    }).sort((a, b) => b.value - a.value);
    return points.length ? [{ id: g.id, name: t(g.titleKey ?? 'lens.sample'), points,
      mid: median(points.map(p => p.value)) }] : [];
  });
  const all = rows.flatMap(g => g.points).sort((a, b) => b.value - a.value);
  if (!all.length || (all.length < 2 && !active)) return null;
  const selected = rows.find(g => g.id === active);
  const scope = selected?.points ?? all;
  const first = scope[0]!;
  const last = scope[scope.length - 1]!;
  const mid = median(scope.map(p => p.value));
  const extent = Math.max(.01, ...all.map(p => Math.abs(p.value)));
  const grouped = groups.length > 1;
  const benchmark = !range && !selected && market === 'hk' && all.find(p => p.id === 'hsi');
  const tech = !range && !selected && market === 'us' && rows.find(r => r.id === 'megaCaps')?.points[0];
  const featured = benchmark || tech || first;
  const headline = range ? 'position' : benchmark ? 'benchmark' : tech ? 'tech' : 'highest';
  const readout = (p: Point) => <span>{p.name} <b data-tone={tone(p.value)}>{fmt(p.value)}</b></span>;
  const detail = range ? (grouped ? 'rangeKey' : 'bounds') : ({
    hk: 'breadth', us: 'best', cn: 'byIndex', futures: 'contracts', world: 'groupKey',
  } as const)[market];

  return <div className="dsh-invest-market-lens dsh-invest-market-snapshot" data-market={market}>
    <div className="dsh-invest-market-feature">
      <MarketArt motif={market}/>
      <div>{selected?.name ?? t('lens.' + market)} · {t('lens.' + headline)}</div>
      <div className="dsh-invest-market-highlight">{featured.name}
        <strong data-tone={tone(featured.value)}>{fmt(featured.value)}</strong>
      </div>
      <div className="dsh-invest-market-context">
        {benchmark || tech ? <span>{t('lens.sampleMedian')} {fmt(mid)}</span>
          : scope.length > 1 && <span>{t(range ? 'lens.lowPosition' : 'lens.lowest')} {readout(last)}</span>}
        {scope.length > 1 && <span>{t(benchmark || tech ? 'lens.spread' : 'lens.span',
          { value: (first.value - last.value).toFixed(2) })}</span>}
      </div>
    </div>
    <div className="dsh-invest-market-lens-caption">
      <span>{t('lens.' + detail)}</span>
      {grouped && !active && <small>{t('lens.focus')}</small>}
      {active && <button type="button" className="dsh-invest-market-lens-toggle"
        onClick={() => choose('')}>{t('lens.reset')}</button>}
      {canRange && <button type="button" className="dsh-invest-market-lens-toggle"
        onClick={() => { setMode(!range); choose(''); }}>{t(range ? 'lens.change' : 'lens.range')}</button>}
    </div>
    {market === 'cn' ? <div className="dsh-invest-market-index-ranks">
      {all.map(p => <div key={p.id} className="dsh-invest-market-lane">
        <span>{p.name}</span>
        {range ? <RangeTrack points={[p]}/> : <Bar value={p.value} extent={extent}/>}
        <b data-tone={tone(p.value)}>{fmt(p.value)}</b>
      </div>)}
    </div> : market === 'futures' ? <div className="dsh-invest-market-contracts">
      {range ? <RangeTrack points={all}/> : <div className="dsh-invest-market-contract-bars">
        {all.map(p => <span key={p.id} data-tone={tone(p.value)} title={p.name + ' · ' + fmt(p.value)}
          style={{ height: 50 * Math.abs(p.value) / extent + '%', top: (p.value > 0 ? 50 - 50 * p.value / extent : 50) + '%' }}/>)}
      </div>}
      <span>{t('lens.median')} <b data-tone={tone(mid)}>{fmt(mid)}</b></span>
    </div> : <div className="dsh-invest-market-groups" data-view={range ? 'range' : market}>
      {rows.map(row => {
        const n = row.points.length;
        const up = row.points.filter(p => p.value > 0).length;
        return <button type="button" className="dsh-invest-market-lane" key={row.id}
          aria-pressed={active === row.id} disabled={!grouped} aria-description={t('lens.filter', { group: row.name })}
          onClick={() => choose(active === row.id ? '' : row.id)}>
          <span>{row.name} <small>({n})</small></span>
          {range ? <RangeTrack points={row.points}/> : market === 'hk' ? <span className="dsh-invest-market-advances">
            {row.points.map(p => <span key={p.id} data-tone={tone(p.value)} title={p.name + ' · ' + fmt(p.value)}/>)}
          </span> : market === 'us' ? readout(row.points[0]!) : <Bar value={row.mid} extent={extent}/>}
          <b data-tone={tone(row.mid)}>{!range && market === 'us' && <small>{t('lens.median')} </small>}{fmt(row.mid)}</b>
          {!range && market === 'hk' && <span>{t('lens.rising', { up, n })}</span>}
        </button>;
      })}
    </div>}
    {market === 'cn' && <div className="dsh-invest-market-context">{t('lens.median')} {fmt(mid)}</div>}
  </div>;
}
