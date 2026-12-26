import { useState } from 'react';
import { CURVES, TENORS, YIELD_SCENE, type Tenor, type YieldPayload, type YieldRow } from '../../shared/yields.ts';
import type { Translate } from '../i18n.ts';
import type { MarketTabProps } from '../types.ts';
import { hiddenByConfiguration, useDataset } from '../use-dataset.ts';
import { Section, SectionBody, SkeletonRows, dataChip, maybeChip, retryActionOf, useLocale, useReportDataTime } from './modules/shared.tsx';

const colors = ['var(--market-accent)', 'var(--market-up)', 'var(--market-down)'];
const pct = (v?: number | null) => v == null ? '—' : v.toFixed(4) + '%';
export function basisPoints(v?: number | null, base?: number | null) {
  return v == null || base == null ? undefined : (v - base) * 100;
}
function bp(t: Translate, v?: number) {
  return v == null ? '—' : t('depth.bp', { n: (v > 0 ? '+' : '') + v.toFixed(2) });
}
function label(t: Translate, key: Tenor) {
  return t(key.startsWith('m') ? 'depth.months' : 'depth.years', { n: key.slice(1) });
}

export function YieldChart({ rows, t }: YieldPayload & { t: Translate }) {
  const [tenor, choose] = useState<Tenor>('y10');
  const [history, switchMode] = useState(false);
  const [selected, select] = useState('');
  const dates = [...new Set(rows.map(row => row.date))].sort();
  const date = dates.includes(selected) ? selected : dates[dates.length - 1];
  if (!date) return <span>{t('state.emptyHint')}</span>;
  const prev = dates[dates.indexOf(date) - 1];
  const byDate = (day: string | undefined) => CURVES.map(c => rows.find(r => r.date === day && r.curve === c));
  const current = byDate(date);
  const previous = byDate(prev);
  const series = current.map((row, i) => history
    ? dates.map(day => rows.find(r => r.date === day && r.curve === CURVES[i])?.[tenor])
    : TENORS.map(k => row?.[k]));
  const data = series.flat().filter((n): n is number => n != null);
  const min = Math.min(...data);
  const max = Math.max(...data);
  const x = (index: number) => history
    ? 4 + index * 92 / Math.max(1, dates.length - 1)
    : 100 * (index + .5) / TENORS.length;
  const y = (v: number) => (min === max ? 50 : 94 - 88 * (v - min) / (max - min)) + '%';
  const cursor = x(history ? dates.indexOf(date) : TENORS.indexOf(tenor)) + '%';
  const slope = (r?: YieldRow) => bp(t, basisPoints(r?.y10, r?.y1));
  return <div className="dsh-invest-market-depth">
    <div className="dsh-invest-market-depth-title">
      <b>{t('depth.source')} · {date}</b>
      <div className="dsh-invest-market-depth-tools">
        {[false, true].map(h => <button key={String(h)} className="dsh-invest-market-depth-action"
          type="button" aria-pressed={history === h} onClick={() => switchMode(h)}>{t(h ? 'depth.history' : 'depth.term')}</button>)}
      </div>
    </div>
    <div className="dsh-invest-market-depth-split">
      <div className="dsh-invest-market-yield-plot">
        {data.length ? <>
          <div className="dsh-invest-market-depth-title"><span>{pct(max)}</span>
            {history && <span>{dates[0]} → {dates[dates.length - 1]}</span>}</div>
          <svg aria-hidden="true">
            {[6, 28, 50, 72, 94].map(n => <line key={n} x2="100%" y1={n + '%'} y2={n + '%'} stroke="var(--market-divider)" strokeDasharray="3 4" />)}
            <line x1={cursor} x2={cursor} y2="100%" stroke="var(--market-muted)" />
            {series.map((points, i) => <g key={i} stroke={colors[i]} fill={colors[i]}>
              {points.map((v, j) => {
                if (v == null) return null;
                const before = points[j - 1];
                const cx = x(j) + '%';
                return <g key={j}>
                  {before != null && <line x1={x(j - 1) + '%'} x2={cx} y1={y(before)} y2={y(v)} strokeWidth="2" />}
                  <circle cx={cx} cy={y(v)} r={cx === cursor ? 5 : 3} stroke="var(--market-card)" />
                </g>;
              })}
            </g>)}
          </svg>
          <span>{pct(min)}</span>
        </> : <span>{t('depth.noData')}</span>}
        <div className="dsh-invest-market-tenors" role="group" aria-label={t('depth.pick')}>
          {TENORS.map(k => <button type="button" key={k} className="dsh-invest-market-depth-action"
            aria-pressed={tenor === k} onClick={() => choose(k)}>{label(t, k)}</button>)}
        </div>
      </div>
      <div className="dsh-invest-market-depth-readings" aria-live="polite">
        <b>{label(t, tenor)} · {date}</b>
        {current.map((row, i) => <div key={i}>
          <span><i className="dsh-invest-market-yield-key" style={{ background: colors[i] }} />{t('depth.' + CURVES[i])}</span>
          <strong>{pct(row?.[tenor])}</strong>
        </div>)}
      </div>
    </div>
    <div className="dsh-invest-market-depth-scroll" onPointerDown={event => {
      if (event.currentTarget.scrollWidth > event.currentTarget.clientWidth) event.stopPropagation();
    }}>
      <div className="dsh-invest-market-depth-tools" style={{ flexWrap: 'nowrap', width: 'max-content' }}>
        {[...dates].reverse().map(day => <button key={day} type="button" className="dsh-invest-market-depth-action"
          aria-label={day} aria-pressed={date === day} onClick={() => select(day)}>{day === dates[dates.length - 1] && t('depth.latest') + ' '}{day.slice(5)}</button>)}
      </div>
    </div>
    <div className="dsh-invest-market-yield-cards">
      {current.map((row, i) => <div key={i}>
        <b>{t('depth.' + CURVES[i])}</b>
        <div className="dsh-invest-market-depth-title">
          <span>{t(i ? 'depth.spread' : 'depth.slope')}</span>
          <b>{i ? bp(t, basisPoints(row?.[tenor], current[0]?.[tenor])) : slope(row)}</b>
        </div>
        <div className="dsh-invest-market-depth-title">
          <span>{t('depth.prev')} {prev?.slice(5)}</span><b>{bp(t, basisPoints(row?.[tenor], previous[i]?.[tenor]))}</b>
        </div>
      </div>)}
    </div>
  </div>;
}

export function BondCurves({ page }: { page: MarketTabProps }) {
  const { locale, t } = useLocale(page.localeSource);
  const state = useDataset<YieldPayload>(page.data, YIELD_SCENE.id, { curve: 'all' }, page.nonce, { enabled: page.active });
  useReportDataTime([state], page.onDataTime);
  return <Section kind="yield-curves" title={t('depth.curve')} chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}>
    {hiddenByConfiguration(state) && <p className="dsh-invest-market-research-hint">{t('depth.curveMissing')}</p>}
    <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={6} />}>
      {value => <YieldChart rows={value.rows} t={t} />}
    </SectionBody>
  </Section>;
}
