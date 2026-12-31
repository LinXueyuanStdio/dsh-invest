import { median } from './quote-comparison.tsx';
import { formatAmount, formatPct, toneOf } from '../format.ts';
import type { Translate } from '../i18n.ts';

/** Bars follow the source order. The dashed line marks the sample median. */
export function RankProfile({ values, t, locale, money = false }: {
  values: (number | undefined)[]; t: Translate; locale: string; money?: boolean;
}) {
  const valid = values.filter((n): n is number => Number.isFinite(n));
  if (valid.length < 3 || values[0] == null || !Number.isFinite(values[0])) return null;
  const mid = median(valid);
  const gap = Math.abs(values[0] - mid);
  const floor = Math.min(...valid, 0);
  const span = Math.max(...valid, 0) - floor;
  if (!span) return null;
  const y = (v: number) => 40 - 38 * (v - floor) / span;
  const step = 120 / values.length;
  const fmt = (n: number) => money ? formatAmount(n, locale) : formatPct(n);
  return <div className="dsh-invest-market-lens dsh-invest-market-rank-summary">
    <div>{t('lens.top')}<strong data-tone={toneOf(values[0])}>{fmt(values[0])}</strong></div>
    <svg viewBox="0 0 120 42" preserveAspectRatio="none" aria-hidden="true">
      {values.map((v, i) => v == null || !Number.isFinite(v) ? null : <rect key={i} data-tone={toneOf(v)} fill="currentColor"
        x={(i + .12) * step} y={Math.min(y(0), y(v))} width={step * .76} height={Math.abs(y(v) - y(0))}
        opacity={i === 0 ? 1 : .64} rx={Math.min(2, step / 4)} />)}
      <path d={`M0 ${y(mid)}h120`} stroke="var(--market-text)" strokeDasharray="3 2" />
    </svg>
    <div>{t('lens.rank')}<strong>{fmt(mid)}</strong></div>
    <span>{t('lens.gap')} {money ? formatAmount(gap, locale) : t('lens.pp', { value: gap.toFixed(2) })}</span>
  </div>;
}
