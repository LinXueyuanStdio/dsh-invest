import { useEffect, useMemo, useState } from 'react';
import type { InvestDataApi, InvestPagesApi } from 'dsh-invest/client/service';
import { categories, feedKeys, type CalendarParams, type Category } from '../scenes.ts';
import { agenda, beijingDate, byDate, shiftDay, weekOf, type Entry } from './agenda.ts';
import { copy, type Copy } from './copy.ts';
import { useFeed } from './use-feed.ts';
import { css } from './styles.ts';

export interface CalendarViewProps {
  data?: InvestDataApi;
  pages?: InvestPagesApi;
  locale?: string;
  active?: boolean;
  initial?: CalendarParams;
}

function useToday(active: boolean) {
  const [today, set] = useState(() => beijingDate(Date.now()));
  useEffect(() => {
    if (!active) return;
    const now = Date.now();
    const day = beijingDate(now);
    set(day);
    const midnight = Date.parse(day + 'T00:00:00+08:00') + 86_400_000;
    const timer = setTimeout(() => set(beijingDate(Date.now())), midnight - now + 1);
    return () => clearTimeout(timer);
  }, [active, today]);
  return today;
}

function EventRow({ entry, t, pages }: { entry: Entry; t: Copy; pages?: InvestPagesApi }) {
  const { title, ticker, time, facts } = entry;
  const open = ticker && pages?.registration?.('instrument')
    ? () => pages.open({ kind: 'instrument', params: { ticker, name: title } }) : undefined;
  const content = <>
    <span className="dsh-invest-cal-kind">
      {time && <time dateTime={entry.date + 'T' + time + ':00+08:00'}>{time}</time>}
      <span>{entry.label}</span>
    </span>
    <span className="dsh-invest-cal-info">
      <span className="dsh-invest-cal-name">
        <strong>{title}</strong>
        {ticker && <span>{ticker}</span>}
        {entry.important && <em>{t.important}</em>}
      </span>
      {facts.length > 0 && <span className="dsh-invest-cal-facts">
        {facts.map((fact, i) => <span key={i}>{fact}</span>)}
      </span>}
    </span>
  </>;
  return <li data-kind={entry.category}>
    {open ? <button className="dsh-invest-cal-row" type="button" onClick={open}>{content}</button>
      : <div className="dsh-invest-cal-row">{content}</div>}
  </li>;
}

function DayRows({ rows, t, pages }: { rows: Entry[]; t: Copy; pages?: InvestPagesApi }) {
  // 同日募集往往有几十个份额。按阶段折叠，仍按份额计数和匹配搜索。
  const batches = [t.fundOpen, t.fundClose].map(label => ({
    label, entries: rows.filter(entry => entry.category === 'fund' && entry.label === label),
  })).filter(batch => batch.entries.length > 3);
  return <ul>
    {rows.map((entry, i) => {
      if (entry.category === 'fund' && batches.some(batch => batch.label === entry.label)) return null;
      return <EventRow key={[entry.label, entry.ticker ?? entry.title, entry.time, i].join('|')}
        entry={entry} t={t} pages={pages} />;
    })}
    {batches.map(({ label, entries }) => <li key={label} className="dsh-invest-cal-batch">
      <details>
        <summary>{label} · {entries.length} {t.events}</summary>
        <div>{entries.map(entry => <span key={entry.title}>{entry.title}</span>)}</div>
      </details>
    </li>)}
  </ul>;
}

export function CalendarView({ data, pages, locale, active = true, initial }: CalendarViewProps) {
  const t = copy(locale);
  const lang = locale?.startsWith('en') ? 'en-US' : 'zh-CN';
  const today = useToday(active);
  const days = useMemo(() => weekOf(today), [today]);
  const [date, selectDay] = useState(initial?.date);
  const chosen = date && days.includes(date) ? date : undefined;
  const [category, select] = useState<Category | 'all'>(() =>
    initial?.category && categories.includes(initial.category) ? initial.category : 'all');
  const [query, search] = useState(typeof initial?.search === 'string' ? initial.search : '');
  // 上市日可能比申购日晚数周，订阅窗口以申购日为起点，展示窗口按各事件自己的日期过滤。
  const from = shiftDay(today, -30);
  const enabled = (key: Category) => active && (category === 'all' || category === key);
  const ipo = useFeed(data, 'ipo', enabled('ipo'), from);
  const lockup = useFeed(data, 'lockup', enabled('lockup'));
  const macro = useFeed(data, 'macro', enabled('macro'));
  const hk = useFeed(data, 'hk', enabled('ipo'));
  const fund = useFeed(data, 'fund', enabled('fund'));
  const feeds = { ipo, lockup, macro, hk, fund };
  const entries = useMemo(() => agenda({
    ipo: ipo.payload, lockup: lockup.payload, macro: macro.payload, hk: hk.payload, fund: fund.payload,
  }, t, lang),
    [ipo.payload, lockup.payload, macro.payload, hk.payload, fund.payload, t, lang]);
  const groups = byDate(entries, days, category, query);
  const visible = Array.from(groups).filter(([day, rows]) => (!chosen || chosen === day) && rows.length);
  const relevant = feedKeys.filter(kind => {
    if (kind === 'hk') return hk.status !== 'missing' && (category === 'all' || category === 'ipo');
    if (kind === 'fund' && fund.status === 'missing') return category === 'fund';
    return category === 'all' || category === kind;
  });
  const filtered = !!chosen || category !== 'all' || query.trim() !== '';
  const weekday = new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' });
  const dateLabel = new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const range = dateLabel.format(new Date(today)) + ' – ' + dateLabel.format(new Date(days[6]!));
  return <section className="dsh-invest-calendar" aria-label={t.title}>
    <style>{css}</style>
    <div className="dsh-invest-cal-period">
      <strong>{range}</strong>
      <span>{t.zone}</span>
      <button type="button" aria-pressed={!chosen} onClick={() => selectDay(undefined)}>{t.week}</button>
    </div>
    <div className="dsh-invest-cal-days" role="group" aria-label={t.dates}>
      {days.map(day => {
        const count = groups.get(day)!.length;
        return <button key={day} type="button" aria-pressed={chosen === day}
          aria-current={day === today ? 'date' : undefined}
          aria-label={day + ' · ' + count + ' ' + (count === 1 ? t.event : t.events)}
          onClick={() => selectDay(day === chosen ? undefined : day)}>
          <span>{day === today ? t.today : weekday.format(new Date(day))}</span>
          <strong>{Number(day.slice(-2))}</strong>
          <small>{count || '–'}</small>
        </button>;
      })}
    </div>
    <div className="dsh-invest-cal-tools">
      <div role="group" aria-label={t.category}>
        {(['all', ...categories] as const)
          .filter(key => key !== 'fund' || category === 'fund' || fund.status !== 'missing')
          .map(key => <button key={key} data-category={key} type="button" aria-pressed={key === category}
            onClick={() => select(key)}>{t[key]}</button>)}
      </div>
      <input type="search" aria-label={t.search} placeholder={t.search}
        value={query} onChange={event => search(event.currentTarget.value)} />
    </div>
    <div role="status">
      {relevant.map(kind => {
        const { status, limited, retry, payload } = feeds[kind];
        if (status === 'ready' && !limited) return null;
        return <div key={kind} className="dsh-invest-cal-note">
          {t[kind]} · {status === 'ready' ? t.limited : t[status]}
          {status !== 'loading' && (status !== 'ready' || payload?.partial) &&
            <button type="button" onClick={retry} aria-label={t.retry + ' ' + t[kind]}>{t.retry}</button>}
        </div>;
      })}
      {!visible.length && relevant.some(kind => feeds[kind].status === 'ready')
        && relevant.every(kind => feeds[kind].status !== 'loading' && !feeds[kind].payload?.partial) &&
        <div className="dsh-invest-cal-note">{query.trim() ? t.noMatch : t.empty}
          {filtered && <button type="button" onClick={() => { search(''); select('all'); selectDay(undefined); }}>
            {t.reset}
          </button>}
        </div>}
    </div>
    {visible.map(([day, rows]) => <section key={day} className="dsh-invest-cal-group">
      <h3>
        <time dateTime={day}>{day === today ? t.today : weekday.format(new Date(day))} · {dateLabel.format(new Date(day))}</time>
        <span>{rows.length} {rows.length === 1 ? t.event : t.events}</span>
      </h3>
      <DayRows rows={rows} t={t} pages={pages} />
    </section>)}
  </section>;
}
