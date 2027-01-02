/** 港美股的报价、涨跌榜和逐个指数的估值共用同一套布局。 */
import type { MarketTabProps } from '../types.ts';
import { IndexValuationCard } from '../components/modules/valuation.tsx';
import { OverseasMoversBoard } from '../components/modules/overseas-movers.tsx';
import { QuoteSection, HK_QUOTE_CONFIG, US_QUOTE_CONFIG } from './quote-tab.tsx';
import { useModulePrefs } from '../module-prefs.ts';
import { ModuleGrid, ModuleTile } from '../components/module-slot.tsx';
import { LayoutFooter } from '../components/layout-footer.tsx';

const VALUATIONS = {
  hk: [
    { id: 'hk.hsi', labelKey: 'valuation.hsi', index: 'HSI' },
    { id: 'hk.hstech', labelKey: 'valuation.hstech', index: 'HSTECH' },
  ],
  us: [
    { id: 'us.spx', labelKey: 'valuation.spx', index: '.INX' },
    { id: 'us.ixic', labelKey: 'valuation.ixic', index: '.IXIC' },
  ],
} as const;

function OverseasMarket({ market, page }: { market: 'hk' | 'us'; page: MarketTabProps }) {
  const prefs = useModulePrefs(market);
  return (
    <div className="dsh-invest-market-page dsh-invest-market-overseas">
      <ModuleGrid columns={4} localeSource={page.localeSource}>
        <ModuleTile prefs={prefs} id={market === 'hk' ? 'hk.quotes' : 'us.quotes'} full>
          <QuoteSection {...page} config={market === 'hk' ? HK_QUOTE_CONFIG : US_QUOTE_CONFIG} />
        </ModuleTile>
        <OverseasMoversBoard market={market} page={page} prefs={prefs} />
        {VALUATIONS[market].map(spec => (
          <ModuleTile key={spec.id} prefs={prefs} id={spec.id}>
            <IndexValuationCard spec={{ ...spec, market }} page={page} />
          </ModuleTile>
        ))}
      </ModuleGrid>
      <LayoutFooter pageKey={market} localeSource={page.localeSource} />
    </div>
  );
}

export function HkTab(page: MarketTabProps) {
  return <OverseasMarket market="hk" page={page} />;
}

export function UsTab(page: MarketTabProps) {
  return <OverseasMarket market="us" page={page} />;
}
