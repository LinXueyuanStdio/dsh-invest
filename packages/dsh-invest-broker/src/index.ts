export { executionError, type ExecutionErrorCode } from './execution-error.ts';
export type * from './driver.ts';
export * from './data.ts';

import type {
  ExecutorScope,
  TradingExecutor,
  Facets,
  InvestHostCtx,
  MarketDecl,
  ProviderConfigBackend,
  VenueManifest,
} from 'dsh-invest';
import type { Broker } from './driver.ts';
import { executionFacet } from './exchange.ts';

export interface BrokerMarket {
  facets: Omit<Facets, 'execution'>;
  config?: ProviderConfigBackend;
  paper?: (scope: ExecutorScope) => TradingExecutor;
  clock?: MarketDecl['clock'];
  defaultInstrument?: VenueManifest['defaultInstrument'];
}

export function brokerPlugin(driver: Broker, marketData?: (ctx: InvestHostCtx) => BrokerMarket) {
  const name = 'dsh-invest-provider-' + driver.id;
  const display = { zh: driver.label, en: driver.label };
  function apply(ctx: InvestHostCtx) {
    const market = marketData?.(ctx);
    const venue: VenueManifest = {
      ...(market ? { requiresApiKey: !!market.config, defaultInstrument: market.defaultInstrument } : {}),
      id: driver.id,
      plugin: name,
      display,
      assetClass: 'equity',
      marketType: 'stock',
      markets: [
        {
          family: 'stock',
          ...(market?.clock ? { clock: market.clock } : {}),
          display,
          symbols: {
            matches(symbol) {
              try {
                return !!driver.ticker(symbol);
              } catch {
                return false;
              }
            },
          },
        },
      ],
      facets: {
        ...market?.facets,
        execution: executionFacet(driver, ctx.invest.credentialStore?.bind(ctx.invest), market?.paper),
      },
    };
    let dispose: (() => void) | undefined;
    let unconfigure: (() => void) | undefined;
    function release() {
      const stop = dispose;
      dispose = undefined;
      const remove = unconfigure;
      unconfigure = undefined;
      try {
        stop?.();
      } finally {
        remove?.();
      }
    }
    try {
      ctx.effect(() => {
        if (market?.config) unconfigure = ctx.invest.provideProviderConfig?.(market.config);
        dispose = ctx.invest.provideVenues([venue]);
        return release;
      }, driver.id + ':venues');
    } catch (error) {
      release();
      throw error;
    }
  }
  return { name, inject: ['invest'], apply };
}
