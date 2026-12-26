import { finite } from '../shared/market.ts';
export const pct = (v?: number) => (finite(v) ? (v > 0 ? '+' : '') + v.toFixed(2) + '%' : '—');
export const price = (v?: number | null) =>
  finite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—';
export function amount(v: number | undefined, zh: boolean) {
  if (!finite(v)) return '—';
  const n = Math.abs(v);
  const [unit, label] = zh
    ? n >= 1e8
      ? ([1e8, '亿'] as const)
      : ([1e4, '万'] as const)
    : n >= 1e9
      ? ([1e9, 'B'] as const)
      : ([1e6, 'M'] as const);
  return (v / unit).toFixed(2) + label;
}
export const tone = (n?: number) =>
  !n
    ? undefined
    : n > 0
      ? 'color-mix(in srgb,var(--ic-up) 76%, var(--ic-text))'
      : 'color-mix(in srgb,var(--ic-down) 76%, var(--ic-text))';
