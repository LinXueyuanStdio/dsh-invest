import { useState, type PointerEvent } from 'react';
import { nearestMinute, type ActivityPlot } from '../../activity.ts';
import { formatPct, formatPrice, formatSigned, toneOf } from '../../format.ts';
import type { Translate } from '../../i18n.ts';
import { indexTargetOf } from '../../instrument-target.ts';
import type { OpenInstrumentTarget } from '../../types.ts';

type Point = ActivityPlot['path'][number];
type Props = {
  plot: ActivityPlot;
  pinned?: Point;
  pin: (time?: string) => void;
  locale: string;
  t: Translate;
  onOpenInstrument?: (target: OpenInstrumentTarget) => void;
  retry?: () => void;
};

const fields = [
  ['open', 'shortOpen'], ['high', 'shortHigh'], ['low', 'shortLow'], ['averagePrice', 'shortAverage'],
] as const;

export function ActivityChart({ plot, pinned, pin, locale, t, onOpenInstrument, retry }: Props) {
  const { path, tags, previousClose } = plot;
  const [hover, preview] = useState<string>();
  const cursor = (hover && path.find(p => p.time === hover)) || pinned;
  const point = cursor ?? path.at(-1)!;
  const position = path.indexOf(point);
  const price = (n: number) => formatPrice(n, locale);
  const change = formatSigned(point.price - previousClose, locale);
  const pct = formatPct(point.pct);
  const points = path.map(p => p.x + ',' + p.y).join(' ');
  const name = t('index.sse');
  const details = fields.flatMap(([key, short]) => {
    const value = point[key];
    return value == null ? [] : [{ key, title: t(`activity.${key}`), label: t(`activity.${short}`), value: price(value) }];
  });
  const baseline = t('globalQuote.prevClose') + ' ' + price(previousClose);
  const description = [point.time, price(point.price), change, pct, baseline, ...details.map(d => d.title + ' ' + d.value)];
  function inspect(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width) return nearestMinute(path, 100 * (e.clientX - box.left) / box.width).time;
    return undefined;
  }
  function commit(time?: string) {
    preview(undefined);
    pin(time);
  }

  return <>
    <div className="dsh-invest-market-activity-caption">
      {onOpenInstrument ? <button type="button" className="dsh-invest-market-index-link"
        onClick={() => onOpenInstrument(indexTargetOf('sh000001', name))}>{name} ›</button> : <span>{name}</span>}
      <span data-tone={toneOf(point.pct)}><strong>{price(point.price)}</strong> {change} {pct}</span>
      <span className="dsh-invest-market-activity-clock" data-active={!!cursor}>{point.time}</span>
      {pinned && <button type="button" className="dsh-invest-market-text-button" onClick={() => commit()}>{t('activity.back')}</button>}
      {retry && <button type="button" className="dsh-invest-market-text-button"
        onClick={retry}>{t('state.staleChip')} · {t('state.retry')}</button>}
    </div>
    <div className="dsh-invest-market-activity-plot">
      <svg role="slider" tabIndex={0} aria-label={t('activity.sse')} aria-valuemin={1} aria-valuemax={path.length}
        aria-valuenow={position + 1} aria-valuetext={description.join(' ')}
        viewBox="0 0 100 100" preserveAspectRatio="none"
        onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          preview(inspect(e));
        }}
        onPointerMove={e => {
          if (e.currentTarget.hasPointerCapture(e.pointerId) || (e.pointerType === 'mouse' && !pinned)) preview(inspect(e));
        }}
        onPointerUp={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) commit(inspect(e)); }}
        onPointerLeave={() => preview(undefined)} onPointerCancel={() => preview(undefined)}
        onKeyDown={e => {
          const next = { ArrowLeft: position - 1, ArrowRight: position + 1, ArrowDown: position - 1,
            ArrowUp: position + 1, Home: 0, End: path.length - 1 }[e.key];
          if (next == null && e.key !== 'Escape') return;
          e.preventDefault();
          e.stopPropagation();
          commit(next == null ? undefined : path[Math.max(0, Math.min(path.length - 1, next))]!.time);
        }}>
        <path d="M0 50H100 M25 0V100 M50 0V100 M75 0V100" stroke="var(--market-divider)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        <polygon points={path[0]!.x + ',100 ' + points + ' ' + path.at(-1)!.x + ',100'} fill="var(--market-accent)" opacity=".09" />
        <polyline points={points} fill="none" stroke="var(--market-accent)" strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {cursor && <path d={`M${point.x} 0V100 M0 ${point.y}H100`} stroke="var(--market-text-soft)" strokeDasharray="3 2"
          vectorEffect="non-scaling-stroke" />}
      </svg>
      {Array.from(tags).sort(([a], [b]) => a - b).map(([slot, { event, point: anchor }]) => {
        const above = slot % 2 === 0;
        return <div key={slot} data-tone={event.kind === 'down' ? 'down' : 'up'} data-above={above}
          style={{ left: (slot - slot % 2) * 100 / 6 + '%' }}>
          <span style={{ left: anchor.x * 3 - Math.floor(slot / 2) * 100 + '%', height: (above ? anchor.y : 100 - anchor.y) + '%' }} />
          <button type="button" aria-pressed={anchor === pinned}
            aria-label={[event.theme, event.time, event.stock.name, t(`activity.${event.kind}`)].join(' ')}
            onClick={() => commit(anchor === pinned ? undefined : anchor.time)}>{event.theme}</button>
        </div>;
      })}
      {cursor && <i aria-hidden="true" style={{ left: point.x + '%', top: point.y + '%' }} />}
    </div>
    <div className="dsh-invest-market-activity-caption">
      {cursor ? <>
        <span>{baseline}</span>
        {details.map(d => <span key={d.key} title={d.title}>{d.label} {d.value}</span>)}
      </> : <><span>09:30</span><span>11:30 / 13:00</span><span>15:00</span></>}
    </div>
  </>;
}
