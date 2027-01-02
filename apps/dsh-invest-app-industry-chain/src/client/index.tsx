import { Network } from 'lucide-react';
import { quoteColorSource } from 'dsh-invest-ui-primitives/quote-colors';
import type {
  ClientCtx,
  InvestWorkbenchServiceLike,
  InvestNavPageProps,
  LocaleFace,
} from 'dsh-invest/client/service';
import { type Focus, domestic, regionOf } from '../shared/chains.ts';
import { warmOpening } from './data.ts';
import { ChainPage } from './page.tsx';

export const name = 'dsh-invest-app-industry-chain';

interface Workspace {
  startSession(workspace: string | undefined, options: { prompt: string; whenDraftExists: 'append' }): unknown;
}
export function apply(ctx: ClientCtx) {
  let ui: Workspace | undefined, locale: LocaleFace | undefined;
  ctx.inject?.(['uiWorkspace'], (i) => {
    const service = i.get('uiWorkspace') as Workspace | undefined;
    if (typeof service?.startSession !== 'function') return;
    ui = service;
    return () => {
      if (ui === service) ui = undefined;
    };
  });
  ctx.inject?.(['locale'], (i) => {
    const service = i.get('locale') as LocaleFace | undefined;
    if (typeof service?.getSnapshot !== 'function') return;
    locale = service;
    return () => {
      if (locale === service) locale = undefined;
    };
  });
  const lang = () => (locale?.getSnapshot()?.active === 'zh' ? 'zh' : 'en');
  const title = () => (lang() === 'zh' ? '产业链' : 'Chain');
  ctx.inject?.(['invest'], (i) => {
    const invest = i.get('invest') as InvestWorkbenchServiceLike | undefined;
    const data = invest?.data;
    if (!invest?.features?.includes('datasets') || typeof data?.scene?.subscribe !== 'function') return;
    if (!invest?.nav?.register || !invest.features?.includes('nav')) return;
    const colorScheme = quoteColorSource('colorScheme' in invest ? invest.colorScheme : undefined);
    const stops: (() => void)[] = [];
    const dispose = () => {
      for (const off of stops.splice(0).reverse()) off();
    };
    function render(props: InvestNavPageProps, initial?: Focus, back?: () => void) {
      return (
        <ChainPage
          key={initial?.chain + ':' + initial?.node}
          data={data!}
          colorScheme={colorScheme}
          initial={initial}
          back={back}
          locale={props.locale ?? lang()}
          open={(f) =>
            invest?.openInstrument?.(
              f.listing
                ? { venue: f.listing.venue, ticker: f.listing.ticker }
                : domestic(f.symbol)
                  ? { venue: 'tencent', ticker: f.symbol.slice(2) }
                  : { venue: 'yahoo.' + regionOf(f.symbol), ticker: f.symbol },
              'stock',
              f.name[props.locale ?? lang()],
            ) ?? false
          }
          ask={(prompt) => {
            if (!ui) return false;
            try {
              return ui.startSession(props.workspace, { prompt, whenDraftExists: 'append' }) !== false;
            } catch {
              return false;
            }
          }}
        />
      );
    }
    try {
      stops.push(
        invest.nav.register({
          id: 'chain',
          order: 51,
          title,
          description: () =>
            lang() === 'zh'
              ? '探索产品流向、原料与上市公司'
              : 'Explore products, commodities and listed companies',
          icon: (size, selected) => <Network size={size} strokeWidth={selected ? 2.2 : 1.75} aria-hidden="true" />,
          component: (props) => render(props),
        }),
      );
      if (invest.pages?.register)
        stops.push(
          invest.pages.register<Focus>({
            kind: 'chain:focus',
            title,
            component: (props) => render(props, props.params, props.back),
          }),
        );
      stops.push(warmOpening(data));
      return dispose;
    } catch (error) {
      dispose();
      throw error;
    }
  });
}
