import { useId, useState, type PointerEvent } from 'react';
import type { Translate } from '../i18n.ts';
import { formatPct, toneOf } from '../format.ts';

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
  returns?: boolean;
}

function scale(values: number[]) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  return {
    y: (value: number) => max === min ? 50 : (max - value) / (max - min) * 100,
    tick: (y: number) => max === min && y !== 50 ? undefined : max - (max - min) * y / 100,
  };
}

// Both lines share a timeline. Missing prices break the path, including after the benchmark closes.
function path(values: (number | null | undefined)[], y: (n: number) => number) {
  return values.map((value, i) => value == null ? '' :
    (values[i - 1] == null ? 'M' : 'L') + (i * 320 / (values.length - 1)).toFixed(2) + ',' + y(value).toFixed(2)).join('');
}

const ticks = [0, 25, 50, 75, 100];
const axisDate = (date: string) => date.length === 16 ? date.slice(11) : date;
const relative = (value: number, base: number) => Math.round((value / base - 1) * 10000) / 100;

export function SignalChart({ t, rows, label, second, format, formatSecond, bands, zero, returns }: Props) {
  const [cursor, setCursor] = useState<number>();
  const fill = useId();
  function inspect(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width) setCursor(Math.max(0, Math.round((event.clientX - rect.left) / rect.width * (rows.length - 1))));
  }
  const values = rows.flatMap(row => row.value ?? []);
  if (!values.length) return <p role="status">{t('returns.insufficient')}</p>;
  const other = rows.flatMap(row => row.compare ?? []);
  const left = scale(bands === 'heat' ? [0, 100] : [...values, ...(formatSecond ? [] : other), ...(zero ? [0] : [])]);
  const right = formatSecond && other.length ? scale(other) : undefined;
  const base = returns && values[0]! > 0 ? values[0] : undefined;
  const i = Math.min(cursor ?? rows.length - 1, rows.length - 1);
  const current = rows[i]!;
  const x = i * 100 / Math.max(1, rows.length - 1);
  const firstText = current.value == null ? '—' : format(current.value);
  const secondText = current.compare == null ? '—' : (formatSecond ?? format)(current.compare);
  const change = base && current.value != null ? relative(current.value, base) : undefined;
  const sorted = bands === 'valuation' ? [...values].sort((a, b) => a - b) : [];
  const cut = (q: number) => left.y(sorted[Math.floor((sorted.length - 1) * q)]!);
  const line = values.length > 1 ? path(rows.map(r => r.value), left.y) : '';
  const shaded = !bands && !other.length && rows.length === values.length;
  return <>
    <div className="dsh-invest-market-signal-readout">
      <span>{label} <b data-tone={zero ? toneOf(current.value) : undefined}>{firstText}</b></span>
      {second && other.length > 0 && <span>{second} <b data-tone={zero && !right ? toneOf(current.compare) : undefined}>{secondText}</b></span>}
      {change != null && <small>{t('signals.return')} <b data-tone={toneOf(change)}>{formatPct(change)}</b></small>}
      <time>{current.date}</time>
    </div>
    {values.length >= 2 && <div className="dsh-invest-market-signal-plot">
      <div className="dsh-invest-market-signal-frame">
        <svg role="slider" tabIndex={0} aria-label={label} aria-valuemin={1} aria-valuemax={rows.length}
          aria-valuenow={i + 1} aria-valuetext={[current.date, firstText, second && secondText, change != null && formatPct(change)].filter(Boolean).join(' ')}
          viewBox="0 0 320 100" preserveAspectRatio="none"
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
              fill={n < 3 ? 'var(--market-up)' : 'var(--market-down)'} opacity={0.085 * Math.abs(n - 2.5)} />)}
          {bands === 'valuation' && sorted[0] !== sorted.at(-1) && <>
            <rect width="320" height={cut(.8)} fill="var(--market-up-bg)" />
            <rect width="320" y={cut(.2)} height={100 - cut(.2)} fill="var(--market-down-bg)" />
          </>}
          {ticks.map(n => <path key={n} d={'M0,' + n + 'h320'} stroke="var(--market-divider)" strokeDasharray="2 4" />)}
          {zero && <path d={'M0,' + left.y(0) + 'h320'} stroke="var(--market-muted)" />}
          {shaded && <>
            <defs><linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="var(--market-accent)" stopOpacity=".21" />
              <stop offset="1" stopColor="var(--market-accent)" stopOpacity=".015" />
            </linearGradient></defs>
            <path d={line + 'L320,100H0Z'} fill={'url(#' + fill + ')'} />
          </>}
          {other.length > 0 && <path d={path(rows.map(r => r.compare), (right ?? left).y)}
            stroke="var(--market-warn)" strokeWidth="1.4" />}
          <path d={line} stroke="var(--market-accent)" strokeWidth="1.8" />
          {cursor != null && <path d={'M' + x * 3.2 + ',0v100'} stroke="var(--market-muted)" strokeDasharray="2 2" />}
        </svg>
        {ticks.map(n => {
          const a = left.tick(n);
          const b = right?.tick(n);
          const pct = a != null && base ? relative(a, base) : undefined;
          return <div aria-hidden="true" className="dsh-invest-market-signal-tick" key={n} style={{ top: n + '%' }}>
            <span data-tone={zero ? toneOf(a) : undefined}>{a == null ? '' : format(a)}</span>
            {b != null && formatSecond && <span>{formatSecond(b)}</span>}
            {pct != null && <span data-tone={toneOf(pct)}>{formatPct(pct)}</span>}
          </div>;
        })}
        {current.value != null && <i aria-hidden="true" style={{ left: x + '%', top: left.y(current.value) + '%' }} />}
        {current.compare != null && cursor != null && <i aria-hidden="true"
          style={{ left: x + '%', top: (right ?? left).y(current.compare) + '%', background: 'var(--market-warn)' }} />}
      </div>
      <div className="dsh-invest-market-signal-dates"><span>{axisDate(rows[0]!.date)}</span>
        {rows.length > 2 && <span>{axisDate(rows[Math.floor(rows.length / 2)]!.date)}</span>}
        <span>{axisDate(rows.at(-1)!.date)}</span>
      </div>
    </div>}
  </>;
}
