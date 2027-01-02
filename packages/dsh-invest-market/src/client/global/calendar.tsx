import { useState } from 'react';
import type { MacroEvent } from '../../shared/global-scenes.ts';
import type { Translate } from '../i18n.ts';

function Agenda({ items, today, time, t }: { items: MacroEvent[]; today: string; time: string; t: Translate }) {
  const [selected, select] = useState('');
  const [expanded, toggle] = useState<string>();
  const upcoming = (row: MacroEvent) => !!row.time && row.time >= time && !row.actual;
  const groups = [
    { id: '', label: t('world.all'), rows: items },
    { id: 'high', label: t('world.impact'), rows: items.filter(row => (row.importance ?? 0) >= 4) },
    { id: 'next', label: t('world.upcoming'), rows: items.filter(upcoming) },
    { id: 'published', label: t('world.published'), rows: items.filter(row => row.actual) },
    ...Array.from(new Set(items.map(row => row.country))).flatMap(country => country ? [{
      id: 'area-' + country, label: country, rows: items.filter(row => row.country === country),
    }] : []),
  ].filter(g => g.rows.length);
  const active = groups.find(g => g.id === selected) ?? groups[0];
  const next = active?.rows.find(upcoming);
  return <div className="dsh-invest-market-agenda">
    <div className="dsh-invest-market-agenda-head">
      <strong>{today}</strong><small>{t('world.beijing')} · {time}</small>
      {next && <small>{t('world.upcoming')} {next.time}</small>}
    </div>
    {!active ? <p>{t('world.noEvents')}</p> : <>
      <div className="dsh-invest-market-filters">{groups.map(g =>
        <button type="button" key={g.id} aria-pressed={active === g} onClick={() => { select(g.id); toggle(undefined); }}>
          {g.label} <b>{g.rows.length}</b>
        </button>)}</div>
      <div className="dsh-invest-market-agenda-list" key={active.id}>
        {active.rows.map((row, i) => {
          const key = [row.country, row.time, row.event, i].join('|');
          const open = expanded === key;
          const rating = row.importance ? t('world.rating') + ' ' + row.importance : undefined;
          const title = [today, row.time ?? t('world.today'), row.country, row.event, rating].filter(Boolean).join(' · ');
          const facts = [
            [t('world.previous'), row.previous], [t('world.forecast'), row.forecast], [t('world.actual'), row.actual],
          ].filter(([, value]) => !!value);
          return <button key={key} type="button" title={title} aria-expanded={open} data-next={next === row}
            className="dsh-invest-market-agenda-row" onClick={() => toggle(open ? undefined : key)}>
            <time>{row.time || t('world.today')}</time>
            <span className="dsh-invest-market-region"><span>{row.country}</span>
              {!!row.importance && <span role="img" aria-label={rating} data-high={row.importance >= 4}>{Array.from({ length: 5 }, (_, n) => <i key={n} data-filled={n < row.importance!} />)}</span>}
            </span>
            <span className="dsh-invest-market-agenda-row-copy">
              <strong>{row.event}</strong>
              {!!facts.length && <span>{facts.map(([label, value]) => <span key={label}>{label} <b>{value}</b></span>)}</span>}
              {open && <small>{[today, row.time ? t('world.beijing') + ' ' + row.time : t('world.today'),
                row.country, rating, row.actual ? t('world.published') : upcoming(row) && t('world.upcoming')].filter(Boolean).join(' · ')}</small>}
            </span>
            <i aria-hidden="true" />
          </button>;
        })}
      </div>
    </>}
  </div>;
}

export function Calendar({ now, events, t }: { now: number; events: MacroEvent[]; t: Translate }) {
  const beijing = new Date(now + 8 * 3600000).toISOString();
  const today = beijing.slice(0, 10);
  const items = events.filter(row => row.date === today)
    .sort((a, b) => (a.time || '24:00').localeCompare(b.time || '24:00'));
  return <Agenda key={today} items={items} t={t} today={today} time={beijing.slice(11,16)} />;
}
