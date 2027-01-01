import { useMemo, useState, type ReactNode } from 'react';
import { activityPlot, candidates, nearLimits, type LimitEvent } from '../../activity.ts';
import { formatAmount, formatPct, formatPrice, toneOf } from '../../format.ts';
import { aShareStockTargetOf, boardTargetOf, type AShareTargetRow } from '../../instrument-target.ts';
import type { Translate } from '../../i18n.ts';
import type { BatchQuotesPayload, HotspotsPayload, MoversPayload, TrendsPayload } from '../../market-data.ts';
import type { ResearchPage } from '../../../shared/research-scenes.ts';
import type { MarketTabProps, OpenInstrumentTarget } from '../../types.ts';
import { hiddenByConfiguration, useDataset, type DatasetState } from '../../use-dataset.ts';
import { ActivityChart } from './activity-chart.tsx';
import { CARD_SCENES } from '../../card-scenes.ts';
import { MOVERS_PARAMS } from '../../dataset-params.ts';
import { dataChip, EmptyState, RetryNotice, maybeChip, retryActionOf, Section, SectionBody } from './shared.tsx';

type Common = {
  t: Translate;
  locale: string;
  closed: boolean;
  onOpenInstrument?: (target: OpenInstrumentTarget) => void;
};
type Limits = Common & {
  matching: readonly DatasetState<unknown>[];
  events: LimitEvent[];
  state: DatasetState<unknown>;
  date: string | undefined;
};

function Link({ tone, target, onOpenInstrument, children, className }: Pick<Common, 'onOpenInstrument'> & {
  tone?: string; target: OpenInstrumentTarget | undefined; children: ReactNode; className: string;
}) {
  return target && onOpenInstrument
    ? <button type="button" className={className} data-tone={tone} onClick={() => onOpenInstrument(target)}>{children}</button>
    : <div className={className} data-tone={tone}>{children}</div>;
}

function StockLine({ stock, time, label, direction, snapshot, ...props }: Common & {
  stock: AShareTargetRow; time?: string; label: ReactNode; direction: number; snapshot?: boolean;
}) {
  return <Link {...props} target={aShareStockTargetOf(stock)} className="dsh-invest-market-event">
    {time && <time>{time}</time>}
    <span>{stock.name}</span>
    <span data-tone={toneOf(stock.changePct)}>
      {snapshot && <span className="dsh-invest-market-event-snapshot">{props.t('activity.quoteNow')} </span>}
      {stock.price == null ? '—' : formatPrice(stock.price, props.locale)}
    </span>
    <span data-tone={toneOf(stock.changePct)}>{stock.changePct == null ? '—' : formatPct(stock.changePct)}</span>
    <span data-tone={toneOf(direction)}>{label}</span>
  </Link>;
}

function EventLine({ event, ...props }: Common & { event: LimitEvent; snapshot?: boolean }) {
  const { stock, time, kind } = event;
  const gap = kind === 'opened' && stock.limitPrice && stock.price
    ? (1 - stock.price / stock.limitPrice) * 100 : undefined;
  return <StockLine {...props} stock={stock} time={time} direction={kind === 'down' ? -1 : kind === 'opened' ? 0 : 1}
    label={<>{props.t(`activity.${kind}`)}
      {gap != null && gap > 0 && gap <= 2 && <small>{props.t('activity.near', { gap: gap.toFixed(2) + '%' })}</small>}</>} />;
}

export function LimitTimeline(props: Limits & { trends: DatasetState<TrendsPayload> }) {
  const { t, locale, closed, events, date, state, trends } = props;
  const [pin, setPin] = useState<{ day?: string; time: string }>();
  const line = trends.status === 'ready' ? trends.value.series.find(s => s.id === 'sse') : undefined;
  const plot = useMemo(() => line && activityPlot(line, date, events), [line, date, events]);
  const pinned = pin && pin.day === date ? plot?.path.find(p => p.time === pin.time) : undefined;
  const tagged = pinned && plot && Array.from(plot.tags.values()).find(tag => tag.point === pinned)?.event;
  // 固定某一分钟时，显示截至该分钟最近的异动。题材按钮优先定位它代表的事件。
  const current = pinned ? tagged ?? events.find(e => e.time.slice(0, 5) <= pinned.time) : events[0];
  return <Section kind="timeline" title={t('activity.timeline')}
    chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}
    more={date && <small>{date}</small>}>
    {hiddenByConfiguration(state) && <small>{t('activity.none')}</small>}
    <SectionBody state={state} related={props.matching} t={t} closed={closed}>
      {() => events.length ? <>
        {current ? <EventLine {...props} event={current} snapshot={!!pinned} /> :
          <div className="dsh-invest-market-event"><span>{t('activity.noEarlier')}</span></div>}
        {hiddenByConfiguration(trends) && <small>{t('trends.unavailable')}</small>}
        <SectionBody state={trends} t={t} closed={closed}>
          {() => plot ? <ActivityChart key={date} plot={plot} t={t} locale={locale}
            pinned={pinned} pin={time => setPin(time ? { day: date, time } : undefined)}
            onOpenInstrument={props.onOpenInstrument}
            retry={trends.status === 'ready' && (trends.cached || trends.stale) ? trends.retry : undefined} /> : <small>{t('activity.unmatched')}</small>}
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
      <SectionBody state={state} t={t} closed={closed}
        related={view === 'limits' ? props.matching : approach ? [movers] : []}>{() => rows.length ? <>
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
  const [industry, select] = useState<boolean>();
  return <Section kind="leaders" title={t('activity.sectors')} chips={maybeChip(dataChip(t, state, locale))}
    retry={retryActionOf(t, state)} more={<button type="button" className="dsh-invest-market-text-button" onClick={props.more}>{t('activity.more')}</button>}>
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
            {rows.map((r, i) => <Link key={r.code} target={boardTargetOf(r)} onOpenInstrument={props.onOpenInstrument}
              tone={toneOf(r.changePct)} className="dsh-invest-market-leader">
              <span><i>{i + 1}</i>{r.name}</span>
              <b data-tone={toneOf(r.changePct)}>{formatPct(r.changePct)}</b>
              <span className="dsh-invest-market-leader-bar" aria-hidden="true">
                <i style={{ width: 100 * Math.abs(r.changePct) / peak + '%' }} />
              </span>
              {r.leader ? <small>{r.leader} {r.leaderPct != null && <span data-tone={toneOf(r.leaderPct)}>{formatPct(r.leaderPct)}</span>}</small>
                : r.amount != null && <small>{formatAmount(r.amount, locale)}</small>}
            </Link>)}
          </div>}
      </>;
    }}</SectionBody>
  </Section>;
}
