import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SIGNAL, type DailyLine, type Northbound, type RepoRates } from '../../shared/a-share-signals.ts';
import { CLOSES, type ClosingPrices } from '../../shared/closing-prices.ts';
import { FLOW_SCENE, type FlowPanel } from '../../shared/etf-flow.ts';
import { SCENE_MARKET_TURNOVER } from '../../shared/live-scenes.ts';
import { SCENE_INDEX_VALUATION } from '../../shared/scenes.ts';
import type { MarketTabProps } from '../types.ts';
import type { IndexFundamentalPayload, TurnoverPayload } from '../market-data.ts';
import type { Translate } from '../i18n.ts';
import { momentum, relativePrices } from '../signal-model.ts';
import { hiddenByConfiguration, useDataset } from '../use-dataset.ts';
import { Section, SectionBody, SkeletonRows, useLocale } from './modules/shared.tsx';
import { ValuationBody } from './modules/valuation.tsx';
import { SignalChart } from './signal-chart.tsx';

type Context = { page: MarketTabProps; t: Translate };
const number = (n: number) => n.toFixed(2);
const percent = (n: number) => n.toFixed(2) + '%';

function Choices({ labels, selected, choose }: {
  labels: string[]; selected: number; choose: (index: number) => void;
}) {
  return <div className="dsh-invest-market-signal-options">
    {labels.map((label, i) => <button type="button" key={label} aria-pressed={i === selected}
      onClick={() => choose(i)}>{label}</button>)}
  </div>;
}

function Read<T>({ page, t, scene, params, children }: Context & {
  scene: string; params: Record<string, unknown>; children: (value: T) => ReactNode;
}) {
  const state = useDataset<T>(page.data, scene, params, page.nonce, {
    enabled: page.active, firstFrameTimeoutMs: scene === FLOW_SCENE ? 45000 : 18000,
  });
  if (hiddenByConfiguration(state)) return <small role="status">{t('state.unconfiguredHint')}</small>;
  return <>
    {state.status === 'ready' && (state.stale || state.cached) && <small className="dsh-invest-market-signal-readout" role="status">
      {t(state.stale ? 'state.stale' : 'state.cached')}
      <button type="button" className="dsh-invest-market-text-button" onClick={state.retry}>{t('state.retry')}</button>
    </small>}
    <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={3} />}>{children}</SectionBody>
  </>;
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="dsh-invest-market-hint">{children}</p>;
}

function Flows({ page, t }: Context) {
  const [choice, set] = useState(0);
  const tabs = [t('signals.etf'), t('signals.north'), t('signals.turnover')];
  const { locale } = useLocale(page.localeSource);
  const unit = (value: number) => t('signals.amount', { n: number(locale.startsWith('zh') ? value : value / 10) });
  return <>
    <Choices labels={tabs} selected={choice} choose={set} />
    {choice === 0 && <Read<FlowPanel> page={page} t={t} scene={FLOW_SCENE} params={{}}>
      {panel => {
        const { dates, total, coverage, prices, szCount } = panel.daily;
        let last = total.length - 1;
        while (last >= 0 && total[last] == null) last--;
        const rows = dates.map((date, i) => ({
          date, value: total[i] ?? null, compare: prices.sh000001?.[i] ?? null,
        })).slice(0, last + 1);
        return <>
          {last < 0 ? <Hint>{t('signals.etfPending', { n: panel.rows.length, date: panel.date })}</Hint> :
            <SignalChart t={t} label={t('signals.net')} rows={rows} format={unit} zero
              second={t('index.sse')} formatSecond={number} />}
          {last >= 0 && <Hint>{t('signals.etfNote', { n: coverage[last]! })}
            {!szCount[last] && t('signals.shOnly')}</Hint>}
          {panel.updating && <Hint>{t('etf.flow.warming')}</Hint>}
          {panel.updating && <small role="status">{t('etf.flow.progress', { n: panel.loaded, total: panel.planned })}</small>}
          {panel.updating && panel.navLoaded != null && <small>
            {t('etf.flow.navProgress', { n: panel.navLoaded, total: panel.navPlanned })}
          </small>}
          {panel.stale && <small role="status">{t('state.stale')}</small>}
        </>;
      }}
    </Read>}
    {choice === 1 && <Read<Northbound> page={page} t={t} scene={SIGNAL.north} params={{}}>
      {({ date, markets }) => markets.length ? <>
        <div className="dsh-invest-market-signal-readout">
          {markets.length === 2 && <b>{unit(markets.reduce((sum, m) => sum + m.turnover, 0) / 1e8)}</b>}
          <time>{date}</time>
        </div>
        {markets.map(m => <div key={m.market}>
          {t(m.market === 'SSE Northbound' ? 'signals.sh' : 'signals.sz')} <b>{unit(m.turnover / 1e8)}</b>
          <div className="dsh-invest-market-percentile" aria-hidden="true"><span className="dsh-invest-market-percentile-fill"
            style={{ width: 100 * m.turnover / Math.max(1, ...markets.map(r => r.turnover)) + '%' }} /></div>
        </div>)}
        <Hint>{t('signals.northNote')}</Hint>
      </> : <Hint>{t('state.empty')}</Hint>}
    </Read>}
    {choice === 2 && <Read<TurnoverPayload> page={page} t={t} scene={SCENE_MARKET_TURNOVER} params={{ limit: 60 }}>
      {value => <>
        <SignalChart t={t} label={tabs[2]!} format={unit}
          rows={value.points.map(p => ({ date: p.date, value: p.amount / 1e8 }))} />
        <Hint>{t('turnover.caveat')}</Hint>
      </>}
    </Read>}
  </>;
}

function Mood({ page, t }: Context) {
  const [choice, set] = useState(0);
  const ticker = ['000001', '000016', '399296'][choice]!;
  const labels = [t('index.sse'), t('valuation.sse50'), t('signals.growth')];
  return <>
    <Choices labels={labels} selected={choice} choose={set} />
    <Read<ClosingPrices> page={page} t={t} scene={CLOSES.index} params={{ tickers: [ticker] }}>
      {value => <SignalChart t={t} label={t('signals.heat')} second={labels[choice]!} bands="heat"
        format={v => v.toFixed(1)} formatSecond={number}
        rows={momentum(value.series.find(s => s.ticker === ticker)?.points ?? [])} />}
    </Read>
    <Hint>{t('signals.heatNote')}</Hint>
  </>;
}

function Futures({ page, t, bonds }: Context & { bonds: boolean }) {
  const [choice, set] = useState(0);
  const [period, setPeriod] = useState(0);
  const symbol = (bonds ? ['t', 'ts'] : ['a50', 'ym'])[choice]!;
  const labels = bonds ? [t('quote.t'), t('quote.ts')] : [t('quote.a50'), t('signals.ym')];
  return <>
    <Choices labels={labels} selected={choice} choose={set} />
    <Choices labels={[t('returns.days', { n: 20 }), t('signals.half'), t('signals.year')]} selected={period} choose={setPeriod} />
    <Read<DailyLine> page={page} t={t} scene={SIGNAL.futures} params={{ symbol }}>
      {line => {
        if (line.symbol !== symbol) return <Hint>{t('state.unavailable')}</Hint>;
        const points = line.points.slice(-[21, 121, 251][period]!);
        if (bonds && !period) return <Read<ClosingPrices> page={page} t={t} scene={CLOSES.index} params={{ tickers: ['000001'] }}>
          {data => <SignalChart t={t} label={labels[choice]!} second={t('index.sse')} format={percent} zero
            rows={relativePrices(points, data.series.find(s => s.ticker === '000001')?.points ?? [])} />}
        </Read>;
        return <SignalChart key={period} t={t} label={labels[choice]!} format={number}
          rows={points.map(p => ({ date: p.date, value: p.close }))} />;
      }}
    </Read>
    <Hint>{t(bonds ? 'signals.bondNote' : 'signals.futuresNote')}</Hint>
  </>;
}

function Money({ page, t }: Context) {
  const [choice, set] = useState(0);
  return <>
    <Choices labels={[t('signals.repo'), t('signals.fx')]} selected={choice} choose={set} />
    {choice === 0 ? <Read<RepoRates> page={page} t={t} scene={SIGNAL.repo} params={{ kind: 'FR', limit: 120 }}>
      {data => <SignalChart t={t} label="FR001" second="FR007" format={percent}
        rows={data.rows.map(r => ({ date: r.date, value: r.r001, compare: r.r007 }))} />}
    </Read> : <Read<DailyLine> page={page} t={t} scene={SIGNAL.fx} params={{}}>
      {data => <SignalChart t={t} label="USD/CNY" format={n => n.toFixed(4)}
        rows={data.points.map(p => ({ date: p.date, value: p.close }))} />}
    </Read>}
    <Hint>{t(choice ? 'signals.fxNote' : 'signals.repoNote')}</Hint>
  </>;
}

export function MarketValuation({ page, t, children }: Context & { children: ReactNode }) {
  const [choice, set] = useState(0);
  const [metric, setMetric] = useState(0);
  const index = choice === 1 ? '000001' : '399001';
  const labels = [t('valuation.peTtmShort'), t('valuation.pb')];
  const { locale } = useLocale(page.localeSource);
  return <>
    <Choices labels={[t('signals.overview'), t('index.sse'), t('index.szse')]} selected={choice} choose={set} />
    {!choice ? children : <div className="dsh-invest-market-signal">
      <Read<IndexFundamentalPayload> t={t} page={page} scene={SCENE_INDEX_VALUATION} params={{ index, market: 'cn', history: true }}>
        {value => value.index !== index ? <Hint>{t('state.unavailable')}</Hint> : value.history?.length ? <>
          <Choices labels={labels} selected={metric} choose={setMetric} />
          <SignalChart key={metric} t={t} label={labels[metric]!} bands="valuation" format={number}
            rows={value.history.map(p => ({ date: p.date, value: (metric ? p.pb : p.peTtm) ?? null }))} />
          <Hint>{t('signals.valuationNote')}</Hint>
        </> : <>
          <ValuationBody value={value} t={t} locale={locale} />
          <Hint>{t('signals.snapshot')}</Hint>
        </>}
      </Read>
    </div>}
  </>;
}

export const signals = ['flows', 'mood', 'linkage', 'money', 'bonds'] as const;
export function SignalSection({ page, kind }: { page: MarketTabProps; kind: typeof signals[number] }) {
  const { t } = useLocale(page.localeSource);
  const [open, toggle] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  // Avoid competing with the first-screen quote requests, especially during ETF backfill.
  useEffect(() => {
    if (near || !ref.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) setNear(true);
    }, { rootMargin: '240px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [near]);
  return <div ref={ref}>
    <Section kind={kind} title={t('signals.' + kind)} more={<button type="button" aria-expanded={open}
      className="dsh-invest-market-text-button" onClick={() => toggle(!open)}>
      {t(open ? 'signals.collapse' : 'signals.expand')}
    </button>}>
      {open && <div className="dsh-invest-market-signal">
        {!near ? <SkeletonRows rows={3} /> :
          kind === 'flows' ? <Flows page={page} t={t} /> :
          kind === 'mood' ? <Mood page={page} t={t} /> :
          kind === 'money' ? <Money page={page} t={t} /> :
          <Futures page={page} t={t} bonds={kind === 'bonds'} />}
      </div>}
    </Section>
  </div>;
}
