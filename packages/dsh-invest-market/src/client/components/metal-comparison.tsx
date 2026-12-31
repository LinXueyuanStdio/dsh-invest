import { useState } from 'react';
import { MarketArt } from './market-art.tsx';
import type { OverseasQuote } from '../market-data.ts';
import { formatPct, toneOf } from '../format.ts';
import type { Translate } from '../i18n.ts';

const pairs = [
  ['spot', 'xau', 'xag'], ['comex', 'gc', 'si'],
  ['shfe', 'au', 'ag'], ['metalFunds', '518880', '161226'],
] as const;

export function MetalComparison({ quotes, t }: { quotes: ReadonlyMap<string, OverseasQuote>; t: Translate }) {
  const [selected, choose] = useState('');
  const [session, setSession] = useState(false);
  const move = (q: OverseasQuote) => session
    ? q.open != null && q.open > 0 ? (q.price / q.open - 1) * 100 : undefined
    : q.changePct;
  const rows = pairs.flatMap(([id, a, b]) => {
    const gold = quotes.get(a);
    const silver = quotes.get(b);
    if (!gold || !silver) return [];
    const g = move(gold);
    const s = move(silver);
    if (g == null || s == null) return [];
    return [{ id, gold, silver, g, s, gap: g - s }];
  });
  const active = rows.find(row => row.id === selected) ?? rows[0];
  if (!active) return null;
  const extent = Math.max(.01, ...rows.flatMap(row => [Math.abs(row.g), Math.abs(row.s)]));
  const x = (n: number) => (50 + 44 * n / extent) + '%';
  const gap = (n: number) => (n >= .005 ? '+' : '') + n.toFixed(2);
  const { gold, silver, id } = active;
  return <div className="dsh-invest-market-depth" data-market="gold">
    <div className="dsh-invest-market-feature" aria-live="polite">
      <MarketArt motif="gold"/>
      <div>{t('depth.' + id)} · {t('depth.gap')}</div>
      <div className="dsh-invest-market-highlight"><strong>{t('depth.pp', { n: gap(active.gap) })}</strong></div>
    </div>
    <div className="dsh-invest-market-depth-title">
      <b>{t('depth.pair')}</b>
      <div className="dsh-invest-market-depth-tools">
        {[false, true].map(open => <button type="button" className="dsh-invest-market-depth-action" key={String(open)}
          disabled={open && !pairs.some(([, a, b]) => (quotes.get(a)?.open ?? 0) > 0 && (quotes.get(b)?.open ?? 0) > 0)}
          aria-pressed={session === open} onClick={() => setSession(open)}>{t(open ? 'depth.fromOpen' : 'depth.day')}</button>)}
      </div>
    </div>
    <div className="dsh-invest-market-depth-split">
      <div>
        {rows.map(row => <button type="button" key={row.id} aria-pressed={row === active}
          className="dsh-invest-market-depth-action dsh-invest-market-metal" onClick={() => choose(row.id)}>
          {t('depth.' + row.id)}
          <svg height="30" width="100%" aria-hidden="true">
            <line x2="100%" y1="15" y2="15" stroke="currentColor" opacity=".15" />
            <line x1="50%" x2="50%" y2="30" stroke="currentColor" strokeDasharray="2 3" />
            <line x1={x(row.g)} x2={x(row.s)} y1="15" y2="15" stroke="currentColor" strokeWidth="2" />
            <circle cx={x(row.g)} cy="15" r="6" fill="#c38b24" />
            <rect x={x(row.s)} y="11" width="8" height="8" transform="translate(-4)" fill="#628bbf" />
          </svg>
          <b>{gap(row.gap)}</b>
        </button>)}
        <div>{t('depth.scale')}</div>
      </div>
      <div className="dsh-invest-market-depth-readings">
        {[gold, silver].map((q, i) => <div key={q.id}>
          <b><span style={{ color: i ? '#628bbf' : '#c38b24' }}>{i ? '■' : '●'}</span> {t(i ? 'depth.silver' : 'depth.gold')}</b>
          <span>{q.marketTime}</span><b data-tone={toneOf(move(q))}>{formatPct(move(q)!)}</b>
        </div>)}
        {(id === 'spot' || id === 'comex') && silver.price > 0 && gold.price > 0 && <div>
          {t('depth.ratio')}<b>{(gold.price / silver.price).toFixed(2)}</b>
        </div>}
      </div>
    </div>
  </div>;
}
