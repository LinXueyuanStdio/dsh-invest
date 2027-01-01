import { useEffect, useState, type ReactNode } from 'react';
import { ZONES, type Curve, type Hours, type MacroEvent, type Point } from '../../../shared/global-scenes.ts';
import { marketClock } from '../../world-clock.ts';
import { formatPct, formatPrice, toneOf } from '../../format.ts';
import { fxTargetOf, futuresInstrumentOf } from '../../instrument-link.ts';
import type { MarketTabProps } from '../../types.ts';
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

export function Metric({ label, value, detail, change, onClick, title }: {
  label: string; value: string; detail?: string; change?: number; onClick?: (() => void) | undefined; title?: string | undefined;
}) {
  const content = <>
    <span>{label}</span><strong>{value}</strong>
    <span className={toneClass(toneOf(change))}>{detail}</span>
  </>;
  return onClick
    ? <button type="button" className="dsh-invest-market-world-row is-clickable" title={title}
        aria-description={title} onClick={onClick}>{content}</button>
    : <div className="dsh-invest-market-world-row" title={title}>{content}</div>;
}

export function Quotes({ data, names, locale, t, fx, open }: Copy & {
  data: OverseasPayload; names: Record<string, string>; fx?: boolean; open: MarketTabProps['onOpenInstrument'];
}) {
  const price = (n: number | null) => n == null ? '—' : fx ? n.toFixed(4) : formatPrice(n, locale);
  return <>{Object.entries(names).map(([id, label]) => {
    const q = data.quotes.find(item => item.id === id);
    const target = fx ? fxTargetOf(label) : { ...futuresInstrumentOf(id), template: 'market:index' };
    const title = q && [t('quote.ohlc', {
      open: price(q.open), high: price(q.high), low: price(q.low), prevClose: price(q.previousClose),
    }), q.marketTime].filter(Boolean).join(' · ');
    return <Metric key={id} label={label} value={q ? price(q.price) : '—'} title={title}
      onClick={open && q ? () => open({ ...target, name: label, price: q.price, changePct: q.changePct }) : undefined}
      change={q?.changePct} detail={q ? formatPct(q.changePct) : '—'} />;
  })}</>;
}

function signed(n: number) {
  return (n > 0 ? '+' : '') + n.toFixed(1);
}

export function Rate({ label, points, onOpen }: {
  label: string; points: readonly Point[]; onOpen?: ((price: number) => void) | undefined;
}) {
  const current = points.at(-1);
  const prev = points.at(-2);
  const delta = current && prev ? (current.value - prev.value) * 100 : undefined;
  return <Metric label={label + (current ? ' · ' + current.date : '')}
    title={prev && prev.date + ' · ' + prev.value.toFixed(3) + '%'}
    onClick={current && onOpen ? () => onOpen(current.value) : undefined}
    value={current ? current.value.toFixed(3) + '%' : '—'} change={delta}
    detail={delta === undefined ? '—' : signed(delta) + ' bp'} />;
}

const tenors = ['3m', '1y', '2y', '5y', '10y', '30y'];
export function Treasury({ curve, t }: { curve: Curve; t: Translate }) {
  const [selected, select] = useState<string>();
  const date = curve['10y']?.at(-1)?.date;
  if (!date) return <span>{t('state.emptyHint')}</span>;
  const series = selected && curve[selected];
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
          <circle cx={x} cy={y(n)} r={selected === tenors[i] ? 5 : 3} fill="currentColor" />
        </g>;
      })}
    </svg>
    <div className="dsh-invest-market-world-tenors">{tenors.map((key, i) =>
      <button type="button" key={key} disabled={values[i] === undefined} aria-pressed={selected === key}
        onClick={() => select(selected === key ? undefined : key)}>
        {key.toUpperCase()}<strong>{values[i] === undefined ? '—' : values[i].toFixed(2) + '%'}</strong>
      </button>)}</div>
    {selected && series && series.at(-1)?.date === date && <Rate label={selected.toUpperCase()} points={series} />}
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

const landmarks: Record<typeof ZONES[number], string> = {
  'Asia/Shanghai': 'M2 38h51M5 38V26h5v12m2 0 7-28 7 28m-7-35v35m-5-17h10m5 17V14l7-3v27m3 0V6l7 2 3 30m-9-7 7-18',
  'Asia/Hong_Kong': 'M1 38h51M3 36V22h6v14m3 0V11h9v25m-9 0 9-13-9-12m0 12 9 13m-5-25V5m9 31V17l7-4v23m4-6 6-14v14zm8 0 5-2-5-9zm-10 2h18l-4 4H38z',
  'Asia/Tokyo': 'M2 38h51M7 38v-8h13v8m-10-8v-7h8v7m-13-7 9-5 8 5zM14 18v-5m9 25q10-10 13-29 3 19 13 29m-21-8h16m-13-8h10M36 9V2m-9 36q9-10 18 0',
  'Europe/London': 'M2 38h51M7 38V15h10v23M5 15l7-11 7 11zM12 4V1m-5 24h10m4 13V26l4-5 4 5v12m2 0V26h18v12m-14-8v5m5-5v5m5-5v5M9 20a3 3 0 1 0 6 0 3 3 0 1 0-6 0m3-2v2l2 1',
  'America/New_York': 'M2 38h51M4 38V24h7v14m3 0V17h2v-5h2V8h4v4h2v5h2v21M20 8V2m0 17v15m9 4V20h6v18m3 0V11l8-4 3 31m-7-25v22',
};

export function Clocks({ clocks, t }: { clocks: Hours[]; t: Translate }) {
  const [city, setCity] = useState<string>();
  const selected = clocks.find(clock => clock.timezone === city);
  const now = useMinute();
  return <>
    <div className="dsh-invest-market-world-clocks">
      {ZONES.map(zone => {
        const hours = clocks.find(item => item.timezone === zone);
        const { time, open, minutes, paused, breakNext } = marketClock(now, zone, hours);
        const duration = minutes && t(minutes < 60 ? 'world.minutes' : 'world.duration',
          { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
        const next = open ? breakNext ? 'world.pause' : 'world.closes' : paused ? 'world.resumes' : 'world.next';
        return <button type="button" key={zone} data-open={open} data-paused={paused}
          title={hours?.sessions.map(s => s.open + '–' + s.close).join(' · ')}
          disabled={!hours?.sessions.length} aria-expanded={city === zone}
          onClick={() => setCity(city === zone ? undefined : zone)}>
          <svg aria-hidden="true" viewBox="0 0 55 42" fill="none" stroke="currentColor" strokeWidth="1.3"
            strokeLinejoin="round" strokeLinecap="round"><path d={landmarks[zone]} /></svg>
          <span>{t('world.' + zone.split('/')[1])}</span>
          <time>{time}</time>
          <span>{open ? t('world.open') : paused ? t('world.paused') : open === false ? t('state.closed') : ''}</span>
          <small>{duration ? t(next, { duration }) : open === undefined ? t('world.noHours') : '—'}</small>
        </button>;
      })}
    </div>
    {selected && <small className="dsh-invest-market-world-sessions">
      {t('world.' + selected.timezone.split('/')[1])} · {selected.sessions.map(s => s.open + '–' + s.close).join(' / ')} · {selected.timezone}
    </small>}
  </>;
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
