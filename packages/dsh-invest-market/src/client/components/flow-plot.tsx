import { useState } from 'react';
import { MarketArt } from './market-art.tsx';
import { formatAmount, formatPct, toneOf } from '../format.ts';
import type { Translate } from '../i18n.ts';

type Point = { name: string; flow: number; changePct: number };
const quadrants = ['downIn', 'upIn', 'downOut', 'upOut'] as const;
function quadrant(p: Point) {
  if (!p.flow || !p.changePct) return '';
  return p.flow > 0 ? (p.changePct > 0 ? 'upIn' : 'downIn') : p.changePct > 0 ? 'upOut' : 'downOut';
}

/** Keep indices in source order, including rows without both measures in the default view. */
export function useFlowPlot<T extends { name: string; changePct?: number }>(
  rows: readonly T[], flowOf: (row: T) => number | undefined, t: Translate, locale: string,
  kind: 'flow' | 'netBuy' | 'sector' = 'flow',
) {
  const [key, select] = useState('');
  const points = rows.map(row => {
    const { name, changePct } = row;
    const flow = flowOf(row);
    return flow != null && changePct != null && Number.isFinite(flow) && Number.isFinite(changePct)
      ? { name, flow, changePct } : undefined;
  });
  const valid = points.filter((p): p is Point => !!p);
  const counts = quadrants.map(id => ({ id, count: valid.filter(p => quadrant(p) === id).length }));
  const active = valid.length >= 3 && counts.some(q => q.id === key && q.count) ? key : '';
  const visible = (i: number) => !active || (!!points[i] && quadrant(points[i]!) === active);
  if (valid.length < 3) return { visible, plot: null };
  const x = Math.max(...valid.map(p => Math.abs(p.changePct)));
  const y = Math.max(...valid.map(p => Math.abs(p.flow)));
  const focus = valid.filter(p => !active || quadrant(p) === active)
    .reduce((a, b) => Math.abs(b.flow) > Math.abs(a.flow) ? b : a);
  const plot = <div className="dsh-invest-market-lens" data-market="flow">
    <div className="dsh-invest-market-feature">
      <MarketArt motif="flow"/>
      <div>{t('lens.' + kind)} · {t('lens.largest')}</div>
      <div className="dsh-invest-market-highlight">{focus.name}
        <strong data-tone={toneOf(focus.flow)}>{formatAmount(focus.flow, locale)}</strong>
        <small data-tone={toneOf(focus.changePct)}>{formatPct(focus.changePct)}</small>
      </div>
    </div>
    <div className="dsh-invest-market-plot">
      <svg viewBox="0 0 220 108" aria-hidden="true">
        <path d="M5 54H215M110 4V104" stroke="var(--market-muted)" strokeDasharray="3 2" />
        <path d="M106 8l4 -4 4 4M211 50l4 4 -4 4" fill="none" stroke="var(--market-muted)" />
        {valid.map((p, i) => <circle key={i} cx={110 + 98 * p.changePct / (x || 1)} cy={54 - 44 * p.flow / (y || 1)}
          r={focus === p ? 6 : 3.5} data-tone={toneOf(p.flow)} stroke="var(--market-sheet)" fill="currentColor"
          opacity={!active || quadrant(p) === active ? .85 : .15}>
          <title>{p.name} · {formatPct(p.changePct)} · {formatAmount(p.flow, locale)}</title>
        </circle>)}
      </svg>
      <div>{counts.map(({ id, count }) => <button type="button" key={id} disabled={!count}
        className="dsh-invest-market-lens-toggle" aria-pressed={id === active}
        onClick={() => select(id === active ? '' : id)}>{t('lens.' + id)} <b>{count}</b></button>)}</div>
    </div>
    <div className="dsh-invest-market-context">
      <span>→ {t('lens.change')} ±{x.toFixed(2)}%</span><span>↑ {t('lens.net')} ±{formatAmount(y, locale)}</span>
    </div>
  </div>;
  return { visible, plot };
}
