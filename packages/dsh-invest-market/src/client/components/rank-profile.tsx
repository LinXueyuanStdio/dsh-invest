import { median } from './quote-comparison.tsx';
import { formatAmount, formatPct, toneOf } from '../format.ts';
import type { Translate } from '../i18n.ts';

export function RankProfile({ values, t, locale, money = false }: {
  values: (number | undefined)[]; t: Translate; locale: string; money?: boolean;
}) {
  const valid = values.filter((n): n is number => Number.isFinite(n));
  if (valid.length < 3 || values[0] == null || !Number.isFinite(values[0])) return null;
  const mid = median(valid);
  const gap = Math.abs(values[0] - mid);
  return <div className="dsh-invest-market-lens dsh-invest-market-rank-summary">
    <span>{t('lens.rank')} <b data-tone={toneOf(mid)}>{money ? formatAmount(mid, locale) : formatPct(mid)}</b></span>
    <span>{t('lens.gap')} {money ? formatAmount(gap, locale) : t('lens.pp', { value: gap.toFixed(2) })}</span>
  </div>;
}
