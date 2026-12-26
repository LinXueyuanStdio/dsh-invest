export { executionError, type ExecutionErrorCode } from './execution-error.ts';
export type * from './driver.ts';
export * from './data.ts';

import type { InvestHostCtx, VenueManifest } from 'dsh-invest';
import type { Broker } from './driver.ts';
import { executionFacet } from './exchange.ts';

export function brokerPlugin(driver: Broker) {
  const name = 'dsh-invest-provider-' + driver.id;
  const display = { zh: driver.label, en: driver.label };
  function apply(ctx: InvestHostCtx) {
    const venue: VenueManifest = {
      id: driver.id,
      plugin: name,
      display,
      assetClass: 'equity',
      marketType: 'stock',
      markets: [
        {
          family: 'stock',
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
      facets: { execution: executionFacet(driver, ctx.invest.credentialStore?.bind(ctx.invest)) },
    };
    let dispose: (() => void) | undefined;
    function release() {
      const stop = dispose;
      dispose = undefined;
      stop?.();
    }
    try {
      ctx.effect(() => {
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
