import { useEffect, useMemo, useState, type ComponentType } from 'react';
import type { InvestDataApi, InvestPagesApi } from 'dsh-invest/client/service';
import { categories, feedKeys, feeds as definitions, validDate, type CalendarParams, type Category } from '../scenes.ts';
import { DateNavigator, type Period } from './date-navigator.tsx';
import { agenda, beijingDate, byDate, daysFrom, shiftDay, weekOf, weekStart, type Entry } from './agenda.ts';
import { copy, type Copy } from './copy.ts';
import { useFeed } from './use-feed.ts';
import { css } from './styles.ts';

export interface CalendarViewProps {
  /** 首页 tab 提供；独立压栈也能在未安装首页时工作。 */
  SceneSource?: ComponentType<{
    scene: string; title: string; params: Readonly<Record<string, unknown>>;
    source?: string; locale?: string; unconfigured?: boolean; compact?: boolean;
    status?: { label: string; title?: string; retry?: () => void };
  }>;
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

export function CalendarView({ data, pages, SceneSource, locale, active = true, initial }: CalendarViewProps) {
  const t = copy(locale);
  const lang = locale?.startsWith('en') ? 'en-US' : 'zh-CN';
  const today = useToday(active);
  const [period, change] = useState<Period>(() => validDate(initial?.date)
    ? { date: initial.date } : { long: initial?.range === '90d' && initial.category === 'lockup' });
  const [category, select] = useState<Category | 'all'>(() =>
    initial?.category && categories.includes(initial.category) ? initial.category : 'all');
  const chosen = period.date;
  const long = category === 'lockup' && period.long;
  const start = period.start ?? (chosen ? weekStart(today, chosen) : today);
  // 各解禁源与发现卡的 days 均表示结束日偏移，起止日都算在内。
  const horizon = definitions.lockup.params.days;
  const days = useMemo(() => long ? daysFrom(today, horizon + 1) : weekOf(start), [long, today, start, horizon]);
  const inHorizon = start >= today && days[days.length - 1]! <= shiftDay(today, horizon);
  const [query, search] = useState(typeof initial?.search === 'string' ? initial.search : '');
  // 上市日可能比申购日晚数周，订阅窗口以申购日为起点，展示窗口按各事件自己的日期过滤。
  const from = shiftDay(start, -30);
  const enabled = (key: Category) => active && (category === 'all' || category === key);
  const ipo = useFeed(data, 'ipo', enabled('ipo'), from);
  // 翻看未来 90 天时共用一次订阅。历史或更远的周按实际日期向来源查询。
  const lockup = useFeed(data, 'lockup', enabled('lockup'), inHorizon ? today : start, inHorizon ? horizon : 6);
  const macro = useFeed(data, 'macro', enabled('macro'), start);
  const hk = useFeed(data, 'hk', enabled('ipo'));
  const fund = useFeed(data, 'fund', enabled('fund'));
  const feeds = { ipo, lockup, macro, hk, fund };
  const entries = useMemo(() => agenda({
    ipo: ipo.payload, lockup: lockup.payload, macro: macro.payload, hk: hk.payload, fund: fund.payload,
  }, t, lang),
    [ipo.payload, lockup.payload, macro.payload, hk.payload, fund.payload, t, lang]);
  const groups = byDate(entries, days, category, query);
  const visible = Array.from(groups).filter(([day, rows]) => (!chosen || chosen === day) && rows.length);
  const absent = (kind: keyof typeof feeds) => feeds[kind].status === 'missing'
    || (!SceneSource && feeds[kind].status === 'unconfigured');
  const relevant = feedKeys.filter(kind => {
    if (kind === 'hk') return !absent('hk') && (category === 'all' || category === 'ipo');
    if (kind === 'fund' && absent('fund')) return category === 'fund';
    return category === 'all' || category === kind;
  });
  const sourceStatus = (kind: keyof typeof feeds) => {
    const { status, limited, retry, payload } = feeds[kind];
    if ((status === 'ready' && !limited) || (SceneSource && status === 'unconfigured')) return undefined;
    const key = status === 'ready' ? 'limited' : status === 'unconfigured' ? 'missing' : status;
    return {
      label: SceneSource ? t.short[key] : t[key],
      title: t[key],
      retry: status !== 'loading' && (status !== 'ready' || payload?.partial) ? retry : undefined,
    };
  };
  const filtered = !!chosen || category !== 'all' || query.trim() !== '';
  const weekday = new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' });
  const dateLabel = new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return <section className="dsh-invest-calendar" aria-label={t.title}>
    <style>{css}</style>
    <DateNavigator t={t} lang={lang} today={today} days={days} groups={groups}
      chosen={chosen} lockup={category === 'lockup'} change={change} />
    <div className="dsh-invest-cal-tools">
      <div role="group" aria-label={t.category}>
        {(['all', ...categories] as const)
          .filter(key => key !== 'fund' || category === 'fund' || !absent('fund'))
          .map(key => <button key={key} data-category={key} type="button" aria-pressed={key === category}
            onClick={() => { if (long && key !== category) change({}); select(key); }}>{t[key]}</button>)}
      </div>
      <input type="search" aria-label={t.search} placeholder={t.search}
        value={query} onChange={event => search(event.currentTarget.value)} />
    </div>
    {SceneSource && <div className="dsh-invest-cal-sources">
      {relevant.map(kind => <SceneSource key={kind} scene={definitions[kind].id}
        title={t[kind]} compact={relevant.length > 1} params={feeds[kind].query} source={feeds[kind].source}
        unconfigured={feeds[kind].status === 'unconfigured'} status={sourceStatus(kind)} locale={locale} />)}
    </div>}
    <div role="status">
      {SceneSource && relevant.length > 1 && relevant.every(kind => feeds[kind].status === 'unconfigured') &&
        <div className="dsh-invest-cal-note">{t.setup}</div>}
      {!SceneSource && relevant.map(kind => {
        const status = sourceStatus(kind);
        if (!status) return null;
        return <div key={kind} className="dsh-invest-cal-note">
          {t[kind]} · {status.label}
          {status.retry && <button type="button" onClick={status.retry} aria-label={t.retry + ' ' + t[kind]}>{t.retry}</button>}
        </div>;
      })}
      {!visible.length && relevant.some(kind => feeds[kind].status === 'ready')
        && relevant.every(kind => feeds[kind].status !== 'loading' && !feeds[kind].payload?.partial) &&
        <div className="dsh-invest-cal-note">{query.trim() ? t.noMatch : t.empty}
          {filtered && <button type="button" onClick={() => { search(''); select('all'); change({ start }); }}>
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
