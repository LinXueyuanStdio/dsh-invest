import { useState, type ReactNode } from 'react';
import type { ResearchPage, ResearchRow } from '../../shared/research-scenes.ts';
import { Allocation, ContractTimeline } from '../components/research-graphics.tsx';
import { Concentration, Distribution, groupOf, Performance, Trend } from '../components/research-insights.tsx';
import { OptionChain } from '../components/option-chain.tsx';
import { NewsList } from '../components/modules/news.tsx';
import { Section, SectionBody, useLocale, dataChip, maybeChip, useReportDataTime, retryActionOf } from '../components/modules/shared.tsx';
import { FLASH_PARAMS } from '../dataset-params.ts';
import { formatAmount, formatPct, formatPrice, toneOf } from '../format.ts';
import type { DictKey, Translate } from '../i18n.ts';
import type { NewsPayload } from '../market-data.ts';
import type { MarketTabProps } from '../types.ts';
import { hiddenByConfiguration, useDataset } from '../use-dataset.ts';
import { HkTab } from './market-pages.tsx';
import { EtfTab } from './etf-tab.tsx';
import { FUTURES_QUOTE_CONFIG, QuoteTab } from './quote-tab.tsx';

type Context = Pick<MarketTabProps, 'data' | 'localeSource' | 'nonce' | 'active' | 'onOpenInstrument'>;
const sources = {
  fundSearch: 'market:fund-search',
  managerHistory: 'market:manager-experience',
  skyrocket: 'market:skyrocket',
  monitor: 'market:abnormal-stocks',
  ladder: 'market:ladder',
  signals: 'market:anomalies',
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
  headlines: 'market:news-by-category',
  updates: 'market:flash-refresh',
  article: 'market:article',
  auction: 'market:auction-benchmark', strength: 'market:limit-statistics', breaks: 'market:opened-limits',
  down: 'market:limit-down', sectors: 'market:sector-directory', ipo: 'market:ipo-calendar',
  profile: 'market:fund-profile', portfolio: 'market:fund-portfolio', basis: 'market:futures-basis',
  main: 'market:futures-main', varieties: 'market:option-varieties', contracts: 'market:option-contracts',
  topics: 'market:topics', opening: 'instrument:auction', events: 'instrument:stock-events',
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
    case 'allocation':
      if (name === '—') name = t('insight.missingDate');
      break;
    case 'returns':
    case 'drawdowns':
      if (name === 'ALL') name = t('research.sinceLaunch');
      if (name === 'YTD') name = t('research.ytd');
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
    case 'article':
    case 'filing':
      return <article className="dsh-invest-market-research-story">
        <strong>{row.name}</strong>
        <small>{[row.date, row.code].filter(Boolean).join(' · ')}</small>
        {row.note && <p>{row.note}</p>}
      </article>;
    case 'events':
      return <div className="dsh-invest-market-research-story"><strong>{row.name}</strong> · {row.date}<p>{row.note}</p></div>;
    case 'topics':
      return <div className="dsh-invest-market-research-story">
        {row.url ? <a href={row.url} target="_blank" rel="noopener noreferrer">{row.name} ↗</a> : <strong>{row.name}</strong>}
        {row.note && <p>{row.note}</p>}
      </div>;
  }
  const label = <><span><strong>{name}</strong>{row.code && <span className="dsh-invest-market-research-code">{row.code}</span>}
    {left && <small>{left}</small>}</span>{right !== undefined && <span>{right}{caption && <small>{caption}</small>}</span>}</>;
  const target = row.target;
  if (!target || !ctx.onOpenInstrument) return <div className="dsh-invest-market-research-line">{label}</div>;
  return <button type="button" className="dsh-invest-market-research-line"
    onClick={() => ctx.onOpenInstrument?.({ ...target, name: row.name, template: view === 'sectors' ? 'index' : 'stock' })}>{label}</button>;
}

type PickRow = (row: ResearchRow) => void;

function Figures({ row, locale, t, profile }: { row: ResearchRow; locale: string; t: Translate; profile?: boolean }) {
  if (!row.facts?.length) return null;
  const limit = profile ? 2 : 4;
  const cells = row.facts.map(({ zh, en, value, format, metric }, i) => <div key={i}>
    <dt>{metric === 'rank' ? t('insight.peerRank') : locale.startsWith('zh') ? zh : en}</dt>
    <dd data-direction={metric === 'return' && typeof value === 'number' ? toneOf(value) : undefined}>{typeof value !== 'number' ? value ?? '—' : format === 'amount' ? formatAmount(value, locale)
      : format === 'percent' ? value.toFixed(2) + '%' : value}</dd>
  </div>);
  return <>
    <dl className="dsh-invest-market-reading">{cells.slice(0, limit)}</dl>
    {cells.length > limit && <details className="dsh-invest-market-extra">
      <summary>{t(profile ? 'research.fees' : 'research.details')} · {cells.length - limit}</summary>
      <dl className="dsh-invest-market-reading">{cells.slice(limit)}</dl>
    </details>}
  </>;
}

function PanelRow({ row, view, ctx, t, locale, pick }: {
  row: ResearchRow; view: View; ctx: Context; t: Translate; locale: string; pick: PickRow;
}) {
  const drill = (row.code && ['main', 'contracts', 'futContracts', 'secondary', 'continuous', 'commodities',
    'fundSearch', 'basis', 'positions', 'stockDates', 'bondDates', 'hkOffers'].includes(view))
    || (row.ref && ['filings', 'headlines', 'updates'].includes(view)) || view === 'contractPositions';
  const props = { row, view, ctx, t, locale };
  if (!drill && !(row.listed && row.lastTrade) && !row.facts && !row.seats && !row.url) return <ResearchLine {...props} />;
  const headline = <ResearchLine {...props} />;
  return <div className="dsh-invest-market-reading-item">
    {drill ? <button type="button" className="dsh-invest-market-drill" onClick={() => pick(row)}>
      {headline}<span aria-hidden="true">›</span></button> : headline}
    {row.url && view !== 'topics' && <a href={row.url} target="_blank" rel="noopener noreferrer">{t('research.original')} ↗</a>}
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
    case 'headlines':
    case 'updates':
      return <ResearchPanel ctx={ctx} view="article" params={{ article: picked.ref }} />;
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
    {page.rows.length > 0 && <div className="dsh-invest-market-levels">
      {page.rows.map(row => <span key={row.name}>{row.name} <strong>{row.count ?? '—'}</strong></span>)}
    </div>}
  </>;
}

// These scenes use ISO dates or date-times as row names. Provider order varies.
const latestFirst: readonly View[] = ['navHistory', 'fundIndicators', 'managerReturns', 'futDay', 'futPoints', 'optDay', 'optPoints',
  'basisHistory', 'warehouse', 'fundIncome', 'fundResults', 'fundBalance', 'stockDates', 'bondDates', 'allocation'];

function layoutOf(view: View) {
  switch (view) {
    case 'filing': return 'article';
    case 'fundNews': case 'events': case 'hkFilings': return 'news';
    case 'schedule': case 'tradingDays': return 'calendar';
    case 'returns': case 'plates': case 'sectors': case 'drawdowns': case 'navHistory': case 'industries': case 'brokers':
    case 'stockDates': case 'bondDates': case 'quotaList': return 'compact';
    case 'futPoints': case 'optPoints': case 'managerReturns': case 'offers': case 'fundIndicators':
    case 'ladder': case 'hotPast': case 'commodities': case 'fundSearch': return 'small';
    default: return 'standard';
  }
}

export function ResearchPanel({ ctx, view, params, managers = false, pagination, onSelect }: {
  onSelect?: PickRow;
  ctx: Context; view: View; params?: Record<string, unknown>; managers?: boolean; pagination?: { page: number; change: (page: number) => void };
}): ReactNode {
  const { t, locale } = useLocale(ctx.localeSource);
  const [picked, pick] = useState<ResearchRow>();
  const [updates, setUpdates] = useState<ResearchRow>();
  const state = useDataset<ResearchPage>(ctx.data, sources[view], params, ctx.nonce, { scene: true, enabled: ctx.active && !picked && !updates });
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const distribution = ['basis', 'main', 'varieties', 'continuous', 'secondary'].includes(view);
  const basis = view === 'basis';
  const layout = layoutOf(view);
  const batch = layout === 'calendar' ? 48 : layout === 'compact' ? 24 : 12;
  const [count, setCount] = useState(batch);
  const pageSize = Number(params?.limit ?? params?.size ?? (view === 'hkFilings' ? 50 : 10));
  if (picked || updates) return <>
    <button type="button" className="dsh-invest-market-text-button" onClick={() => { pick(undefined); setUpdates(undefined); }}>
      ‹ {t('research.returnList')}
    </button>
    {picked ? <>
      {view !== 'headlines' && view !== 'updates' && <strong>{picked.name}</strong>}
      <Related view={view} picked={picked} ctx={ctx} params={params ?? {}} />
    </> : <ResearchPanel ctx={ctx} view="updates" params={{ channel: params?.channel, cursor: updates?.cursor, published: updates?.published }} />}
  </>;
  const missing = hiddenByConfiguration(state);
  const titleKey: DictKey = managers && view === 'profile' ? 'research.managers' : `research.${view}`;
  return <Section kind={view} title={t(titleKey)} chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}>
    {missing ? <p className="dsh-invest-market-research-hint">{t('research.configure')}</p> :
      <SectionBody state={state} t={t} closed={false}>{page => {
        const needle = query.trim().toLowerCase();
        const searchable = view !== 'strength' && layout !== 'article' && (page.rows.length > 12 || !!query || !!pagination || distribution);
        const selected = distribution && group && page.rows.some(r => groupOf(r, basis) === group) ? group : '';
        const subset = selected ? page.rows.filter(r => groupOf(r, basis) === selected) : page.rows;
        const filtered = needle ? subset.filter(r => [r.name, r.code, r.date, r.exchange, r.note, r.subscriptionCode,
          r.listed, r.end, r.lastTrade, r.unit, ...(r.facts?.map(f => f.value) ?? [])].join(' ').toLowerCase().includes(needle)) : subset;
        const rows = latestFirst.includes(view) ? [...filtered].sort((a, b) => b.name.localeCompare(a.name)) : filtered;
        return <div className="dsh-invest-market-research" data-research={view} data-layout={layout}>
          {view === 'headlines' && page.rows[0]?.cursor && page.rows[0].published &&
            <button type="button" className="dsh-invest-market-text-button" onClick={() => setUpdates(page.rows[0])}>{t('research.updates')}</button>}
          {distribution && <Distribution rows={page.rows} t={t} basis={basis} selected={selected}
            choose={id => { setGroup(id); setCount(batch); }} />}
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
          {view === 'strength' ? <Strength page={page} t={t} /> :
            !rows.length ? <p className="dsh-invest-market-research-hint">{t(needle ? 'research.noMatch' : 'research.empty')}</p> :
            view === 'profile' ? fundSummary(rows[0]!, t, locale, managers, pick) :
            rows.slice(0, count).map((row, i) => <PanelRow key={[row.ref ?? row.code, row.name, i].join('/')} pick={onSelect ?? pick} view={view} row={row} ctx={ctx} t={t} locale={locale} />)}
          {view !== 'strength' && rows.length > count &&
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
  </Section>;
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
  const [date, setDate] = useState(day);
  const [choice, setChoice] = useState('');
  const [page, setPage] = useState(0);
  const [year, setYear] = useState(Number(day().slice(0, 4)) - 1);
  let switches: [string, DictKey][] = [];
  const query = { ...params };
  const dated = ['hotPast', 'positions', 'contractPositions', 'institutions'].includes(view);
  if (dated) query.date = date;
  switch (view) {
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
    case 'headlines':
      switches = [['a-share', 'category.a-share'], ['filings', 'research.filings'], ['futures', 'category.futures'],
        ['signals', 'research.signals'], ['hk', 'category.hk'], ['us', 'category.us']];
      query.channel = choice || 'a-share';
      break;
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

export function Review({ ctx }: { ctx: MarketTabProps }) {
  const { t } = useLocale(ctx.localeSource);
  const [view, choose] = useState<View>('auction');
  return <>
    <ResearchPanel view="strength" ctx={ctx} />
    <Switches t={t} label="research.review" choices={[['auction', 'research.auction'], ['breaks', 'research.breaks'], ['down', 'research.down'],
      ['ladder', 'research.ladder'], ['skyrocket', 'research.skyrocket'], ['monitor', 'research.monitor'], ['signals', 'research.signals'],
      ['hotPast', 'research.hotPast'], ['tradingDays', 'research.tradingDays']]} selected={view} choose={choose} />
    <Selected key={view} ctx={ctx} view={view} params={view === 'auction' ? { latest: true }
      : view === 'breaks' || view === 'down' ? { limit: 30 } : {}} />
  </>;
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
        choices={['returns', 'drawdowns', 'navLatest', 'navHistory', 'navVolatility', 'fundIndicators']} />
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
  return <div className="dsh-invest-market-page">
    <Switches t={t} label="category.futures" choices={[['quotes', 'research.quotes'], ['main', 'research.main'], ['basis', 'research.basis'],
      ['catalog', 'research.derivativeList'], ['positionList', 'research.positions']]} selected={part} choose={choose} />
    {part === 'quotes' ? <QuoteTab {...ctx} config={FUTURES_QUOTE_CONFIG} />
      : part === 'catalog' ? <Views key={part} ctx={ctx} choices={['futVarieties', 'futContracts', 'continuous', 'secondary', 'commodities', 'plates']} />
      : part === 'positionList' ? <Views key={part} ctx={ctx} choices={['positions', 'brokers']} />
      : <ResearchPanel key={part} view={part === 'main' ? 'main' : 'basis'} ctx={ctx} />}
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

export function News(ctx: MarketTabProps) {
  const { t, locale } = useLocale(ctx.localeSource);
  const [part, choose] = useState('wire');
  const wire = useDataset<NewsPayload>(ctx.data, 'market:flash', FLASH_PARAMS, ctx.nonce, { scene: true, enabled: ctx.active && part === 'wire' });
  useReportDataTime([wire], ctx.onDataTime);
  return <div className="dsh-invest-market-page">
    <Switches t={t} label="category.news" choices={[['wire', 'news.flash'], ['topics', 'research.topics'], ['headlines', 'research.headlines']]} selected={part} choose={choose} />
    {part === 'wire' ? <Section kind="wire" title={t('news.flash')} chips={maybeChip(dataChip(t, wire, locale))} retry={retryActionOf(t, wire)}>
      <SectionBody state={wire} t={t} closed={false}>{value => <NewsList value={value} t={t} closed={false} variant="wire" />}</SectionBody>
    </Section> : part === 'headlines' ? <Selected view="headlines" ctx={ctx} params={{}} /> : <ResearchPanel view="topics" ctx={ctx} params={{ limit: 10 }} />}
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
