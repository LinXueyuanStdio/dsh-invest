import { useState } from 'react';
import type { Translate } from '../i18n.ts';
import type { Snapshot } from './model.ts';

/** 空值断开路径，绝不连成一条假曲线。 */
function paths(points: readonly (number | null)[], y: (n: number) => number) {
  let line = '';
  let bars = '';
  points.forEach((value, i) => {
    if (value === null) return;
    const x = i * 600 / (points.length - 1);
    line += `${points[i - 1] == null ? 'M' : 'L'}${x},${y(value)}`;
    bars += `M${x},${y(0)}V${y(value)}`;
  });
  return { line, bars };
}

export function FlowTrend({ snapshot, category, t }: { snapshot: Snapshot; category: string; t: Translate }) {
  const [range, setRange] = useState('3m');
  const [cumulative, setCumulative] = useState(true);
  const [cursor, setCursor] = useState<number>();
  const trend = snapshot.trends.get(range) ?? snapshot.trends.values().next().value;
  if (!trend) return null;
  const selected = trend.cats.get(category);
  let sum = 0;
  const points = (selected ?? trend.total).map((value) => {
    if (value === null || !cumulative) return value;
    sum += value;
    return sum;
  });
  const values = points.filter((v): v is number => v !== null);
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const y = (n: number) => 8 + 144 * (max - n) / (max - min || 1);
  const { line } = paths(points, y);
  const last = points.length - 1;
  const i = Math.max(0, Math.min(cursor ?? last, last));
  const current = points[i];
  return (
    <div className="etf-trend">
      <div className="etf-tools">
        <strong>{t('etf.flow.trend')}{selected ? ' · ' + category : ''}</strong>
        <span className="etf-sub">{t(trend.weekly ? 'etf.flow.weekly' : 'etf.flow.daily')}</span>
        <div className="etf-choice">
          {[false, true].map((mode) => (
            <button key={String(mode)} type="button" aria-pressed={mode === cumulative}
              onClick={() => setCumulative(mode)}>{t(mode ? 'etf.flow.cumulative' : 'etf.flow.period')}</button>
          ))}
        </div>
      </div>
      <div className="etf-tools">
        <div className="etf-choice">
          {[...snapshot.trends].map(([key, item]) => (
            <button key={key} type="button" aria-pressed={trend === item}
              onClick={() => { setRange(key); setCursor(undefined); }}>{t(`etf.period.${key}`)}</button>
          ))}
        </div>
        <output>{trend.dates[i]} · {current == null ? '—' : current.toFixed(2)} {t('etf.flow.yuan')}</output>
      </div>
      <div className="etf-plot">
        <span>{max.toFixed(1)}</span><span>{min.toFixed(1)}</span>
        <svg viewBox="0 0 600 160" preserveAspectRatio="none" aria-hidden="true">
          <path className="etf-axis" d={`M0,8H600 M0,80H600 M0,152H600 M0,${y(0)}H600`} />
          {cumulative ? <path key={range + category} className="etf-line" pathLength="1" d={line} /> :
            [true, false].map((up) => (
              <path key={String(up)} data-tone={up ? 'up' : 'down'} stroke="currentColor" strokeWidth={420 / points.length}
                d={paths(points.map((v) => v !== null && (v >= 0) === up ? v : null), y).bars} />
            ))}
          <path stroke="currentColor" strokeDasharray="3 3" d={`M${600 * i / last},0V160`} />
        </svg>
        {current == null ? null : <i style={{ left: `${100 * i / last}%`, top: `${y(current) / 1.6}%` }} />}
        <input type="range" onPointerDown={(event) => event.stopPropagation()} min={0} max={last} value={i} aria-label={t('etf.flow.trend')}
          aria-valuetext={`${trend.dates[i]} · ${current?.toFixed(2) ?? '—'}`}
          onChange={(e) => setCursor(Number(e.currentTarget.value))}
          onPointerMove={(e) => {
            if (e.pointerType === 'touch' || e.buttons) return;
            const rect = e.currentTarget.getBoundingClientRect();
            setCursor(Math.round((e.clientX - rect.left) / rect.width * last));
          }} />
      </div>
      <div className="etf-dates etf-sub"><span>{trend.dates[0]}</span><span>{trend.dates[last]}</span></div>
    </div>
  );
}
