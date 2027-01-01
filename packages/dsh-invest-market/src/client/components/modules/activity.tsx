import { useState, type ReactNode } from 'react';
import { activityPlot, candidates, nearLimits, type LimitEvent } from '../../activity.ts';
import { formatAmount, formatPct, formatPrice, toneOf } from '../../format.ts';
import { useBoardDetail } from './board-detail.tsx';
import { aShareStockTargetOf, type AShareTargetRow } from '../../instrument-target.ts';
import type { Translate } from '../../i18n.ts';
import type { BatchQuotesPayload, HotspotsPayload, MoversPayload, TrendsPayload } from '../../market-data.ts';
import type { ResearchPage } from '../../../shared/research-scenes.ts';
import type { MarketTabProps, OpenInstrumentTarget } from '../../types.ts';
import { hiddenByConfiguration, useDataset, type DatasetState } from '../../use-dataset.ts';
import { CARD_SCENES } from '../../card-scenes.ts';
import { MOVERS_PARAMS } from '../../dataset-params.ts';
import { dataChip, EmptyState, RetryNotice, maybeChip, retryActionOf, Section, SectionBody } from './shared.tsx';

type Common = {
  t: Translate;
  locale: string;
  closed: boolean;
  onOpenInstrument?: (target: OpenInstrumentTarget) => void;
};
type Limits = Common & { events: LimitEvent[]; state: DatasetState<unknown>; date: string | undefined };

function Link({ target, onOpenInstrument, children, className }: Pick<Common, 'onOpenInstrument'> & {
  target: OpenInstrumentTarget | undefined; children: ReactNode; className: string;
}) {
  return target && onOpenInstrument
    ? <button type="button" className={className} onClick={() => onOpenInstrument(target)}>{children}</button>
    : <div className={className}>{children}</div>;
}

function StockLine({ stock, time, label, direction, ...props }: Common & {
  stock: AShareTargetRow; time?: string; label: ReactNode; direction: number;
}) {
  return <Link {...props} target={aShareStockTargetOf(stock)} className="dsh-invest-market-event">
    {time && <time>{time}</time>}
    <span>{stock.name}</span>
    <span data-tone={toneOf(stock.changePct)}>{stock.price == null ? '—' : formatPrice(stock.price, props.locale)}</span>
    <span data-tone={toneOf(stock.changePct)}>{stock.changePct == null ? '—' : formatPct(stock.changePct)}</span>
    <span data-tone={toneOf(direction)}>{label}</span>
  </Link>;
}

function EventLine({ event, ...props }: Common & { event: LimitEvent }) {
  const { stock, time, kind } = event;
  const gap = kind === 'opened' && stock.limitPrice && stock.price
    ? (1 - stock.price / stock.limitPrice) * 100 : undefined;
  return <StockLine {...props} stock={stock} time={time} direction={kind === 'down' ? -1 : kind === 'opened' ? 0 : 1}
    label={<>{props.t(`activity.${kind}`)}
      {gap != null && gap > 0 && gap <= 2 && <small>{props.t('activity.near', { gap: gap.toFixed(2) + '%' })}</small>}</>} />;
}

export function LimitTimeline(props: Limits & { trends: DatasetState<TrendsPayload> }) {
  const { t, locale, closed, events, date, state, trends } = props;
  const [picked, pick] = useState('');
  const id = (e: LimitEvent) => [date, e.stock.ticker, e.time, e.kind].join('/');
  const line = trends.status === 'ready' ? trends.value.series.find(s => s.id === 'sse') : undefined;
  const plot = line && activityPlot(line, date, events);
  const selected = Array.from(plot?.tags.values() ?? []).find(tag => id(tag.event) === picked)?.event;
  const current = selected ?? events[0];
  return <Section kind="timeline" title={t('activity.timeline')}
    chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}
    more={date && <small>{date}</small>}>
    {hiddenByConfiguration(state) && <small>{t('activity.none')}</small>}
    <SectionBody state={state} t={t} closed={closed}>
      {() => current ? <>
        <EventLine {...props} event={current} />
        {hiddenByConfiguration(trends) && <small>{t('trends.unavailable')}</small>}
        <SectionBody state={trends} t={t} closed={closed}>
          {() => plot ? <>
            <div className="dsh-invest-market-activity-caption">
              <span>{t('index.sse')} <b data-tone={toneOf(plot.last)}>{formatPct(plot.last)}</b></span>
              {(trends.status === 'ready' && (trends.cached || trends.stale)) && <button type="button" className="dsh-invest-market-text-button"
                onClick={trends.retry}>{t('state.staleChip')} · {t('state.retry')}</button>}
              {selected && <button type="button" className="dsh-invest-market-text-button" onClick={() => pick('')}>{selected.theme} · {t('activity.back')}</button>}
              <span>±{plot.range.toFixed(2)}%</span>
            </div>
            <div className="dsh-invest-market-activity-plot">
              <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
                <path d="M0 50H100 M25 0V100 M50 0V100 M75 0V100" stroke="var(--market-divider)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
                <polygon points={`0,100 ${plot.path.map(p => p.x + ',' + p.y).join(' ')} ${plot.path.at(-1)!.x},100`}
                  fill="var(--market-accent)" opacity=".09" />
                <polyline points={plot.path.map(p => p.x + ',' + p.y).join(' ')} fill="none" stroke="var(--market-accent)"
                  strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              </svg>
              {Array.from(plot.tags).sort(([a], [b]) => a - b).map(([slot, { event, x, y }]) => {
                const above = slot % 2 === 0;
                return <div key={slot} data-tone={event.kind === 'down' ? 'down' : 'up'} data-above={above}
                  style={{ left: (slot - slot % 2) * 100 / 6 + '%' }}>
                  <span style={{ left: x * 3 - Math.floor(slot / 2) * 100 + '%', height: (above ? y : 100 - y) + '%' }} />
                  <button type="button" aria-pressed={event === selected}
                    aria-label={[event.theme, event.time, event.stock.name, t(`activity.${event.kind}`)].join(' ')}
                    onClick={() => pick(event === selected ? '' : id(event))}>{event.theme}</button>
                </div>;
              })}
            </div>
            <div className="dsh-invest-market-activity-caption"><span>09:30</span><span>11:30 / 13:00</span><span>15:00</span></div>
          </> : <small>{t('activity.unmatched')}</small>}
        </SectionBody>
      </> : <p role="status">{t('activity.none')}</p>}
    </SectionBody>
  </Section>;
}

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', timeStyle: 'medium' });

function flows(value: MoversPayload, props: Common) {
  const { t, locale } = props;
  const entries = [...value.netInflow, ...value.netOutflow]
    .filter(row => row.netInflow != null && row.netInflow !== 0)
    .sort((a, b) => Math.abs(b.netInflow!) - Math.abs(a.netInflow!));
  return entries.map(row => <StockLine {...props} key={row.ticker} stock={row} direction={row.netInflow!}
    label={<>{t(row.netInflow! > 0 ? 'activity.rise' : 'activity.fall')}<small>{formatAmount(row.netInflow!, locale)}</small></>} />);
}

export function StockActivity(props: Limits & { page: MarketTabProps }) {
  const { page, t, closed, locale, events } = props;
  const [view, choose] = useState<'limits' | 'approach' | 'flow' | 'signals'>('limits');
  const [expanded, expand] = useState(false);
  const scenes = CARD_SCENES['a-share.activity'];
  const approach = view === 'approach';
  const movers = useDataset<MoversPayload>(page.data, scenes[2], approach ? { limit: 50 } : MOVERS_PARAMS,
    page.nonce, { enabled: view === 'flow' || approach });
  const names = approach && movers.status === 'ready' ? candidates(movers.value) : new Map<string, string>();
  const batch = useDataset<BatchQuotesPayload>(page.data, scenes[4], { symbols: [...names.keys()].sort().join(',') },
    page.nonce, { enabled: names.size > 0 });
  const signals = useDataset<ResearchPage>(page.data, scenes[3], undefined, page.nonce, { enabled: view === 'signals' });
  const state = approach ? (names.size ? batch : movers)
    : view === 'flow' ? movers : view === 'signals' ? signals : props.state;
  const nearby = approach && batch.status === 'ready' ? nearLimits(names, batch.value) : [];
  function displayRows() {
    if (approach) return nearby.map(stock =>
    <StockLine key={stock.ticker} {...props} stock={stock} time={stock.time} direction={stock.changePct}
      label={<>{t(stock.up ? 'activity.nearUp' : 'activity.nearDown')}<small>{stock.distance.toFixed(2)}%</small></>} />);
    if (view === 'flow') return movers.status === 'ready' ? flows(movers.value, props) : [];
    if (view === 'signals') return signals.status === 'ready' ? signals.value.rows.map((row, i) =>
      <Link key={i} {...props} className="dsh-invest-market-activity-note"
        target={row.target && { ...row.target, template: 'stock', name: row.name }}><b>{row.name}</b> {row.note}</Link>) : [];
    return events.map(event => <EventLine key={event.stock.ticker + event.time} event={event} {...props} />);
  }
  const rows = displayRows();
  return <Section kind="activity" title={t('activity.stocks')} chips={maybeChip(dataChip(t, state, locale))}
    retry={retryActionOf(t, state)} more={rows.length > 3 && <button type="button" aria-expanded={expanded}
      className="dsh-invest-market-text-button" onClick={() => expand(!expanded)}>{t(expanded ? 'activity.less' : 'activity.more')}</button>}>
    <div className="dsh-invest-market-activity-controls">
      {(['limits', 'approach', 'flow', 'signals'] as const).map(key => <button key={key} type="button" aria-pressed={view === key}
        onClick={() => { choose(key); expand(false); }}>{t(`activity.${key}`)}</button>)}
    </div>
    {approach && <small>{nearby[0]?.day} {t('activity.approachHint')}</small>}
    {hiddenByConfiguration(state) ? <small>{t(view === 'signals' ? 'activity.key' : 'state.empty')}</small> :
      <SectionBody state={state} t={t} closed={closed}>{() => rows.length ? <>
        {view === 'flow' && movers.status === 'ready' && <small>
          {t(movers.value.basis === 'net' ? 'activity.net' : 'activity.main')} · {t('activity.snapshot', { time: clock.format(movers.asOf) })}
        </small>}
        <div className="dsh-invest-market-activity-list">{expanded ? rows : rows.slice(0, 3)}</div>
        {view === 'limits' && <small>{props.date}{events.some(e => e.kind === 'opened') && ' · ' + t('activity.hint')}</small>}
      </> : <EmptyState t={t} closed={closed} />}</SectionBody>}
  </Section>;
}

export function SectorLeaders(props: Common & { state: DatasetState<HotspotsPayload>; more: () => void }) {
  const { t, state, locale, closed } = props;
  const { action, detail } = useBoardDetail(t, locale, props.onOpenInstrument);
  const [industry, select] = useState<boolean>();
  return <Section kind="leaders" title={t('activity.sectors')} chips={maybeChip(dataChip(t, state, locale))}
    retry={retryActionOf(t, state)} more={<button type="button" className="dsh-invest-market-text-button" onClick={props.more}>{t('activity.more')}</button>}>
    {detail}
    {hiddenByConfiguration(state) && <EmptyState t={t} closed={closed} />}
    <SectionBody state={state} t={t} closed={closed}>{value => {
      const group = (industry ?? (!value.concept.length && value.industry.length > 0)) ? 'industry' : 'concept';
      const rows = [...value[group]].sort((a, b) => b.changePct - a.changePct).slice(0, 6);
      const peak = Math.max(...rows.map(row => Math.abs(row.changePct))) || 1;
      return <>
        <div className="dsh-invest-market-activity-controls">
          {(['concept', 'industry'] as const).map(key => <button type="button" key={key} aria-pressed={group === key}
            onClick={() => select(key === 'industry')}>{t(`hotspots.${key}`)}</button>)}
        </div>
        {value.unavailable.includes(group) ? <RetryNotice t={t} retry={state.retry} />
          : rows.length === 0 ? <EmptyState t={t} closed={closed} /> : <div className="dsh-invest-market-leader-grid">
            {rows.map((r, i) => <button type="button" key={r.code} onClick={action(r, value[group])}
              data-tone={toneOf(r.changePct)} className="dsh-invest-market-leader">
              <span><i>{i + 1}</i>{r.name}</span>
              <b data-tone={toneOf(r.changePct)}>{formatPct(r.changePct)}</b>
              <span className="dsh-invest-market-leader-bar" aria-hidden="true">
                <i style={{ width: 100 * Math.abs(r.changePct) / peak + '%' }} />
              </span>
              {r.leader ? <small>{r.leader} {r.leaderPct != null && <span data-tone={toneOf(r.leaderPct)}>{formatPct(r.leaderPct)}</span>}</small>
                : r.amount != null && <small>{formatAmount(r.amount, locale)}</small>}
            </button>)}
          </div>}
      </>;
    }}</SectionBody>
  </Section>;
}
