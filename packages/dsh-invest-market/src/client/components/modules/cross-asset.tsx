/**
 * 跨资产条：VIX / 美元指数 / 美债 10Y / WTI / 布伦特 / COMEX 黄金。
 *
 * 六格六条场景：每格的源与节奏不同（VIX 与 10Y 是日频，其余是实时报价），
 * 一格失败不影响其他格。美债 10Y 的 `price` 是收益率，按 `%` 显示。
 *
 * @module dsh-invest-market/client/components/modules/cross-asset
 */

import { useId, useState, type ReactNode } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { formatPct, formatPrice, formatSigned, toneOf } from '../../format.ts';
import type { LocaleSource, Translate } from '../../i18n.ts';
import type { CrossAssetId, CrossAssetQuote } from '../../market-data.ts';
import { crossAssetSceneId } from '../../../shared/cross-asset-scenes.ts';
import { useDataset } from '../../use-dataset.ts';
import { toneClass, useLocale } from './shared.tsx';

/** 六格：场景参数各不相同（新浪那份靠 `asset` 分格）。 */
const CELLS: readonly {
  readonly id: CrossAssetId;
  readonly params: Readonly<Record<string, unknown>>;
}[] = [
  { id: 'vix', params: {} },
  { id: 'dxy', params: { asset: 'dxy' } },
  { id: 'us10y', params: {} },
  { id: 'wti', params: { asset: 'wti' } },
  { id: 'brent', params: { asset: 'brent' } },
  { id: 'gold', params: { asset: 'gold' } },
];

/** 线稿仅作资产识别，不模拟走势。 */
const drawings: Record<CrossAssetId, ReactNode> = {
  vix: <><path d="M4 33a21 21 0 0 1 42 0H4Z" fill="currentColor" fillOpacity=".13"/>
    <path d="M9 28a17 17 0 0 1 32 0M25 12v5M10 18l4 4m26-4-4 4M5 27l6 2m34-2-6 2"/>
    <path d="m22 30 12-10-7 13z" fill="currentColor"/><circle cx="25" cy="32" r="3"/></>,
  dxy: <><ellipse cx="22" cy="33" rx="17" ry="4"/><path d="M5 33v5c0 6 34 6 34 0v-5"/>
    <circle cx="29" cy="20" r="15" fill="currentColor" fillOpacity=".15"/><circle cx="29" cy="20" r="12"/>
    <path d="M34 15c-6-5-15 3-5 5s1 10-5 5m5-15v20" strokeWidth="2"/></>,
  us10y: <><path d="M3 38h44M6 34h38M9 16h32M3 13 25 3l22 10Z" fill="currentColor" fillOpacity=".2"/>
    <path d="M10 19v12h4V19zm9 0v12h4V19zm9 0v12h4V19zm9 0v12h4V19z"/><circle cx="25" cy="9" r="1.5"/></>,
  wti: <><path d="M4 39h43M11 39l8-23 8 23m-14-6 11-3-8-5 5-4M7 17 39 7l1 4-33 9z"/>
    <path d="M38 5q8 2 8 15l-6 1-2-16ZM6 19v10m37-8v18" fill="currentColor" fillOpacity=".22"/>
    <circle cx="7" cy="33" r="5"/><path d="M7 33l11-8"/></>,
  brent: <><path d="M12 9v27c0 6 27 6 27 0V9" fill="currentColor" fillOpacity=".12"/>
    <ellipse cx="25.5" cy="9" rx="13.5" ry="4"/><path d="M10 16q14 5 31 0M10 31q14 5 31 0"/>
    <path d="M26 20q-8 10 0 10t0-10" fill="currentColor" fillOpacity=".55"/></>,
  gold: <><path d="m4 29 9-5h13l-7 5zm19 0 8-5h13l-7 5zm-9-11 9-5h13l-8 5z" fill="currentColor" fillOpacity=".32"/>
    <path d="M4 29h15l2 8H2zm19 0h14l3 8H21zm-9-11h14l2 8H12zm14 0 8-5 2 8-8 5m7 3 7-5 3 8-7 5"/></>,
};

function AssetArt({ id }: { id: CrossAssetId }) {
  return <svg aria-hidden="true" viewBox="0 0 50 46" fill="none" stroke="currentColor" strokeWidth="1.5"
    strokeLinecap="round" strokeLinejoin="round">{drawings[id]}</svg>;
}

/** 一格。 */
function CrossAssetCell(props: {
  readonly data: InvestDataApi;
  readonly nonce: number;
  readonly t: Translate;
  readonly selected: boolean;
  readonly toggle: () => void;
  readonly locale: string;
  readonly id: CrossAssetId;
  readonly params: Readonly<Record<string, unknown>>;
}): ReactNode {
  const { data, nonce, t, locale, id, params } = props;
  const state = useDataset<CrossAssetQuote>(data, crossAssetSceneId(id), params, nonce, {});
  const quote = state.status === 'ready' ? state.value : undefined;
  const detailId = useId();
  const label = t(`crossAsset.${id}`);
  const retry = state.status === 'error' && state.code !== 'not-covered';
  const yieldRate = id === 'us10y';
  const price = (value: number) => formatPrice(value, locale) + (yieldRate ? '%' : '');
  const unit = id === 'gold' ? 'USD/oz' : id === 'wti' || id === 'brent' ? 'USD/bbl' : '';
  const bp = quote ? Math.round(quote.change * 10000) / 100 : 0;
  return <>
    <button type="button" data-asset={id}
      className={`dsh-invest-market-cross-asset-cell${retry ? ' is-error' : ''}`}
      disabled={!quote && !retry} aria-expanded={quote && props.selected}
      aria-controls={quote && props.selected ? detailId : undefined}
      aria-label={retry ? label + ' · ' + t('state.retry') : undefined}
      title={retry ? state.message : quote?.marketTime}
      onClick={retry ? state.retry : props.toggle}>
      <AssetArt id={id}/>
      <span className="dsh-invest-market-cross-asset-name">{label}</span>
      <strong className="dsh-invest-market-cross-asset-price">{quote ? price(quote.price) : '—'}</strong>
      {quote ? <span className={toneClass(toneOf(yieldRate ? quote.change : quote.changePct))}>
        {yieldRate ? t('depth.bp', { n: (bp > 0 ? '+' : '') + bp }) : formatPct(quote.changePct)}
      </span> : <span>{state.status === 'loading' ? t('state.loading')
        : retry ? t('state.retry') : t('crossAsset.unavailable')}</span>}
    </button>
    {quote && props.selected && <div id={detailId} className="dsh-invest-market-cross-detail" role="region" aria-label={label}>
      <b>{label} {unit}</b>
      <span>{t('globalQuote.prevClose')} {price(quote.previousClose)}</span>
      {!yieldRate && <span>{t('globalQuote.change')} {formatSigned(quote.change, locale)}</span>}
      {quote.marketTime && <span>{quote.marketTime}</span>}
    </div>}
  </>;
}

/** 跨资产条。 */
export function CrossAssetStrip(props: {
  readonly data: InvestDataApi;
  readonly nonce: number;
  readonly localeSource: LocaleSource;
}): ReactNode {
  const { data, nonce, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const [selected, select] = useState<CrossAssetId>();
  return (
    <div className="dsh-invest-market-cross-asset" role="group" aria-label={t('section.crossAsset')}>
      {CELLS.map((cell) => (
        <CrossAssetCell
          key={cell.id}
          data={data}
          nonce={nonce}
          t={t}
          locale={locale}
          id={cell.id}
          params={cell.params}
          selected={selected === cell.id}
          toggle={() => select(selected === cell.id ? undefined : cell.id)}
        />
      ))}
    </div>
  );
}
