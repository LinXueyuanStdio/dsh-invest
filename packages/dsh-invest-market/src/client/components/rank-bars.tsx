import { useState, type ReactNode } from 'react';
import type { Translate } from '../i18n.ts';
import { formatAmount, formatEtfPrice, formatPct, toneOf } from '../format.ts';
import type { EtfQuoteRow, TopCoinRow } from '../market-data.ts';
import { median } from './quote-comparison.tsx';

type Metric = {
  id: string;
  values: (number | undefined)[];
  format: (value: number) => string;
  signed?: boolean;
};

/** Index by identity so an open readout follows reordering during the next frame. */
function RankBars({ t, metrics, rows, detail }: {
  t: Translate; metrics: Metric[]; rows: readonly { id: string; name: string }[]; detail: (i: number) => ReactNode;
}) {
  const [key, setKey] = useState('');
  const [selected, select] = useState('');
  const available = metrics.filter(m => m.values.filter(Number.isFinite).length >= 2);
  const metric = available.find(m => m.id === key) ?? available[0];
  if (!metric || rows.length < 3) return null;
  const values = metric.values.filter((v): v is number => v != null && Number.isFinite(v));
  const min = Math.min(...values, 0);
  const max = metric.id === 'position' ? 100 : Math.max(...values, 0);
  const mid = median(values);
  const y = (v: number) => 46 - 42 * (v - min) / (max - min || 1);
  const first = rows.findIndex((r, i) => r.id === selected && Number.isFinite(metric.values[i]));
  const index = first < 0 ? metric.values.findIndex(Number.isFinite) : first;
  const current = metric.values[index]!;
  return <div className="dsh-invest-market-depth dsh-invest-market-depth-bars">
    <div className="dsh-invest-market-depth-tools">
      {available.map(m => <button type="button" key={m.id} className="dsh-invest-market-depth-action"
        aria-pressed={metric.id === m.id} onClick={() => setKey(m.id)}>{t('depth.' + m.id)}</button>)}
    </div>
    <div className="dsh-invest-market-depth-title">
      <span>{t('depth.median')} · {metric.format(mid)}</span><span>{t('depth.barsHint')}</span>
    </div>
    <div className="dsh-invest-market-bars-plot">
      {rows.map(({ id, name }, i) => {
        const n = metric.values[i];
        const valid = n != null && Number.isFinite(n);
        const label = '#' + (i + 1) + ' ' + name + ' · ' + (valid ? metric.format(n) : '—');
        return <button key={id} type="button" aria-pressed={index === i} disabled={!valid} aria-label={label}
          title={label} onClick={() => select(id)} data-tone={valid && metric.signed ? toneOf(n) : undefined}>
          <svg viewBox="0 0 30 50" preserveAspectRatio="none" aria-hidden="true">
            <path d={`M0 ${y(0)}h30`} stroke="var(--market-muted)" opacity=".4" />
            {valid && <rect x="4" width="22" rx="2" fill="currentColor"
              y={Math.min(y(0), y(n))} height={Math.abs(y(0) - y(n))} />}
            <path d={`M0 ${y(mid)}h30`} stroke="var(--market-text)" strokeDasharray="2 2" />
          </svg>
          {i + 1}
        </button>;
      })}
    </div>
    <div aria-live="polite">
      <div className="dsh-invest-market-depth-title"><b>#{index + 1} {rows[index]!.name}</b>
        <b data-tone={metric.signed ? toneOf(current) : undefined}>{metric.format(current)}</b></div>
      <div className="dsh-invest-market-bars-notes">{detail(index)}</div>
    </div>
  </div>;
}

export function sessionMove(row: EtfQuoteRow) {
  return row.open != null && row.open > 0 ? 100 * (row.price / row.open - 1) : undefined;
}
export function PriceBars({ rows, t, locale, turnover }: {
  rows: readonly EtfQuoteRow[]; t: Translate; locale: string; turnover: boolean;
}) {
  const amount = { id: 'turnover', values: rows.map(r => r.amount), format: (n: number) => formatAmount(n, locale) };
  const change = { id: 'day', values: rows.map(r => r.changePct), signed: true, format: formatPct };
  const metrics = [
    ...(turnover ? [amount, change] : [change, amount]),
    { id: 'fromOpen', values: rows.map(sessionMove), signed: true, format: formatPct },
    { id: 'position', values: rows.map(({ price, low, high }) =>
      low != null && high != null && high > low && low <= price && price <= high
        ? (price - low) * 100 / (high - low) : undefined), format: (n: number) => n.toFixed(1) + '%' },
  ];
  return <RankBars t={t} metrics={metrics} rows={rows.map(r => ({ id: r.code, name: r.name }))} detail={i => {
    const row = rows[i]!;
    return <>
      {row.open != null && <span>{t('etf.detail.open')} {formatEtfPrice(row.open, locale)}</span>}
      {row.low != null && row.high != null && <span>{t('depth.dayRange')} {formatEtfPrice(row.low, locale)} / {formatEtfPrice(row.high, locale)}</span>}
      {row.marketTime && <span>{row.marketTime}</span>}
    </>;
  }} />;
}

export function CoinBars({ rows, t, locale, benchmark, ranking }: {
  rows: readonly TopCoinRow[]; t: Translate; locale: string; benchmark: number | undefined; ranking: string;
}) {
  const amount = (n: number) => '$' + formatAmount(n, locale);
  const metrics: Metric[] = [
    { id: 'change24', values: rows.map(r => r.changePct24h), format: formatPct, signed: true },
    { id: 'activity', values: rows.map(r => r.volume24h != null && r.marketCap != null && r.marketCap > 0
      ? 100 * r.volume24h / r.marketCap : undefined), format: n => n.toFixed(2) + '%' },
  ];
  if (benchmark != null) metrics.push({ id: 'vs', values: rows.map(r => r.changePct24h - benchmark),
    format: n => t('depth.pp', { n: (n > 0 ? '+' : '') + n.toFixed(2) }), signed: true });
  if (ranking === 'coin-cap') metrics.unshift({ id: 'cap', values: rows.map(r => r.marketCap), format: amount });
  if (ranking === 'coin-volume') metrics.unshift({ id: 'volume', values: rows.map(r => r.volume24h), format: amount });
  return <RankBars t={t} metrics={metrics} rows={rows} detail={i => {
    const row = rows[i]!;
    return <>
      {row.rank > 0 && <span>{t('depth.rank')} #{row.rank}</span>}
      {row.marketCap != null && <span>{t('depth.cap')} {amount(row.marketCap)}</span>}
      {row.volume24h != null && <span>{t('depth.volume')} {amount(row.volume24h)}</span>}
      {benchmark != null && <span>{t('depth.relative')} · {formatPct(benchmark)}</span>}
    </>;
  }} />;
}
