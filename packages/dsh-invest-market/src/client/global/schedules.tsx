import { useState } from 'react';
import { GLOBAL, ZONES, type EarningsRow, type Hours } from '../../shared/global-scenes.ts';
import { Part, useMinute } from '../components/modules/world.tsx';
import { formatAmount } from '../format.ts';
import { useDataset } from '../use-dataset.ts';
import { local } from '../world-clock.ts';
import type { Context } from './insights.tsx';

const date = (stamp: number) => new Date(stamp).toISOString().slice(0, 10);

export function Holidays({ clocks, t, locale }: Context & { clocks: Hours[] }) {
  const now = useMinute();
  const [zone, set] = useState('');
  const [active, select] = useState('');
  const [past, toggle] = useState(false);
  const city = (zone: string) => t('world.' + zone.split('/')[1]);
  const groups = new Map<string, Hours[]>();
  for (const clock of clocks) {
    if (zone && zone !== clock.timezone) continue;
    const today = date(local(now, clock.timezone));
    for (const key of new Set(clock.holidays)) {
      if ((key < today) !== past || !/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
      const weekday = new Date(key).getUTCDay();
      if (!(weekday >= 1 && weekday <= 5)) continue;
      groups.set(key, [...(groups.get(key) ?? []), clock]);
    }
  }
  const keys = Array.from(groups.keys()).sort();
  if (past) keys.reverse();
  return <>
    <div className="dsh-invest-market-filters">
      {['', ...ZONES].map(id => <button type="button" key={id} aria-pressed={id === zone}
        onClick={() => set(id)}>{id ? city(id) : t('world.all')}</button>)}
    </div>
    <div className="dsh-invest-market-filters">
      {[false, true].map(flag => <button type="button" key={String(flag)} aria-pressed={flag === past}
        onClick={() => toggle(flag)}>{t(flag ? 'world.pastDays' : 'world.nextDays')}</button>)}
    </div>
    <small>{t('world.localDays')}</small>
    {!keys.length && <small>{t('world.noDates')}</small>}
    {keys.slice(0, 8).map(day => {
      const hours = groups.get(day)!;
      const title = hours.map(h => city(h.timezone) + ' · ' + t('world.regular') + ' ' +
        h.sessions.map(s => s.open + '–' + s.close).join(' / ')).join(' · ');
      return <div key={day}>
        <button type="button" className="dsh-invest-market-schedule" title={title} aria-expanded={active === day}
          onClick={() => select(active === day ? '' : day)}>
          <time>{day}</time><span>{new Date(day).toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' })}</span>
          <strong>{hours.map(h => city(h.timezone)).join(' · ')}</strong>
        </button>
        {active === day && <small>{title}</small>}
      </div>;
    })}
  </>;
}

export function Earnings(ctx: Context) {
  const { t, page, locale } = ctx;
  const [offset, set] = useState(0);
  const [active, select] = useState('');
  const now = local(useMinute(), 'America/New_York');
  const from = date(now + offset * 86400000), to = date(now + (offset + 20) * 86400000);
  const state = useDataset<EarningsRow[]>(page.data, GLOBAL.earnings, { from, to }, page.nonce, {});
  return <>
    <div className="dsh-invest-market-filters">
      {[0, 21].map(days => <button type="button" key={days} aria-pressed={days === offset}
        onClick={() => set(days)}>{t(days ? 'world.nextWindow' : 'world.nearWindow')}</button>)}
    </div>
    <small>{t('world.reports')}</small>
    <small>{from} – {to}</small>
    <Part {...ctx} state={state}>{rows => <>
      {!rows.length && <small>{t('world.noReports')}</small>}
      <div className="dsh-invest-market-releases">
        {rows.map(({ date, hour, symbol, eps, revenue }) => {
          const key = date + symbol;
          const time = t(hour === 'bmo' ? 'world.beforeOpen' : hour === 'amc' ? 'world.afterClose' :
            hour === 'dmh' ? 'world.during' : 'world.unknownTime');
          const estimate = t('world.estRevenue') + ' ' + (revenue == null ? '—' : formatAmount(revenue, locale));
          return <div key={key}>
            <button type="button" className="dsh-invest-market-schedule" title={[date, time, estimate].join(' · ')}
              aria-expanded={active === key} onClick={() => select(key === active ? '' : key)}>
              <time>{date.slice(5)}</time><strong>{symbol}</strong><span>{time}</span>
              <span>{t('world.estEPS')} {eps == null ? '—' : eps.toFixed(2)}</span>
            </button>
            {active === key && <small>{estimate} {page.onOpenInstrument &&
              <button type="button" className="dsh-invest-market-text-button" onClick={() =>
                page.onOpenInstrument?.({ venue: 'yahoo.us', ticker: symbol, name: symbol, template: 'stock' })}>
                {t('world.openStock')} · {symbol}
              </button>}</small>}
          </div>;
        })}
      </div>
    </>}</Part>
  </>;
}
