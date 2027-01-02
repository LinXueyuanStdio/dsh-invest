import { useState } from 'react';
import { GLOBAL, type MacroRow, type MetalStocks, type Positions } from '../../shared/global-scenes.ts';
import { SCENE_BREADTH, type MarketBreadth } from '../../shared/scenes.ts';
import { Metric, Part } from '../components/modules/world.tsx';
import { toneClass } from '../components/modules/shared.tsx';
import { HK_QUOTE_CONFIG, US_QUOTE_CONFIG } from '../tabs/quote-tab.tsx';
import { formatPct, formatPrice, toneOf } from '../format.ts';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import type { OverseasPayload } from '../market-data.ts';
import type { Context } from './insights.tsx';

export function Sectors(ctx: Context) {
  const { page, t, locale } = ctx;
  const state = useDataset<OverseasPayload>(page.data, GLOBAL.sectors, undefined, page.nonce, {});
  return <Part {...ctx} state={state}>{board => <>
    <small>{t('world.sectorProxy')}</small>
    <div className="dsh-invest-market-sector-map">
      {[...board.quotes].sort((a,b) => b.changePct - a.changePct).map(row => {
        const name = t('world.' + row.id);
        const title = [row.id, name, formatPrice(row.price, locale), row.marketTime].join(' · ');
        return <button type="button" key={row.id} className={toneClass(toneOf(row.changePct))}
          title={title} disabled={!page.onOpenInstrument} style={{ backgroundColor:
            'color-mix(in srgb, currentColor ' + Math.min(35, 7 + Math.abs(row.changePct) * 8) + '%, transparent)' }}
          onClick={() => page.onOpenInstrument?.({ venue: 'yahoo.us', ticker: row.id, name: row.id + ' · ' + name,
            price: row.price, changePct: row.changePct, template: 'stock' })}>
          <span>{name}</span><strong>{formatPct(row.changePct)}</strong><span>{row.id}</span>
        </button>;
      })}
    </div>
    {!!board.unavailable?.length && <small>{t('error.not-covered')} · {board.unavailable.join(' / ')}</small>}
  </>}</Part>;
}

export function Breadth({ hk, us, ...ctx }: Context & { hk: DatasetState<OverseasPayload>; us: DatasetState<OverseasPayload> }) {
  const { page, t, locale } = ctx;
  const cn = useDataset<MarketBreadth>(page.data, SCENE_BREADTH, undefined, page.nonce, {});
  function line(name: string, tab: 'a-share' | 'hk' | 'us', { rising, flat, falling }: MarketBreadth) {
    const total = rising + flat + falling;
    const values = [rising, flat, falling];
    if (!total) return <small>{name} · {t('error.not-covered')}</small>;
    return <button type="button" className="dsh-invest-market-advance" onClick={() => page.selectTab(tab)}
      title={name + ' · ' + t('category.' + tab)}>
      <span>{name} · {total.toLocaleString(locale)}</span><strong>{(rising / total * 100).toFixed(1)}% {t('world.gain')}</strong>
      <span>{values.map((n,i) => <i key={i} style={{ flexGrow: n }} />)}</span>
      <span>{values.map((n,i) => <b key={i}>{t(['world.gain','world.flat','world.loss'][i]!)} {n.toLocaleString(locale)}</b>)}</span>
    </button>;
  }
  function sample(tab: 'us' | 'hk', state: DatasetState<OverseasPayload>) {
    const config = tab === 'hk' ? HK_QUOTE_CONFIG : US_QUOTE_CONFIG;
    const ids = new Set(config.groups.filter(g => g.id !== 'indices').flatMap(g => g.ids));
    const label = t('world.' + tab + 'Sample');
    return <Part {...ctx} state={state} label={label}>{board => {
      const rows = board.quotes.filter(q => ids.has(q.id) && Number.isFinite(q.changePct));
      return line(label, tab, {
        rising: rows.filter(q => q.changePct > 0).length, falling: rows.filter(q => q.changePct < 0).length,
        flat: rows.filter(q => q.changePct === 0).length,
      });
    }}</Part>;
  }
  return <>
    <Part {...ctx} state={cn} label={t('world.cnUniverse')}>{data => line(t('world.cnUniverse'), 'a-share', data)}</Part>
    {sample('hk', hk)}
    {sample('us', us)}
  </>;
}

const series = { gdp: 'NY.GDP.MKTP.KD.ZG', cpi: 'FP.CPI.TOTL.ZG', jobs: 'SL.UEM.TOTL.ZS' };

export function Economies(ctx: Context) {
  const { t, page } = ctx;
  const [indicator, set] = useState(series.gdp);
  const [asc, flip] = useState(false);
  const state = useDataset<MacroRow[]>(page.data, GLOBAL.macro, { indicator }, page.nonce, { firstFrameTimeoutMs: 20000 });
  return <>
    <div className="dsh-invest-market-filters">
      {Object.entries(series).map(([key, id]) => <button type="button" key={id} aria-pressed={indicator === id}
        onClick={() => set(id)}>{t('world.' + key)}</button>)}
      <button type="button" title={t('world.reverse')} onClick={() => flip(!asc)}>{asc ? '↑' : '↓'}</button>
    </div>
    <small>{t('world.macroYear')}</small>
    <Part {...ctx} state={state}>{rows => <>
      {[...rows].sort((a,b) => (asc ? 1 : -1) * (a.value - b.value)).map(row =>
        <MacroValue key={row.id + indicator} {...ctx} row={row} />)}
    </>}</Part>
  </>;
}

function MacroValue({ row, t }: Context & { row: MacroRow }) {
  const [expanded, set] = useState(false);
  const previous = row.previous;
  const title = previous ? t('world.previous') + ' · ' + previous.date + ' · ' + previous.value.toFixed(2) + '%' : row.id;
  return <>
    <Metric label={t('world.' + row.id) + ' · ' + row.date} title={title} value={row.value.toFixed(2) + '%'}
      detail={row.change == null ? '—' : (row.change > 0 ? '+' : '') + row.change.toFixed(2) + ' ' + t('world.deltaUnit')}
      change={row.change ?? undefined} onClick={() => set(!expanded)} />
    {expanded && <small>{title}</small>}
  </>;
}

export function MetalPositions({ market, choose, gold, ...ctx }: Context & {
  market: string; choose: (market: string) => void; gold: DatasetState<Positions>;
}) {
  const { page, t, locale } = ctx;
  const other = useDataset<Positions>(page.data, GLOBAL.metals,
    { market, report: 'legacy', limit: 10 }, page.nonce, { enabled: market !== 'GOLD' });
  const holdings = market === 'GOLD' ? gold : other;
  const [expanded, setExpanded] = useState(false);
  const signed = (v: number) => v.toLocaleString(locale, { signDisplay: 'exceptZero' });
  return <>
    <div className="dsh-invest-market-filters">
      {Object.entries({ GOLD: 'au', SILVER: 'ag', COPPER: 'cu' }).map(([key, id]) =>
        <button type="button" key={key} aria-pressed={market === key}
          onClick={() => choose(key)}>{t('world.' + id)}</button>)}
    </div>
    <Part {...ctx} state={holdings} label="CFTC">{position =>
      <Metric label={t('world.metalNet')} value={signed(position.long - position.short)}
        title={position.date + ' · ' + t('world.longShort') + ' ' + position.long + ' / ' + position.short}
        detail={position.date.slice(5)} onClick={() => setExpanded(!expanded)} />
    }</Part>
    {expanded && holdings.status === 'ready' && <small>{t('world.longShort')} · {holdings.value.long.toLocaleString(locale)} / {holdings.value.short.toLocaleString(locale)}</small>}
  </>;
}

export function MetalInventory(ctx: Context) {
  const { page, t, locale } = ctx;
  const state = useDataset<MetalStocks>(page.data, GLOBAL.stocks, undefined, page.nonce, { firstFrameTimeoutMs: 20000 });
  const [active, set] = useState('');
  const signed = (v: number) => v.toLocaleString(locale, { signDisplay: 'exceptZero' });
  return <>
    <Part {...ctx} state={state} label="SHFE">{data => <>
      <small>{t('world.inventoryLabel')} · {data.date}</small>
      {data.rows.map(row => {
        const title = t('world.previous') + ' · ' + row.previous.toLocaleString(locale) + ' ' + t('world.' + row.unit);
        return <div key={row.product}>
          <Metric title={title} label={t('world.' + row.product) + (row.warrants ? ' · ' + t('world.warrant') : '')}
            value={row.current.toLocaleString(locale) + ' ' + t('world.' + row.unit)}
            detail={signed(row.change)} change={row.change} onClick={() => set(row.product === active ? '' : row.product)} />
          {active === row.product && <small>{title}</small>}
        </div>;
      })}
    </>}</Part>
  </>;
}
