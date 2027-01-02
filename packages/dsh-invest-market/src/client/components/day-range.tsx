import type { ReactNode } from 'react';
import { formatEtfPrice, formatPrice, type Tone } from '../format.ts';
import type { Translate } from '../i18n.ts';
import { toneClass } from './modules/shared.tsx';

/** 复用 ETF 详情的区间标尺。没有有效区间时不画中点，避免把缺值画成横盘。 */
export function DayRange({ low, high, price, t, locale, tone, precision = 2, format: customFormat, compact = false }: {
  low: number | null | undefined;
  high: number | null | undefined;
  price: number;
  t: Translate;
  locale: string;
  tone: Tone;
  precision?: 2 | 3;
  format?: typeof formatPrice;
  compact?: boolean;
}): ReactNode {
  if (low == null || high == null || !(high > low) || !(price >= low && price <= high)) return null;
  const format = customFormat ?? (precision === 3 ? formatEtfPrice : formatPrice);
  const start = format(low, locale);
  const end = format(high, locale);
  const position = ((price - low) / (high - low)) * 100 + '%';
  return (
    <span className={`dsh-invest-market-etf-range ${toneClass(tone)}`} role="img"
      aria-label={t('etf.detail.rangeLabel', { low: start, high: end, price: format(price, locale) })}>
      {!compact && <span className="dsh-invest-market-etf-range-label">{t('etf.detail.range')}</span>}
      <span className="dsh-invest-market-etf-range-track" aria-hidden="true">
        <span className="dsh-invest-market-etf-range-fill" style={{ width: position }} />
        <span className="dsh-invest-market-etf-range-dot" style={{ left: position }} />
      </span>
      <span className="dsh-invest-market-etf-range-ends" aria-hidden="true">
        <span>{start}</span><span>{end}</span>
      </span>
    </span>
  );
}
