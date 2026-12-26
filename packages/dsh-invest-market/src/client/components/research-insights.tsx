import { useState } from 'react';
import type { ResearchRow } from '../../shared/research-scenes.ts';
import { toneOf } from '../format.ts';
import type { Translate } from '../i18n.ts';
import { Candles, priceBars } from './research-graphics.tsx';
import { Sparkline } from './sparkline.tsx';

type Props = { rows: ResearchRow[]; t: Translate };
const pct = (n: number) => n.toFixed(2) + '%';
const signed = (n: number) => (n > 0 ? '+' : '') + n.toFixed(2);
const width = (n: number, max: number) => max > 0 ? 100 * Math.abs(n) / max + '%' : '0%';

function periodName(name: string, t: Translate) {
  if (name === 'ALL') return t('research.sinceLaunch');
  return name === 'YTD' ? t('research.ytd') : name;
}

export function Performance({ rows, t }: Props) {
  const [selection, select] = useState('1Y');
  const periods = rows.map(row => {
    const own = row.facts?.find(f => f.metric === 'return')?.value;
    const peer = row.facts?.find(f => f.metric === 'peer')?.value;
    return { name: row.name, own: typeof own === 'number' ? own : null, peer: typeof peer === 'number' ? peer : null };
  });
  const active = periods.find(p => p.name === selection && p.own != null) ?? periods.find(p => p.own != null);
  if (active?.own == null) return null;
  const max = Math.max(...periods.flatMap(p => [Math.abs(p.own ?? 0), Math.abs(p.peer ?? 0)]));
  return <div className="dsh-invest-market-insight">
    <div className="dsh-invest-market-readout" aria-live="polite">
      <span>{periodName(active.name, t)} · {t('insight.fundReturn')}</span>
      <b data-direction={toneOf(active.own)}>{signed(active.own)}%</b>
      <span>{t('insight.peer')}　{active.peer == null ? '—' : pct(active.peer)}</span>
      {active.peer != null && <span className="dsh-invest-market-diff">
        {t('insight.spread', { value: signed(active.own - active.peer) })}
      </span>}
    </div>
    <div className="dsh-invest-market-periods" role="group" aria-label={t('research.returns')}>
      {periods.map(p => <button key={p.name} type="button" aria-pressed={active === p} disabled={p.own == null}
        aria-label={[periodName(p.name, t), p.own == null ? '—' : pct(p.own), t('insight.peer'), p.peer == null ? '—' : pct(p.peer)].join(' ')}
        onClick={() => select(p.name)}>
        <span className="dsh-invest-market-bars" aria-hidden="true">
          {[p.own, p.peer].map((n, i) => n == null ? null : <i key={i}
            style={{ height: width(n, max * 2), [n < 0 ? 'top' : 'bottom']: '50%' }} />)}
        </span>
        {periodName(p.name, t)}
      </button>)}
    </div>
  </div>;
}

export function Trend({ rows, locale, t }: Props & { locale: string }) {
  const first = rows[0]?.facts?.find(f => f.trend);
  if (!first || rows.length < 2) return null;
  const points: number[] = [];
  for (const row of rows) {
    const value = row.facts?.find(f => f.trend && f.en === first.en)?.value;
    if (typeof value !== 'number') return null;
    points.push(value);
  }
  const label = locale.startsWith('zh') ? first.zh : first.en;
  const format = (n: number) => first.format === 'percent' ? pct(n) : String(n);
  const bars = priceBars(rows);
  const high = Math.max(...(bars?.map(bar => bar.high) ?? points));
  const low = Math.min(...(bars?.map(bar => bar.low) ?? points));
  const tone = toneOf(points[0]! - points[points.length - 1]!);
  return <div className="dsh-invest-market-insight">
    <div className="dsh-invest-market-readout">
      <span>{label} · {rows[0]!.name}</span>
      <b>{format(points[0]!)}</b>
      <span>{t('insight.high')} {format(high)}　{t('insight.low')} {format(low)}</span>
    </div>
    <div className="dsh-invest-market-series">
      {bars ? <Candles bars={bars} low={low} high={high} locale={locale} />
        : <Sparkline points={points.reverse()} label={label} tone={tone} area />}
      <span>{rows[rows.length - 1]!.name}</span><span>{rows[0]!.name}</span>
    </div>
  </div>;
}

export function Concentration({ rows, t }: Props) {
  if (rows.length < 3 || !rows[0]?.date || rows.some(r => r.weight == null || r.weight < 0 || r.date !== rows[0]?.date)) return null;
  const top = [...rows].sort((a, b) => b.weight! - a.weight!).slice(0, 3);
  const sum = top.reduce((total, row) => total + row.weight!, 0);
  return <div className="dsh-invest-market-insight">
    <div className="dsh-invest-market-readout">
      <span>{t('insight.top')} · {top[0]!.date}</span><b>{pct(sum)}</b>
    </div>
    <div className="dsh-invest-market-leaders">
      {top.map((r, i) => <div key={i}><span>{r.name}</span><span><i style={{ width: width(r.weight!, top[0]!.weight!) }} /></span>{pct(r.weight!)}</div>)}
    </div>
  </div>;
}

export function groupOf(row: ResearchRow, basis: boolean) {
  if (!basis) return row.exchange;
  return row.basis == null ? 'missing' : toneOf(row.basis);
}

export function Distribution({ rows, t, basis, selected, choose }: Props & {
  basis: boolean; selected: string; choose: (group: string) => void;
}) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = groupOf(row, basis);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const entries = [...counts].sort((a, b) => Number(a[0] === 'missing') - Number(b[0] === 'missing') || b[1] - a[1]);
  if (entries.length < 2 || entries.length > 8) return null;
  const labels: Record<string, string> = { up: t('insight.positive'), down: t('insight.negative'), flat: t('insight.zero'), missing: t('insight.missing') };
  const active = entries.find(([id]) => id === selected) ?? entries[0]!;
  return <div className="dsh-invest-market-insight">
    <div className="dsh-invest-market-readout" aria-live="polite">
      <span>{t(basis ? 'insight.basis' : 'insight.contracts')}</span>
      <b>{basis ? labels[active[0]] : active[0]} · {pct(100 * active[1] / rows.length)}</b>
      <span>{t('insight.sample', { count: rows.length })}</span>
    </div>
    <div className="dsh-invest-market-buckets">
      <div className="dsh-invest-market-scale" aria-hidden="true">
        {entries.map(([id, count]) => <i key={id} data-direction={basis ? id : undefined} style={{ width: width(count, rows.length) }} />)}
      </div>
      <div role="group" aria-label={t(basis ? 'insight.basis' : 'insight.contracts')}>
        {entries.map(([id, count]) => <button key={id} type="button" data-direction={basis ? id : undefined}
          aria-pressed={selected === id} onClick={() => choose(selected === id ? '' : id)}>
          {basis ? labels[id] : id} <b>{count}</b>
        </button>)}
        <button type="button" aria-pressed={!selected} onClick={() => choose('')}>{t('insight.all')}</button>
      </div>
    </div>
  </div>;
}
