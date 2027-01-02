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
  const [fromOpen, setSession] = useState(false);
  const canCompareOpen = pairs.some(([, a, b]) => (quotes.get(a)?.open ?? 0) > 0 && (quotes.get(b)?.open ?? 0) > 0);
  const session = fromOpen && canCompareOpen;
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
  const { gold, silver, id } = active;
  return <div className="dsh-invest-market-lens" data-market="gold">
    <div className="dsh-invest-market-feature">
      <MarketArt motif="gold"/>
      <span>{t(session ? 'depth.sessionGap' : 'depth.pair')}</span>
      <button type="button" className="dsh-invest-market-lens-toggle"
        disabled={!canCompareOpen}
        onClick={() => setSession(!session)}>{t(session ? 'depth.day' : 'depth.fromOpen')}</button>
    </div>
    <div className="dsh-invest-market-metal-pairs">
      {rows.map(row => <button type="button" key={row.id} aria-pressed={row === active}
        className="dsh-invest-market-depth-action dsh-invest-market-metal" onClick={() => choose(row.id)}>
        {t('depth.' + row.id)}
        <b>{row.gap >= .005 ? '+' : ''}{row.gap.toFixed(2)}</b>
      </button>)}
    </div>
    <div className="dsh-invest-market-metal-detail" aria-live="polite">
      {(id === 'spot' || id === 'comex') && silver.price > 0 && gold.price > 0 && <span>
        {t('depth.ratio')} <b>{(gold.price / silver.price).toFixed(2)}</b>
      </span>}
      {[gold, silver].map((q, i) => (q.marketTime || session) && <span key={q.id}>
        {t(i ? 'depth.silver' : 'depth.gold')} {session && <b data-tone={toneOf(move(q))}>{formatPct(move(q)!)}</b>} {q.marketTime}
      </span>)}
    </div>
  </div>;
}
