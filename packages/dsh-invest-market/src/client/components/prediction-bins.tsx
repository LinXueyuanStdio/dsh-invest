import type { PredictionMarket } from '../../shared/prediction-scenes.ts';
import type { Translate } from '../i18n.ts';

export type Axis = 'distribution' | 'deadline';
export function bucket(market: PredictionMarket, axis: Axis, now: number) {
  if (axis === 'distribution') return Math.min(4, Math.floor(market.outcomes[0]!.price * 5));
  if (market.endsAt === undefined) return 4;
  const days = (market.endsAt - now) / 86_400_000;
  return days <= 1 ? 0 : days <= 7 ? 1 : days <= 30 ? 2 : 3;
}

export function PredictionBins({ t, tokens, axis, counts, selected, choose }: {
  t: Translate; tokens: boolean; axis: Axis; counts: number[];
  selected: number; choose: (axis: Axis, index: number) => void;
}) {
  const max = Math.max(...counts);
  if (!max) return null;
  const labels = axis === 'distribution'
    ? ['<20%', '20–40%', '40–60%', '60–80%', '≥80%']
    : ['soon', 'week', 'month', 'later', ...(counts[4] ? ['unknown'] : [])].map(k => t('depth.' + k));
  return <div className="dsh-invest-market-depth dsh-invest-market-bins">
    <div className="dsh-invest-market-depth-split">
      <div className="dsh-invest-market-bars-plot">
        {labels.map((label, i) => {
          const count = counts[i]!;
          const height = count / max * 38;
          return <button type="button" key={label} disabled={!count} aria-pressed={selected === i}
            onClick={() => choose(axis, selected === i ? -1 : i)}>
            {count}
            <svg aria-hidden="true">
              <rect x="18%" y={43 - height} width="64%" height={height} rx="3" fill="currentColor" />
              <line y1="44" y2="44" x2="100%" stroke="currentColor" opacity=".3" />
            </svg>
            {label}
          </button>;
        })}
      </div>
      <div className="dsh-invest-market-depth-readings">
        {tokens ? <b>{t('depth.deadline')}</b> : <div className="dsh-invest-market-depth-tools">
          {(['distribution', 'deadline'] as const).map(key => <button type="button" key={key}
            className="dsh-invest-market-depth-action" onClick={() => choose(key, -1)}
            aria-pressed={key === axis}>{t('depth.' + key)}</button>)}
        </div>}
        <div><b>{t('depth.count', { count: counts.reduce((a, b) => a + b, 0) })}</b>
          {selected < 0 ? t('depth.toggle') : <button type="button" className="dsh-invest-market-depth-action"
            onClick={() => choose(axis, -1)}>{labels[selected]} ×</button>}</div>
      </div>
    </div>
  </div>;
}
