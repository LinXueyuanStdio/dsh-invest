import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { SIGNAL, type DailyLine, type MinuteLine, type Northbound, type RepoRates } from '../../shared/a-share-signals.ts';
import { CLOSES, type ClosingPrices } from '../../shared/closing-prices.ts';
import { FLOW_SCENE, type FlowPanel } from '../../shared/etf-flow.ts';
import { SCENE_MARKET_TURNOVER } from '../../shared/live-scenes.ts';
import { SCENE_INDEX_VALUATION } from '../../shared/scenes.ts';
import type { MarketTabProps } from '../types.ts';
import type { IndexFundamentalPayload, TurnoverPayload } from '../market-data.ts';
import type { DictKey, Translate } from '../i18n.ts';
import { intradayMomentum, momentum, relativePrices } from '../signal-model.ts';
import { MarketVisibilityContext } from '../visibility.ts';
import { formatPct } from '../format.ts';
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

const providers: Record<string, DictKey> = {
  sina: 'source.sina', tencent: 'source.tencent', eastmoney: 'source.eastmoney', ths: 'source.ths',
  ecb: 'source.ecb', hkex: 'source.hkex', chinamoney: 'source.chinamoney', lixinger: 'source.lixinger',
  cnindex: 'source.cnindex', tushare: 'source.tushare',
};

// Report only mounted, ready frames. A comparison can have two independent sources.
const ReportSource = createContext<((source: string) => () => void) | null>(null);

function ChartSection({ kind, t, children, sources = [] }: {
  kind: typeof signals[number] | 'valuation'; t: Translate; children: ReactNode; sources?: string[];
}) {
  const [frames, setFrames] = useState<string[]>([]);
  const report = useCallback((source: string) => {
    setFrames(current => [...current, source]);
    return () => setFrames(current => current.filter((_, i) => i !== current.indexOf(source)));
  }, []);
  const ids = [...new Set([...sources, ...frames])];
  const names = ids.map(source => {
    if (source === 'market:etf-flow-panel') return t('source.aggregate');
    const provider = source.split(':')[0]!;
    return providers[provider] ? t(providers[provider]) : provider;
  });
  return <Section kind={kind} title={t('signals.' + kind)} more={ids.length > 0 &&
    <small className="dsh-invest-market-signal-source" data-source={ids.join(' ')}>{[...new Set(names)].join(' · ')}</small>}>
    <ReportSource.Provider value={report}>{children}</ReportSource.Provider>
  </Section>;
}

function Read<T>({ page, t, scene, params, children }: Context & {
  scene: string; params: Record<string, unknown>; children: (value: T) => ReactNode;
}) {
  const state = useDataset<T>(page.data, scene, params, page.nonce, {
    enabled: page.active, firstFrameTimeoutMs: scene === FLOW_SCENE ? 45000 : 18000,
  });
  const report = useContext(ReportSource);
  const source = state.status === 'ready' ? state.source : undefined;
  useEffect(() => source ? report?.(source) : undefined, [source, report]);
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

function Period({ t, period, choose }: { t: Translate; period: number; choose: (n: number) => void }) {
  return <Choices labels={[t('signals.today'), t('signals.history')]} selected={period} choose={choose} />;
}

function Minutes({ page, t, symbol, children }: Context & {
  symbol: string; children: (points: MinuteLine['points']) => ReactNode;
}) {
  return <Read<MinuteLine> key={symbol} page={page} t={t} scene={SIGNAL.minutes} params={{ symbol }}>
    {line => line.symbol === symbol ? children(line.points) : <Hint>{t('state.unavailable')}</Hint>}
  </Read>;
}

function Flows({ page, t }: Context) {
  const [period, setPeriod] = useState(1);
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
    {choice === 2 && <Period t={t} period={period} choose={setPeriod} />}
    {choice === 2 && period === 0 && <Minutes page={page} t={t} symbol="turnover">
      {points => <>
        <SignalChart t={t} label={tabs[2]!} format={unit} rows={points.map(p => ({ date: p.date, value: p.value / 1e8 }))} />
        <Hint>{t('signals.intradayAmount')} {t('signals.minute')}</Hint>
      </>}
    </Minutes>}
    {choice === 2 && period === 1 && <Read<TurnoverPayload> page={page} t={t} scene={SCENE_MARKET_TURNOVER} params={{ limit: 60 }}>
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
  const [period, setPeriod] = useState(1);
  const ticker = ['000001', '000016', '399296'][choice]!;
  const labels = [t('index.sse'), t('valuation.sse50'), t('signals.growth')];
  return <>
    <Choices labels={labels} selected={choice} choose={set} />
    <Period t={t} period={period} choose={setPeriod} />
    <Read<ClosingPrices> page={page} t={t} scene={CLOSES.index} params={{ tickers: [ticker] }}>
      {value => {
        const daily = value.series.find(s => s.ticker === ticker)?.points ?? [];
        const chart = (rows: ReturnType<typeof momentum>) => <SignalChart t={t} label={t('signals.heat')}
          second={labels[choice]!} bands="heat" format={v => v.toFixed(1)} formatSecond={number} rows={rows} />;
        return period === 0 ? <Minutes page={page} t={t} symbol={ticker}>
          {points => chart(intradayMomentum(daily, points))}
        </Minutes> : chart(momentum(daily));
      }}
    </Read>
    <Hint>{period === 0 ? <>{t('signals.intradayHeat')} {t('signals.minute')}</> : t('signals.heatNote')}</Hint>
  </>;
}

function Futures({ page, t, bonds }: Context & { bonds: boolean }) {
  const [choice, set] = useState(0);
  const [period, setPeriod] = useState(1);
  const symbol = (bonds ? ['t', 'ts'] : ['a50', 'ym'])[choice]!;
  const priceFormat = bonds ? (n: number) => n.toFixed(3) : number;
  const labels = bonds ? [t('quote.t'), t('quote.ts')] : [t('quote.a50'), t('signals.ym')];
  return <>
    <Choices labels={labels} selected={choice} choose={set} />
    <Choices labels={[t('signals.today'), t('returns.days', { n: 20 }), t('signals.half'), t('signals.year')]}
      selected={period} choose={setPeriod} />
    {period === 0 ? <Minutes page={page} t={t} symbol={symbol}>
      {points => {
        const price = <SignalChart t={t} label={labels[choice]!} format={priceFormat} returns rows={points} />;
        if (!bonds) return price;
        const closes = (rows: MinuteLine['points']) => rows.map(p => ({ date: p.date, close: p.value }));
        return <Minutes page={page} t={t} symbol="000001">
          {benchmark => {
            const rows = relativePrices(closes(points), closes(benchmark));
            return !rows.length ? <>{price}<Hint>{t('signals.minute')}</Hint></> : <>
              <SignalChart t={t} label={labels[choice]!} second={t('index.sse')} format={formatPct} zero rows={rows} />
              <Hint>{t('signals.intradayBond')} {t('signals.minute')}</Hint>
            </>;
          }}
        </Minutes>;
      }}
    </Minutes> : <Read<DailyLine> page={page} t={t} scene={SIGNAL.futures} params={{ symbol }}>
      {line => {
        if (line.symbol !== symbol) return <Hint>{t('state.unavailable')}</Hint>;
        const points = line.points.slice(-[21, 121, 251][period - 1]!);
        if (bonds && period === 1) return <Read<ClosingPrices> page={page} t={t} scene={CLOSES.index} params={{ tickers: ['000001'] }}>
          {data => <SignalChart t={t} label={labels[choice]!} second={t('index.sse')} format={formatPct} zero
            rows={relativePrices(points, data.series.find(s => s.ticker === '000001')?.points ?? [])} />}
        </Read>;
        return <SignalChart key={period} t={t} label={labels[choice]!} format={priceFormat} returns
          rows={points.map(p => ({ date: p.date, value: p.close }))} />;
      }}
    </Read>}
    {period !== 0 ? <Hint>{t(bonds ? 'signals.bondNote' : 'signals.futuresNote')}</Hint>
      : !bonds && <Hint>{t('signals.minute')}</Hint>}
  </>;
}

function Money({ page, t }: Context) {
  const [choice, set] = useState(0);
  const [period, setPeriod] = useState(1);
  const fx = choice === 1;
  const label = fx ? 'USD/CNY' : 'GC001';
  const format = (n: number) => fx ? n.toFixed(4) : n.toFixed(3) + '%';
  return <>
    <Choices labels={[t('signals.repo'), t('signals.fx'), t('signals.reverse')]} selected={choice} choose={set} />
    {choice !== 0 && <Period t={t} period={period} choose={setPeriod} />}
    {choice === 0 ? <Read<RepoRates> page={page} t={t} scene={SIGNAL.repo} params={{ kind: 'FR', limit: 120 }}>
      {data => <SignalChart t={t} label="FR001" second="FR007" format={percent}
        rows={data.rows.map(r => ({ date: r.date, value: r.r001, compare: r.r007 }))} />}
    </Read> : period === 0 ? <Minutes page={page} t={t} symbol={fx ? 'USDCNY' : 'GC001'}>
      {points => <SignalChart t={t} label={label} format={format} returns={fx} rows={points} />}
    </Minutes> : <Read<DailyLine> key={choice} page={page} t={t} scene={fx ? SIGNAL.fx : SIGNAL.reverseRepo} params={{}}>
      {data => <SignalChart t={t} label={label} format={format} returns={fx}
        rows={data.points.map(p => ({ date: p.date, value: p.close }))} />}
    </Read>}
    <Hint>{t(!choice ? 'signals.repoNote' : !fx ? 'signals.reverseNote' : period ? 'signals.fxNote' : 'signals.spot')}
      {choice !== 0 && period === 0 && <> {t('signals.minute')}</>}</Hint>
  </>;
}

export function MarketValuation({ page, t, children, sources }: Context & { children: ReactNode; sources: string[] }) {
  const [choice, set] = useState(0);
  const [metric, setMetric] = useState(0);
  const index = choice === 1 ? '000001' : '399001';
  const labels = [t('valuation.peTtmShort'), t('valuation.pb')];
  const { locale } = useLocale(page.localeSource);
  return <ChartSection kind="valuation" t={t} sources={choice ? [] : sources}>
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
  </ChartSection>;
}

export const signals = ['flows', 'mood', 'linkage', 'money', 'bonds'] as const;
export function SignalSection({ page, kind }: { page: MarketTabProps; kind: typeof signals[number] }) {
  const { t } = useLocale(page.localeSource);
  const ref = useRef<HTMLDivElement>(null);
  const visible = useContext(MarketVisibilityContext);
  const [near, setNear] = useState<boolean | undefined>(typeof IntersectionObserver === 'undefined' ? true : undefined);
  // Avoid competing with the first-screen quote requests, especially during ETF backfill.
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !ref.current) return;
    const observer = new IntersectionObserver(entries => {
      const inside = entries.at(-1)?.isIntersecting;
      // Once rendered, keep the controls and last frame mounted while offscreen.
      setNear(previous => inside || (previous == null ? undefined : false));
    }, { rootMargin: '240px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref}>
    <ChartSection kind={kind} t={t}>
      <div className="dsh-invest-market-signal">
        <MarketVisibilityContext.Provider value={visible && !!near}>
          {near == null ? <SkeletonRows rows={3} /> :
            kind === 'flows' ? <Flows page={page} t={t} /> :
            kind === 'mood' ? <Mood page={page} t={t} /> :
            kind === 'money' ? <Money page={page} t={t} /> :
            <Futures page={page} t={t} bonds={kind === 'bonds'} />}
        </MarketVisibilityContext.Provider>
      </div>
    </ChartSection>
  </div>;
}
