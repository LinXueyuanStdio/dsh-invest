import { useEffect, useState, type ReactNode } from 'react';
import { ZONES, type Curve, type Hours, type MacroEvent, type Point } from '../../../shared/global-scenes.ts';
import { marketClock } from '../../world-clock.ts';
import { formatPct, formatPrice, toneOf } from '../../format.ts';
import type { Translate } from '../../i18n.ts';
import type { OverseasPayload } from '../../market-data.ts';
import { hiddenByConfiguration, type DatasetState } from '../../use-dataset.ts';
import { Chip, SectionBody, SkeletonRows, dataChip, toneClass } from './shared.tsx';

interface Copy { t: Translate; locale: string }

// 卡内各组独立恢复，避免单源失败遮掉同卡的其它报价。
export function Part<T>({ state, t, locale, children, label }: Copy & {
  label?: string; state: DatasetState<T>; children: (data: T) => ReactNode;
}) {
  const chip = dataChip(t, state, locale);
  const missing = hiddenByConfiguration(state);
  return <>
    {label && state.status !== 'ready' && <small>{label}</small>}
    {missing && <span role="status">{t('error.not-covered')}</span>}
    {state.status === 'ready' && chip && <Chip spec={chip} />}
    {(missing || state.status === 'ready' && (state.stale || state.cached)) &&
      <button type="button" className="dsh-invest-market-text-button" onClick={state.retry}>{t('state.retry')}</button>}
    <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={2} />}>{children}</SectionBody>
  </>;
}

export function Metric({ label, value, detail, change }: {
  label: string; value: string; detail?: string; change?: number;
}) {
  return <div className="dsh-invest-market-world-row">
    <span>{label}</span><strong>{value}</strong>
    <span className={toneClass(toneOf(change))}>{detail}</span>
  </div>;
}

export function Quotes({ data, names, locale, digits }: {
  data: OverseasPayload; names: Record<string, string>; locale: string; digits?: number;
}) {
  return <>{Object.entries(names).map(([id, label]) => {
    const q = data.quotes.find(item => item.id === id);
    return <Metric key={id} label={label} value={!q ? '—' : digits ? q.price.toFixed(digits) : formatPrice(q.price, locale)}
      change={q?.changePct} detail={q ? formatPct(q.changePct) : '—'} />;
  })}</>;
}

function signed(n: number) {
  return (n > 0 ? '+' : '') + n.toFixed(1);
}

export function Rate({ label, points }: { label: string; points: readonly Point[] }) {
  const current = points.at(-1);
  const prev = points.at(-2);
  const delta = current && prev ? (current.value - prev.value) * 100 : undefined;
  return <Metric label={label + (current ? ' · ' + current.date : '')}
    value={current ? current.value.toFixed(3) + '%' : '—'} change={delta}
    detail={delta === undefined ? '—' : signed(delta) + ' bp'} />;
}

const tenors = ['3m', '1y', '2y', '5y', '10y', '30y'];
export function Treasury({ curve, t }: { curve: Curve; t: Translate }) {
  const date = curve['10y']?.at(-1)?.date;
  if (!date) return <span>{t('state.emptyHint')}</span>;
  const values = tenors.map(key => curve[key]?.find(point => point.date === date)?.value);
  const spread = values[4] !== undefined && values[2] !== undefined ? (values[4] - values[2]) * 100 : undefined;
  const numbers = values.filter((value): value is number => value !== undefined);
  const low = Math.min(...numbers);
  const range = Math.max(...numbers) - low;
  const y = (n: number) => range ? 72 - 60 * (n - low) / range : 42;
  return <>
    <Metric label={date} value="10Y − 2Y" detail={spread === undefined ? '—' : signed(spread) + ' bp'} />
    <svg className="dsh-invest-market-world-curve" viewBox="0 0 300 84" aria-hidden="true">
      {[12, 42, 72].map(h => <path key={h} d={`M0 ${h}h300`} stroke="var(--market-border)" />)}
      {values.map((n, i) => {
        const prev = values[i - 1];
        const x = 25 + 50 * i;
        return n === undefined ? null : <g key={i}>
          {prev !== undefined && <line x1={x - 50} y1={y(prev)} x2={x} y2={y(n)} stroke="currentColor" strokeWidth="2" />}
          <circle cx={x} cy={y(n)} r="3" fill="currentColor" />
        </g>;
      })}
    </svg>
    <div className="dsh-invest-market-world-tenors">{tenors.map((key, i) =>
      <span key={key}>{key.toUpperCase()}<strong>{values[i] === undefined ? '—' : values[i].toFixed(2) + '%'}</strong></span>)}</div>
  </>;
}

function useMinute() {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const time = Date.now();
      set(time);
      timer = setTimeout(tick, 60_000 - time % 60_000);
    };
    tick();
    return () => clearTimeout(timer);
  }, []);
  return now;
}

export function Clocks({ clocks, t }: { clocks: Hours[]; t: Translate }) {
  const now = useMinute();
  return <div className="dsh-invest-market-world-clocks">
    {ZONES.map(zone => {
      const hours = clocks.find(item => item.timezone === zone);
      const { time, open, minutes } = marketClock(now, zone, hours);
      const duration = minutes ? t('world.duration', { hours: Math.floor(minutes / 60), minutes: minutes % 60 }) : '';
      return <div key={zone} data-open={open}>
        <span>{t('world.' + zone.split('/')[1])}</span><strong>{time}</strong>
        <small>{open ? t('world.open') : open === undefined ? t('state.empty') :
          minutes ? t('world.next', { duration }) : t('state.closed')}</small>
      </div>;
    })}
  </div>;
}

export function Events({ events, t }: { events: MacroEvent[]; t: Translate }) {
  const now = useMinute();
  const today = new Date(now + 8 * 3600000).toISOString().slice(0, 10);
  const items = events.filter(row => row.date === today).sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
  return <div className="dsh-invest-market-world-events">
    <small>{today} · {t('world.beijing')}</small>
    {!items.length && <p>{t('world.noEvents')}</p>}
    {items.map((row, i) => <div key={i}>
      <time>{row.time ?? '—'}</time>
      <div><strong>{row.country} {row.event}</strong>
        {(row.previous || row.forecast || row.actual) && <small>{t('world.previous')} {row.previous || '—'} · {t('world.forecast')} {row.forecast || '—'} · {t('world.actual')} {row.actual || '—'}</small>}
      </div>
    </div>)}
  </div>;
}
