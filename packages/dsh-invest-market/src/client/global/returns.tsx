import { useState } from 'react';
import type { Performance, Period } from '../../shared/global-scenes.ts';
import { Part, Metric } from '../components/modules/world.tsx';
import { toneClass } from '../components/modules/shared.tsx';
import { formatPct, formatPrice, toneOf } from '../format.ts';
import { worldIndexTargetOf } from '../instrument-link.ts';
import { crossAssets } from '../cross-asset.ts';
import { WORLD_GROUPS } from '../world-boards.ts';
import type { Translate } from '../i18n.ts';
import type { OverseasPayload } from '../market-data.ts';
import type { DatasetState } from '../use-dataset.ts';
import type { Context } from './insights.tsx';

const periods: Period[] = ['day', 'week', 'month', 'ytd'];
const indices = WORLD_GROUPS.flatMap(group => [...group.ids]);
function Selector({ t, period, set }: { t: Translate; period: Period; set: (p: Period) => void }) {
  return <div className="dsh-invest-market-filters">
    {periods.map(key => <button type="button" key={key} aria-pressed={period === key}
      onClick={() => set(key)}>{t('world.' + key)}</button>)}
  </div>;
}

export function Ranking({ world, returns, ...ctx }: Context & {
  world: DatasetState<OverseasPayload>; returns: DatasetState<{ rows: Performance[] }>;
}) {
  const { t, page, locale } = ctx;
  const [period, set] = useState<Period>('day');
  const [asc, reverse] = useState(false);
  const [all, expand] = useState(false);
  function list(rows: Performance[]) {
    const sorted = rows.filter(row => row[period] != null && indices.some(id => id === row.id))
      .sort((a,b) => (asc ? 1 : -1) * (a[period]! - b[period]!));
    const missing = indices.filter(id => !sorted.some(row => row.id === id));
    return <>
      <div className="dsh-invest-market-filters">
        <button type="button" onClick={() => reverse(!asc)} title={t('world.reverse')}>
          {asc ? '↑' : '↓'} {sorted.length}/{indices.length}
        </button>
        <button type="button" onClick={() => expand(!all)} aria-expanded={all}>{t(all ? 'world.less' : 'world.all')}</button>
      </div>
      {sorted.slice(0, all ? undefined : 5).map((row, i) => {
        const name = t('quote.' + row.id);
        // 打开详情时使用报价板的现价和涨跌幅，尤其不能用小时线末笔代替昨收。
        const quote = row.hourly && world.status === 'ready' ? world.value.quotes.find(q => q.id === row.id) : undefined;
        const changePct = row.hourly ? quote?.changePct : row.day;
        return <Metric key={row.id} label={i + 1 + ' · ' + name + (row.hourly ? ' *' : '')} value={formatPrice(row.price, locale)} change={row[period]}
          title={name + ' · ' + row.date} detail={formatPct(row[period]!)} onClick={page.onOpenInstrument && (() =>
            page.onOpenInstrument?.({ ...worldIndexTargetOf(row.id), name, price: quote?.price ?? row.price, ...(changePct != null && { changePct }) }))} />;
      })}
      {period === 'day' && <small>{t('world.snap')}</small>}
      {sorted.slice(0, all ? undefined : 5).some(row => row.hourly) && <small>{t('world.tasiHourly')}</small>}
      {!!missing.length && <small>{t(period === 'day' ? 'error.not-covered' : 'world.missing')} · {missing.map(id => t('quote.' + id)).join(' / ')}</small>}
    </>;
  }
  return <>
    <Selector t={t} period={period} set={set} />
    {period === 'day' ? <Part {...ctx} state={world}>{board => list(board.quotes.map(q => ({
      id: q.id, price: q.price, day: q.changePct, date: q.marketTime ?? t('world.day'),
    })))}</Part> : <Part {...ctx} state={returns}>{data => list(data.rows)}</Part>}
  </>;
}

function targetOf(id: string) {
  if (id === 'sp500') return worldIndexTargetOf(id);
  if (id === 'treasury') return { venue: 'yahoo.us', ticker: 'IEF', template: 'stock' };
  if (id === 'btc') return { venue: 'yahoo.crypto', market: 'spot', ticker: 'BTC-USD', template: 'stock' };
  return crossAssets.find(asset => asset.id === (id === 'oil' ? 'wti' : id === 'dollar' ? 'dxy' : id))!.target;
}

export function Comparison({ rows, risk, t, page, locale }: Context & { rows: Performance[]; risk?: boolean }) {
  const [period, set] = useState<Period>('day');
  const labels: Record<string, string> = { sp500: t('quote.sp500'), treasury: t('world.treasury'), gold: t('quote.gc'),
    oil: t('quote.cl'), dollar: t('world.dollar'), btc: 'BTC', vix: t('world.riskVix') };
  const ids = risk ? ['vix', 'sp500', 'treasury', 'gold', 'btc'] : ['sp500', 'treasury', 'gold', 'oil', 'dollar', 'btc'];
  const max = Math.max(0.01, ...rows.filter(r => ids.includes(r.id)).map(row => Math.abs(row[period] ?? 0)));
  return <>
    {risk ? <Selector t={t} period={period} set={set} /> :
      <div className="dsh-invest-market-matrix"><span />{periods.map(key => <span key={key}>{t('world.' + key)}</span>)}</div>}
    {ids.map(id => {
      const row = rows.find(r => r.id === id);
      const name = labels[id]!;
      const n = row?.[period];
      return <button type="button" key={id} disabled={!row || !page.onOpenInstrument}
        className={'dsh-invest-market-matrix' + (risk ? ' is-risk' : '')}
        title={row && [name, row.date, formatPrice(row.price, locale)].join(' · ')}
        onClick={() => row && page.onOpenInstrument?.({ ...targetOf(id), name, price: row.price,
          ...(row.day != null && { changePct: row.day }) })}>
        <span>{name}{!risk && row && <small>{row.date.slice(5)}</small>}</span>
        {risk ? <>
          <span className="dsh-invest-market-risk-bar"><i className={toneClass(toneOf(n))}
            style={{ width: Math.abs(n ?? 0) / max * 50 + '%', [(n ?? 0) < 0 ? 'right' : 'left']: '50%' }} /></span>
          <strong className={toneClass(toneOf(n))}>{n == null ? '—' : formatPct(n)}</strong>
        </> : periods.map(key => {
          const value = row?.[key];
          return <span key={key} className={toneClass(toneOf(value))}>{value == null ? '—' : formatPct(value)}</span>;
        })}
      </button>;
    })}
    <small>{t(risk ? 'world.riskLabel' : 'world.priceReturn')}</small>
  </>;
}
