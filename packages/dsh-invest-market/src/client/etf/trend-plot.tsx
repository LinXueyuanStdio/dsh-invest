import { useMemo, useState, type PointerEvent } from 'react';
import type { Translate } from '../i18n.ts';
import { ends, scale, type Curve } from './trend-model.ts';

function format(line: Curve, value: number | null | undefined, digits = 2) {
  return value == null ? '—' : (line.price || value <= 0 ? '' : '+') + value.toFixed(digits);
}

function layout(lines: Curve[]) {
  const height = Math.max(260, lines.length * 18);
  const left = scale(lines, false), right = scale(lines, true);
  const y = (line: Curve, value: number) => (line.price ? right : left).y(value);
  const paths = lines.map((line) => {
    let d = '', area = '';
    const isolated: { x: number; top: number }[] = [];
    line.points.forEach((value, i, points) => {
      if (value == null) return;
      const x = 100 * i / (points.length - 1);
      const top = y(line, value);
      const pair = x.toFixed(3) + ',' + top.toFixed(3);
      const first = points[i - 1] == null, last = points[i + 1] == null;
      d += (first ? 'M' : 'L') + pair;
      if (first && last) isolated.push({ x, top });
      if (line.id === 'total') {
        if (first) area += 'M' + x + ',' + left.y(0);
        area += 'L' + pair;
        if (last) area += 'V' + left.y(0) + 'Z';
      }
    });
    return { line, d, area, isolated };
  });
  return { height, left, right, y, paths, labels: ends(lines, height, y) };
}

export function TrendPlot({ lines, dates, coverage, focus, t, cumulative }: {
  lines: Curve[]; dates: string[]; coverage: { sh: number; sz: number; eligible: number; est: number }[];
  focus: string; t: Translate; cumulative: boolean;
}) {
  const [cursor, setCursor] = useState<{ date: string; near?: string; pinned?: boolean }>();
  const [hover, setHover] = useState('');
  const { height, left, right, y, paths, labels } = useMemo(() => layout(lines), [lines]);
  const last = dates.length - 1;
  const at = cursor ? dates.indexOf(cursor.date) : -1;
  const i = at < 0 ? last : at;
  const highlighted = focus || hover || (at >= 0 && cursor?.near);
  const selected = lines.some((line) => line.id === highlighted) ? highlighted : undefined;
  const current = lines.find((l) => l.id === selected) ?? lines[0]!;
  const x = 100 * i / last;
  const price = lines.some((l) => l.price);
  const sample = coverage[i]!;
  const amount = t('etf.flow.yuan');
  const value = (line: Curve) => format(line, line.points[i]) + (line.price || line.points[i] == null ? '' : ' ' + amount);
  const inspect = (event: PointerEvent<HTMLDivElement>, pinned = false) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (!box.width) return;
    const index = Math.max(0, Math.min(last, Math.round((event.clientX - box.left) / box.width * last)));
    let near: string | undefined, distance = 12;
    for (const line of lines) {
      const n = line.points[index];
      if (n == null) continue;
      const dy = Math.abs(event.clientY - box.top - y(line, n) * box.height / 100);
      if (dy < distance) { distance = dy; near = line.id; }
    }
    setCursor({ date: dates[index]!, near, pinned });
  };
  const sorted = lines.slice().sort((a, b) => Number(a.price) - Number(b.price)
    || (b.points[i] ?? -Infinity) - (a.points[i] ?? -Infinity));
  const pinned = at >= 0 && cursor?.pinned;
  const highlightedValue = current.points[i];
  const tipRows = sorted.length <= 8 ? sorted : [
    ...sorted.filter((line) => line.id === current.id),
    ...sorted.filter((line) => line.id !== current.id && !line.price).slice(0, 5),
    ...sorted.filter((line) => line.id !== current.id && line.price).slice(0, 2),
  ];
  const reading = (line: Curve) => <div key={line.id} data-highlight={selected === line.id} style={{ color: line.color }}>
    <i data-dashed={line.price} />{line.label}<b>{value(line)}</b>
  </div>;
  const change = current.changes?.[i];
  const caption = dates[i] + ' · ' + current.label + ' ' + value(current)
    + (cumulative && change != null ? ' · ' + t('etf.flow.period') + ' ' + format(current, change) + ' ' + amount : '');
  return <>
    <div className="etf-tools etf-sub">
      <output style={{ color: current.color }}>{caption}</output>
      <span>{t('etf.flow.breakdown', { ...sample, pct: sample.eligible ? Number((100 * sample.sz / sample.eligible).toFixed(2)) + '%' : '—' })}</span>
    </div>
    <div className="etf-chart" data-price={price}>
      <div className="etf-plot" style={{ height }} role="slider" tabIndex={0} aria-label={t('etf.flow.trend')}
        aria-valuemin={0} aria-valuemax={last} aria-valuenow={i} aria-valuetext={caption}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { setCursor(undefined); return; }
          const target: Record<string, number> = { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, Home: 0, End: last };
          const next = target[e.key];
          if (next === undefined) return;
          e.preventDefault();
          e.stopPropagation();
          setCursor({ date: dates[Math.max(0, Math.min(last, next))]!, pinned: true });
        }}
        onBlur={() => { if (!pinned) setCursor(undefined); }}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (e.pointerType !== 'mouse') e.currentTarget.setPointerCapture(e.pointerId);
          const box = e.currentTarget.getBoundingClientRect();
          if (pinned && Math.abs(e.clientX - box.left - box.width * x / 100) < 5) setCursor(undefined);
          else inspect(e, true);
        }}
        onPointerMove={(e) => {
          if (e.buttons || !pinned) inspect(e, !!e.buttons);
        }}
        onPointerCancel={() => setCursor(undefined)}
        onPointerLeave={() => { if (!cursor?.pinned) setCursor(undefined); }}>
        {left.ticks.map(({ top, label }) => <div className="etf-gridline" key={top} style={{ top: top + '%' }}>
          <span>{label}</span>
        </div>)}
        {price && right.ticks.map(({ top, label }) =>
          <span className="etf-scale" key={top} style={{ top: top + '%' }}>{label}</span>)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {coverage.map(({ sz, sh }, j) => !sz && sh > 0
            ? <rect key={j} x={100 * (j - 0.5) / last} y="0" width={100 / last} height="100" fill="currentColor" opacity=".08" />
            : null)}
          <path stroke="var(--market-text-soft)" opacity=".5" d={'M0,' + left.y(0) + 'H100'} />
          {paths.map(({ line, d, area }) => <g key={line.id + cumulative} opacity={selected && selected !== line.id ? 0.17 : 1}>
            {area && <path d={area} fill={line.color} opacity=".055" />}
            <path className={line.price ? 'etf-overlay' : 'etf-line'} stroke={line.color}
              pathLength={line.price ? undefined : 1} strokeDasharray={line.price ? '5 4' : undefined}
              strokeWidth={selected === line.id ? 3 : line.id === 'total' ? 2.5 : 1.6} d={d} />
          </g>)}
        </svg>
        {paths.map(({ line, isolated }) => isolated.map(({ x: pos, top }) =>
          <i key={line.id + pos} style={{ color: line.color, left: pos + '%', top: top + '%' }} />))}
        {at >= 0 && <>
          <div className="etf-guide" style={{ left: x + '%' }} />
          {selected && highlightedValue != null && <div className="etf-level"
            style={{ top: y(current, highlightedValue) + '%', color: current.color }} />}
          {lines.map((line) => {
            const n = line.points[i];
            return n == null ? null : <i key={line.id} data-highlight={selected === line.id}
              style={{ color: line.color, left: x + '%', top: y(line, n) + '%' }} />;
          })}
        </>}
        <div className="etf-dates">
          <span>{dates[0]}</span>
          {last > 3 && <span>{dates[Math.round(last / 2)]}</span>}
          <span>{dates[last]}</span>
        </div>
      </div>
      <div className="etf-ends">
        <svg aria-hidden="true">
          {labels.map(({ line, pos, top }) => <line key={line.id} x1="0" x2="100%" y1={pos} y2={top}
            stroke={line.color} opacity={selected && selected !== line.id ? 0.12 : 0.65} />)}
        </svg>
        {labels.map(({ line, value: n, top }) => (
          <button key={line.id} type="button" style={{ top, color: line.color, opacity: selected && selected !== line.id ? 0.45 : 1 }}
            onPointerEnter={() => setHover(line.id)} onPointerLeave={() => setHover('')}
            onFocus={() => setHover(line.id)} onBlur={() => setHover('')}
            onClick={() => setCursor({ date: dates[i]!, near: line.id, pinned: true })}
            onKeyDown={(event) => { if (event.key === 'Escape') setCursor(undefined); }}>
            <i data-dashed={line.price} />{line.label} {format(line, n, 1)}
          </button>
        ))}
      </div>
      {at >= 0 && !pinned && <div role="tooltip" className="etf-tip" data-side={x > 50 ? 'left' : 'right'}>
        <b>{dates[i]}</b>
        {tipRows.map(reading)}
        {sorted.length > tipRows.length && <small>{t('etf.flow.pinAll', { n: sorted.length })}</small>}
      </div>}
    </div>
    {pinned && <div className="etf-pinned">
      <div className="etf-tools">
        <strong>{dates[i]} · {t('etf.flow.pinned')}</strong>
        <button type="button" onClick={() => setCursor(undefined)}>{t('etf.flow.unpin')}</button>
      </div>
      <div className="etf-values">{sorted.map(reading)}</div>
    </div>}
    <div className="etf-tools etf-sub">
      <span>{t('etf.flow.points', { n: dates.length, sum: format(lines[0]!, lines[0]!.sum), label: lines[0]!.label })}</span>
      {price && <span>{t('etf.flow.indexed')}</span>}
    </div>
  </>;
}
