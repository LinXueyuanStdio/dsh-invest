import { useState } from 'react';
import { ASSET_IDS, METAL_RATIOS, type WorldPerformance } from '../../shared/global-scenes.ts';
import { toneClass } from '../components/modules/shared.tsx';
import { formatPct, toneOf } from '../format.ts';
import type { Context } from './insights.tsx';

type Snapshot = Context & { data: WorldPerformance };
const codes = ['SPX', 'IEF', 'GC', 'CL', 'DXY', 'BTC'];

export function Correlations({ data, t }: Snapshot) {
  const [days, set] = useState(30);
  const [pair, select] = useState<[number, number]>([0, 1]);
  const window = data.correlations?.find(item => item.days === days);
  const names = [t('quote.sp500'), t('world.treasury'), t('quote.gc'), t('quote.cl'), t('world.dollar'), 'BTC'];
  function label(i: number, j: number) {
    const value = window?.matrix[i]?.[j];
    return names[i] + ' × ' + names[j] + ' · ' + (value == null ? '—' : value.toFixed(3));
  }
  return <>
    <div className="dsh-invest-market-filters">
      {[30, 90].map(n => <button type="button" key={n} aria-pressed={days === n}
        onClick={() => set(n)}>{t('world.sessions', { n })}</button>)}
    </div>
    <small>{t('world.corrNote')}</small>
    {!window ? <small>{t('world.missing')}</small> : <>
      <div className="dsh-invest-market-correlation">
        <span />{codes.map((code,i) => <span key={code} title={names[i]}>{code}</span>)}
        {ASSET_IDS.map((id,i) => <div key={id}>
          <span title={names[i]}>{codes[i]}</span>
          {ASSET_IDS.map((other,j) => {
            const r = window.matrix[i]?.[j];
            const color = (r ?? 0) < 0 ? 'var(--market-down)' : 'var(--market-up)';
            return <button type="button" key={other} title={label(i,j)} aria-label={label(i,j)}
              aria-pressed={pair[0] === i && pair[1] === j} onClick={() => select([i,j])}
              style={{ backgroundColor: i === j || r == null ? 'var(--market-hover)' :
                'color-mix(in srgb, ' + color + ' ' + (5 + 48 * Math.abs(r)) + '%, transparent)' }}>
              {r == null ? '—' : i === j ? '1' : r.toFixed(2)}
            </button>;
          })}
        </div>)}
      </div>
      <strong aria-live="polite">{label(...pair)}</strong>
      <small>{window.start} – {window.date}</small>
    </>}
  </>;
}

export function Ratios({ data, t }: Snapshot) {
  const [period, set] = useState(1);
  const [active, select] = useState('');
  return <>
    <div className="dsh-invest-market-filters">
      {[1, 5, 20].map(n => <button type="button" key={n} aria-pressed={period === n}
        onClick={() => set(n)}>{t('world.ratioPeriod', { n })}</button>)}
    </div>
    {METAL_RATIOS.map(id => {
      const ratio = data.ratios?.find(item => item.id === id);
      const name = t('world.' + id);
      if (!ratio) return <small key={id}>{name} · {t('world.missing')}</small>;
      const points = ratio.values.slice(-period - 1);
      const last = points.at(-1)!;
      const base = points.at(-1 - period);
      const change = base && (last / base - 1) * 100;
      const low = Math.min(...points), range = Math.max(...points) - low;
      const title = ratio.date + ' · ' + (base ? base.toFixed(3) : '—') + ' → ' + last.toFixed(3);
      return <div key={id}>
        <button type="button" className="dsh-invest-market-metal-ratio" title={title} aria-expanded={active === id}
          onClick={() => select(active === id ? '' : id)}>
          <span>{name}</span>
          <svg viewBox="0 0 60 22" aria-hidden="true" className={toneClass(toneOf(change))}>
            <polyline fill="none" stroke="currentColor" strokeWidth="1.5"
              points={points.map((p,i) => (i * 60 / (points.length - 1)) + ',' + (range ? 20 - (p - low) * 18 / range : 11)).join(' ')} />
          </svg>
          <strong>{last.toFixed(2)}</strong>
          <span className={toneClass(toneOf(change))}>{change == null ? '—' : formatPct(change)}</span>
        </button>
        {active === id && <small>{title}</small>}
      </div>;
    })}
    <small>{t('world.units')}</small>
  </>;
}
