import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from 'react';
import { CURVES, TENORS, type Tenor, type YieldPayload } from '../../shared/yields.ts';
import { toneOf } from '../format.ts';
import type { Translate } from '../i18n.ts';
import { hiddenByConfiguration, type DatasetState } from '../use-dataset.ts';
import { Section, SectionBody, SkeletonRows, dataChip, maybeChip, retryActionOf } from './modules/shared.tsx';
import { basisPoints, METRICS, plotSeries, yieldBook, yieldScale, type Curve, type Metric } from './yield-model.ts';

export { basisPoints };

const colors = { treasury: 'var(--market-accent)', bank_aaa: 'var(--yield-bank)', mtn_aaa: 'var(--yield-mtn)' };
const xAt = (i: number, count: number) => 100 * (i + .5) / count + '%';
const pct = (v?: number) => v == null ? '—' : v.toFixed(4) + '%';
function signed(v: number) {
  const rounded = Number(v.toFixed(2));
  return (rounded > 0 ? '+' : '') + rounded.toFixed(2);
}
function bp(t: Translate, v?: number) {
  return v == null ? '—' : t('depth.bp', { n: signed(v) });
}
function label(t: Translate, key: Tenor) {
  return t(key.startsWith('m') ? 'depth.months' : 'depth.years', { n: key.slice(1) });
}

function YieldPlot({ t, lines, metric, history, position, caption, focus, preview, commit }: {
  t: Translate; lines: ReturnType<typeof plotSeries>; metric: Metric; history: boolean;
  position: number; caption: string; focus?: Curve;
  preview: (index?: number) => void; commit: (index: number) => void;
}) {
  const scale = yieldScale(lines, metric);
  const count = lines[0]!.points.length;
  const x = (i: number) => xAt(i, count);
  const clamp = (i: number) => Math.max(0, Math.min(count - 1, i));
  const inspect = (event: PointerEvent<HTMLDivElement>, save: boolean) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width) {
      const i = clamp(Math.floor((event.clientX - rect.left) * count / rect.width));
      if (save) commit(i);
      else preview(i);
    }
  };
  return <div className="dsh-invest-market-yield-graph" role="slider" tabIndex={0}
    aria-label={t(history ? 'depth.history' : 'depth.pick') + ' · ' + t('yield.' + metric)}
    aria-valuemin={1} aria-valuemax={count} aria-valuenow={position + 1} aria-valuetext={caption}
    onPointerDown={event => {
      if (event.button !== 0) return;
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      inspect(event, false);
    }}
    onPointerMove={event => {
      if (event.currentTarget.hasPointerCapture(event.pointerId) || event.pointerType === 'mouse') inspect(event, false);
    }}
    onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) inspect(event, true); }}
    onPointerLeave={() => preview()} onPointerCancel={() => preview()}
    onKeyDown={event => {
      const target = { ArrowLeft: position - 1, ArrowDown: position - 1, ArrowRight: position + 1,
        ArrowUp: position + 1, Home: 0, End: count - 1 }[event.key];
      if (target == null) return;
      event.stopPropagation();
      event.preventDefault();
      commit(clamp(target));
    }}>
    {!scale ? <span role="status">{t(metric !== 'yield' ? 'yield.noComparison' : history ? 'depth.noData' : 'state.emptyHint')}</span> : <>
      {scale.ticks.map(v => <div className="dsh-invest-market-yield-grid" key={v} data-zero={v === 0}
        style={{ top: scale.y(v) }}><span>{v.toFixed(scale.digits)}{metric === 'yield' ? '%' : ''}</span></div>)}
      <svg aria-hidden="true">
        <line x1={x(position)} x2={x(position)} y2="100%" stroke="var(--market-muted)" strokeDasharray="3 3" />
        {lines.map(({ curve, points }) => <g key={curve} stroke={colors[curve]} fill={colors[curve]}
          opacity={focus && focus !== curve ? .2 : 1}>
          {points.map((v, j) => {
            if (v == null) return null;
            const before = points[j - 1];
            return <g key={j}>
              {before != null && <line x1={x(j - 1)} x2={x(j)} y1={scale.y(before)} y2={scale.y(v)}
                strokeWidth={curve === focus ? 2.6 : 1.8} strokeLinecap="round" />}
              <circle cx={x(j)} cy={scale.y(v)} r={j === position ? 4.5 : history ? 2 : 3}
                stroke="var(--market-sheet)" strokeWidth={j === position ? 1.5 : .8} />
            </g>;
          })}
        </g>)}
      </svg>
    </>}
  </div>;
}

function DateAxis({ dates, day }: { dates: string[]; day: number }) {
  const last = dates.length - 1;
  const ticks = new Set([0, Math.round(last / 4), Math.round(last / 2), Math.round(3 * last / 4), last]);
  // 游标读数优先，旁边太近的固定刻度暂时让位。
  return <div className="dsh-invest-market-yield-range" aria-hidden="true">
    {dates.map((date, i) => {
      if (i !== day && (!ticks.has(i) || Math.abs(i - day) < dates.length / 5)) return null;
      const left = 'clamp(18px, ' + xAt(i, dates.length) + ', 100% - 18px)';
      return <span key={date} data-current={i === day} style={{ left }}>{date.slice(5)}</span>;
    })}
  </div>;
}

function DateStrip({ dates, selected, day, pick, t }: {
  dates: string[]; selected: number; day: number; pick: (index: number) => void; t: Translate;
}) {
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = strip.current;
    const button = row?.children[selected];
    if (!row || !button) return;
    const reveal = () => {
      const bounds = row.getBoundingClientRect();
      const target = button.getBoundingClientRect();
      if (target.left < bounds.left || target.right > bounds.right) {
        row.scrollLeft += target.left - bounds.left - (bounds.width - target.width) / 2;
      }
    };
    reveal();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(reveal);
    observer.observe(row);
    return () => observer.disconnect();
  }, [dates, selected]);
  return <div className="dsh-invest-market-yield-dates" ref={strip} onPointerDown={event => event.stopPropagation()}>
    {dates.map((date, i) => <button key={date} type="button" aria-label={date} aria-pressed={day === i}
      onClick={() => pick(i)}>{i === dates.length - 1 ? t('depth.latest') : date.slice(5)}</button>)}
  </div>;
}

export function YieldChart({ rows, t }: YieldPayload & { t: Translate }) {
  const [selected, select] = useState('');
  const [chosen, choose] = useState<Tenor>('y10');
  const [history, switchMode] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const tableId = useId();
  const [metric, setMetric] = useState<Metric>('yield');
  const [hover, preview] = useState<number>();
  const [focus, highlight] = useState<Curve>();
  const book = useMemo(() => yieldBook(rows), [rows]);
  const { dates, value } = book;
  if (!dates.length) return <span>{t('state.emptyHint')}</span>;
  const latest = dates.length - 1;
  const selectedDay = dates.includes(selected) ? dates.indexOf(selected) : latest;
  const day = history && hover != null && hover <= latest ? hover : selectedDay;
  const tenor = !history && hover != null ? TENORS[hover] ?? chosen : chosen;
  const date = dates[day]!;
  const position = history ? day : TENORS.indexOf(tenor);
  const lines = plotSeries(book, day, tenor, history, metric);
  const pickDate = (index: number) => select(index === latest ? '' : dates[index]!);
  const commit = (index: number) => {
    preview(undefined);
    if (history) pickDate(index);
    else choose(TENORS[index]!);
  };
  const format = (v?: number) => metric === 'yield' ? pct(v) : bp(t, v);
  const caption = [date, label(t, tenor), ...lines.map(line => t('depth.' + line.curve) + ' ' + format(line.points[position]))].join(' · ');
  const slope = basisPoints(value(day, 'y10', 'treasury', 'yield'), value(day, 'y1', 'treasury', 'yield'));
  return <div className="dsh-invest-market-depth dsh-invest-market-yield">
    <div className="dsh-invest-market-depth-title dsh-invest-market-yield-toolbar">
      <div className="dsh-invest-market-depth-tools" role="group" aria-label={t('depth.curve')}>
        {[false, true].map(h => <button key={String(h)} type="button" aria-pressed={history === h}
          onClick={() => { preview(undefined); switchMode(h); }}>{t(h ? 'depth.history' : 'depth.term')}</button>)}
      </div>
      <div className="dsh-invest-market-depth-tools" role="group" aria-label={t('yield.metric')}>
        {METRICS.map(m => <button key={m} type="button" aria-pressed={m === metric}
          onClick={() => { setMetric(m); highlight(undefined); }}>{t('yield.' + m)}</button>)}
      </div>
      <div className="dsh-invest-market-depth-readings">
        <b>{date} · {label(t, tenor)}</b>
        <span>{t('depth.prev')} {dates[day - 1]?.slice(5) ?? '—'}</span>
      </div>
    </div>
    <div className="dsh-invest-market-yield-body">
      <div className="dsh-invest-market-yield-plot">
        <div className="dsh-invest-market-yield-cards">
          {CURVES.map(curve => {
            const change = value(day, tenor, curve, 'change');
            const treasury = curve === 'treasury';
            return <div key={curve}>
              <button type="button" disabled={treasury && metric === 'premium'} aria-pressed={focus === curve}
                aria-label={t('yield.focus', { name: t('depth.' + curve) })}
                onClick={() => highlight(focus === curve ? undefined : curve)}>
                <span><i style={{ background: colors[curve] }} />{t('depth.' + curve)}</span>
                <strong>{pct(value(day, tenor, curve, 'yield'))}</strong>
                <span data-tone={toneOf(change)}>{bp(t, change)}</span>
              </button>
              <div>{t(treasury ? 'depth.slope' : 'depth.spread')} <b>{bp(t, treasury ? slope : value(day, tenor, curve, 'premium'))}</b></div>
            </div>;
          })}
        </div>
        <YieldPlot {...{ t, lines, metric, history, position, caption, focus, preview, commit }} />
        {history && <DateAxis dates={dates} day={day} />}
        <div className="dsh-invest-market-yield-axis">
          <button type="button" aria-expanded={expanded} aria-controls={tableId}
            onClick={() => setExpanded(!expanded)}>{t('yield.table')}</button>
          <div className="dsh-invest-market-tenors" role="group" aria-label={t('depth.pick')}>
            {TENORS.map(k => <button type="button" key={k} aria-pressed={tenor === k} onClick={() => choose(k)}>{label(t, k)}</button>)}
          </div>
        </div>
      </div>
      <DateStrip dates={dates} selected={selectedDay} day={day} pick={pickDate} t={t} />
      <div className="dsh-invest-market-yield-table" id={tableId} data-expanded={expanded} data-metric={metric} role="group" aria-label={t('yield.' + metric)}>
        <div>
          <span>{t('yield.tenor')}</span>
          {lines.map(({ curve }) => <span key={curve}><i style={{ background: colors[curve] }} />{t('depth.' + curve)}
            {metric === 'yield' && <small>Δ bp</small>}</span>)}
        </div>
        {TENORS.map(k => <button key={k} type="button" aria-pressed={tenor === k} onClick={() => choose(k)}
          aria-label={[label(t, k), ...lines.map(({ curve }) => t('depth.' + curve) + ' ' + format(value(day, k, curve, metric)))].join(' · ')}>
          <span>{label(t, k)}</span>
          {lines.map(({ curve }) => {
            const n = value(day, k, curve, metric);
            const change = value(day, k, curve, 'change');
            return <span key={curve} data-tone={metric === 'yield' ? undefined : toneOf(n)}>
              {metric === 'yield' ? pct(n) : n == null ? '—' : signed(n)}
              {metric === 'yield' && <small data-tone={toneOf(change)}>{change == null ? '—' : signed(change)}</small>}
            </span>;
          })}
        </button>)}
      </div>
    </div>
  </div>;
}

export function BondCurves({ state, t, locale }: { state: DatasetState<YieldPayload>; t: Translate; locale: string }) {
  return <Section kind="yield-curves" title={t('depth.source')} chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}>
    {hiddenByConfiguration(state) && <p className="dsh-invest-market-research-hint">{t('depth.curveMissing')}</p>}
    <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={6} />}>
      {value => <YieldChart rows={value.rows} t={t} />}
    </SectionBody>
  </Section>;
}
