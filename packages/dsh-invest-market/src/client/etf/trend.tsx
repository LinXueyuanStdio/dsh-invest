import { useState } from 'react';
import type { Translate } from '../i18n.ts';
import type { FlowPanel } from '../../shared/etf-flow.ts';

const spans = { '1m': 30, '3m': 90, '1y': 365, '3y': 1096, '5y': 1827 } as const;

/** 空值断开路径，绝不连成一条假曲线。 */
function paths(points: readonly (number | null)[], y: (n: number) => number) {
  let line = '';
  let bars = '';
  points.forEach((value, i) => {
    if (value === null) return;
    const x = i * 600 / Math.max(1, points.length - 1);
    line += `${points[i - 1] == null ? 'M' : 'L'}${x},${y(value)}`;
    bars += `M${x},${y(0)}V${y(value)}`;
  });
  return { line, bars };
}

export function FlowTrend({ panel, category, t }: { panel: FlowPanel; category: string; t: Translate }) {
  const [range, setRange] = useState<keyof typeof spans>('3m');
  const [cumulative, setCumulative] = useState(true);
  const [cursor, setCursor] = useState<string>();
  const weekly = range.endsWith('y');
  const source = weekly ? panel.weekly : panel.daily;
  const cutoff = Date.parse(panel.date) - spans[range] * 86400000;
  const selected = Object.entries(source.cats).find(([id]) => t('etf.theme.' + id) === category)?.[1];
  const data = category ? selected ?? source.total.map(() => null) : source.total;
  const start = data.findIndex((v, i) => v !== null && Date.parse(source.dates[i]!) >= cutoff);
  const dates = start < 0 ? [] : source.dates.slice(start);
  let sum = 0;
  const points = data.slice(start < 0 ? data.length : start).map((value) => {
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
  // 回填会在序列前端插入日期，指针锁定日期而非数组下标。
  const index = cursor ? dates.indexOf(cursor) : -1;
  const i = index < 0 ? last : index;
  const current = points[i];
  return (
    <div className="etf-trend">
      <div className="etf-tools">
        <strong>{t('etf.flow.trend')}{category ? ' · ' + category : ''}</strong>
        <span className="etf-sub">{weekly ? t('etf.flow.weekly', { n: panel.step }) : t('etf.flow.daily')}</span>
        <div className="etf-choice">
          {[false, true].map((mode) => (
            <button key={String(mode)} type="button" aria-pressed={mode === cumulative}
              onClick={() => setCumulative(mode)}>{t(mode ? 'etf.flow.cumulative' : 'etf.flow.period')}</button>
          ))}
        </div>
      </div>
      <div className="etf-tools">
        <div className="etf-choice">
          {(Object.keys(spans) as (keyof typeof spans)[]).map((key) => (
            <button key={key} type="button" aria-pressed={key === range}
              onClick={() => { setRange(key); setCursor(undefined); }}>{t(`etf.period.${key}`)}</button>
          ))}
        </div>
        {dates.length > 0 && <output>{dates[i]} · {current == null ? '—' : current.toFixed(2)} {t('etf.flow.yuan')}</output>}
      </div>
      <div className="etf-tools etf-sub">
        <span>{t('etf.flow.progress', { n: panel.loaded, total: panel.planned })}</span>
        {panel.navLoaded !== undefined && <span>{t('etf.flow.navProgress', { n: panel.navLoaded, total: panel.navPlanned })}</span>}
        {!category && dates.length > 0 && <span>{t('etf.flow.sample', { n: source.coverage[start + i] ?? 0 })}</span>}
      </div>
      {panel.navLoaded !== undefined && (panel.loaded < panel.planned || panel.navLoaded < panel.navPlanned) && (
        <div className="etf-progress" aria-hidden="true">
          <i style={{ transform: 'scaleX(' + (panel.navLoaded + panel.loaded) / (panel.planned + panel.navPlanned || 1) + ')' }} />
        </div>
      )}
      {last < 1 ? <span className="etf-sub">{t('etf.flow.wait')}</span> : <>
        <div className="etf-plot" role="group" aria-label={t('etf.flow.trend')}>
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
            aria-valuetext={`${dates[i]} · ${current?.toFixed(2) ?? '—'}`}
            onChange={(e) => setCursor(dates[Number(e.currentTarget.value)])}
            onPointerMove={(e) => {
              if (e.pointerType === 'touch' || e.buttons) return;
              const rect = e.currentTarget.getBoundingClientRect();
              setCursor(dates[Math.round((e.clientX - rect.left) / rect.width * last)]);
            }} />
        </div>
        <div className="etf-dates etf-sub"><span>{dates[0]}</span><span>{dates[last]}</span></div>
      </>}
    </div>
  );
}
