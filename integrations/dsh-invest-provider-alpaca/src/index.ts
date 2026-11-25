import type { InvestHostCtx } from 'dsh-invest';
import { createAlpacaAuth } from './host/auth.ts';
import { PLUGIN_NAME } from './shared/descriptor.ts';
import { alpacaManifests } from './shared/manifest.ts';

export const name = PLUGIN_NAME;
export const inject = ['invest'];

export function apply(ctx: InvestHostCtx): void {
  const auth = createAlpacaAuth({ environment: () => process.env });
  ctx.effect(
    () => ctx.invest.provideVenues(alpacaManifests({ auth }).map((manifest) => ({ ...manifest, plugin: PLUGIN_NAME }))),
    'alpaca:venues',
  );
}
