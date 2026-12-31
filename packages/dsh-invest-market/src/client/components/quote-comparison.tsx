import { useState } from 'react';
import type { Translate } from '../i18n.ts';
import { formatPct, toneOf } from '../format.ts';
import type { OverseasQuote } from '../market-data.ts';
import { MarketArt } from './market-art.tsx';

type Quote = Pick<OverseasQuote, 'id' | 'price' | 'low' | 'high' | 'changePct'>;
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

export function useComparison(quotes: readonly Quote[], scope = quotes) {
  const [showRange, setRange] = useState(false);
  const positions = quotes.flatMap(q => rangePosition(q) ?? []);
  const canRange = positions.length >= 2;
  const range = showRange && canRange;
  const values = range
    ? scope === quotes ? positions : scope.flatMap(q => rangePosition(q) ?? [])
    : scope.map(q => q.changePct).filter(Number.isFinite);
  return { range, values, canRange, toggle: () => setRange(!range) };
}

export function QuoteComparison({ market, comparison, t, reset }: {
  market: Market; comparison: ReturnType<typeof useComparison>; t: Translate; reset?: () => void;
}) {
  const { range, values, canRange, toggle } = comparison;
  if (values.length < 2 && !canRange) return null;
  const mid = values.length >= 2 ? median(values) : undefined;
  return <div className="dsh-invest-market-lens dsh-invest-market-snapshot" data-market={market}>
    <div className="dsh-invest-market-feature">
      <MarketArt motif={market}/>
      {mid != null && <>
        <span>{t(range ? 'lens.rangeMedian' : 'lens.changeMedian')} <b data-tone={range ? undefined : toneOf(mid)}>
          {range ? mid.toFixed(1) + '%' : formatPct(mid)}
        </b></span>
        <span>{t('lens.spread', { value: (Math.max(...values) - Math.min(...values)).toFixed(2) })}</span>
      </>}
      {canRange && <button type="button" className="dsh-invest-market-lens-toggle"
        onClick={() => { toggle(); reset?.(); }}>{t(range ? 'lens.change' : 'lens.range')}</button>}
    </div>
  </div>;
}

export function GroupFilter({ name, quotes, market, active, choose, t, range }: {
  name: string; quotes: readonly Quote[]; market: Market; active: boolean;
  choose: () => void; t: Translate; range: boolean;
}) {
  const values = quotes.flatMap(q => (range ? rangePosition(q) : q.changePct) ?? []).filter(Number.isFinite);
  const mid = values.length > 1 ? median(values) : undefined;
  return <button type="button" className="dsh-invest-market-lane" aria-pressed={active}
    aria-description={active ? t('lens.reset') : t('lens.filter', { group: name })}
    disabled={!quotes.length} onClick={choose}>
    <span className="dsh-invest-market-quote-region-title">{name}</span>
    {!active && mid != null && <span>{t('lens.median')} <b data-tone={range ? undefined : toneOf(mid)}>
      {range ? mid.toFixed(1) + '%' : formatPct(mid)}
    </b></span>}
    {!active && market === 'hk' && !range && values.length > 1 &&
      <span>{t('lens.rising', { up: values.filter(v => v > 0).length, n: values.length })}</span>}
    <span>{t(active ? 'lens.reset' : 'lens.focus')}</span>
  </button>;
}
