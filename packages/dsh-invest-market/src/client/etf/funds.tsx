import { useState } from 'react';
import { formatPct, toneOf as tone } from '../format.ts';
import type { Translate } from '../i18n.ts';
import { etfInstrumentOf } from '../instrument-link.ts';
import type { MarketTabProps } from '../types.ts';
import type { Fund, Metric } from './model.ts';

type Column = Metric | 'rate' | 'shares' | 'aum' | 'price' | 'pct';

export function display(n?: number, signed = true) {
  if (n === undefined) return '—';
  if (n !== 0 && Math.abs(n) < 0.005) return n < 0 ? '>−0.01' : '<0.01';
  return `${signed && n > 0 ? '+' : ''}${n.toFixed(2)}`;
}

function csvCell(value: string | number | undefined) {
  if (typeof value !== 'string') return value ?? '';
  const safe = /^\s*[=+@-]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

function download(rows: Fund[], t: Translate, period: string) {
  const keys = ['aum', 'shares', 'flow', 'delta', 'rate', 'price', 'pct', 'amount'] as const;
  const csv = [
    [t('etf.column.fund'), t('etf.flow.code'), t('etf.flow.theme'), t('etf.flow.industry'), t('etf.flow.start'), t('etf.flow.estimated'),
      ...keys.map((key) => t('etf.field.' + key))],
    ...rows.map((row) => [row.name, row.code, row.category, row.industry, row.since, row.estimated ? 1 : 0, ...keys.map((key) => row[key])]),
  ].map((fields) => fields.map(csvCell).join(',')).join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  link.download = `ETF-${period}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function FundTable({ rows, metric, t, onOpen, period }: {
  rows: Fund[];
  metric: Metric;
  t: Translate;
  onOpen: MarketTabProps['onOpenInstrument'];
  period: string;
}) {
  const [order, setOrder] = useState<{ key: Column; asc: boolean }>();
  const [page, setPage] = useState(0);
  const columns: Column[] = metric === 'amount' ? ['amount', 'pct', 'price', 'shares']
    : metric === 'flow' ? ['flow', 'rate', 'delta', 'aum', 'shares', 'amount', 'pct'] : ['delta', 'rate', 'shares', 'amount', 'pct'];
  const { key, asc } = order ?? { key: metric, asc: false };
  const sorted = rows.slice().sort((a, b) => {
    const left = a[key], right = b[key];
    if (left === undefined || right === undefined) return Number(left === undefined) - Number(right === undefined);
    return asc ? left - right : right - left;
  });
  const pages = Math.ceil(rows.length / 8);
  const active = Math.max(0, Math.min(page, pages - 1));
  return (
    <div className="etf-detail">
      <div className="etf-tools">
        <strong>{t('etf.flow.detail', { count: rows.length })}</strong>
        <span className="etf-sub">{t('etf.flow.units')}</span>
        <button type="button" className="etf-link" disabled={!rows.length}
          onClick={() => download(sorted, t, period)}>{t('etf.flow.csv')}</button>
      </div>
      <div className="etf-scroll" onPointerDown={(event) => {
        if (event.currentTarget.scrollWidth > event.currentTarget.clientWidth) event.stopPropagation();
      }}>
        <table>
          <thead><tr>
            <th scope="col">{t('etf.column.fund')}</th>
            {columns.map((field) => (
              <th key={field} scope="col" aria-sort={key !== field ? 'none' : asc ? 'ascending' : 'descending'}>
                <button type="button" onClick={() => { setOrder({ key: field, asc: key === field && !asc }); setPage(0); }}>
                  {t('etf.field.' + field)}{key === field ? asc ? ' ↑' : ' ↓' : ''}
                </button>
              </th>
            ))}
          </tr></thead>
          <tbody key={active}>
            {sorted.slice(active * 8, active * 8 + 8).map((row) => {
              const target = etfInstrumentOf(row.code);
              const open = onOpen && target ? () => onOpen({
                ...target, template: 'market:etf', name: row.name,
                price: row.price, changePct: row.pct,
              }) : undefined;
              return (
                <tr key={row.code} onClick={open} data-open={!!open}>
                  <th scope="row">
                    <button type="button" disabled={!open} aria-label={t('instrument.open', { name: row.name })}>
                      {row.name}
                      <span className="etf-sub">{row.code} · {row.industry ?? row.category}</span>
                    </button>
                    {row.estimated && metric !== 'amount' && <span className="etf-alert">{t('etf.flow.estimated')}</span>}
                    {row.alert && <span className="etf-alert">{row.alert}</span>}
                  </th>
                  {columns.map((field) => {
                    const value = row[field];
                    const signed = ['delta', 'rate', 'flow', 'pct'].includes(field);
                    return (
                      <td key={field} data-tone={signed ? tone(value) : undefined}>
                        {value === undefined ? '—' : field === 'price' ? value.toFixed(3)
                          : field === 'rate' || field === 'pct' ? formatPct(value) : display(value, signed)}
                        {field === 'flow' && row.since && <span className="etf-sub">{t('etf.flow.since', { date: row.since })}</span>}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!rows.length && <div role="status" className="etf-sub">{t('etf.flow.noMatch')}</div>}
      {pages > 1 && (
        <div className="etf-pages">
          <button type="button" disabled={!active} onClick={() => setPage(active - 1)}>{t('etf.flow.prev')}</button>
          <span aria-live="polite">{active + 1} / {pages}</span>
          <button type="button" disabled={active + 1 === pages} onClick={() => setPage(active + 1)}>{t('etf.flow.next')}</button>
        </div>
      )}
    </div>
  );
}
