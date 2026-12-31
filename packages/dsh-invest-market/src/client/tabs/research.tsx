import { ModuleGrid, ModuleTile, ScenePanel } from '../components/module-slot.tsx';
import { Figures } from '../components/figures.tsx';
import { Drawdowns, IndustryWeights, onlyDrawdowns } from '../components/fund-periods.tsx';
import { useState, type ReactNode } from 'react';
import type { ResearchPage, ResearchRow } from '../../shared/research-scenes.ts';
import { EventBands, groupEvents } from '../components/event-bands.tsx';
import { Allocation, ContractTimeline } from '../components/research-graphics.tsx';
import { Concentration, Distribution, groupOf, Performance, Trend } from '../components/research-insights.tsx';
import { ReasonCharts, reasonBreakdown, type ReasonSelection } from '../components/hot-reason.tsx';
import { OptionChain } from '../components/option-chain.tsx';
import { Section, SectionBody, useLocale, dataChip, maybeChip, retryActionOf } from '../components/modules/shared.tsx';
import { formatAmount, formatPct, formatPrice, toneOf } from '../format.ts';
import type { DictKey, Translate } from '../i18n.ts';
import type { MarketTabProps } from '../types.ts';
import { hiddenByConfiguration, useDataset } from '../use-dataset.ts';
import { HkTab } from './market-pages.tsx';
import { EtfTab } from './etf-tab.tsx';
import { DailyRank } from '../components/daily-rank.tsx';
import { FEATURED, FUTURES_GROUPS, NIGHT } from '../futures-groups.ts';
import { FUTURES_QUOTE_CONFIG, QuoteTab } from './quote-tab.tsx';

type Context = Pick<MarketTabProps, 'data' | 'localeSource' | 'nonce' | 'active' | 'onOpenInstrument'>;
const sources = {
  opportunities: 'market:auction-opportunities',
  rsi: 'market:fund-rsi',
  compare: 'market:fund-drawdown-comparison',
  diagnosis: 'market:fund-diagnosis',
  fundSearch: 'market:fund-search',
  managerHistory: 'market:manager-experience',
  skyrocket: 'market:skyrocket',
  monitor: 'market:abnormal-stocks',
  ladder: 'market:ladder',
  signals: 'market:anomalies',
  hotReason: 'market:hot-reason',
  hotPast: 'market:hot-history',
  tradingDays: 'market:trading-days',
  hkFilings: 'market:hk-applications',
  hkOffers: 'market:hk-ipo',
  hkTerms: 'market:hk-issue',
  rankTrend: 'instrument:hot-trend',
  stockSignals: 'instrument:stock-anomalies',
  institutions: 'instrument:institutional-trades',
  department: 'instrument:department-record',
  departmentHistory: 'instrument:department-history',
  balance: 'instrument:balance',
  cashFlow: 'instrument:cash-flow',
  ratios: 'instrument:financial-indicators',
  navHistory: 'market:fund-nav',
  navLatest: 'market:fund-nav-snapshot',
  navVolatility: 'market:fund-volatility',
  returns: 'market:fund-returns',
  drawdowns: 'market:fund-drawdowns',
  fundIndicators: 'market:fund-indicators',
  allocation: 'market:fund-allocation',
  industries: 'market:fund-industries',
  holders: 'market:fund-holders',
  topHolders: 'market:fund-top-holders',
  fundResults: 'market:fund-financials',
  fundIncome: 'market:fund-income',
  fundBalance: 'market:fund-balance',
  payouts: 'market:fund-dividends',
  fundNews: 'market:fund-news',
  offers: 'market:fund-offerings',
  quota: 'market:qdii-summary',
  quotaList: 'market:qdii-list',
  company: 'market:fund-company',
  managerInfo: 'market:manager-profile',
  managerReturns: 'market:manager-performance',
  managerStyle: 'market:manager-style',
  stockDates: 'market:fund-stock-dates',
  bondDates: 'market:fund-bond-dates',
  stockHoldings: 'market:fund-stocks',
  bondHoldings: 'market:fund-bonds',
  futVarieties: 'market:futures-varieties',
  plates: 'market:futures-plates',
  futContracts: 'market:futures-contracts',
  continuous: 'market:futures-continuous',
  secondary: 'market:futures-secondary',
  commodities: 'market:futures-indices',
  futInfo: 'market:futures-contract',
  futDay: 'market:futures-daily',
  futPoints: 'market:futures-intraday',
  futSession: 'market:futures-session',
  schedule: 'market:futures-trading-schedule',
  basisHistory: 'market:futures-basis-history',
  warehouse: 'market:futures-warehouse',
  positions: 'market:futures-positions',
  companyPositions: 'market:futures-company-positions',
  contractPositions: 'market:futures-contract-positions',
  positionHistory: 'market:futures-position-history',
  brokers: 'market:futures-companies',
  optInfo: 'market:options-contract',
  optDay: 'market:options-daily',
  optPoints: 'market:options-intraday',
  optSession: 'market:options-session',
  filings: 'instrument:notices',
  filing: 'instrument:notice',
  auction: 'market:auction-benchmark', strength: 'market:limit-statistics', breaks: 'market:opened-limits',
  down: 'market:limit-down', sectors: 'market:sector-directory', ipo: 'market:ipo-calendar',
  profile: 'market:fund-profile', portfolio: 'market:fund-portfolio', basis: 'market:futures-basis',
  main: 'market:futures-main', varieties: 'market:option-varieties', contracts: 'market:option-contracts',
  opening: 'instrument:auction', events: 'instrument:stock-events',
};

type View = keyof typeof sources;

export function Switches<T extends string>({ t, label, choices, selected, choose }: {
  t: Translate; label: DictKey; choices: readonly [T, DictKey][]; selected: T; choose: (id: T) => void;
}): ReactNode {
  return <div role="group" aria-label={t(label)} className="dsh-invest-market-segments">
    {choices.map(([id, key]) => <button type="button" key={id} className="dsh-invest-market-segment"
      aria-pressed={selected === id} data-segment={id} onClick={() => choose(id)}>{t(key)}</button>)}
  </div>;
}

function change(value?: number): ReactNode {
  return value === undefined ? '—' : <span data-direction={toneOf(value)}>{formatPct(value)}</span>;
}

function fundSummary(row: ResearchRow, t: Translate, locale: string, managers: boolean, pick: PickRow) {
  return <>
    <div className="dsh-invest-market-research-line">
      <span><strong>{row.name}</strong><small>{[row.code, row.company].filter(Boolean).join(' · ')}</small></span>
      {row.nav !== undefined && <span>{row.nav.toFixed(4)}<small>{t('research.nav')}</small></span>}
    </div>
    {!managers && <div className="dsh-invest-market-reading-item">
      <div className="dsh-invest-market-research-line">
        <span>{row.manager ?? '—'}<small>{t('research.manager')}</small></span>
        <span>{row.inception ?? '—'}<small>{t('research.inception')}</small></span>
      </div>
      {row.companyId && <button type="button" className="dsh-invest-market-text-button"
        onClick={() => pick({ name: row.company ?? row.name, companyId: row.companyId })}>{t('research.company')} ›</button>}
    </div>}
    {!managers && row.facts?.length ? <div className="dsh-invest-market-reading-item">
      <Figures row={row} t={t} locale={locale} profile />
    </div> : null}
    {managers && (row.managers?.length ? row.managers.map((m, i) =>
      <div key={i} className="dsh-invest-market-research-line">
        <span>{m.id ? <button type="button" className="dsh-invest-market-text-button"
          onClick={() => pick({ name: m.name, code: m.id })}>{m.name} ›</button> : m.name}<small>{[m.since && t('research.since', { date: m.since }),
          m.until && t('research.ended', { date: m.until }), m.days != null && t('research.days', { count: m.days })].filter(Boolean).join(' · ')}</small></span>
        <span>{change(m.returnPct)}<small>{t('research.tenure')}</small></span>
      </div>) : <p>{row.manager ?? t('research.empty')}</p>)}
  </>;
}

function ResearchLine({ row, view, ctx, t, locale }: {
  row: ResearchRow; view: View; ctx: Context; t: Translate; locale: string;
}): ReactNode {
  let left: string | undefined = [row.date, row.note].filter(Boolean).join(' · ');
  let right: ReactNode;
  let caption: string | undefined;
  let name = row.name;
  switch (view) {
    case 'diagnosis':
      name = t('research.scoreYears', { count: row.name });
      left = row.note ? t('research.peerCode', { code: row.note }) : undefined;
      break;
    case 'opportunities':
      left = [row.note, row.time].filter(Boolean).join(' · ');
      right = change(row.changePct);
      break;
    case 'allocation':
      if (name === '—') name = t('insight.missingDate');
      break;
    case 'returns':
    case 'drawdowns':
      if (name === 'ALL') name = t('research.sinceLaunch');
      if (name === 'YTD') name = t('research.ytd');
      break;
    case 'hotReason':
      left = [row.note, row.amount == null ? undefined : t('etf.detail.turnover') + ' ' + formatAmount(row.amount, locale)].filter(Boolean).join(' · ');
      right = change(row.changePct);
      caption = row.price === undefined ? undefined : formatPrice(row.price, locale);
      break;
    case 'continuous':
      left = row.exchange;
      break;
    case 'opening':
    case 'auction':
    case 'down':
    case 'breaks':
      right = change(row.changePct);
      caption = row.count !== undefined ? t('research.reopens', { count: row.count }) : row.time;
      if (view === 'opening' || view === 'auction') {
        caption = row.price === undefined ? undefined : t('research.openPrice', { price: formatPrice(row.price, locale) });
        left = [row.note, row.amount == null ? undefined : t('etf.detail.turnover') + ' ' + formatAmount(row.amount, locale)].filter(Boolean).join(' · ');
      } else if (row.count != null) {
        left = row.time;
      }
      break;
    case 'ipo':
      left = [row.subscriptionCode && t('research.subscriptionCode', { code: row.subscriptionCode }),
        row.price == null ? undefined : t('research.issuePrice', { price: formatPrice(row.price, locale) }),
        row.listing && row.subscription && t('research.subscription') + ' ' + row.subscription].filter(Boolean).join(' · ');
      right = row.listing ?? row.subscription ?? t('research.pending');
      caption = row.listing ? t('research.listing') : t('research.subscription');
      break;
    case 'portfolio':
      right = row.weight === undefined ? '—' : row.weight.toFixed(2) + '%';
      caption = t('research.weight');
      break;
    case 'basis':
      left = [row.note, row.date, row.price == null ? undefined : t('research.close', { price: formatPrice(row.price, locale) })].filter(Boolean).join(' · ');
      right = row.basis ?? '—';
      caption = t('research.closeBasis');
      break;
    case 'commodities':
    case 'futContracts':
    case 'secondary':
    case 'contracts':
    case 'main':
      left = [row.exchange, row.lastTrade && row.end && t('research.expiry') + ' ' + row.end].filter(Boolean).join(' · ');
      right = row.lastTrade ?? row.end ?? '—';
      caption = row.lastTrade ? t('research.lastTrade') : t('research.expiry');
      break;
    case 'varieties':
      left = [row.exchange, row.unit].filter(Boolean).join(' · ');
      right = row.multiplier ?? '—';
      caption = t('research.multiplier');
      break;
    case 'filing':
      return <article className="dsh-invest-market-research-story">
        <strong>{row.name}</strong>
        <small>{[row.date, row.code].filter(Boolean).join(' · ')}</small>
        {row.note && <p>{row.note}</p>}
      </article>;
    case 'events':
      return <div className="dsh-invest-market-research-story"><strong>{row.name}</strong> · {row.date}<p>{row.note}</p></div>;
  }
  const label = <><span><strong>{name}</strong>{row.code && <span className="dsh-invest-market-research-code">{row.code}</span>}
    {left && <small>{left}</small>}</span>{right !== undefined && <span>{right}{caption && <small>{caption}</small>}</span>}</>;
  const target = row.target;
  if (!target || !ctx.onOpenInstrument) return <div className="dsh-invest-market-research-line">{label}</div>;
  return <button type="button" className="dsh-invest-market-research-line"
    onClick={() => ctx.onOpenInstrument?.({ ...target, name: row.name, template: view === 'sectors' ? 'index' : 'stock' })}>{label}</button>;
}

type PickRow = (row: ResearchRow) => void;

function PanelRow({ row, view, ctx, t, locale, pick }: {
  row: ResearchRow; view: View; ctx: Context; t: Translate; locale: string; pick: PickRow;
}) {
  const drill = (row.code && ['main', 'contracts', 'futContracts', 'secondary', 'continuous', 'commodities',
    'fundSearch', 'basis', 'positions', 'stockDates', 'bondDates', 'hkOffers'].includes(view))
    || (row.ref && view === 'filings') || view === 'contractPositions';
  const props = { row, view, ctx, t, locale };
  if (!drill && !(row.listed && row.lastTrade) && !row.facts && !row.seats && !row.url) return <ResearchLine {...props} />;
  const headline = <ResearchLine {...props} />;
  return <div className="dsh-invest-market-reading-item">
    {drill ? <button type="button" className="dsh-invest-market-drill" onClick={() => pick(row)}>
      {headline}<span aria-hidden="true">›</span></button> : headline}
    {row.url && <a href={row.url} target="_blank" rel="noopener noreferrer">{t('research.original')} ↗</a>}
    {row.listed && row.lastTrade && <ContractTimeline listed={row.listed} lastTrade={row.lastTrade} t={t} />}
    {view === 'allocation' ? <Allocation row={row} locale={locale} t={t} /> : <Figures row={row} locale={locale} t={t} />}
    {row.seats?.map((seat, i) => <button type="button" key={i} className="dsh-invest-market-text-button"
      onClick={() => pick({ name: seat.name, code: seat.id })}>
      {t(seat.side === 'buy' ? 'research.buySide' : 'research.sellSide')} · {seat.name} ›
    </button>)}
  </div>;
}

function Related({ view, picked, ctx, params }: {
  view: View; picked: ResearchRow; ctx: Context; params: Record<string, unknown>;
}) {
  const code = picked.code;
  switch (view) {
    case 'profile':
      return picked.companyId ? <ResearchPanel view="company" ctx={ctx} params={{ company_id: picked.companyId }} />
        : <Views ctx={ctx} choices={['managerInfo', 'managerReturns', 'managerStyle', 'managerHistory']} params={{ manager_id: code }} />;
    case 'stockDates':
    case 'bondDates':
      return <ResearchPanel ctx={ctx} view={view === 'stockDates' ? 'stockHoldings' : 'bondHoldings'}
        params={{ ...params, report_type: code, end_date: picked.name }} />;
    case 'hkOffers':
      return <ResearchPanel ctx={ctx} view="hkTerms" params={{ issue_code: code }} />;
    case 'filings':
      return <ResearchPanel ctx={ctx} view="filing" params={{ seq: picked.ref }} />;
    case 'institutions':
      return <Views ctx={ctx} choices={['departmentHistory', 'department']} params={{ department_id: code }} />;
    case 'contracts':
      return <Views ctx={ctx} choices={['optInfo', 'optDay', 'optPoints', 'optSession']} params={{ contract: code }} />;
    case 'positions':
      return <ResearchPanel ctx={ctx} view="companyPositions" params={{ date: picked.date ?? params.date, varieties: code?.toUpperCase() }} />;
    case 'contractPositions':
      return <ResearchPanel ctx={ctx} view="positionHistory" params={{ contract: params.contract, company: picked.name, start_date: day(-30) }} />;
    case 'basis':
      return <ResearchPanel ctx={ctx} view="basisHistory" params={{ contract: code }} />;
    case 'commodities':
    case 'continuous':
      return <Views ctx={ctx} choices={['futDay', 'futPoints']} params={{ contract: code }} />;
    default:
      return <Views ctx={ctx} choices={['futInfo', 'futDay', 'futPoints', 'futSession', 'schedule',
        'basisHistory', 'warehouse', 'contractPositions']} params={{ contract: code }} />;
  }
}

function Strength({ page, t }: { page: ResearchPage; t: Translate }) {
  return <>
    <div className="dsh-invest-market-research-stats">
      <span>{t('research.sealed')}<strong>{page.sealed ?? '—'}</strong></span>
      {page.touched != null && <span>{t('research.touched')}<strong>{page.touched}</strong></span>}
      <span>{t('research.breaks')}<strong>{page.opened ?? '—'}</strong></span>
      <span>{t('research.sealRate')}<strong>{page.sealPct === undefined ? '—' : page.sealPct.toFixed(1) + '%'}</strong></span>
    </div>
    {page.rows.some(r => r.count != null) && <EventBands label="streak" t={t}
      bands={page.rows.flatMap(row => row.count == null ? [] : [{
        id: ['one', 'two', 'three', 'four', 'five_plus'].includes(row.name) ? t('lens.' + row.name) : row.name,
        count: row.count,
      }])} />}
  </>;
}

// These scenes use ISO dates or date-times as row names. Provider order varies.
const latestFirst: readonly View[] = ['navHistory', 'fundIndicators', 'rsi', 'managerReturns', 'futDay', 'futPoints', 'optDay', 'optPoints',
  'basisHistory', 'warehouse', 'fundIncome', 'fundResults', 'fundBalance', 'stockDates', 'bondDates', 'allocation'];

function layoutOf(view: View) {
  switch (view) {
    case 'filing': return 'article';
    case 'fundNews': case 'events': case 'hkFilings': return 'news';
    case 'schedule': case 'tradingDays': return 'calendar';
    case 'returns': case 'plates': case 'sectors': case 'drawdowns': case 'navHistory': case 'industries': case 'brokers':
    case 'stockDates': case 'bondDates': case 'quotaList': return 'compact';
    case 'futPoints': case 'optPoints': case 'managerReturns': case 'offers': case 'fundIndicators': case 'rsi':
    case 'ladder': case 'hotPast': case 'commodities': case 'fundSearch': return 'small';
    default: return 'standard';
  }
}

export function ResearchPanel({ ctx, view, params, managers = false, pagination, onSelect, onPositionDate }: {
  onPositionDate?: (date: string) => void;
  onSelect?: PickRow;
  ctx: Context; view: View; params?: Record<string, unknown>; managers?: boolean; pagination?: { page: number; change: (page: number) => void };
}): ReactNode {
  const { t, locale } = useLocale(ctx.localeSource);
  const [picked, pick] = useState<ResearchRow>();
  const state = useDataset<ResearchPage>(ctx.data, sources[view], params, ctx.nonce, { enabled: ctx.active && !picked });
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [band, setBand] = useState('');
  const [reason, setReason] = useState<ReasonSelection>({});
  const distribution = ['basis', 'main', 'varieties', 'continuous', 'secondary'].includes(view);
  const basis = view === 'basis';
  const layout = layoutOf(view);
  const batch = layout === 'calendar' ? 48 : layout === 'compact' ? 24 : view === 'opportunities' ? 20 : 12;
  const [count, setCount] = useState(batch);
  const pageSize = Number(params?.limit ?? params?.size ?? (view === 'hkFilings' ? 50 : view === 'opportunities' ? 20 : 10));
  if (picked) return <>
    <button type="button" className="dsh-invest-market-text-button" onClick={() => pick(undefined)}>
      ‹ {t('research.returnList')}
    </button>
    <strong>{picked.name}</strong>
    <Related view={view} picked={picked} ctx={ctx} params={params ?? {}} />
  </>;
  const missing = hiddenByConfiguration(state);
  const titleKey: DictKey = managers && view === 'profile' ? 'research.managers' : `research.${view}`;
  return <ScenePanel scene={sources[view]}><Section kind={view} title={t(titleKey)} chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}>
    {onPositionDate && <label className="dsh-invest-market-research-search">{t('research.date')}
      <input type="date" max={day()} onChange={e => onPositionDate(e.target.value)}
        value={typeof params?.date === 'string' ? params.date : (state.status === 'ready' && state.value.rows[0]?.date) || ''} /></label>}
    {missing ? <p className="dsh-invest-market-research-hint">{t('research.configure')}</p> :
      <SectionBody state={state} t={t} closed={false}>{page => {
        const needle = query.trim().toLowerCase();
        const searchable = view !== 'strength' && layout !== 'article' && (page.rows.length > 12 || !!query || !!pagination || distribution);
        const selected = distribution && group && page.rows.some(r => groupOf(r, basis) === group) ? group : '';
        const model = view === 'hotReason' && page.rows.length ? reasonBreakdown(page.rows, reason) : undefined;
        const subset = model?.filtered ?? (selected ? page.rows.filter(r => groupOf(r, basis) === selected) : page.rows);
        const searched = needle ? subset.filter(r => [r.name, r.code, r.date, r.exchange, r.note, r.subscriptionCode,
          r.listed, r.end, r.lastTrade, r.unit, ...(r.facts?.map(f => f.value) ?? [])].join(' ').toLowerCase().includes(needle)) : subset;
        const events = groupEvents(searched, view, band);
        const filtered = events ? searched.filter(events.matches) : searched;
        const rows = latestFirst.includes(view) ? [...filtered].sort((a, b) => b.name.localeCompare(a.name)) : filtered;
        const chartOnly = view === 'drawdowns' && onlyDrawdowns(rows);
        return <div className="dsh-invest-market-research" data-research={view} data-layout={layout}
          data-source={state.status === 'ready' ? state.source : undefined}>
          {model && <ReasonCharts model={model} t={t} locale={locale}
            choose={next => { setReason(next); setCount(batch); setQuery(''); }} />}
          {events && <EventBands {...events} t={t} choose={id => { setBand(id); setCount(batch); }} />}
          {distribution && <Distribution rows={page.rows} t={t} basis={basis} selected={selected}
            choose={id => { setGroup(id); setCount(batch); }} />}
          {view === 'drawdowns' && <Drawdowns rows={rows} t={t} />}
          {view === 'industries' && <IndustryWeights rows={rows} t={t} />}
          {view === 'returns' && <Performance rows={rows} t={t} />}
          {view === 'portfolio' && <Concentration rows={rows} t={t} />}
          {!needle && latestFirst.includes(view) && <Trend rows={rows} locale={locale} t={t} />}
          {(searchable || page.date || pagination) && <div className="dsh-invest-market-research-tools">
            {page.date && <small>{page.date}</small>}
            {searchable && <input type="search" value={query} placeholder={t('research.filter')} aria-label={t('research.filter')}
              onChange={e => { setQuery(e.target.value); setCount(batch); }} />}
            {(searchable || pagination) && <small role="status">{pagination && !needle && rows.length <= count
              ? t('research.pageSize', { count: rows.length })
              : t('research.shown', { shown: Math.min(rows.length, count), count: rows.length })}</small>}
          </div>}
          {view === 'compare' && Array.isArray(params?.funds) && params.funds.some(code => !page.rows.some(row => row.name === code)) &&
            <p className="dsh-invest-market-research-hint">{t('research.noComparison', {
              codes: params.funds.filter(code => !page.rows.some(row => row.name === code)).join(', '),
            })}</p>}
          {view === 'strength' ? <Strength page={page} t={t} /> :
            !rows.length ? <p className="dsh-invest-market-research-hint">{t(needle ? 'research.noMatch' : 'research.empty')}</p> :
            chartOnly ? null : view === 'compare' ? <DrawdownTable rows={rows} t={t} /> :
            view === 'profile' ? fundSummary(rows[0]!, t, locale, managers, pick) :
            rows.slice(0, count).map((row, i) => <PanelRow key={[row.ref ?? row.code, row.name, i].join('/')} pick={onSelect ?? pick} view={view} row={row} ctx={ctx} t={t} locale={locale} />)}
          {!chartOnly && view !== 'strength' && rows.length > count &&
            <button type="button" className="dsh-invest-market-text-button" onClick={() => setCount(n => n + batch)}>{t('research.more')}</button>}
          {pagination && <div className="dsh-invest-market-research-search">
            <button type="button" className="dsh-invest-market-text-button" disabled={!pagination.page}
              onClick={() => pagination.change(pagination.page - 1)}>{t('research.prev')}</button>
            <span>{pagination.page + 1}</span>
            <button type="button" className="dsh-invest-market-text-button"
              disabled={page.hasNext === false || (page.hasNext === undefined && (page.total === undefined ? page.rows.length < pageSize : (pagination.page + 1) * pageSize >= page.total))}
              onClick={() => pagination.change(pagination.page + 1)}>{t('research.next')}</button>
          </div>}
        </div>;
      }}</SectionBody>}
  </Section></ScenePanel>;
}

// Shanghai business dates. The date picker remains available on exchange holidays.
function day(offset = 0) {
  const d = new Date(Date.now() + 8 * 3600000 + offset * 86400000);
  if (!offset && [0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() - (d.getUTCDay() ? 1 : 2));
  return d.toISOString().slice(0, 10);
}

function PageList({ ctx, view }: { ctx: Context; view: 'contracts' | 'futContracts' }) {
  const [page, change] = useState(0);
  return <ResearchPanel key={page} view={view} ctx={ctx} params={{ limit: 10, offset: page * 10 }} pagination={{ page, change }} />;
}

export function Selected({ ctx, view, params }: { ctx: Context; view: View; params: Record<string, unknown> }) {
  const { t } = useLocale(ctx.localeSource);
  const positions = view === 'positions' || view === 'contractPositions';
  const [date, setDate] = useState(() => positions ? '' : day());
  const [choice, setChoice] = useState('');
  const [page, setPage] = useState(0);
  const [year, setYear] = useState(Number(day().slice(0, 4)) - 1);
  let switches: [string, DictKey][] = [];
  const query = { ...params };
  const dated = ['hotReason', 'hotPast', 'institutions'].includes(view);
  if (positions && !date) query.latest = true;
  else if (dated || positions) query.date = date;
  switch (view) {
    case 'opportunities': return <AuctionFilters ctx={ctx} />;
    case 'compare': return <FundComparison ctx={ctx} fund={String(params.fund)} />;
    case 'rsi':
      switches = [['30', 'research.month30'], ['90', 'research.month90'], ['180', 'research.month180']];
      query.days = Number(choice || '30');
      break;
    case 'monitor':
      switches = [['current', 'research.activeOnly'], ['history', 'research.past']];
      Object.assign(query, { state: choice || 'current', page: page + 1, size: 30 });
      break;
    case 'hkFilings': query.page = page + 1; break;
    case 'hkOffers':
      switches = [['subscribable', 'research.subscribable'], ['awaiting_listing', 'research.awaiting']];
      query.status = choice || 'subscribable';
      break;
    case 'balance':
    case 'cashFlow':
      switches = [['annual', 'research.yearly'], ['quarterly', 'research.quarterly']];
      query.period = choice || 'annual';
      break;
    case 'ratios':
      switches = [['4', 'research.yearly'], ['3', 'research.q3'], ['2', 'research.q2'], ['1', 'research.q1']];
      query.report = year + '-' + (choice || '4');
      break;
    case 'offers':
      switches = [['active', 'research.onSale'], ['upcoming', 'research.soon']];
      query.subscribe = choice || 'active';
      break;
    case 'quota':
    case 'quotaList':
      switches = [['nasdaq', 'research.nasdaq'], ['popular', 'research.popular']];
      query.group = choice || (view === 'quota' ? 'nasdaq' : 'popular');
      if (view === 'quotaList') switches.reverse();
      break;
    case 'navHistory': Object.assign(query, { range: 'month', nav_type: 'unit,adj' }); break;
    case 'managerReturns': query.range = 'year'; break;
    case 'warehouse': Object.assign(query, { start_date: day(-30), end_date: day() }); break;
    case 'schedule': Object.assign(query, { start_date: day(), end_date: day(14) }); break;
    case 'futContracts': return <PageList ctx={ctx} view={view} />;
  }
  const pages = view === 'hkFilings' || view === 'monitor';
  return <>
    {dated && <label className="dsh-invest-market-research-search">{t('research.date')}
      <input type="date" max={day()} value={date} onChange={e => setDate(e.target.value)} /></label>}
    {view === 'ratios' && <div className="dsh-invest-market-research-search">
      <button type="button" className="dsh-invest-market-text-button" onClick={() => setYear(year - 1)}>−</button>
      <span>{t('research.reportPeriod')} · {year}</span>
      <button type="button" className="dsh-invest-market-text-button" disabled={year >= Number(day().slice(0, 4))} onClick={() => setYear(year + 1)}>+</button>
    </div>}
    {switches.length > 0 && <Switches t={t} label={`research.${view}`} choices={switches} selected={choice || switches[0]![0]}
      choose={next => { setChoice(next); setPage(0); }} />}
    {(!dated || date) && <ResearchPanel key={[date, choice, year, page].join('/')} ctx={ctx} view={view} params={query}
      {...(positions ? { onPositionDate: setDate } : {})}
      {...(pages ? { pagination: { page, change: setPage } } : {})} />}
  </>;
}

export function Views({ ctx, choices, params = {} }: {
  ctx: Context; choices: readonly [View, ...View[]]; params?: Record<string, unknown>;
}) {
  const { t } = useLocale(ctx.localeSource);
  const [view, setView] = useState<View>(choices[0]);
  return <>
    <Switches t={t} label={`research.${choices[0]}`} choices={choices.map(id => [id, `research.${id}`])} selected={view} choose={setView} />
    <Selected key={view} view={view} ctx={ctx} params={params} />
  </>;
}

const auctionDates = 'market:auction-dates';

function AuctionFilters({ ctx }: { ctx: Context }) {
  const { t, locale } = useLocale(ctx.localeSource);
  const state = useDataset<ResearchPage>(ctx.data, auctionDates, {}, ctx.nonce, { enabled: ctx.active });
  const [selected, choose] = useState('');
  const [board, setBoard] = useState('all');
  const [excludeSt, exclude] = useState(false);
  const [page, change] = useState(0);
  const dates = state.status === 'ready' ? state.value.rows.map(r => r.name) : [];
  const date = selected || (state.status === 'ready' && state.value.date) || dates[0] || '';
  const index = dates.indexOf(date);
  function pick(value: string) { choose(value); change(0); }
  return <>
    <ScenePanel scene={auctionDates}><Section kind="auctionDates" title={t('research.date')}
      chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}>
      {hiddenByConfiguration(state) ? <p className="dsh-invest-market-research-hint">{t('research.configure')}</p> :
        <SectionBody state={state} t={t} closed={false}>{() => !dates.length
          ? <p className="dsh-invest-market-research-hint">{t('research.empty')}</p> :
          <>
            <div className="dsh-invest-market-research-search" data-source={state.status === 'ready' ? state.source : undefined}>
              <button type="button" className="dsh-invest-market-text-button" disabled={!dates[index + 1] || index < 0}
                onClick={() => pick(dates[index + 1]!)}>{t('research.earlier')}</button>
              <input type="date" aria-label={t('research.date')} value={date} min={dates.at(-1)} max={dates[0]}
                onChange={e => pick(e.target.value)} />
              <button type="button" className="dsh-invest-market-text-button" disabled={index <= 0}
                onClick={() => pick(dates[index - 1]!)}>{t('research.later')}</button>
            </div>
            {index < 0 && <p role="status">{t('research.unavailableDay')}</p>}
            <div className="dsh-invest-market-auction-filters">
              <Switches t={t} label="research.exchange" choices={[['all', 'research.allShares'], ['main', 'research.mainBoard'],
                ['growth', 'research.growth'], ['star', 'research.star']]} selected={board} choose={value => { setBoard(value); change(0); }} />
              <button type="button" className="dsh-invest-market-segment" aria-pressed={excludeSt}
                onClick={() => { exclude(!excludeSt); change(0); }}>{t('research.excludeSt')}</button>
            </div>
          </>}
        </SectionBody>}
    </Section></ScenePanel>
    {index >= 0 && <ResearchPanel ctx={ctx} view="opportunities" key={[date, board, excludeSt, page].join('/')}
      params={{ day: date, board, excludeSt, page: page + 1 }} pagination={{ page, change }} />}
  </>;
}

function DrawdownTable({ rows, t }: { rows: ResearchRow[]; t: Translate }) {
  const values = rows.map(row => row.facts?.[0]?.value);
  const max = Math.max(0, ...values.map(value => Number.isFinite(Number(value)) ? Math.abs(Number(value)) : 0));
  return <div className="dsh-invest-market-insight">
    <div className="dsh-invest-market-readout"><span>{t('research.weekDrawdown')}</span></div>
    <dl className="dsh-invest-market-leaders dsh-invest-market-comparison">
      {rows.map((row, i) => {
        const n = Number(values[i]);
        return <div key={row.name}>
          <dt>{row.name}</dt>
          <dd><span aria-hidden="true">{max > 0 && Number.isFinite(n) && <i style={{ width: Math.abs(n) / max * 100 + '%' }} />}</span>
            {values[i] ?? '—'}</dd>
        </div>;
      })}
    </dl>
  </div>;
}

function FundComparison({ ctx, fund }: { ctx: Context; fund: string }) {
  const { t } = useLocale(ctx.localeSource);
  const [draft, edit] = useState('');
  const [funds, compare] = useState([fund]);
  const tokens = draft.trim().split(/[\s,，]+/u).filter(Boolean);
  const next = [...new Set([fund, ...tokens.map(code => code + '.OF')])];
  const valid = tokens.every(code => /^\d{6}$/u.test(code)) && next.length <= 10;
  return <>
    <p className="dsh-invest-market-research-hint">{t('research.addFunds')}</p>
    <form className="dsh-invest-market-research-search" onSubmit={e => { e.preventDefault(); if (valid) compare(next); }}>
      <input type="text" aria-label={t('research.addFunds')} placeholder="110011, 161725" maxLength={96}
        value={draft} onChange={e => edit(e.target.value)} aria-invalid={!valid} />
      <button type="submit" disabled={!valid} className="dsh-invest-market-text-button">{t('research.compare')}</button>
    </form>
    {!valid && <p role="status">{t('research.invalidFunds')}</p>}
    <ResearchPanel ctx={ctx} view="compare" key={funds.join()} params={{ funds }} />
  </>;
}

export function Review({ ctx }: { ctx: MarketTabProps }) {
  const { t } = useLocale(ctx.localeSource);
  const [view, choose] = useState<View>('auction');
  return <ModuleGrid columns={3}>
    <ModuleTile id="review.strength" scenes={[sources.strength]}><ResearchPanel view="strength" ctx={ctx} /></ModuleTile>
    <ModuleTile id="review.selected" scenes={view === 'opportunities' ? [auctionDates, sources[view]] : [sources[view]]} wide>
      <Switches t={t} label="research.review" choices={[['auction', 'research.auction'], ['opportunities', 'research.opportunities'], ['breaks', 'research.breaks'], ['down', 'research.down'],
        ['ladder', 'research.ladder'], ['skyrocket', 'research.skyrocket'], ['monitor', 'research.monitor'], ['signals', 'research.signals'],
        ['hotReason', 'research.hotReason'], ['hotPast', 'research.hotPast'], ['tradingDays', 'research.tradingDays']]} selected={view} choose={choose} />
      <Selected key={view} ctx={ctx} view={view} params={view === 'auction' ? { latest: true }
        : view === 'breaks' || view === 'down' ? { limit: 30 } : {}} />
    </ModuleTile>
  </ModuleGrid>;
}

export function IpoCalendar({ ctx }: { ctx: MarketTabProps }) {
  const { t } = useLocale(ctx.localeSource);
  const [market, setMarket] = useState('sh_sz');
  const [status, setStatus] = useState('awaiting_listing');
  return <>
    <Switches t={t} label="research.exchange" choices={[['sh_sz', 'research.shSz'], ['bj', 'research.bj']]} selected={market} choose={setMarket} />
    <Switches t={t} label="research.phase" choices={[['upcoming', 'research.upcoming'], ['subscribable', 'research.subscribable'],
      ['awaiting_listing', 'research.awaiting']]} selected={status} choose={setStatus} />
    <ResearchPanel key={market + status} view="ipo" ctx={ctx} params={{ market, status }} />
  </>;
}

export function SectorDirectory({ ctx }: { ctx: MarketTabProps }) {
  const { t } = useLocale(ctx.localeSource);
  const [tag, choose] = useState('cn_concept');
  return <>
    <Switches t={t} label="research.sectors" choices={[['cn_concept', 'research.concept'], ['industry', 'research.industry'],
      ['region', 'research.region'], ['tszs', 'research.special']]} selected={tag} choose={choose} />
    <ResearchPanel key={tag} view="sectors" ctx={ctx} params={{ tag }} />
  </>;
}

export function Funds(ctx: MarketTabProps) {
  const { t } = useLocale(ctx.localeSource);
  const [part, choose] = useState('etf');
  const [draft, setDraft] = useState('000001');
  const [code, setCode] = useState(draft);
  const [search, setSearch] = useState('');
  const value = draft.trim();
  const byCode = /^\d{6}$/u.test(value);
  const valid = byCode || /\p{L}/u.test(value);
  function selectFund(next: string) {
    setCode(next);
    setDraft(next);
    setSearch('');
  }
  const params = { fund: code + '.OF' };
  return <div className="dsh-invest-market-page">
    <Switches t={t} label="category.etf" choices={[['etf', 'research.etf'], ['otc', 'research.profile'], ['managers', 'research.managers'],
      ['performance', 'research.performance'], ['positionsGroup', 'research.positionsGroup'], ['reports', 'research.reports'],
      ['distribution', 'research.distribution']]} selected={part} choose={choose} />
    {part === 'etf' ? <EtfTab {...ctx} /> : part === 'distribution'
      ? <Views ctx={ctx} choices={['offers', 'quota', 'quotaList']} /> : <>
      <form className="dsh-invest-market-research-search" onSubmit={e => { e.preventDefault(); if (byCode) selectFund(value); else if (valid) setSearch(value); }}>
        <input type="search" value={draft} maxLength={64} aria-label={t('research.fundCode')}
          placeholder={t('research.fundCode')} onChange={e => setDraft(e.target.value)} />
        <button type="submit" disabled={!valid} className="dsh-invest-market-text-button">{t('research.lookup')}</button>
      </form>
      {search ? <>
        <button type="button" className="dsh-invest-market-text-button" onClick={() => selectFund(code)}>‹ {code}</button>
        <ResearchPanel key={search} view="fundSearch" params={{ query: search }} ctx={ctx}
          onSelect={row => { if (row.code) selectFund(row.code.slice(0, 6)); }} />
      </> : <>
      {part === 'performance' ? <Views key={part + code} ctx={ctx} params={params}
        choices={['returns', 'drawdowns', 'rsi', 'compare', 'diagnosis', 'navLatest', 'navHistory', 'navVolatility', 'fundIndicators']} />
        : part === 'positionsGroup' ? <Views key={part + code} ctx={ctx} params={params}
          choices={['allocation', 'industries', 'stockDates', 'bondDates', 'holders', 'topHolders']} />
        : part === 'reports' ? <Views key={part + code} ctx={ctx} params={params}
          choices={['fundResults', 'fundIncome', 'fundBalance', 'payouts', 'fundNews']} />
        : <ResearchPanel key={part + code} view="profile" ctx={ctx} params={params} managers={part === 'managers'} />}
      {part === 'managers' && <ResearchPanel key={params.fund} view="portfolio" ctx={ctx} params={params} />}
      </>}
    </>}
  </div>;
}

export function Futures(ctx: MarketTabProps) {
  const { t } = useLocale(ctx.localeSource);
  const [part, choose] = useState('quotes');
  const [groupBy, setGroupBy] = useState<'exchange' | 'sector'>('exchange');
  const [option, setOption] = useState<'index' | 'commodity'>('index');
  const market = part === 'domestic' || part === 'overseas' ? part : undefined;
  return <div className="dsh-invest-market-page dsh-invest-market-futures">
    <Switches t={t} label="category.futures" choices={[['quotes', 'futures.overview'], ['options', 'futures.options'],
      ['domestic', 'futures.domestic'], ['overseas', 'futures.overseas'],
      ['main', 'research.main'], ['basis', 'research.basis'],
      ['catalog', 'research.derivativeList'], ['positionList', 'research.positions']]} selected={part} choose={choose} />
    {part === 'quotes' || market ? <QuoteTab {...ctx} config={market ? {
      ...FUTURES_QUOTE_CONFIG,
      groups: market === 'domestic' && groupBy === 'sector'
        ? [NIGHT, ...FUTURES_GROUPS.domestic.sector] : FUTURES_GROUPS[market][groupBy],
      titleKey: market === 'domestic' ? 'futures.main' : 'futures.foreign',
      grouping: <Switches t={t} label="futures.group" choices={[['sector', 'futures.sector'], ['exchange', 'futures.exchange']]}
        selected={groupBy} choose={setGroupBy} />,
    } : {
      ...FUTURES_QUOTE_CONFIG, titleKey: 'futures.featured',
      groups: [{ id: FEATURED.id, ids: FEATURED.ids }], overview: true,
    }} />
      : part === 'options' ? <DailyRank key={option} ctx={ctx} kind={option} controls={
        <Switches t={t} label="futures.options" choices={[['index', 'futures.indexOptions'], ['commodity', 'futures.commodity']]}
          selected={option} choose={setOption} />
      } />
      : part === 'catalog' ? <Views key={part} ctx={ctx} choices={['futVarieties', 'futContracts', 'continuous', 'secondary', 'commodities', 'plates']} />
      : part === 'positionList' ? <Views key={part} ctx={ctx} choices={['positions', 'brokers']} />
      : <ResearchPanel key={part} view={part === 'main' ? 'main' : 'basis'} ctx={ctx} />}
    {part === 'quotes' && <DailyRank ctx={ctx} kind="futures" />}
  </div>;
}

export function Options(ctx: MarketTabProps) {
  const { t } = useLocale(ctx.localeSource);
  const [part, choose] = useState<'varieties' | 'contracts' | 'chain'>('varieties');
  return <div className="dsh-invest-market-page">
    <Switches t={t} label="category.options" choices={[['varieties', 'research.varieties'], ['contracts', 'research.contracts'], ['chain', 'options.chain']]} selected={part} choose={choose} />
    {part === 'chain' ? <OptionChain ctx={ctx} /> : part === 'contracts'
      ? <PageList view="contracts" ctx={ctx} />
      : <ResearchPanel view="varieties" ctx={ctx} />}
  </div>;
}

export function HkMarket(ctx: MarketTabProps) {
  const { t } = useLocale(ctx.localeSource);
  const [part, choose] = useState<'quotes' | 'hkFilings' | 'hkOffers'>('quotes');
  return <div className="dsh-invest-market-page">
    <Switches t={t} label="category.hk" choices={[['quotes', 'research.quotes'], ['hkFilings', 'research.hkFilings'],
      ['hkOffers', 'research.hkOffers']]} selected={part} choose={choose} />
    {part === 'quotes' ? <HkTab {...ctx} /> : <Selected key={part} view={part} ctx={ctx} params={{}} />}
  </div>;
}
