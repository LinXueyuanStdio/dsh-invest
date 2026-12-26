import type { DetailContext } from 'dsh-invest/client/service';
import { lixingerCompanyOf } from '../instrument-link.ts';
import { ResearchPanel } from '../tabs/research.tsx';
import type { DetailTabDeps } from './types.ts';

export function EventsTab({ ctx, deps }: { ctx: DetailContext; deps: DetailTabDeps }) {
  const ref = lixingerCompanyOf(ctx.target);
  if (ref?.market !== 'cn') return null;
  const context = { data: deps.data, localeSource: deps.localeSource, active: true, nonce: 0 };
  const params = { ticker: ref.ticker, market: ref.market };
  return <div key={ref.ticker} className="dsh-invest-market-detail-tab" data-testid="market-stock-events">
    <ResearchPanel view="opening" ctx={context} params={params} />
    <ResearchPanel view="events" ctx={context} params={params} />
  </div>;
}
