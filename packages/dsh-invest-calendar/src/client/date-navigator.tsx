import { useId, useLayoutEffect, useRef, useState } from 'react';
import { firstOfMonth, monthGrid, shiftDay, type Entry } from './agenda.ts';
import type { Copy } from './copy.ts';

const arrowStep: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

export interface Period {
  start?: string;
  date?: string;
  long?: boolean;
}

interface Props {
  t: Copy;
  lang: string;
  today: string;
  days: string[];
  chosen?: string;
  lockup: boolean;
  groups: Map<string, Entry[]>;
  change(period: Period): void;
}

export function DateNavigator({ t, lang, today, days, chosen, lockup, groups, change }: Props) {
  const [cursor, setCursor] = useState<string>();
  const month = cursor && firstOfMonth(cursor);
  const focused = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  useLayoutEffect(() => {
    if (moveFocus.current) focused.current?.focus();
    moveFocus.current = false;
  }, [cursor]);
  const trigger = useRef<HTMLButtonElement>(null);
  const gridId = useId();
  const start = days[0]!;
  const end = days[days.length - 1]!;
  const long = days.length > 7;
  const year = start.slice(0, 4) === end.slice(0, 4) ? start.slice(0, 4) : start.slice(0, 4) + '–' + end.slice(0, 4);
  const weekday = new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' });
  const short = new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const monthLabel = new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long', timeZone: 'UTC' });
  const label = month ? monthLabel.format(new Date(month))
    : short.format(new Date(start)) + ' – ' + short.format(new Date(end));
  const grid = month ? monthGrid(month) : [];
  const prev = month ? t.prevMonth : t.prevWeek;
  const next = month ? t.nextMonth : t.nextWeek;

  function move(step: number) {
    if (month) setCursor(firstOfMonth(month, step));
    else change({ start: shiftDay(start, 7 * step) });
  }
  function close() {
    setCursor(undefined);
    trigger.current?.focus();
  }
  function choose(period: Period) {
    if (month) close();
    change(period);
  }

  return <div className="dsh-invest-cal-nav" onKeyDown={event => {
    if (month && event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      close();
    }
  }}>
    <div className="dsh-invest-cal-period">
      <button type="button" aria-label={prev} title={prev} onClick={() => move(-1)}>
        <i className="dsh-invest-cal-arrow" />
      </button>
      <button type="button" ref={trigger} aria-controls={gridId} aria-expanded={!!month}
        className="dsh-invest-cal-toggle" title={month ? t.collapse : t.expand}
        aria-label={(month ? t.collapse : t.expand) + ' · ' + label}
        onClick={() => setCursor(month ? undefined : chosen ?? start)}>
        {label}<i className="dsh-invest-cal-arrow" />
      </button>
      <button type="button" aria-label={next} title={next} onClick={() => move(1)}>
        <i className="dsh-invest-cal-arrow" />
      </button>
      <button type="button" className="dsh-invest-cal-today" aria-label={t.backToday}
        onClick={() => choose({})}>{t.today}</button>
    </div>
    <div id={gridId}>
      {month ? <div className="dsh-invest-cal-month" role="group" aria-label={t.dates}>
        {grid.slice(0, 7).map(day => <span key={day}>{weekday.format(new Date(day))}</span>)}
        {grid.map(day => <button type="button" key={day} aria-label={day}
          ref={day === cursor ? focused : undefined} tabIndex={day === cursor ? 0 : -1}
          onKeyDown={event => {
            const step = arrowStep[event.key];
            if (!step) return;
            event.preventDefault();
            event.stopPropagation();
            moveFocus.current = true;
            setCursor(shiftDay(day, step));
          }}
          aria-current={day === today ? 'date' : undefined} aria-pressed={day === chosen}
          data-outside={day.slice(0, 7) !== month.slice(0, 7) || undefined}
          onClick={() => choose({ date: day })}>
          {Number(day.slice(-2))}
        </button>)}
      </div> : !long && <div className="dsh-invest-cal-days" role="group" aria-label={t.dates}>
        {days.map(day => {
          const count = groups.get(day)!.length;
          return <button key={day} type="button" aria-pressed={chosen === day}
            aria-current={day === today ? 'date' : undefined}
            aria-label={day + ' · ' + count + ' ' + (count === 1 ? t.event : t.events)}
            onClick={() => choose({ start, date: day === chosen ? undefined : day })}>
            <span>{day === today ? t.today : weekday.format(new Date(day))}</span>
            <strong>{Number(day.slice(-2))}</strong>
            <small>{count || '–'}</small>
          </button>;
        })}
      </div>}
    </div>
    <div className="dsh-invest-cal-scope">
      <span>{!month && year !== today.slice(0, 4) && year + ' · '}{t.zone}</span>
      <button type="button" aria-pressed={!chosen && !long} onClick={() => choose({ start })}>{t.week}</button>
      {lockup && <button type="button" aria-pressed={long}
        onClick={() => choose({ long: true })}>{t.upcoming}</button>}
    </div>
  </div>;
}
