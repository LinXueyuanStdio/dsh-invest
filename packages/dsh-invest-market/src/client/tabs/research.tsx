import { useState, type ReactNode } from 'react';
import type { ResearchPage, ResearchRow } from '../../shared/research-scenes.ts';
import { OptionChain } from '../components/option-chain.tsx';
import { NewsList } from '../components/modules/news.tsx';
import { Section, SectionBody, useLocale, dataChip, maybeChip, useReportDataTime, retryActionOf } from '../components/modules/shared.tsx';
import { FLASH_PARAMS } from '../dataset-params.ts';
import { formatAmount, formatPct, formatPrice, toneOf } from '../format.ts';
import type { DictKey, Translate } from '../i18n.ts';
import type { NewsPayload } from '../market-data.ts';
import type { MarketTabProps } from '../types.ts';
import { hiddenByConfiguration, useDataset } from '../use-dataset.ts';
import { EtfTab } from './etf-tab.tsx';
import { FUTURES_QUOTE_CONFIG, QuoteTab } from './quote-tab.tsx';

type Context = Pick<MarketTabProps, 'data' | 'localeSource' | 'nonce' | 'active' | 'onOpenInstrument'>;
type View = 'auction' | 'strength' | 'breaks' | 'down' | 'sectors' | 'ipo' | 'profile' | 'portfolio'
  | 'basis' | 'main' | 'varieties' | 'contracts' | 'topics' | 'opening' | 'events';
const sources: Record<View, string> = {
  auction: 'market:auction-benchmark', strength: 'market:limit-statistics', breaks: 'market:opened-limits',
  down: 'market:limit-down', sectors: 'market:sector-directory', ipo: 'market:ipo-calendar',
  profile: 'market:fund-profile', portfolio: 'market:fund-portfolio', basis: 'market:futures-basis',
  main: 'market:futures-main', varieties: 'market:option-varieties', contracts: 'market:option-contracts',
  topics: 'market:topics', opening: 'instrument:auction', events: 'instrument:stock-events',
};

function Switches<T extends string>({ t, label, choices, selected, choose }: {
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

function fundSummary(row: ResearchRow, t: Translate, managers: boolean) {
  return <>
    <div className="dsh-invest-market-research-line">
      <span><strong>{row.name}</strong><small>{[row.code, row.company].filter(Boolean).join(' · ')}</small></span>
      {row.nav !== undefined && <span>{row.nav.toFixed(4)}<small>{t('research.nav')}</small></span>}
    </div>
    {!managers && <div className="dsh-invest-market-research-line">
      <span>{row.manager ?? '—'}<small>{t('research.manager')}</small></span>
      <span>{row.inception ?? '—'}<small>{t('research.inception')}</small></span>
    </div>}
    {managers && (row.managers?.length ? row.managers.map((m, i) =>
      <div key={i} className="dsh-invest-market-research-line">
        <span>{m.name}<small>{[m.since && t('research.since', { date: m.since }),
          m.days != null && t('research.days', { count: m.days })].filter(Boolean).join(' · ')}</small></span>
        <span>{change(m.returnPct)}<small>{t('research.tenure')}</small></span>
      </div>) : <p>{row.manager ?? t('research.empty')}</p>)}
  </>;
}

function ResearchLine({ row, view, ctx, t, locale }: {
  row: ResearchRow; view: View; ctx: Context; t: Translate; locale: string;
}): ReactNode {
  let left = row.note ?? row.date;
  let right: ReactNode;
  let caption: string | undefined;
  switch (view) {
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
      left = [row.date, row.price == null ? undefined : t('research.close', { price: formatPrice(row.price, locale) })].filter(Boolean).join(' · ');
      right = row.basis ?? '—';
      caption = t('research.closeBasis');
      break;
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
    case 'events':
      return <div className="dsh-invest-market-research-story"><strong>{row.name}</strong> · {row.date}<p>{row.note}</p></div>;
    case 'topics':
      return <div className="dsh-invest-market-research-story">
        {row.url ? <a href={row.url} target="_blank" rel="noopener noreferrer">{row.name} ↗</a> : <strong>{row.name}</strong>}
        {row.note && <p>{row.note}</p>}
      </div>;
  }
  const label = <><span><strong>{row.name}</strong>{row.code && <span className="dsh-invest-market-research-code">{row.code}</span>}
    {left && <small>{left}</small>}</span>{right !== undefined && <span>{right}{caption && <small>{caption}</small>}</span>}</>;
  const target = row.target;
  if (!target || !ctx.onOpenInstrument) return <div className="dsh-invest-market-research-line">{label}</div>;
  return <button type="button" className="dsh-invest-market-research-line"
    onClick={() => ctx.onOpenInstrument?.({ ...target, name: row.name, template: view === 'sectors' ? 'index' : 'stock' })}>{label}</button>;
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

export function ResearchPanel({ ctx, view, params, managers = false, pagination }: {
  ctx: Context; view: View; params?: Record<string, unknown>; managers?: boolean; pagination?: { page: number; change: (page: number) => void };
}): ReactNode {
  const { t, locale } = useLocale(ctx.localeSource);
  const state = useDataset<ResearchPage>(ctx.data, sources[view], params, ctx.nonce, { scene: true, enabled: ctx.active });
  const [query, setQuery] = useState('');
  const [count, setCount] = useState(10);
  const searchable = ['sectors', 'varieties', 'main', 'basis', 'topics', 'portfolio', 'ipo'].includes(view);
  const missing = hiddenByConfiguration(state);
  const titleKey: DictKey = managers && view === 'profile' ? 'research.managers' : `research.${view}`;
  return <Section kind={view} title={t(titleKey)} chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}>
    {missing ? <p className="dsh-invest-market-research-hint">{t('research.configure')}</p> :
      <SectionBody state={state} t={t} closed={false}>{page => {
        const needle = query.trim().toLowerCase();
        const rows = needle ? page.rows.filter(r => [r.name, r.code, r.exchange, r.note, r.subscriptionCode].join(' ').toLowerCase().includes(needle)) : page.rows;
        return <div className="dsh-invest-market-research" data-research={view}>
          {page.date && <small>{page.date}</small>}
          {searchable && <input type="search" value={query} placeholder={t('research.filter')} aria-label={t('research.filter')}
            onChange={e => { setQuery(e.target.value); setCount(10); }} />}
          {view === 'strength' ? <Strength page={page} t={t} /> :
            !rows.length ? <p className="dsh-invest-market-research-hint">{t('research.empty')}</p> :
            view === 'profile' ? fundSummary(rows[0]!, t, managers) :
            rows.slice(0, count).map((row, i) => <ResearchLine key={i} view={view} row={row} ctx={ctx} t={t} locale={locale} />)}
          {view !== 'strength' && rows.length > count &&
            <button type="button" className="dsh-invest-market-text-button" onClick={() => setCount(n => n + 20)}>{t('research.more')}</button>}
          {pagination && <div className="dsh-invest-market-research-search">
            <button type="button" className="dsh-invest-market-text-button" disabled={!pagination.page}
              onClick={() => pagination.change(pagination.page - 1)}>{t('research.prev')}</button>
            <span>{pagination.page + 1}</span>
            <button type="button" className="dsh-invest-market-text-button"
              disabled={page.total === undefined ? rows.length < 10 : (pagination.page + 1) * 10 >= page.total}
              onClick={() => pagination.change(pagination.page + 1)}>{t('research.next')}</button>
          </div>}
        </div>;
      }}</SectionBody>}
  </Section>;
}

export function Review({ ctx }: { ctx: MarketTabProps }) {
  const { t } = useLocale(ctx.localeSource);
  const [view, choose] = useState<'auction' | 'breaks' | 'down'>('auction');
  return <>
    <ResearchPanel view="strength" ctx={ctx} />
    <Switches t={t} label="research.review" choices={[['auction', 'research.auction'], ['breaks', 'research.breaks'], ['down', 'research.down']]} selected={view} choose={choose} />
    <ResearchPanel key={view} view={view} ctx={ctx} params={view === 'auction' ? { latest: true } : { limit: 30 }} />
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
  const valid = /^\d{6}$/u.test(draft.trim());
  const params = { fund: code + '.OF' };
  return <div className="dsh-invest-market-page">
    <Switches t={t} label="category.etf" choices={[['etf', 'research.etf'], ['otc', 'research.profile'], ['managers', 'research.managers']]} selected={part} choose={choose} />
    {part === 'etf' ? <EtfTab {...ctx} /> : <>
      <form className="dsh-invest-market-research-search" onSubmit={e => { e.preventDefault(); if (valid) setCode(draft.trim()); }}>
        <input type="text" inputMode="numeric" value={draft} maxLength={6} aria-label={t('research.fundCode')}
          placeholder={t('research.fundCode')} onChange={e => setDraft(e.target.value)} />
        <button type="submit" disabled={!valid} className="dsh-invest-market-text-button">{t('research.lookup')}</button>
      </form>
      <ResearchPanel key={code} view="profile" ctx={ctx} params={params} managers={part === 'managers'} />
      {part === 'managers' && <ResearchPanel key={params.fund} view="portfolio" ctx={ctx} params={params} />}
    </>}
  </div>;
}

export function Futures(ctx: MarketTabProps) {
  const { t } = useLocale(ctx.localeSource);
  const [part, choose] = useState<'quotes' | 'main' | 'basis'>('quotes');
  return <div className="dsh-invest-market-page">
    <Switches t={t} label="category.futures" choices={[['quotes', 'research.quotes'], ['main', 'research.main'], ['basis', 'research.basis']]} selected={part} choose={choose} />
    {part === 'quotes' ? <QuoteTab {...ctx} config={FUTURES_QUOTE_CONFIG} /> : <ResearchPanel key={part} view={part} ctx={ctx} />}
  </div>;
}

export function Options(ctx: MarketTabProps) {
  const { t } = useLocale(ctx.localeSource);
  const [part, choose] = useState<'varieties' | 'contracts' | 'chain'>('varieties');
  const [page, setPage] = useState(0);
  return <div className="dsh-invest-market-page">
    <Switches t={t} label="category.options" choices={[['varieties', 'research.varieties'], ['contracts', 'research.contracts'], ['chain', 'options.chain']]} selected={part} choose={choose} />
    {part === 'chain' ? <OptionChain ctx={ctx} /> : part === 'contracts'
      ? <ResearchPanel key={page} view="contracts" ctx={ctx} params={{ limit: 10, offset: page * 10 }} pagination={{ page, change: setPage }} />
      : <ResearchPanel view="varieties" ctx={ctx} />}
  </div>;
}

export function News(ctx: MarketTabProps) {
  const { t, locale } = useLocale(ctx.localeSource);
  const [part, choose] = useState('wire');
  const wire = useDataset<NewsPayload>(ctx.data, 'market:flash', FLASH_PARAMS, ctx.nonce, { scene: true, enabled: ctx.active && part === 'wire' });
  useReportDataTime([wire], ctx.onDataTime);
  return <div className="dsh-invest-market-page">
    <Switches t={t} label="category.news" choices={[['wire', 'news.flash'], ['topics', 'research.topics']]} selected={part} choose={choose} />
    {part === 'wire' ? <Section kind="wire" title={t('news.flash')} chips={maybeChip(dataChip(t, wire, locale))} retry={retryActionOf(t, wire)}>
      <SectionBody state={wire} t={t} closed={false}>{value => <NewsList value={value} t={t} closed={false} variant="wire" />}</SectionBody>
    </Section> : <ResearchPanel view="topics" ctx={ctx} params={{ limit: 10 }} />}
  </div>;
}
