import { MarketVisibilityContext } from '../visibility.ts';
import { useContext, useState, type ReactNode } from 'react';
import { GLOBAL, type CrossBoard, type Curve, type WorldPerformance, type Hours, type Point, type Policy, type Positions, type Shibor } from '../../shared/global-scenes.ts';
import { SCENE_US_QUOTES } from '../../shared/board-scenes.ts';
import type { YieldPayload } from '../../shared/yields.ts';
import { ModuleTile } from '../components/module-slot.tsx';
import { Section } from '../components/modules/shared.tsx';
import { Metric, Part, Quotes } from '../components/modules/world.tsx';
import { US_QUOTE_CONFIG } from '../tabs/quote-tab.tsx';
import type { OverseasPayload } from '../market-data.ts';
import type { ModulePrefsView } from '../module-prefs.ts';
import type { MarketTabProps } from '../types.ts';
import type { Translate } from '../i18n.ts';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import { Comparison, Ranking } from './returns.tsx';
import { Etfs, EtfFlows, GoldPositions, Valuations } from './markets.tsx';

import { Sectors, Breadth, Economies, MetalPositions, MetalInventory } from './research.tsx';
import { Correlations, Ratios } from './relationships.tsx';
import { Holidays, Earnings } from './schedules.tsx';

export interface Context { page: MarketTabProps; locale: string; t: Translate }
interface Rates { us: DatasetState<Curve>; china: DatasetState<YieldPayload> }

type Key = 'rank' | 'compare' | 'policy' | 'overnight' | 'shibor' | 'bondSpread' | 'risk' | 'tech' | 'chinaStocks' | 'valuation' | 'etfs' | 'goldPositions' | 'etfFlows'
  | 'sectors' | 'breadth' | 'economies' | 'correlation' | 'ratios' | 'metalPositions' | 'metalStocks' | 'holidays' | 'earnings';
export function Insights({ visible, scene, prefs, world, us, china, hk, hours, ...ctx }: Context & Rates & {
  visible: Set<string> | null;
  scene: (id: string) => { enabled: boolean; visible: boolean };
  prefs: ModulePrefsView; hk: DatasetState<OverseasPayload>; hours: DatasetState<Hours[]>; world: DatasetState<OverseasPayload>;
}) {
  const { page: { data, nonce, onOpenInstrument: open }, t } = ctx;
  const returns = useDataset<WorldPerformance>(data, GLOBAL.returns, undefined, nonce, scene(GLOBAL.returns));
  const nav = useDataset<CrossBoard>(data, GLOBAL.funds, undefined, nonce,
    { ...scene(GLOBAL.funds), firstFrameTimeoutMs: 20000 });
  const stocks = useDataset<OverseasPayload>(data, SCENE_US_QUOTES, undefined, nonce, scene(SCENE_US_QUOTES));
  const [metal, chooseMetal] = useState('GOLD');
  const needsGold = (id: string) => prefs.enabled(id) && (visible?.has(id) ?? true);
  const gold = useDataset<Positions>(data, GLOBAL.positions, { market: 'GOLD', report: 'legacy', limit: 10 }, nonce, {
    enabled: prefs.enabled('global.goldPositions') || (metal === 'GOLD' && prefs.enabled('global.metalPositions')),
    visible: needsGold('global.goldPositions') || (metal === 'GOLD' && needsGold('global.metalPositions')),
  });
  const active = useContext(MarketVisibilityContext);
  const card = (key: Key, body: ReactNode) =>
    <ModuleTile id={`global.${key}` as const} prefs={prefs} wide={key === 'compare' || key === 'valuation' || key === 'sectors' || key === 'correlation'}>
      <MarketVisibilityContext.Provider value={active && (visible?.has('global.' + key) ?? true)}>
        <Section kind={key} title={t('world.' + key)}>
          <div className="dsh-invest-market-world-panel">{body}</div>
        </Section>
      </MarketVisibilityContext.Provider>
    </ModuleTile>;
  const stockBoard = (group: string) => {
    const ids = US_QUOTE_CONFIG.groups.find(row => row.id === group)!.ids;
    const names = Object.fromEntries(ids.map(id => [id, t('quote.' + id) + ' · ' + id.toUpperCase()]));
    return <Part {...ctx} state={stocks}>{data => <Quotes data={data} names={names} open={open} stock {...ctx} />}</Part>;
  };
  return <>
    {card('rank', <Ranking {...ctx} world={world} returns={returns} />)}
    {card('compare', <Part {...ctx} state={returns}>{data => <Comparison {...ctx} rows={data.rows} />}</Part>)}
    {card('risk', <Part {...ctx} state={returns}>{data => <Comparison {...ctx} rows={data.rows} risk />}</Part>)}
    {card('policy', <Policies {...ctx} />)}
    {card('overnight', <><Overnight {...ctx} rate="sofr" /><Overnight {...ctx} rate="effr" /></>)}
    {card('shibor', <ShiborRates {...ctx} />)}
    {card('bondSpread', <BondSpread {...ctx} us={us} china={china} />)}
    {card('tech', stockBoard('megaCaps'))}
    {card('chinaStocks', stockBoard('china'))}
    {card('valuation', <Valuations {...ctx} />)}
    {card('etfs', <Etfs {...ctx} nav={nav} />)}
    {card('goldPositions', <GoldPositions {...ctx} positions={gold} />)}
    {card('etfFlows', <EtfFlows {...ctx} nav={nav} />)}
    {card('sectors', <Sectors {...ctx} />)}
    {card('breadth', <Breadth {...ctx} hk={hk} us={stocks} />)}
    {card('economies', <Economies {...ctx} />)}
    {card('correlation', <Part {...ctx} state={returns}>{data => <Correlations {...ctx} data={data} />}</Part>)}
    {card('ratios', <Part {...ctx} state={returns}>{data => <Ratios {...ctx} data={data} />}</Part>)}
    {card('metalPositions', <MetalPositions {...ctx} market={metal} choose={chooseMetal} gold={gold} />)}
    {card('metalStocks', <MetalInventory {...ctx} />)}
    {card('holidays', <Part {...ctx} state={hours}>{clocks => <Holidays {...ctx} clocks={clocks} />}</Part>)}
    {card('earnings', <Earnings {...ctx} />)}
  </>;
}

function bp(value?: number) {
  return value == null ? '—' : (value > 0 ? '+' : '') + Number(value.toFixed(2)) + ' bp';
}

function Policies(ctx: Context) {
  const { t, page: { data, nonce } } = ctx;
  const policy = useDataset<{ rows: Policy[] }>(data, GLOBAL.policy, undefined, nonce, {});
  const [active, set] = useState('');
  return <Part {...ctx} state={policy}>{value => <>
    <small>BIS · {t('world.change')}</small>
    {value.rows.map(({ area, date, rate, changed, previous }) => {
      const change = previous == null ? undefined : (rate - previous) * 100;
      const detail = date + ' · ' + t('world.previous') + ' ' + (previous == null ? '—' : previous + '%');
      return <div key={area}>
        <Metric label={t('world.' + area.toLowerCase() + 'Bank') + ' · ' + (changed ?? '—')}
          value={rate + '%'} detail={bp(change)} change={change} title={detail}
          onClick={() => set(active === area ? '' : area)} />
        {active === area && <small>{detail}</small>}
      </div>;
    })}
  </>}</Part>;
}

function Overnight({ rate, ...ctx }: Context & { rate: string }) {
  const { page: { data, nonce }, t } = ctx;
  const series = useDataset<Point[]>(data, GLOBAL.overnight, { rate, limit: 2 }, nonce, {});
  const [expanded, set] = useState(false);
  const label = rate.toUpperCase();
  return <Part {...ctx} state={series} label={label}>{points => {
    const last = points.at(-1), prev = points.at(-2);
    const change = last && prev ? (last.value - prev.value) * 100 : undefined;
    const before = prev && t('world.previous') + ' · ' + prev.date + ' · ' + prev.value + '%';
    return <>
      <Metric label={label + ' · ' + (last?.date ?? '—')} value={last ? last.value + '%' : '—'}
        title={before} change={change} detail={bp(change)} onClick={prev && (() => set(!expanded))} />
      {expanded && <small>{before}</small>}
    </>;
  }}</Part>;
}

function ShiborRates(ctx: Context) {
  const { page: { data, nonce }, t } = ctx;
  const shibor = useDataset<Shibor>(data, GLOBAL.shibor, undefined, nonce, {});
  const [more, setMore] = useState(false);
  return <>
    <Part {...ctx} state={shibor} label="SHIBOR">{value => <>
      {value.rows.slice(0, more ? undefined : 2).map(row => <Metric key={row.term} label={'SHIBOR ' + row.term}
        value={row.ratePct.toFixed(4) + '%'} change={row.changeBp} detail={bp(row.changeBp)}
        onClick={() => setMore(!more)} title={value.date + ' · ' + t(more ? 'world.less' : 'world.moreTerms')} />)}
      <button type="button" className="dsh-invest-market-text-button" aria-expanded={more} onClick={() => setMore(!more)}>
        {value.date} · {t(more ? 'world.less' : 'world.moreTerms')}
      </button>
    </>}</Part>
  </>;
}

function BondSpread({ us, china, ...ctx }: Context & Rates) {
  const { t } = ctx;
  const [show, setShow] = useState(false);
  return <>
    <Part {...ctx} state={us} label={t('world.us')}>{curve =>
      <Part {...ctx} state={china} label={t('world.china')}>{cn => {
        const treasury = cn.rows.filter(r => r.curve === 'treasury' && r.y10 != null).sort((a,b) => b.date.localeCompare(a.date));
        const usd = [...(curve['10y'] ?? [])].reverse();
        const a = usd.find(p => treasury.some(r => r.date === p.date)) ?? usd[0];
        const b = treasury.find(r => r.date === a?.date) ?? treasury[0];
        const gap = a && b?.y10 != null ? (b.y10 - a.value) * 100 : undefined;
        if (!a || b?.y10 == null) return <Metric label={t('world.bondSpread')} value="—" />;
        const label = [t('world.china'), b?.date, b?.y10 + '%', '·', t('world.us'), a?.date, a?.value + '%'].join(' ');
        return <>
          <Metric label={a.date === b.date ? a.date : t('world.bondSpread')} value={bp(gap)} title={label} onClick={() => setShow(!show)} />
          {(show || a?.date !== b?.date) && <small>{label}</small>}
        </>;
      }}</Part>
    }</Part>
  </>;
}
