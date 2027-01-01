import { SourceSetup } from '../components/source-setup.tsx';
import { FrameSources } from '../components/card-sources.tsx';
import { useState } from 'react';
import { CROSS_BORDER as funds, GLOBAL, type Positions, type CrossBoard } from '../../shared/global-scenes.ts';
import { SCENE_INDEX_VALUATION } from '../../shared/scenes.ts';
import { SCENE_CONSTITUENT_QUOTES } from '../../shared/instrument-scenes.ts';
import { Metric, Part } from '../components/modules/world.tsx';
import { toneClass } from '../components/modules/shared.tsx';
import { etfInstrumentOf, worldIndexTargetOf } from '../instrument-link.ts';
import type { BatchQuotesPayload, BatchQuote, IndexFundamentalPayload } from '../market-data.ts';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import { formatPct, toneOf } from '../format.ts';
import type { Context } from './insights.tsx';

type FundContext = Context & { nav: DatasetState<CrossBoard> };
const symbols = Object.keys(funds).map(code => 'sh' + code).join(',');

function FundRow({ code, id, quote, page, t, nav }: FundContext & { code: string; id: string; quote?: BatchQuote | undefined }) {
  const last = nav.status === 'ready' && !nav.stale ? nav.value.rows.find(row => row.code === code) : undefined;
  const tradeDay = typeof quote?.marketTime === 'string' ? quote.marketTime.slice(0, 10) : undefined;
  const premium = quote && last && tradeDay && last.date <= tradeDay && last.nav > 0 ? (quote.price / last.nav - 1) * 100 : undefined;
  const name = t('quote.' + id) + ' ETF';
  const target = etfInstrumentOf(code);
  return <button type="button" className="dsh-invest-market-matrix is-fund" disabled={!target || !page.onOpenInstrument}
    title={[name, quote?.marketTime, last && t('world.nav') + ' ' + last.date + ' · ' + last.nav].filter(Boolean).join(' · ')}
    onClick={() => target && page.onOpenInstrument?.({ ...target, name, template: 'market:etf',
      ...(quote && { price: quote.price, changePct: quote.changePct }) })}>
    <span>{t('quote.' + id)}<small>{code}</small></span>
    <strong>{quote?.price.toFixed(3) ?? '—'}</strong>
    <span className={toneClass(toneOf(quote?.changePct))}>{quote && Number.isFinite(quote.changePct) ? formatPct(quote.changePct) : '—'}</span>
    <span>{premium == null ? '—' : formatPct(premium)}<small>{last?.date.slice(5)}</small></span>
  </button>;
}

export function Etfs(ctx: FundContext) {
  const { page, t } = ctx;
  const quotes = useDataset<BatchQuotesPayload>(page.data, SCENE_CONSTITUENT_QUOTES, { symbols }, page.nonce, {});
  return <Part {...ctx} state={quotes}>{data => <>
    <small>{t('world.premium')}</small>
    <Part {...ctx} state={ctx.nav}>{() => null}</Part>
    <div className="dsh-invest-market-matrix is-fund"><span>ETF</span>
      <span>{t('etf.field.price')}</span><span>{t('etf.field.pct')}</span><span>{t('world.premCol')}</span>
    </div>
    {Object.entries(funds).map(([code, id]) => <FundRow key={code} code={code} id={id}
      quote={data.quotes.find(q => q.symbol === 'sh' + code)} {...ctx} />)}
  </>}</Part>;
}

function ValueRow({ page, t, id, market, index }: Context & { id: string; market: string; index: string }) {
  const cn = market === 'cn';
  const state = useDataset<IndexFundamentalPayload>(page.data, cn ? GLOBAL.official : SCENE_INDEX_VALUATION,
    cn ? { index, market, percentiles: true } : { index, market }, page.nonce, {});
  const row = state.status === 'ready' ? state.value : undefined;
  const pe = row?.peTtm ?? row?.peCalculation ?? row?.peTotal;
  const history = row?.history?.flatMap(p => p.peTtm == null ? [] : [p.peTtm]) ?? [];
  const pct = row?.peTtmPercentile10y ?? row?.peTtmPercentile5y ??
    (row?.peTtm != null && history.length >= 2 ? history.filter(n => n <= row.peTtm!).length / history.length * 100 : undefined);
  const span = row?.peTtmPercentile10y != null ? '10Y' : row?.peTtmPercentile5y != null ? '5Y' : 'n=' + history.length;
  const name = t('quote.' + id);
  if (state.status === 'unconfigured') return <SourceSetup states={[state]} t={t} label={name} />;
  return <>
    <FrameSources t={t} states={[state]} />
    <button type="button" className="dsh-invest-market-matrix is-valuation" data-index={index}
      title={[name, row?.asOf, state.status === 'ready' ? state.source : t('error.not-covered')].filter(Boolean).join(' · ')}
      disabled={!page.onOpenInstrument} onClick={() => page.onOpenInstrument?.({ ...worldIndexTargetOf(id), name })}>
      <span>{name}<small>{row?.asOf ?? (state.status === 'loading' ? '…' : t(state.status === 'error' ? 'state.error' : 'error.not-covered'))}</small></span>
      <strong>{pe?.toFixed(2) ?? '—'}</strong><span>{row?.pb?.toFixed(2) ?? '—'}</span>
      <span>{pct == null ? '—' : pct.toFixed(1) + '%'}{pct != null && <small>{span}</small>}</span>
    </button>
    {(state.status === 'error' || state.status === 'ready' && state.stale) &&
      <button className="dsh-invest-market-text-button" type="button" onClick={state.retry}>{t('state.retry')}</button>}
  </>;
}

export function Valuations(ctx: Context) {
  return <>
    <div className="dsh-invest-market-matrix is-valuation"><span>{ctx.t('world.coverage')}</span>
      <span>PE</span><span>PB</span><span>{ctx.t('world.quantile')}</span></div>
    <ValueRow {...ctx} id="csi300" market="cn" index="000300" />
    <ValueRow {...ctx} id="shanghai" market="cn" index="000001" />
    <ValueRow {...ctx} id="hsi" market="hk" index="HSI" />
    <ValueRow {...ctx} id="sp500" market="us" index=".INX" />
  </>;
}

export function GoldPositions({ positions, ...ctx }: Context & { positions: DatasetState<Positions> }) {
  const { t, locale } = ctx;
  const [expanded, set] = useState(false);
  return <>
    <Part {...ctx} state={positions} label="CFTC">{row => {
      const change = row.changeLong != null && row.changeShort != null ? row.changeLong - row.changeShort : undefined;
      const detail = t('world.longShort') + ' · ' + row.long.toLocaleString(locale) + ' / ' + row.short.toLocaleString(locale);
      return <>
        <small>CFTC · {row.date} · {t('world.wChange')}</small>
        <Metric label={t('world.net')} value={(row.long - row.short).toLocaleString(locale)}
          title={detail} change={change} detail={change?.toLocaleString(locale, { signDisplay: 'exceptZero' }) ?? '—'}
          onClick={() => set(!expanded)} />
        {expanded && <small>{detail}</small>}
      </>;
    }}</Part>
  </>;
}

export function EtfFlows(ctx: FundContext) {
  const { page, t, locale } = ctx;
  const [weights, showWeights] = useState(false);
  return <>
    <Part {...ctx} state={ctx.nav} label="ETF">{panel => <>
      {panel.basket && <div className="dsh-invest-market-filters">
        <button type="button" aria-pressed={!weights} onClick={() => showWeights(false)}>{t('world.netFlow')}</button>
        <button type="button" aria-pressed={weights} onClick={() => showWeights(true)}>{t('world.allocation')}</button>
      </div>}
      <small>{weights && panel.basket
        ? t('world.basket') + ' · ' + panel.basket.since + ' → ' + panel.basket.date
        : t('world.flowLabel')}</small>
      {panel.rows.map(row => {
        const name = t('quote.' + funds[row.code]) + ' ETF';
        const target = etfInstrumentOf(row.code);
        const weight = weights && panel.basket?.weights.find(w => w.code === row.code);
        const title = [row.code, row.since, row.date, t('world.nav') + ' ' + row.nav].filter(Boolean).join(' · ');
        return <Metric key={row.code} label={name} value={weight ? weight.pct.toFixed(2) + '%' : row.date.slice(5)} title={title}
          change={weight ? weight.delta : row.flow}
          detail={weight ? (weight.delta > 0 ? '+' : '') + weight.delta.toFixed(2) + ' ' + t('world.deltaUnit') : row.flow?.toLocaleString(locale, { signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? '—'}
          onClick={target && page.onOpenInstrument && (() => page.onOpenInstrument?.({ ...target, name, template: 'market:etf' }))} />;
      })}
    </>}</Part>
  </>;
}
