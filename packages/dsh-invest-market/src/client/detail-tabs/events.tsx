import { useState } from 'react';
import { useDetailLocale } from './locale.ts';
import type { DetailContext } from 'dsh-invest/client/service';
import { lixingerCompanyOf } from '../instrument-link.ts';
import { ResearchPanel, Selected, Switches } from '../tabs/research.tsx';
import type { DetailTabDeps } from './types.ts';

export function EventsTab({ ctx, deps }: { ctx: DetailContext; deps: DetailTabDeps }) {
  const { t } = useDetailLocale(deps.localeSource);
  const [view, choose] = useState<'overview' | 'rankTrend' | 'stockSignals' | 'institutions' | 'filings'>('overview');
  const ref = lixingerCompanyOf(ctx.target);
  if (ref?.market !== 'cn') return null;
  const context = { data: deps.data, localeSource: deps.localeSource, active: true, nonce: 0 };
  const params = { ticker: ref.ticker, market: ref.market };
  return <div key={ref.ticker} className="dsh-invest-market-detail-tab" data-testid="market-stock-events">
    <Switches label="detail.events" t={t} choices={[['overview', 'research.overview'], ['rankTrend', 'research.rankTrend'],
      ['stockSignals', 'research.stockSignals'], ['institutions', 'research.institutions'], ['filings', 'research.filings']]}
      selected={view} choose={choose} />
    {view === 'overview' ? <>
      <ResearchPanel view="opening" ctx={context} params={params} />
      <ResearchPanel view="events" ctx={context} params={params} />
    </> : <Selected key={view} ctx={context} params={params} view={view} />}
  </div>;
}
