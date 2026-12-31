import { formatMarketTime } from '../format.ts';
import { MarketArt } from './market-art.tsx';
import type { Translate } from '../i18n.ts';

type Event = { name: string; time?: string; date?: string };
type Band = { id: string; count: number };

export function eventKey(row: Event, view: string) {
  if (view === 'ladder') return row.date ?? '';
  if (view === 'hkFilings' || view === 'tradingDays') {
    const date = view === 'hkFilings' ? row.date : row.name;
    return date?.match(/^\d{4}-\d{2}/u)?.[0] ?? '';
  }
  const time = formatMarketTime(row.time ?? '');
  if (!/^(09|10|11|13|14|15):[0-5]\d$/u.test(time) || time > '15:00' || (time > '11:30' && time < '13:00')) return '';
  if (time < '09:30') return '<09:30';
  if (time < '10:00') return '09:30–09:59';
  if (time < '11:00') return '10:00–10:59';
  if (time <= '11:30') return '11:00–11:30';
  return time < '14:00' ? '13:00–13:59' : '14:00–15:00';
}

export function groupEvents(rows: readonly Event[], view: string, selected: string) {
  if (!['hkFilings', 'ladder', 'tradingDays', 'breaks', 'down', 'limitUp'].includes(view)) return;
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = eventKey(row, view);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (counts.size < 2) return;
  const dates = ['hkFilings', 'ladder', 'tradingDays'].includes(view);
  const ids = [...counts.keys()].sort((a, b) => {
    if (dates) return b.localeCompare(a);
    if (a === b) return 0;
    if (a === '<09:30') return -1;
    if (b === '<09:30') return 1;
    return a.localeCompare(b);
  });
  const bands = ids.map(id => ({ id, count: counts.get(id)! }));
  const active = counts.has(selected) ? selected : '';
  return { bands, active, label: view,
    matches: (row: Event) => !active || eventKey(row, view) === active };
}

export function EventBands({ bands, active, label, t, choose }: {
  bands: Band[]; active?: string; label: string; t: Translate; choose?: (key: string) => void;
}) {
  const peak = Math.max(1, ...bands.map(b => b.count));
  const total = bands.reduce((sum, b) => sum + b.count, 0);
  const motif = label === 'streak' ? 'steps' : ['hkFilings', 'tradingDays', 'ladder'].includes(label) ? 'calendar' : 'clock';
  const focus = bands.find(b => b.id === active) ?? bands.find(b => b.count === peak);
  const unit = label === 'tradingDays' ? 'days' : label === 'hkFilings' ? 'filings' : 'stocks';
  return <div className="dsh-invest-market-lens dsh-invest-market-events" data-market={motif}>
    <div className="dsh-invest-market-feature">
      <MarketArt motif={motif}/>
      <div>{t('lens.' + label)} · {t('lens.total', { n: total })}</div>
      {focus && <div className="dsh-invest-market-highlight">
        {!active && <small>{t('lens.peak')}</small>}{focus.id}<strong>{t('lens.' + unit, { n: focus.count })}</strong>
      </div>}
    </div>
    {choose && active && <button type="button" className="dsh-invest-market-lens-toggle"
      onClick={() => choose('')}>{t('lens.reset')}</button>}
    <div className="dsh-invest-market-bands">
      {bands.map(({ id, count }) => {
        const height = 32 * count / peak;
        const content = <>
          <b>{count}</b>
          <svg viewBox="0 0 60 36" preserveAspectRatio="none" aria-hidden="true">
            <rect y="2" width="60" height="32" rx="3" fill="currentColor" opacity=".08" />
            <rect y={34 - height} width="60" height={height} rx="3" fill="currentColor"
              opacity={id === focus?.id ? 1 : .35} />
          </svg>
          <span>{id.replace('–', '–\u200b')}</span>
        </>;
        return choose ? <button type="button" className="dsh-invest-market-lens-toggle" key={id}
          aria-pressed={id === active} onClick={() => choose(active === id ? '' : id)}>{content}</button>
          : <div key={id}>{content}</div>;
      })}
    </div>
  </div>;
}
