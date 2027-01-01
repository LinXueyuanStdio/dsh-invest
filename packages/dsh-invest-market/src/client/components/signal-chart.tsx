import { useState, type PointerEvent } from 'react';
import type { Translate } from '../i18n.ts';

export interface Sample {
  date: string;
  value: number | null;
  compare?: number | null;
}

interface Props {
  t: Translate;
  rows: Sample[];
  label: string;
  format: (value: number) => string;
  second?: string;
  formatSecond?: (value: number) => string;
  bands?: 'heat' | 'valuation';
  zero?: boolean;
}

function scale(values: number[]) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  return (value: number) => max === min ? 50 : (max - value) / (max - min) * 100;
}

// Both lines use the same dates. A null is a gap, including on a missing benchmark day.
function path(values: (number | null | undefined)[], y: (n: number) => number) {
  return values.map((value, i) => value == null ? '' :
    (values[i - 1] == null ? 'M' : 'L') + (i * 320 / (values.length - 1)).toFixed(2) + ',' + y(value).toFixed(2)).join('');
}

export function SignalChart({ t, rows, label, second, format, formatSecond, bands, zero }: Props) {
  const [cursor, setCursor] = useState<number>();
  function inspect(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width) setCursor(Math.max(0, Math.round((event.clientX - rect.left) / rect.width * (rows.length - 1))));
  }
  const values = rows.flatMap(row => row.value ?? []);
  if (!values.length) return <p role="status">{t('returns.insufficient')}</p>;
  const other = rows.flatMap(row => row.compare ?? []);
  const domain = bands === 'heat' ? [0, 100] : [...values, ...(formatSecond ? [] : other), ...(zero ? [0] : [])];
  const y = scale(domain);
  const y2 = formatSecond && other.length ? scale(other) : y;
  const i = Math.min(cursor ?? rows.length - 1, rows.length - 1);
  const current = rows[i]!;
  const x = i * 320 / Math.max(1, rows.length - 1);
  const axisDate = (date: string) => date.length === 16 ? date.slice(11) : date;
  const firstText = current.value == null ? '—' : format(current.value);
  const secondText = current.compare == null ? '—' : (formatSecond ?? format)(current.compare);
  const sorted = bands === 'valuation' ? [...values].sort((a, b) => a - b) : [];
  const cut = (q: number) => y(sorted[Math.floor((sorted.length - 1) * q)]!);
  return <>
    <div className="dsh-invest-market-signal-readout">
      <span>{label} <b>{firstText}</b></span>
      {second && other.length > 0 && <span>{second} <b>{secondText}</b></span>}
      <time>{current.date}</time>
    </div>
    {values.length >= 2 && <div className="dsh-invest-market-signal-plot">
      <div><small>{format(Math.max(...domain))}</small><small>{format(Math.min(...domain))}</small></div>
      <svg role="slider" tabIndex={0} aria-label={label} aria-valuemin={1} aria-valuemax={rows.length}
        aria-valuenow={i + 1} aria-valuetext={[current.date, firstText, second && secondText].filter(Boolean).join(' ')}
        viewBox="0 -3 320 106" preserveAspectRatio="none"
        onPointerMove={inspect} onPointerDown={inspect}
        onPointerLeave={e => { if (e.pointerType === 'mouse') setCursor(undefined); }}
        onBlur={() => setCursor(undefined)}
        onKeyDown={e => {
          const next = { ArrowRight: i + 1, ArrowUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1,
            Home: 0, End: rows.length - 1 }[e.key];
          if (next == null) return;
          e.preventDefault();
          setCursor(Math.max(0, Math.min(rows.length - 1, next)));
        }}>
        {bands === 'heat' && [0, 1, 2, 3, 4, 5].map(n =>
          <rect key={n} y={n * 100 / 6} height={100 / 6} width="320"
            fill={n < 3 ? 'var(--market-up)' : 'var(--market-down)'} opacity={0.1 * Math.abs(n - 2.5)} />)}
        {bands === 'valuation' && sorted[0] !== sorted.at(-1) && <>
          <rect width="320" height={cut(.8)} fill="var(--market-up-bg)" />
          <rect width="320" y={cut(.2)} height={100 - cut(.2)} fill="var(--market-down-bg)" />
        </>}
        {[0, 50, 100].map(n => <path key={n} d={'M0,' + n + 'h320'} stroke="var(--market-divider)" strokeDasharray="3 3" />)}
        {zero && <path d={'M0,' + y(0) + 'h320'} stroke="var(--market-muted)" />}
        {other.length > 0 && <path d={path(rows.map(r => r.compare), y2)} stroke="var(--market-warn)" />}
        <path d={path(rows.map(r => r.value), y)} stroke="var(--market-accent)" strokeWidth="2" />
        <path d={'M' + x + ',0v100'} stroke="var(--market-muted)" strokeDasharray="2 2" />
        {current.value != null && <circle cx={x} cy={y(current.value)} r="2.5" fill="var(--market-accent)" />}
      </svg>
      <div><small>{axisDate(rows[0]!.date)}</small><small>{axisDate(rows.at(-1)!.date)}</small></div>
    </div>}
  </>;
}
