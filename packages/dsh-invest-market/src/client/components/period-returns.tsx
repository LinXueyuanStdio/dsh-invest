import { useState } from 'react';
import { CLOSES, type ClosingPrices } from '../../shared/closing-prices.ts';
import { formatPct, toneOf } from '../format.ts';
import type { Translate } from '../i18n.ts';
import type { MarketTabProps } from '../types.ts';
import { BatchSection } from './batch-section.tsx';
import { toneClass } from './modules/shared.tsx';
import { Sparkline } from './sparkline.tsx';

type Instrument = { ticker: string; name: string };
type Props = {
  page: Pick<MarketTabProps, 'active' | 'data' | 'nonce'>;
  kind: keyof typeof CLOSES;
  instruments: Instrument[];
  t: Translate;
};

// The same start and end sessions apply to every line. Never bridge gaps or
// silently shorten the interval for a suspended or recently listed ETF.
export function periodReturns({ series }: ClosingPrices, instruments: Instrument[], days: number) {
  const byCode = new Map(series.map(line => [line.ticker, line.points]));
  const dates = [...new Set(instruments.flatMap(({ ticker }) =>
    byCode.get(ticker)?.map(point => point.date) ?? []))].sort().slice(-days - 1);
  if (dates.length <= days) return undefined;
  const rows = instruments.map(({ name, ticker }) => {
    const points = byCode.get(ticker)?.slice(-days - 1);
    if (!points || points.length !== dates.length || points.some((point, i) => point.date !== dates[i])) {
      return { name, ticker };
    }
    const prices = points.map(point => point.close);
    return { name, ticker, prices, change: (prices[days]! / prices[0]! - 1) * 100 };
  });
  return { start: dates[0], end: dates[days], rows };
}

export function PeriodReturns({ page, kind, instruments, t }: Props) {
  const [days, setDays] = useState(20);
  return <div data-period-returns={kind}>
    <BatchSection<ClosingPrices> data={page.data} active={page.active} nonce={page.nonce} scene={CLOSES[kind]}
      tickers={instruments.map(row => row.ticker)} title={t(kind === 'index' ? 'returns.index' : 'returns.etf')} t={t}
      controls={[5, 20, 60].map(n => <button type="button" key={n} data-days={n} aria-pressed={days === n}
        className="dsh-invest-market-segment" onClick={() => setDays(n)}>{t('returns.days', { n })}</button>)}>
      {value => {
        const result = periodReturns(value, instruments, days);
        if (!result) return <small role="status">{t('returns.insufficient')}</small>;
        return <>
          <small>{result.start} – {result.end} · {t(kind === 'index' ? 'returns.close' : 'returns.adjusted')}</small>
          <div className="dsh-invest-market-period-grid">
            {result.rows.map(row => <div className="dsh-invest-market-period-row" key={row.ticker} data-ticker={row.ticker}>
              <span>{row.name}<small>{row.ticker}</small></span>
              {row.prices ? <>
                <Sparkline points={row.prices} baseline={row.prices[0]} label={t('returns.chart', { name: row.name, n: days })}
                  tone={toneOf(row.change)} area />
                <b className={toneClass(toneOf(row.change))}>{formatPct(row.change)}</b>
              </> : <small>{t('returns.insufficient')}</small>}
            </div>)}
          </div>
        </>;
      }}
    </BatchSection>
  </div>;
}
