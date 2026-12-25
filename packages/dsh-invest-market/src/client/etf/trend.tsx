import { useState } from 'react';
import type { Translate } from '../i18n.ts';
import { themeOf, type FlowPanel } from '../../shared/etf-flow.ts';
import { benchmarks, windowOf, type Curve } from './trend-model.ts';
import { TrendPlot } from './trend-plot.tsx';

const spans = { '1m': 30, '3m': 90, '1y': 365, '3y': 1096, '5y': 1827 } as const;
const toggle = (ids: string[], id: string) => ids.includes(id) ? ids.filter((v) => v !== id) : [...ids, id];

export function FlowTrend({ panel, category, t }: { panel: FlowPanel; category: string; t: Translate }) {
  const [range, setRange] = useState<keyof typeof spans>('5y');
  const [cumulative, setCumulative] = useState(true);
  const [strict, setStrict] = useState(false);
  const [grain, setGrain] = useState<'quarter' | 'sessions'>('sessions');
  const [pick, setPick] = useState<{ category: string; ids: string[] | 'all' | 'in' | 'out' }>();
  const [prices, setPrices] = useState(benchmarks.map((id) => 'px-' + id));
  const [focus, setFocus] = useState('');
  const long = range.endsWith('y');
  const quarterly = long && (panel.step === 60 || grain === 'quarter');
  const source = !long ? panel.daily : quarterly ? panel.quarterly ?? panel.weekly : panel.weekly;
  const data = windowOf(source, Date.parse(panel.date) - spans[range] * 86400000, strict, cumulative, t);
  const { flows, overlays } = data;
  const missingNav = panel.rows.filter((row) => row.nav === null && themeOf(row.name) !== 'cash').length;
  const missingSz = data.coverage.filter(({ sh, sz }) => sh > 0 && sz === 0).length;
  const themes = flows.filter(({ id }) => id !== 'sh' && id !== 'sz' && id !== 'total');
  const defaultIds = category ? themes.filter((l) => l.label === category).map((l) => l.id) : ['total'];
  const choice = pick?.category === category ? pick.ids : defaultIds;
  const ids = Array.isArray(choice) ? choice : themes.filter((l) =>
    choice === 'all' || (choice === 'in' ? l.sum > 0 : l.sum < 0)).map((l) => l.id);
  const selected = flows.filter((line) => ids.includes(line.id));
  const show = (next: typeof choice) => { setPick({ category, ids: next }); setFocus(''); };
  const visible = [...selected, ...overlays.filter((line) => prices.includes(line.id))];
  const chip = (line: Curve) => {
    const active = (line.price ? prices : ids).includes(line.id);
    return (
      <button key={line.id} type="button" aria-pressed={active} data-series={line.id}
        style={{ color: active ? line.color : undefined }} onPointerEnter={() => setFocus(active ? line.id : '')} onPointerLeave={() => setFocus('')}
        onClick={() => {
          setFocus('');
          if (line.price) setPrices(toggle(prices, line.id));
          else show(toggle(ids, line.id));
        }}>
        <i />{line.label}
      </button>
    );
  };
  const completed = panel.loaded + (panel.szLoaded ?? 0) + (panel.navLoaded ?? 0);
  const planned = panel.planned * (panel.szLoaded === undefined ? 1 : 2) + panel.navPlanned;
  const step = !long ? t('etf.flow.daily') : quarterly ? t('etf.flow.quarter') : t('etf.flow.weekly', { n: panel.step });
  return (
    <div className="etf-trend">
      <div className="etf-tools">
        <strong>{t('etf.flow.trend')}</strong>
        {long && panel.step !== 60 && panel.quarterly ? (
          <div className="etf-choice">
            <button type="button" aria-pressed={quarterly} onClick={() => setGrain('quarter')}>{t('etf.flow.quarter')}</button>
            <button type="button" aria-pressed={!quarterly} onClick={() => setGrain('sessions')}>{t('etf.flow.weekly', { n: panel.step })}</button>
          </div>
        ) : <span className="etf-sub">{step}</span>}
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
              onClick={() => setRange(key)}>{t('etf.period.' + key)}</button>
          ))}
        </div>
        <button type="button" aria-pressed={strict} onClick={() => setStrict(!strict)}>{t('etf.flow.strict')}</button>
      </div>
      <div className="etf-tools etf-sub">
        <span>{t('etf.flow.progress', { n: panel.loaded, total: panel.planned })}</span>
        {panel.szLoaded !== undefined && <span>{t('etf.flow.szProgress', { n: panel.szLoaded, total: panel.planned })}</span>}
        {missingNav > 0 && <span>{t('etf.flow.missingNav', { n: missingNav })}</span>}
        {panel.navLoaded !== undefined && <span>{t('etf.flow.navProgress', { n: panel.navLoaded, total: panel.navPlanned })}</span>}
      </div>
      {panel.updating && panel.navLoaded !== undefined && completed < planned && (
        <>
          <span className="etf-sub">{t('etf.flow.warming')}</span>
          <div className="etf-progress" aria-hidden="true">
            <i style={{ transform: 'scaleX(' + completed / planned + ')' }} />
          </div>
        </>
      )}
      {missingSz > 0 && <span className="etf-sub">{t('etf.flow.missingSz', { n: missingSz, total: data.dates.length })}</span>}
      {flows.length > 0 && <>
        <div className="etf-legend" role="group" aria-label={t('etf.flow.filter')}>
          <span>{t('etf.flow.filter')}</span>
          <button type="button" onClick={() => show(['total'])}>{t('etf.flow.only')}</button>
          <button type="button" aria-pressed={choice === 'all'} onClick={() => show('all')}>{t('etf.flow.themes')}</button>
          {[1, -1].map((sign) => {
            const matches = themes.filter((l) => sign * l.sum > 0);
            return <button type="button" key={sign} disabled={!matches.length} aria-pressed={choice === (sign > 0 ? 'in' : 'out')}
              onClick={() => show(sign > 0 ? 'in' : 'out')}>
              {t(sign > 0 ? 'etf.flow.in' : 'etf.flow.out')}
            </button>;
          })}
        </div>
        <div className="etf-legend" role="group" aria-label={t('etf.flow.yuan')}>{flows.map(chip)}</div>
      </>}
      {overlays.length > 0 && <div className="etf-legend etf-prices" role="group" aria-label={t('etf.flow.overlay')}>
        <span>{t('etf.flow.overlay')}</span>
        {overlays.map(chip)}
        <button type="button" onClick={() => setPrices([])}>{t('etf.flow.clear')}</button>
      </div>}
      {data.dates.length < 2 ? <span className="etf-sub">{t('etf.flow.wait')}</span>
        : !selected.length ? <span className="etf-sub">{t('etf.flow.select')}</span>
          : <TrendPlot key={range + strict + step} lines={visible} dates={data.dates} coverage={data.coverage}
            focus={focus} t={t} cumulative={cumulative} />}
    </div>
  );
}
