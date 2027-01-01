import { useState, type ReactNode } from 'react';
import { DAILY, type Contract, type DailyBoard, type DailyKind } from '../../shared/derivatives.ts';
import { FUTURES_GROUPS, NIGHT } from '../futures-groups.ts';
import { formatPct, toneOf } from '../format.ts';
import type { Translate } from '../i18n.ts';
import { futuresInstrumentOf } from '../instrument-link.ts';
import type { MarketTabProps } from '../types.ts';
import { hiddenByConfiguration, useDataset } from '../use-dataset.ts';
import { ScenePanel } from './module-slot.tsx';
import { Section, SectionBody, dataChip, maybeChip, retryActionOf, useLocale } from './modules/shared.tsx';

const sectors = [NIGHT, ...FUTURES_GROUPS.domestic.sector];
const ids = new Set(FUTURES_GROUPS.domestic.exchange.flatMap(g => g.ids));
const productId = (id: string) => id === 'si' ? 'gsi' : id;
const signed = (n: number) => (n > 0 ? '+' : '') + n;

function nameOf(t: Translate, id: string) {
  if (['io', 'ho', 'mo'].includes(id)) return t('futures.underlying.' + id);
  const key = productId(id);
  return ids.has(key) ? t('futures.name.' + key).replace(/\s*主连$/u, '') : id.toUpperCase();
}

function contractName(t: Translate, row: Contract) {
  const month = row.symbol.match(/\d{3,4}/u)?.[0] ?? '';
  const product = nameOf(t, row.product);
  if (!row.right) return product + ' ' + month;
  return product + ' ' + month + ' ' + t('futures.' + row.right) + row.strike;
}

function Interest({ rows, t }: { rows: Contract[]; t: Translate }) {
  const sorted = rows.filter(r => r.interestChange).sort((a, b) => b.interestChange! - a.interestChange!);
  const extremes = [...sorted.filter(r => r.interestChange! > 0).slice(0, 3),
    ...sorted.filter(r => r.interestChange! < 0).slice(-3)];
  if (!extremes.length) return null;
  const peak = Math.max(...extremes.map(r => Math.abs(r.interestChange!)));
  return <div className="dsh-invest-market-daily-interest">
    <h4>{t('futures.interest')}</h4>
    <div className="dsh-invest-market-interest-bars">
      {extremes.map(r => {
        const n = r.interestChange!;
        return <div key={r.symbol} data-direction={toneOf(n)} title={r.symbol}>
          <span>{signed(n)}</span>
          <i aria-hidden="true" style={{ height: Math.max(2, Math.abs(n) / peak * 62) }} />
          <small>{nameOf(t, r.product)}</small>
        </div>;
      })}
    </div>
  </div>;
}

function ActiveOptions({ rows, t }: { rows: Contract[]; t: Translate }) {
  const top = new Map<string, Contract>();
  for (const r of rows) {
    if ((top.get(r.product)?.volume ?? 0) < r.volume) top.set(r.product, r);
  }
  return <div className="dsh-invest-market-active-options">
    {[...top.values()].sort((a, b) => b.volume - a.volume).slice(0, 3).map(r =>
      <div key={r.symbol} title={r.symbol}>
        <span>{contractName(t, r)}</span>
        <strong data-direction={toneOf(r.pct)}>{r.close} &nbsp;{formatPct(r.pct)}</strong>
        <small>{t('futures.volume')} {t('futures.lots', { volume: r.volume })}</small>
      </div>)}
  </div>;
}

type Metric = 'close' | 'pct' | 'change' | 'volume';
function Ranking({ value, kind, t, onOpen }: {
  value: DailyBoard; kind: DailyKind; t: Translate; onOpen: MarketTabProps['onOpenInstrument'];
}) {
  const [metric, sort] = useState<Metric>(kind === 'commodity' ? 'close' : 'pct');
  const [asc, reverse] = useState(false);
  const [filter, choose] = useState('');
  const [limit, show] = useState(10);
  const options = kind !== 'futures';
  const columns: Metric[] = options ? ['close', 'pct', 'volume'] : ['close', 'pct', 'change'];
  const available = options ? [] : sectors.filter(g => value.rows.some(r => g.ids.includes(productId(r.product))));
  const group = available.find(g => g.id === filter);
  const rows = value.rows.filter(r => !group || group.ids.includes(productId(r.product)))
    .sort((a, b) => (asc ? 1 : -1) * (a[metric] - b[metric]) || b.volume - a.volume);
  return <div className="dsh-invest-market-daily">
    <div className="dsh-invest-market-daily-meta">
      <time dateTime={value.date}>{t('futures.scope')} {value.date}</time>
      <span>{value.coverage.map(id => kind === 'commodity' ? nameOf(t, id) : id.toUpperCase()).join(' · ')}</span>
    </div>
    {options ? <>
      <small>{t('futures.optMethod')}</small>
      <ActiveOptions rows={value.rows} t={t} />
    </> : <Interest rows={value.rows} t={t} />}
    <h4>{t(options ? 'futures.optionRank' : 'futures.rank')}</h4>
    {!options && <small>{t('futures.method')}</small>}
    {available.length > 0 && <div className="dsh-invest-market-segments" role="group" aria-label={t('futures.sector')}>
      {[{ id: '', titleKey: 'futures.all' }, ...available].map(g =>
        <button key={g.id} type="button" className="dsh-invest-market-segment" data-sector={g.id}
          aria-pressed={(group?.id ?? '') === g.id} onClick={() => { choose(g.id); show(10); }}>{t(g.titleKey!)}</button>)}
    </div>}
    <table aria-label={t(options ? 'futures.optionRank' : 'futures.rank')}>
      <thead><tr><th>{t('futures.contract')}</th>
        {columns.map(col => <th key={col} aria-sort={metric === col ? asc ? 'ascending' : 'descending' : 'none'}>
          <button type="button" data-sort={col} onClick={() => { sort(col); reverse(col === metric && !asc); show(10); }}>
            {t('futures.' + col)} {metric === col ? asc ? '↑' : '↓' : '↕'}
          </button>
        </th>)}
      </tr></thead>
      <tbody>{rows.slice(0, limit).map(r => {
        // 日报展示交割月，详情与上方报价共用品种主连。
        const id = productId(r.product);
        const open = !options && onOpen && ids.has(id) ? () => onOpen({
          ...futuresInstrumentOf(id), template: 'market:index', name: t('futures.name.' + id),
          price: r.close, changePct: r.pct,
        }) : undefined;
        const name = contractName(t, r);
        const label = <>{name}<small>{r.symbol}</small></>;
        return <tr key={r.symbol} data-contract={r.symbol} data-open={!!open} onClick={open}>
          <td>{open ? <button type="button" aria-label={t('instrument.open', { name })}>{label}</button> : label}</td>
          {columns.map(col => <td key={col} data-direction={col === 'volume' ? undefined : toneOf(r.pct)}>
            {col === 'pct' ? formatPct(r.pct) : col === 'change' ? signed(r.change) : r[col]}
          </td>)}
        </tr>;
      })}</tbody>
    </table>
    {rows.length > 10 && <button type="button" className="dsh-invest-market-text-button"
      onClick={() => show(limit < rows.length ? limit + 20 : 10)}>
      {limit < rows.length ? t('futures.expand', { count: Math.min(rows.length - limit, 20) }) : t('futures.less')}
    </button>}
  </div>;
}

export function DailyRank({ ctx, kind, controls }: { ctx: MarketTabProps; kind: DailyKind; controls?: ReactNode }) {
  const { t, locale } = useLocale(ctx.localeSource);
  const state = useDataset<DailyBoard>(ctx.data, DAILY, { kind }, ctx.nonce, {});
  return <ScenePanel scene={DAILY}>
    <Section kind="derivatives" title={t(kind === 'futures' ? 'futures.daily' : 'futures.active')} more={controls}
      chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}>
      {hiddenByConfiguration(state) && <div className="dsh-invest-market-notice" role="status">{t('error.not-covered')}</div>}
      <SectionBody state={state} t={t} closed={false}>
        {value => <Ranking t={t} kind={kind} value={value} onOpen={ctx.onOpenInstrument} />}
      </SectionBody>
    </Section>
  </ScenePanel>;
}
