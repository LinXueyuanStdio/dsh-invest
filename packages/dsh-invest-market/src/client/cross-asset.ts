import { CROSS_ASSET_IDS, crossAssetSceneId, type CrossAssetId } from '../shared/cross-asset-scenes.ts';
import { futuresInstrumentOf, type InstrumentTargetLike } from './instrument-link.ts';
import type { Translate } from './i18n.ts';

export const crossInstruments = {
  vix: { venue: 'cboe', ticker: 'VIX' },
  dxy: { venue: 'sina.index.world', ticker: 'DINIW' },
  us10y: { venue: 'cboe', ticker: 'TNX' },
  wti: futuresInstrumentOf('cl'),
  brent: futuresInstrumentOf('oil'),
  gold: futuresInstrumentOf('gc'),
};

/** 卡片与详情共用报价参数。指数和期货的 K 线使用各自的历史行情入口。 */
export const crossAssets = CROSS_ASSET_IDS.map(id => ({
  id,
  target: { ...crossInstruments[id], template: 'market:index' },
  scene: {
    id: crossAssetSceneId(id),
    params: id === 'vix' || id === 'us10y' ? {} : { asset: id },
  },
}));

export function crossAssetOf({ venue, ticker }: InstrumentTargetLike) {
  return crossAssets.find(({ target }) => target.venue === venue && target.ticker.toUpperCase() === ticker?.toUpperCase());
}

export function basisPoints(change: number, t: Translate) {
  const bp = Math.round(change * 10000) / 100;
  return t('depth.bp', { n: (bp > 0 ? '+' : '') + bp });
}

export function quoteUnit(id: CrossAssetId) {
  return id === 'gold' ? 'USD/oz' : id === 'wti' || id === 'brent' ? 'USD/bbl' : id === 'us10y' ? '%' : '';
}
