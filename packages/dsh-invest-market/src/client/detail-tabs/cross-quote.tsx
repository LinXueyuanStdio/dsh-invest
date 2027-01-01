import type { CrossAssetQuote } from '../../shared/cross-asset-scenes.ts';
import { basisPoints, type crossAssets, quoteUnit } from '../cross-asset.ts';
import { formatPrice, formatSigned } from '../format.ts';
import { DetailTabFrame } from './frame.tsx';
import { useDetailLocale } from './locale.ts';
import type { DetailTabDeps } from './types.ts';
import { useDetailDataset } from './use-detail-dataset.ts';

export function CrossQuoteTab({ asset, deps }: { asset: typeof crossAssets[number]; deps: DetailTabDeps }) {
  const { locale, t } = useDetailLocale(deps.localeSource);
  const state = useDetailDataset<CrossAssetQuote>(deps.data, asset.scene);
  const quote = state.status === 'ready' ? state.value : undefined;
  const unit = quoteUnit(asset.id);
  const price = (value: number) => formatPrice(value, locale) + (unit === '%' ? '%' : unit ? ' ' + unit : '');
  return <DetailTabFrame state={state} t={t} testId="market-cross-quote">
    {quote && <div className="dsh-invest-market-quote">
      <dl className="dsh-invest-market-facts is-quote">
        <div><dt>{t('globalQuote.last')}</dt><dd>{price(quote.price)}</dd></div>
        <div><dt>{t('globalQuote.prevClose')}</dt><dd>{price(quote.previousClose)}</dd></div>
        <div><dt>{t('globalQuote.change')}</dt><dd>{asset.id === 'us10y'
          ? basisPoints(quote.change, t) : formatSigned(quote.change, locale)}</dd></div>
      </dl>
      {quote.marketTime && <p className="dsh-invest-market-hint">{quote.marketTime}</p>}
      {asset.id === 'us10y' && <p className="dsh-invest-market-hint">{t('crossAsset.yieldHistory')}</p>}
    </div>}
  </DetailTabFrame>;
}
